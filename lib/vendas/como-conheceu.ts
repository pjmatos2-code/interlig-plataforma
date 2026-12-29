/**
 * "Como conheceu a Interlig" (29/12/2026): texto livre que a agente preenche
 * na venda. Não bloqueia venda, não gera pendência e não entra na comissão.
 *
 * Ajuste do Paulo no mesmo dia: o campo abre já nas vendas de 29/12/2026,
 * para a equipe treinar, e antes da assinatura (a pergunta pode ser feita no
 * atendimento). Os indicadores (Resultado e relatório da diretoria) contam a
 * partir de 01/01/2027, sobre as vendas assinadas.
 */
export const INICIO_COMO_CONHECEU = "2026-12-29";
/** início da contagem nos indicadores */
export const INICIO_INDICADOR_COMO_CONHECEU = "2027-01-01";

/** a venda já pode receber o campo? */
export function pedeComoConheceu(c: { data_venda: string }): boolean {
  return c.data_venda >= INICIO_COMO_CONHECEU;
}

export function normalizarComoConheceu(texto: string): string | null {
  const t = texto.replace(/\s+/g, " ").trim();
  if (t.length < 2 || t.length > 300) return null;
  return t;
}

export type LinhaPreenchimento = { chave: string; nome: string; assinadas: number; preenchidas: number };

/** % de vendas assinadas com "Como conheceu" preenchido, agrupado por chave. */
export function preenchimentoPor(
  vendas: { chave: string | null; nome: string | null; preenchido: boolean }[]
): LinhaPreenchimento[] {
  const m = new Map<string, LinhaPreenchimento>();
  for (const v of vendas) {
    const chave = v.chave ?? "sem";
    const l = m.get(chave) ?? { chave, nome: v.nome ?? "Não atribuído", assinadas: 0, preenchidas: 0 };
    l.assinadas += 1;
    if (v.preenchido) l.preenchidas += 1;
    m.set(chave, l);
  }
  return [...m.values()].sort((a, b) => a.preenchidas / a.assinadas - b.preenchidas / b.assinadas || b.assinadas - a.assinadas);
}
