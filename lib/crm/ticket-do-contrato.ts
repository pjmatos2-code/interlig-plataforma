import "server-only";
import { criarClienteAdmin } from "@/lib/supabase/admin";

/**
 * Ticket onde a consulta de crédito de uma VENDA fica guardada (29/12/2026).
 *
 * A consulta (consultas_credito) sempre pertence a um ticket. Para lançar a
 * consulta direto da venda pendente na comissão, usa o ticket já ligado ao
 * contrato (o vendido primeiro). Venda sem ticket — lançada direto no SGP e
 * que a rotina automática pulou — ganha o ticket "sem lead" (sgp_auto) igual
 * ao que a rotina do CRM criaria, já ligado ao contrato. O índice único da
 * migração 0132 impede dois sgp_auto do mesmo contrato.
 */
export async function ticketDoContrato(contratoId: string): Promise<{ ticketId: string } | { erro: string }> {
  const admin = criarClienteAdmin();
  const { data: ligados } = await admin
    .from("tickets")
    .select("id, desfecho, criado_em")
    .eq("contrato_id", contratoId)
    .order("criado_em", { ascending: true });
  const lista = ligados ?? [];
  const escolhido = lista.find((t) => t.desfecho === "convertido") ?? lista[0];
  if (escolhido) return { ticketId: escolhido.id as string };

  const { data: c } = await admin
    .from("contratos")
    .select("id, sgp_contrato_id, plano_id, pop_id, vendedor_id, valor_mensalidade, origem_cadastro, data_venda, clientes(nome, telefone, cpf)")
    .eq("id", contratoId)
    .maybeSingle();
  if (!c) return { erro: "Contrato não encontrado." };
  const cli = c.clientes as unknown as { nome: string | null; telefone: string | null; cpf: string | null } | null;
  const agora = new Date().toISOString();
  const base = {
    origem_criacao: "sgp_auto" as const,
    cliente_nome: cli?.nome ?? "Cliente do SGP",
    telefone: cli?.telefone ?? null,
    cpf: cli?.cpf ?? null,
    vendedor_id: c.vendedor_id,
    pop_id: c.pop_id,
    contrato_id: c.id,
    reconciliado_em: agora,
    valor_estimado: c.valor_mensalidade,
  };
  const { data: novo, error } = c.plano_id
    ? await admin
        .from("tickets")
        .insert({
          ...base,
          etapa: "fechado",
          etapa_encerramento: "novo",
          desfecho: "convertido",
          fechado_por: "vendedora",
          fechado_em: agora,
          plano_id: c.plano_id,
          origem_cadastro: c.origem_cadastro ?? "outro",
        })
        .select("id")
        .single()
    : await admin.from("tickets").insert({ ...base, etapa: "aguardando" }).select("id").single();
  if (error || !novo) {
    // outra execução gravou o sgp_auto primeiro: relê
    const { data: depois } = await admin.from("tickets").select("id").eq("contrato_id", contratoId).limit(1).maybeSingle();
    if (depois) return { ticketId: depois.id as string };
    return { erro: `Não consegui criar o ticket da venda: ${error?.message ?? "sem resposta"}` };
  }
  await admin.from("ticket_eventos").insert({
    ticket_id: novo.id,
    tipo: "nota",
    dados: {
      texto: `🤖 Ticket criado ao lançar a consulta de crédito pela venda (contrato #${c.sgp_contrato_id}, venda em ${c.data_venda}).`,
    },
  });
  return { ticketId: novo.id as string };
}
