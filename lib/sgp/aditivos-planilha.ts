/**
 * Leitura das planilhas exportadas do painel do SGP para a Refidelização,
 * enquanto o painel está atrás do ALTCHA e a API não tem aditivos.
 *
 *  1. Relatório de Aditivos (/admin/aditivo/list/, botão Excel) — colunas
 *     Cliente, Contrato, Tipo, Status, Usuário, Data de Cadastro, Antigo,
 *     Novo, Aprovado por (às vezes também o ID do aditivo).
 *  2. Assinatura Eletrônica (SGPsign) — quais aditivos têm as DUAS
 *     assinaturas. Opcional: sem ela o aditivo entra como "Aguardando
 *     assinatura" e a gestão libera à mão, como já faz hoje.
 *
 * Aqui só tem funções puras (texto → linhas → aditivos), para testar sem
 * servidor. A leitura do .xlsx e a gravação ficam em aditivos.ts.
 */

export type Tabela = string[][];

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

const decodificar = (h: string) =>
  h
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&([a-zA-Z])(acute|grave|tilde|circ|cedil|uml);/g, (_, l: string, a: string) =>
      (l + ({ acute: "\u0301", grave: "\u0300", tilde: "\u0303", circ: "\u0302", cedil: "\u0327", uml: "\u0308" } as Record<string, string>)[a]).normalize("NFC")
    )
    .replace(/\s+/g, " ")
    .trim();

/** Tabelas HTML (muitos "Excel" de sistema web são HTML com extensão .xls). */
export function tabelaDeHtml(html: string): Tabela {
  const linhas: Tabela = [];
  for (const tr of html.split(/<tr[\s>]/i).slice(1)) {
    const corpo = tr.split(/<\/tr>/i)[0];
    const cels = [...corpo.matchAll(/<t[dh][^>]*>([\s\S]*?)(?=<t[dh][\s>]|$)/gi)].map((m) =>
      decodificar(m[1].replace(/<\/t[dh]>[\s\S]*$/i, ""))
    );
    if (cels.some(Boolean)) linhas.push(cels);
  }
  return linhas;
}

/** CSV com ; ou , (o separador mais frequente na 1ª linha vence). */
export function tabelaDeCsv(texto: string): Tabela {
  const limpo = texto.replace(/^﻿/, "");
  const primeira = limpo.split(/\r?\n/)[0] ?? "";
  const sep = (primeira.match(/;/g)?.length ?? 0) >= (primeira.match(/,/g)?.length ?? 0) ? ";" : ",";
  const linhas: Tabela = [];
  let cel = "";
  let linha: string[] = [];
  let aspas = false;
  for (let i = 0; i < limpo.length; i++) {
    const c = limpo[i];
    if (aspas) {
      if (c === '"' && limpo[i + 1] === '"') {
        cel += '"';
        i++;
      } else if (c === '"') aspas = false;
      else cel += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) {
      linha.push(cel.trim());
      cel = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && limpo[i + 1] === "\n") i++;
      linha.push(cel.trim());
      if (linha.some(Boolean)) linhas.push(linha);
      linha = [];
      cel = "";
    } else cel += c;
  }
  linha.push(cel.trim());
  if (linha.some(Boolean)) linhas.push(linha);
  return linhas;
}

/** Acha a linha de cabeçalho: a primeira que tem todas as colunas exigidas. */
function cabecalho(
  t: Tabela,
  exigidas: RegExp[]
): { linha: number; col: (re: RegExp) => number } | null {
  for (let i = 0; i < Math.min(t.length, 30); i++) {
    const cab = t[i].map(norm);
    if (exigidas.every((re) => cab.some((c) => re.test(c)))) {
      return { linha: i, col: (re) => cab.findIndex((c) => re.test(c)) };
    }
  }
  return null;
}

