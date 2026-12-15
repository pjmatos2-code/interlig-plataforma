import { criarClienteServidor } from "@/lib/supabase/server";
import { hojeIso, primeiroDiaDoMes } from "@/lib/datas";
import { vendasDoPeriodo, type ContratoIndicador } from "@/lib/indicadores/regras";
import type { Usuario } from "@/lib/tipos";

/**
 * Cartão "Minha meta do mês" do CRM (05/12/2026). Mesma conta da tela Minhas
 * vendas (lib/vendedoras/dados.ts): vendas contáveis com data de venda no mês
 * corrente até hoje ÷ meta da vendedora cadastrada em Metas. A RLS limita os
 * contratos ao escopo de quem consulta.
 *
 * - agente com vendedora vinculada: a própria meta;
 * - gestão com filtro de vendedora: a meta dela;
 * - gestão sem filtro: o time visível (soma das metas das vendedoras ativas).
 */
export type MetaMes = {
  escopo: "agente" | "vendedora" | "time";
  vendas: number;
  meta: number | null;
  /** primeiro dia do mês considerado */
  mes: string;
};

export async function metaDoMes(
  usuario: Usuario,
  filtro: { vendedorId?: string | null; popId?: string | null } = {}
): Promise<MetaMes> {
  const supabase = criarClienteServidor();
  const hoje = hojeIso();
  const mes = primeiroDiaDoMes(hoje);
  const alvo = usuario.vendedor_id ?? filtro.vendedorId ?? null;
  const escopo: MetaMes["escopo"] = usuario.vendedor_id ? "agente" : alvo ? "vendedora" : "time";

  let ids: string[] | null = alvo ? [alvo] : null;
  // meta do time = só as metas das agentes (15/12/2026): a meta da
  // coordenação (Marcelo, Aline, Railson) é cobrada sobre as vendas das
  // agentes e somada contaria a mesma venda duas vezes
  let idsMeta: string[] | null = ids;
  if (!ids) {
    let consulta = supabase.from("vendedores").select("id, eh_coordenador").eq("ativo", true);
    if (filtro.popId) consulta = consulta.eq("pop_id", filtro.popId);
    const { data } = await consulta;
    ids = (data ?? []).map((v) => v.id as string);
    idsMeta = (data ?? []).filter((v) => !v.eh_coordenador).map((v) => v.id as string);
  }
  if (ids.length === 0) return { escopo, vendas: 0, meta: null, mes };

  const [{ data: contratos }, { data: metas }] = await Promise.all([
    supabase
      .from("contratos")
      .select(
        "data_venda, data_assinatura, data_ativacao, data_cancelamento, motivo_cancelamento, status, desistencia_em, valor_mensalidade, assinatura_dispensada"
      )
      .in("vendedor_id", ids)
      .gte("data_venda", mes)
      .lte("data_venda", hoje)
      .limit(5000),
    supabase
      .from("metas")
      .select("quantidade_vendas")
      .eq("escopo", "vendedora")
      .eq("mes_ano", mes)
      .in("referencia_id", idsMeta ?? ids),
  ]);

  const vendas = vendasDoPeriodo((contratos ?? []) as unknown as ContratoIndicador[], mes, hoje).length;
  const soma = (metas ?? []).reduce((s, m) => s + Number(m.quantidade_vendas ?? 0), 0);
  return { escopo, vendas, meta: soma > 0 ? soma : null, mes };
}
