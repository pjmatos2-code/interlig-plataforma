import "server-only";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { carregarDiasUteis } from "@/lib/relatorio-semanal/dias-uteis";
import { hojeIso, somarDias } from "@/lib/datas";
import { PRAZO_DESFECHO_VIGENCIA, pedeDesfecho, situacaoPrazo, type SituacaoPrazo } from "./prazo-desfecho";

export type TicketSemDesfecho = {
  id: string;
  cliente: string;
  criadoEm: string;
  situacao: SituacaoPrazo;
  /** ainda pode marcar "Em negociação" (uma vez só) */
  podeProrrogar: boolean;
};

/** calendário comercial dos últimos 60 dias até a semana que vem */
export async function diaUtilCrm() {
  const hoje = hojeIso();
  return carregarDiasUteis(somarDias(hoje, -60), somarDias(hoje, 30));
}

/**
 * Tickets abertos da vendedora com o prazo de desfecho vencido (aviso
 * obrigatório, 15/12/2026). Os mais antigos primeiro.
 */
export async function ticketsPedindoDesfecho(vendedorId: string | null): Promise<TicketSemDesfecho[]> {
  if (!vendedorId) return [];
  const { data, error } = await criarClienteAdmin()
    .from("tickets")
    .select("id, cliente_nome, criado_em, fechado_em, negociacao_ate, negociacao_em")
    .eq("vendedor_id", vendedorId)
    .is("fechado_em", null)
    .gte("criado_em", PRAZO_DESFECHO_VIGENCIA)
    .order("criado_em")
    .limit(200);
  if (error || !data?.length) return [];
  const diaUtil = await diaUtilCrm();
  const agora = Date.now();
  return data
    .map((t) => ({
      id: t.id as string,
      cliente: (t.cliente_nome as string) || "Cliente sem nome",
      criadoEm: t.criado_em as string,
      situacao: situacaoPrazo(t as never, agora, diaUtil),
      podeProrrogar: !t.negociacao_em,
    }))
    .filter((t) => pedeDesfecho(t.situacao));
}