/** dd/mm/aaaa [hh:mm[:ss]] ou aaaa-mm-dd[ hh:mm:ss] → {data, hora} */
export function dataHoraDe(texto: string): { data: string; hora: string } | null {
  const br = texto.match(/(\d{2})\/(\d{2})\/(\d{4})(?:\D+(\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (br) return { data: `${br[3]}-${br[2]}-${br[1]}`, hora: `${br[4] ?? "00"}${br[5] ?? "00"}${br[6] ?? "00"}` };
  const iso = texto.match(/(\d{4})-(\d{2})-(\d{2})(?:\D+(\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (iso) return { data: `${iso[1]}-${iso[2]}-${iso[3]}`, hora: `${iso[4] ?? "00"}${iso[5] ?? "00"}${iso[6] ?? "00"}` };
  return null;
}

/** "800MB - RENOVAÇÃO FIDELIDADE - DESC. MENSALIDADE R$ 20,00" → "800MB" */
export function planoDe(descricao: string): string | null {
  return descricao.match(/^\s*(?:PL-)?([\dA-Z]+(?:MB|GB)|FIDELIDADE CORPORATE|CORPORATE)/i)?.[1] ?? null;
}

export function descontoDe(descricao: string): number {
  const m = descricao.match(/R\$\s*([\d.]+,\d{2}|\d+)/);
  if (!m) return 0;
  return Number(m[1].replace(/\./g, "").replace(",", ".")) || 0;
}

export type AditivoPlanilha = {
  /** ID do aditivo no SGP; sem ele na planilha, "pl-<contrato>-<aaaammddhhmmss>" */
  sgpAditivoId: string;
  idReal: boolean;
  sgpContratoId: string;
  clienteNome: string;
  agenteLogin: string;
  tipo: string;
  statusSgp: string;
  descricao: string;
  planoRotulo: string | null;
  desconto: number;
  dataAditivo: string;
};

export type LeituraAditivos = { aditivos: AditivoPlanilha[]; ignoradas: number; erro?: string };

/** Relatório de Aditivos do SGP → aditivos (só as linhas com contrato e data). */
export function lerAditivos(t: Tabela): LeituraAditivos {
  const cab = cabecalho(t, [/^contrato/, /^usuario/, /^data/, /^novo|^descricao/]);
  if (!cab) {
    return {
      aditivos: [],
      ignoradas: 0,
      erro: "Não achei as colunas Contrato, Usuário, Data de Cadastro e Novo. Confira se é a planilha do Relatório de Aditivos.",
    };
  }
  const c = {
    id: cab.col(/^(id|codigo|cod\.?)( do aditivo)?$|^aditivo$/),
    cliente: cab.col(/^cliente/),
    contrato: cab.col(/^contrato/),
    tipo: cab.col(/^tipo/),
    status: cab.col(/^status/),
    usuario: cab.col(/^usuario/),
    data: cab.col(/^data/),
    novo: cab.col(/^novo/) >= 0 ? cab.col(/^novo/) : cab.col(/^descricao/),
  };
  const aditivos: AditivoPlanilha[] = [];
  let ignoradas = 0;
  for (const l of t.slice(cab.linha + 1)) {
    const contrato = (l[c.contrato] ?? "").match(/\d+/)?.[0];
    const quando = dataHoraDe(l[c.data] ?? "");
    const agente = (l[c.usuario] ?? "").trim().toLowerCase();
    if (!contrato || !quando || !agente) {
      ignoradas++;
      continue;
    }
    const idPlanilha = c.id >= 0 ? (l[c.id] ?? "").match(/\d+/)?.[0] : undefined;
    const descricao = (l[c.novo] ?? "").trim();
    aditivos.push({
      sgpAditivoId: idPlanilha ?? `pl-${contrato}-${quando.data.replace(/-/g, "")}${quando.hora}`,
      idReal: !!idPlanilha,
      sgpContratoId: contrato,
      clienteNome: (l[c.cliente] ?? "").trim() || "—",
      agenteLogin: agente,
      tipo: (c.tipo >= 0 ? l[c.tipo] : "")?.trim() || "Fidelidade",
      statusSgp: (c.status >= 0 ? l[c.status] : "")?.trim() || "",
      descricao,
      planoRotulo: planoDe(descricao),
      desconto: descontoDe(descricao),
      dataAditivo: quando.data,
    });
  }
  return { aditivos, ignoradas };
}

const SIM = /^(sim|s|assinado|assinada|ok|true|1|x|✓)$/;

export type LeituraAssinaturas = {
  /** IDs de aditivo com as duas assinaturas (quando a planilha traz o ID) */
  ids: Set<string>;
  /** contratos com aditivo de fidelidade assinado pelos dois, por data */
  contratos: Map<string, Set<string>>;
  linhas: number;
  erro?: string;
};

/**
 * Relatório de Assinatura Eletrônica (SGPsign). Vale quem tem as duas
 * assinaturas: se a planilha tiver colunas de assinatura, conferimos; se não
 * tiver, entendemos que veio filtrada (cliente = Sim e provedor = Sim).
 */
export function lerAssinaturas(t: Tabela): LeituraAssinaturas {
  const vazio = { ids: new Set<string>(), contratos: new Map<string, Set<string>>(), linhas: 0 };
  // "Contrato", "Cliente Contrato" (SGPsign: "581 - NOME"), "Nº Contrato"…
  // — célula curta, para não confundir com o título "Relatório de Contrato…"
  const COL_CONTRATO = /^(cliente[ /-]*)?(n.? ?)?contrato( ?[/-] ?cliente)?$/;
  const cab = cabecalho(t, [COL_CONTRATO]);
  if (!cab) {
    return { ...vazio, erro: "Não achei a coluna Contrato na planilha de assinaturas." };
  }
  const cab0 = t[cab.linha].map(norm);
  const cContrato = cab.col(COL_CONTRATO);
  const cStatus = cab.col(/^status/);
  const colsAss = cab0
    .map((h, i) => ({ h, i }))
    .filter(({ h }) => /assinatura|assinou|assinado/.test(h) && !/data|tipo|eletronica$/.test(h))
    .map(({ i }) => i);

  for (const l of t.slice(cab.linha + 1)) {
    const texto = l.join(" ");
    const contrato = (l[cContrato] ?? "").match(/\d+/)?.[0];
    if (!contrato) continue;
    // só aditivo: contrato inicial e outros documentos ficam de fora
    if (/contrato inicial|termo de adesao|distrato/i.test(norm(texto))) continue;
    if (/aditivo/i.test(texto) && /mudanca de plano|mudanca de endereco|cancelamento/i.test(norm(texto))) continue;
    // status do SGPsign: só "Finalizado" (cliente e provedor assinaram)
    if (cStatus >= 0 && !/finaliz|assinad|conclu/i.test(l[cStatus] ?? "")) continue;
    if (colsAss.length >= 2 && !colsAss.every((i) => SIM.test(norm(l[i] ?? "")) || !!dataHoraDe(l[i] ?? ""))) {
      continue;
    }
    vazio.linhas++;
    const id = texto.match(/Aditivo de Fidelidade ID:?\s*(\d+)/i)?.[1];
    if (id) vazio.ids.add(id);
    const datas = vazio.contratos.get(contrato) ?? new Set<string>();
    // data da assinatura: a primeira data que aparecer na linha
    const d = l.map((c) => dataHoraDe(c ?? "")?.data).find(Boolean);
    datas.add(d ?? "*");
    vazio.contratos.set(contrato, datas);
  }
  return vazio;
}

/**
 * O aditivo tem as duas assinaturas? Pelo ID quando existe; senão pelo
 * contrato — assinatura do mesmo contrato no dia do aditivo ou depois.
 */
export function assinado(a: AditivoPlanilha, ass: LeituraAssinaturas): boolean {
  if (a.idReal && ass.ids.size) return ass.ids.has(a.sgpAditivoId);
  const datas = ass.contratos.get(a.sgpContratoId);
  if (!datas) return false;
  return datas.has("*") || [...datas].some((d) => d >= a.dataAditivo);
}
