import "server-only";
import ExcelJS from "exceljs";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { gravarAditivos, type AditivoSgp } from "@/lib/sgp/aditivos";
import {
  assinado,
  lerAditivos,
  lerAssinaturas,
  tabelaDeCsv,
  tabelaDeHtml,
  type Tabela,
} from "@/lib/sgp/aditivos-planilha";

/** Arquivo exportado do SGP → tabela de texto (xlsx, HTML ".xls" ou CSV). */
export async function tabelaDoArquivo(arquivo: File): Promise<Tabela> {
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes.buffer as ArrayBuffer);
    const linhas: Tabela = [];
    for (const ws of wb.worksheets) {
      ws.eachRow({ includeEmpty: false }, (row) => {
        const cels: string[] = [];
        row.eachCell({ includeEmpty: true }, (cell, col) => {
          const v = cell.value;
          cels[col - 1] =
            v instanceof Date
              ? v.toISOString().replace("T", " ").slice(0, 19)
              : String(cell.text ?? "").trim();
        });
        linhas.push(Array.from(cels, (c) => c ?? ""));
      });
    }
    return linhas;
  }
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    throw new Error(
      "Esta planilha está no formato .xls antigo. Abra no Excel e salve como .xlsx (ou CSV) antes de importar."
    );
  }
  let texto = new TextDecoder("utf-8").decode(bytes);
  if (texto.includes("�")) texto = new TextDecoder("latin1").decode(bytes);
  return /<table/i.test(texto) ? tabelaDeHtml(texto) : tabelaDeCsv(texto);
}

export type ResultadoImportacao = {
  ok: boolean;
  lidos: number;
  gravados: number;
  assinados: number;
  ignoradas: number;
  meses: string[];
  avisos: string[];
  erro?: string;
};

/**
 * Importa a planilha do Relatório de Aditivos (e, se vier, a do SGPsign).
 *
 * - Um aditivo que já existe (mesmo ID, ou mesmo contrato + dia quando a
 *   planilha não traz ID) é atualizado no mesmo registro: a decisão da
 *   gestão e o ajuste de valor continuam.
 * - Sem a planilha de assinaturas, quem já estava com as duas assinaturas
 *   continua assim; os novos entram como "Aguardando assinatura".
 */
export async function importarPlanilhasAditivos(
  arqAditivos: File,
  arqAssinaturas: File | null
): Promise<ResultadoImportacao> {
  const vazio = { lidos: 0, gravados: 0, assinados: 0, ignoradas: 0, meses: [], avisos: [] };
  const leitura = lerAditivos(await tabelaDoArquivo(arqAditivos));
  if (leitura.erro) return { ok: false, ...vazio, erro: leitura.erro };
  if (!leitura.aditivos.length) return { ok: false, ...vazio, erro: "A planilha não tem aditivos." };

  const avisos: string[] = [];
  const naoFidelidade = leitura.aditivos.filter((a) => !/fidelidade/i.test(a.tipo)).length;
  const naoAprovado = leitura.aditivos.filter((a) => a.statusSgp && !/aprovad/i.test(a.statusSgp)).length;
  const lista = leitura.aditivos.filter(
    (a) => /fidelidade/i.test(a.tipo) && (!a.statusSgp || /aprovad/i.test(a.statusSgp))
  );
  if (naoFidelidade) avisos.push(`${naoFidelidade} aditivo(s) de outro tipo ignorados`);
  if (naoAprovado) avisos.push(`${naoAprovado} aditivo(s) não aprovados ignorados`);

  let ass = null as ReturnType<typeof lerAssinaturas> | null;
  if (arqAssinaturas) {
    ass = lerAssinaturas(await tabelaDoArquivo(arqAssinaturas));
    if (ass.erro) return { ok: false, ...vazio, erro: ass.erro };
  }

  // casa com o que já está gravado: mesmo ID ou mesmo contrato no mesmo dia
  const admin = criarClienteAdmin();
  const contratos = [...new Set(lista.map((a) => a.sgpContratoId))];
  const datas = lista.map((a) => a.dataAditivo).sort();
  const existentes: { sgp_aditivo_id: string; sgp_contrato_id: string | null; data_aditivo: string; finalizado: boolean }[] = [];
  for (let i = 0; i < contratos.length; i += 300) {
    const { data, error } = await admin
      .from("aditivos")
      .select("sgp_aditivo_id, sgp_contrato_id, data_aditivo, finalizado")
      .in("sgp_contrato_id", contratos.slice(i, i + 300))
      .gte("data_aditivo", datas[0])
      .lte("data_aditivo", datas[datas.length - 1]);
    if (error) return { ok: false, ...vazio, erro: error.message };
    existentes.push(...(data ?? []));
  }
  const porId = new Map(existentes.map((e) => [e.sgp_aditivo_id, e]));
  const porContratoDia = new Map<string, (typeof existentes)[number][]>();
  for (const e of existentes) {
    const k = `${e.sgp_contrato_id}|${e.data_aditivo}`;
    porContratoDia.set(k, [...(porContratoDia.get(k) ?? []), e]);
  }

  const usados = new Set<string>();
  const final: AditivoSgp[] = lista.map((a) => {
    let id = a.sgpAditivoId;
    let antes = porId.get(id);
    if (!antes && !a.idReal) {
      antes = (porContratoDia.get(`${a.sgpContratoId}|${a.dataAditivo}`) ?? []).find(
        (e) => !usados.has(e.sgp_aditivo_id)
      );
      if (antes) id = antes.sgp_aditivo_id;
    }
    usados.add(id);
    const ok = ass ? assinado(a, ass) : !!antes?.finalizado;
    return {
      sgpAditivoId: id,
      sgpContratoId: a.sgpContratoId,
      clienteNome: a.clienteNome,
      agenteLogin: a.agenteLogin,
      tipo: a.tipo,
      descricao: a.descricao,
      planoRotulo: a.planoRotulo,
      desconto: a.desconto,
      dataAditivo: a.dataAditivo,
      statusSgp: a.statusSgp,
      assinaturaCliente: ok,
      assinaturaProvedor: ok,
      finalizado: ok,
    };
  });

  const gravados = await gravarAditivos(final);
  return {
    ok: true,
    lidos: final.length,
    gravados,
    assinados: final.filter((a) => a.finalizado).length,
    ignoradas: leitura.ignoradas,
    meses: [...new Set(final.map((a) => a.dataAditivo.slice(0, 7)))].sort(),
    avisos,
  };
}
