import "server-only";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { todas } from "@/lib/supabase/paginar";
import { hojeIso, primeiroDiaDoMes } from "@/lib/datas";
import { conversaoPorVendedora, type LinhaDia, type TicketDia } from "./conversao-dia";

export type ConversaoDoDia = {
  dia: string;
  linhas: (LinhaDia & { nome: string })[];
};

/**
 * Números do dia e do mês por vendedora (faixa "Meu dia" do CRM). Lê com a
 * chave de serviço porque o ranking compara colegas; para a agente a tela
 * mostra só os números dela e a posição.
 */
export async function conversaoDoDia(): Promise<ConversaoDoDia> {
  const dia = hojeIso();
  const mes = primeiroDiaDoMes(dia);
  const desde = `${mes}T03:00:00Z`; // 00:00 de Santarém
  const admin = criarClienteAdmin();
  const [tickets, { data: vendedores }] = await Promise.all([
    todas<{
      vendedor_id: string | null;
      origem_criacao: string;
      criado_em: string;
      primeira_tratativa_em: string | null;
      fechado_em: string | null;
      desfecho: TicketDia["desfecho"];
      motivos_nao_conversao: { nome: string } | null;
    }>((de, ate) =>
      admin
        .from("tickets")
        .select("id, vendedor_id, origem_criacao, criado_em, primeira_tratativa_em, fechado_em, desfecho, motivos_nao_conversao(nome)")
        .not("vendedor_id", "is", null)
        .or(`criado_em.gte.${desde},fechado_em.gte.${desde},primeira_tratativa_em.gte.${desde}`)
        .order("id")
        .range(de, ate)
    ),
    admin.from("vendedores").select("id, nome"),
  ]);
  const nomes = new Map((vendedores ?? []).map((v) => [v.id as string, v.nome as string]));
  const linhas = conversaoPorVendedora(
    tickets.map((t) => ({ ...t, motivo: t.motivos_nao_conversao?.nome ?? null })),
    dia,
    mes
  ).map((l) => ({ ...l, nome: nomes.get(l.vendedorId) ?? "—" }));
  return { dia, linhas };
}
