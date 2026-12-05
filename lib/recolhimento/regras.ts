/**
 * Comissão do agente de recolhimento — modelo de 30/11/2026 (opção B),
 * vigência dezembro/2026. Funções puras (servidor e tela).
 *
 * 1. Recolhimento escalonado: taxa = aparelhos recolhidos ÷ OS direcionadas ao
 *    agente no mês. O valor da faixa vale para TODOS os recolhidos do mês.
 * 2. Reativação: cliente em recolhimento que paga até 30 dias depois da visita
 *    e fica 30 dias ativo — R$ 10, pago no mês em que completa os 30 dias.
 *
 * Recolhido conta pela OS encerrada com termo de devolução no SGP (05/12/2026,
 * sem exigir check-in) ou pela confirmação da retenção no quadro; as demais
 * sugestões vindas do SGP são ajuda, não pagamento.
 */

export const INICIO_RECOLHIMENTO = "2026-12-01";

/** agente de recolhimento: responsável da OS no SGP (técnico 83) */
export const AGENTE_RECOLHIMENTO = "Rafael Oliveira Fernandes";

export const FAIXAS_RECOLHIMENTO = [
  { nome: "Faixa 1", min: 20, valor: 3 },
  { nome: "Faixa 2", min: 25, valor: 5 },
  { nome: "Faixa 3", min: 30, valor: 7 },
  { nome: "Faixa 4", min: 40, valor: 10 },
] as const;

export const VALOR_REATIVACAO = 10;
/** prazo para pagar depois da visita e dias ativo depois do pagamento */
export const DIAS_REATIVACAO = 30;

export type Coluna = "direcionada" | "recolhido" | "reativado" | "nao_recolhido";

export const COLUNAS: { chave: Coluna; rotulo: string }[] = [
  { chave: "direcionada", rotulo: "Direcionadas ao agente" },
  { chave: "recolhido", rotulo: "Equipamento recolhido" },
  { chave: "reativado", rotulo: "Serviço reativado" },
  { chave: "nao_recolhido", rotulo: "Não recolhido" },
];

/** faixa pela taxa em % (sem arredondar para cima: 24,9% é faixa 1) */
export function faixaRecolhimento(taxaPct: number) {
  const p = Math.floor(taxaPct * 10) / 10;
  return [...FAIXAS_RECOLHIMENTO].reverse().find((f) => p >= f.min) ?? null;
}

export type Leitura = "termo" | "recolhido" | "nao_encontrado" | "vai_pagar" | null;

/** o que o texto de encerramento da OS diz (serviço prestado no SGP) */
export function lerServicoPrestado(texto: string | null | undefined): Leitura {
  const t = (texto ?? "").toLowerCase();
  if (!t.trim() || t.trim() === "-") return null;
  if (/termo de devolu/.test(t)) return "termo";
  if (/n[aã]o\s+(foi\s+)?(encontr|localiz|recolh|estava)|ausente|mudou/.test(t)) return "nao_encontrado";
  if (/pagamento|pagar|pagou|quitou|negoci/.test(t)) return "vai_pagar";
  // "reagendou o recolhimento", "ficou de remarcar": ainda não aconteceu
  if (/reagend|remarc|ficou de|vai entregar|entregar[áa]/.test(t)) return null;
  if (/recolh|retirad|devolv/.test(t)) return "recolhido";
  return null;
}

/** soma de dias numa data aaaa-mm-dd */
export function somarDiasIso(iso: string, dias: number): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/**
 * Reativação: o pagamento depois da visita, até 30 dias, e o contrato ativo
 * 30 dias depois do pagamento. Devolve o mês em que paga (aaaa-mm-01) ou o
 * motivo de ainda não pagar.
 */
export function situacaoReativacao(p: {
  visita: string | null; // check-in ou encerramento (aaaa-mm-dd)
  pagamento: string | null; // 1º título pago depois da visita
  contratoAtivo: boolean;
  hoje: string;
}): { paga: true; competencia: string } | { paga: false; motivo: string } {
  if (!p.visita) return { paga: false, motivo: "OS sem visita registrada" };
  if (!p.pagamento) return { paga: false, motivo: "sem fatura paga depois da visita" };
  if (p.pagamento > somarDiasIso(p.visita, DIAS_REATIVACAO))
    return { paga: false, motivo: "pagou depois de 30 dias da visita" };
  const completa = somarDiasIso(p.pagamento, DIAS_REATIVACAO);
  if (completa > p.hoje) return { paga: false, motivo: `completa 30 dias ativo em ${completa.split("-").reverse().join("/")}` };
  if (!p.contratoAtivo) return { paga: false, motivo: "contrato não está ativo" };
  return { paga: true, competencia: `${completa.slice(0, 7)}-01` };
}
