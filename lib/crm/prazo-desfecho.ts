/**
 * Prazo de desfecho do ticket (pedido do Paulo, 15/12/2026): 48 horas úteis
 * depois de criado, o ticket precisa de desfecho (Vendido ou Não convertido).
 * Quem ainda está negociando pode marcar "Em negociação" UMA vez, com a data
 * do retorno escolhida pela agente; vencida essa data, só resta fechar.
 *
 * Horas úteis: o relógio para nos dias sem expediente (domingo e feriados do
 * calendário comercial). Dias contados no horário de Santarém (UTC−3).
 *
 * Funções puras, testadas em prazo-desfecho.test.ts.
 */

export const PRAZO_DESFECHO_HORAS = 48;

/**
 * O cronômetro vale para tickets criados a partir deste instante (decisão de
 * 15/12/2026: os abertos antes disso saem no mutirão, sem aviso).
 * Ajustar para o momento da publicação.
 */
export const PRAZO_DESFECHO_VIGENCIA = "2026-12-16T00:00:00-03:00";

const FUSO_MS = 3 * 3_600_000; // Santarém, sem horário de verão
const DIA_MS = 86_400_000;

/** dia civil de Santarém (AAAA-MM-DD) de um instante em ms */
const diaLocal = (ms: number) => new Date(ms - FUSO_MS).toISOString().slice(0, 10);
/** início (00:00 de Santarém) do dia seguinte, em ms UTC */
const inicioDoDiaSeguinte = (ms: number) => Date.parse(`${diaLocal(ms)}T00:00:00Z`) + FUSO_MS + DIA_MS;

/**
 * Instante (ISO UTC) em que vence o prazo de desfecho de um ticket criado em
 * `criadoEm`, contando só as horas dos dias úteis.
 */
export function vencimentoDesfecho(
  criadoEm: string,
  diaUtil: (dia: string) => boolean,
  horas = PRAZO_DESFECHO_HORAS
): string {
  let cursor = Date.parse(criadoEm);
  let resta = horas * 3_600_000;
  // limite de segurança: 60 dias de calendário
  for (let i = 0; i < 60 && resta > 0; i++) {
    const fimDoDia = inicioDoDiaSeguinte(cursor);
    if (diaUtil(diaLocal(cursor))) {
      const usa = Math.min(resta, fimDoDia - cursor);
      resta -= usa;
      cursor += usa;
      if (resta === 0) break;
    }
    cursor = fimDoDia;
  }
  return new Date(cursor).toISOString();
}

export type TicketPrazo = {
  criado_em: string;
  fechado_em: string | null;
  /** data do retorno marcada no "Em negociação" (única prorrogação) */
  negociacao_ate: string | null;
};

export type SituacaoPrazo =
  /** ainda dentro das 48 horas úteis */
  | { tipo: "no_prazo"; venceEm: string }
  /** passou das 48 horas: pede desfecho, pode marcar Em negociação */
  | { tipo: "vencido"; venceuEm: string }
  /** prorrogado: em negociação até a data marcada */
  | { tipo: "negociacao"; ate: string }
  /** a prorrogação venceu: só fechar */
  | { tipo: "negociacao_vencida"; ate: string }
  /** fechado ou criado antes da vigência: fora do cronômetro */
  | { tipo: "fora" };

export function situacaoPrazo(
  t: TicketPrazo,
  agora: number,
  diaUtil: (dia: string) => boolean,
  vigencia = PRAZO_DESFECHO_VIGENCIA
): SituacaoPrazo {
  if (t.fechado_em) return { tipo: "fora" };
  if (Date.parse(t.criado_em) < Date.parse(vigencia)) return { tipo: "fora" };
  if (t.negociacao_ate) {
    return Date.parse(t.negociacao_ate) > agora
      ? { tipo: "negociacao", ate: t.negociacao_ate }
      : { tipo: "negociacao_vencida", ate: t.negociacao_ate };
  }
  const vence = vencimentoDesfecho(t.criado_em, diaUtil);
  return Date.parse(vence) > agora ? { tipo: "no_prazo", venceEm: vence } : { tipo: "vencido", venceuEm: vence };
}

/** o aviso obrigatório abre para estes */
export const pedeDesfecho = (s: SituacaoPrazo) => s.tipo === "vencido" || s.tipo === "negociacao_vencida";

/**
 * Data do retorno do "Em negociação" (AAAA-MM-DD): fim desse dia em Santarém.
 * Precisa ser hoje ou depois.
 */
export function fimDoDiaLocal(dia: string): string {
  return new Date(Date.parse(`${dia}T23:59:59Z`) + FUSO_MS).toISOString();
}
