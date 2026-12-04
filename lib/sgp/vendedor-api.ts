import "server-only";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { casarVendedor, type VendedorPlataforma } from "@/lib/sgp/vendedor-nome";

/**
 * Vendedor de cada contrato pela API com token (04/12/2026).
 *
 * Até 04/12 o leitor abria a página do serviço no painel do SGP e lia o campo
 * vendedor (decisão A). O painel passou a exigir verificação anti-robô no
 * login; a lista de contratos da API (/api/ura/listacontrato/) traz o MESMO
 * campo — {id, nome} do vendedor do SGP. Conferido em 04/12 com novembro: dos
 * 296 contratos, 278 com o mesmo vendedor que o painel confirmou, 17 sem
 * vendedor no SGP, 1 com vendedor que não existe na plataforma, 0 diferentes.
 *
 * Mesma regra do leitor do painel: o SGP é a fonte da verdade (decisão de
 * 29/08/2026) — atribui e CORRIGE o que o CRM tiver atribuído, e marca o
 * contrato como verificado.
 */

export type ResultadoVendedorApi = {
  ok: boolean;
  verificados: number;
  atribuidos: number;
  corrigidos: number;
  semVendedorNoSgp: number;
  semMapeamento: string[];
  erro?: string;
};

/**
 * Lê os contratos cadastrados nos últimos `dias` (até 30: com mais a API recusa) numa chamada só e resolve os
 * pendentes que estão nela; os pendentes mais antigos vão um a um, até
 * `limiteAntigos` por rodada (cobre o histórico aos poucos).
 */
export async function identificarVendedoresApi(limiteAntigos = 15, dias = 30): Promise<ResultadoVendedorApi> {
  const admin = criarClienteAdmin();
  const vazio = { verificados: 0, atribuidos: 0, corrigidos: 0, semVendedorNoSgp: 0, semMapeamento: [] as string[] };
  try {
    const { conectarApiSgp, listarContratos, contratoPorId, diaSantarem } = await import("@/lib/sgp/api-leitura");
    const api = await conectarApiSgp();

    const { data: vends } = await admin.from("vendedores").select("id, nome, sgp_login").eq("ativo", true);
    const ativos = (vends ?? []) as VendedorPlataforma[];

    const recentes = await listarContratos(api, diaSantarem(-dias), diaSantarem(0));
    const doSgp = new Map(recentes.map((c) => [String(c.id_contrato), c.vendedor]));

    // pendentes da janela recente (todos) + os mais antigos (limitados)
    const idsRecentes = [...doSgp.keys()];
    const pendentes: { id: string; sgp_contrato_id: string; vendedor_id: string | null }[] = [];
    for (let i = 0; i < idsRecentes.length; i += 300) {
      const { data } = await admin
        .from("contratos")
        .select("id, sgp_contrato_id, vendedor_id")
        .is("vendedor_painel_verificado_em", null)
        .in("sgp_contrato_id", idsRecentes.slice(i, i + 300));
      pendentes.push(...((data ?? []) as typeof pendentes));
    }
    if (limiteAntigos > 0) {
      const { data: antigos } = await admin
        .from("contratos")
        .select("id, sgp_contrato_id, vendedor_id")
        .is("vendedor_painel_verificado_em", null)
        .not("sgp_contrato_id", "is", null)
        .order("data_venda", { ascending: false })
        .limit(limiteAntigos + pendentes.length);
      const ja = new Set(pendentes.map((p) => p.id));
      let n = 0;
      for (const c of (antigos ?? []) as typeof pendentes) {
        if (ja.has(c.id) || doSgp.has(String(c.sgp_contrato_id))) continue;
        if (n++ >= limiteAntigos) break;
        const lido = await contratoPorId(api, String(c.sgp_contrato_id)).catch(() => undefined);
        if (lido === undefined) continue; // falhou agora: tenta na próxima rodada
        // a API não achou o contrato: conta como sem vendedor (não trava a fila)
        doSgp.set(String(c.sgp_contrato_id), lido?.vendedor ?? null);
        pendentes.push(c);
      }
    }

    let { verificados, atribuidos, corrigidos, semVendedorNoSgp } = vazio;
    const semMapeamento = new Set<string>();
    const agora = new Date().toISOString();
    for (const c of pendentes) {
      const v = doSgp.get(String(c.sgp_contrato_id));
      verificados += 1;
      if (!v?.nome) {
        semVendedorNoSgp += 1;
      } else {
        const alvo = casarVendedor(v.nome, ativos);
        if (alvo) {
          if (alvo.id !== c.vendedor_id) {
            const { error } = await admin.from("contratos").update({ vendedor_id: alvo.id }).eq("id", c.id);
            if (error) throw new Error(error.message);
            if (c.vendedor_id) corrigidos += 1;
            else atribuidos += 1;
          }
        } else {
          semMapeamento.add(v.nome);
        }
      }
      await admin.from("contratos").update({ vendedor_painel_verificado_em: agora }).eq("id", c.id);
    }
    return { ok: true, verificados, atribuidos, corrigidos, semVendedorNoSgp, semMapeamento: [...semMapeamento] };
  } catch (e) {
    return { ok: false, ...vazio, erro: e instanceof Error ? e.message : String(e) };
  }
}
