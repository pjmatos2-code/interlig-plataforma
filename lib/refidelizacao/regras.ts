/**
 * Regras de comissão da refidelização — sem dependência de servidor, para o
 * painel (client) e a visão da agente usarem os mesmos números.
 *
 * A faixa é decidida pela QUANTIDADE de planos válidos no mês, sem acúmulo
 * entre faixas, e o percentual incide sobre o VTV de todos eles.
 *
 * - Até novembro/2026: faixas por % da meta de 150 (80/101/121/167%, com o %
 *   arredondado), que dá exatamente 120/151/181/250 planos.
 * - Desde dezembro/2026 (Instrução de Comissionamento dez/2026): só comissiona
 *   a partir de 150 planos — 150/170/200/250.
 */

export const META_REFIDELIZACAO = 150;

/** primeira competência das faixas 150/170/200/250 */
export const INICIO_FAIXAS_POR_PLANOS = "2026-12-01";

export type FaixaRefidelizacao = {
  nome: string;
  /** menor quantidade de planos válidos que alcança a faixa */
  planos: number;
  /** percentual sobre o VTV */
  pct: number;
};

const FAIXAS_ATE_NOV_2026: readonly FaixaRefidelizacao[] = [
  { nome: "MÍNIMA", planos: 120, pct: 3.5 },
  { nome: "SUPERAÇÃO", planos: 151, pct: 4.0 },
  { nome: "ALTA", planos: 181, pct: 5.0 },
  { nome: "DESAFIO", planos: 250, pct: 7.0 },
];

const FAIXAS_DESDE_DEZ_2026: readonly FaixaRefidelizacao[] = [
  { nome: "MÍNIMA", planos: 150, pct: 3.5 },
  { nome: "SUPERAÇÃO", planos: 170, pct: 4.0 },
  { nome: "ALTA", planos: 200, pct: 5.0 },
  { nome: "DESAFIO", planos: 250, pct: 7.0 },
];

/** faixas em vigor na competência (mesIso = qualquer dia do mês) */
export function faixasRefidelizacao(mesIso: string): readonly FaixaRefidelizacao[] {
  return mesIso.slice(0, 7) >= INICIO_FAIXAS_POR_PLANOS.slice(0, 7)
    ? FAIXAS_DESDE_DEZ_2026
    : FAIXAS_ATE_NOV_2026;
}

/** faixa alcançada com `planos` válidos na competência, ou null abaixo da mínima */
export function faixaDe(planos: number, mesIso: string): FaixaRefidelizacao | null {
  return [...faixasRefidelizacao(mesIso)].reverse().find((f) => planos >= f.planos) ?? null;
}

/** próxima faixa acima de `planos`, ou null se já está na última */
export function proximaFaixa(planos: number, mesIso: string): FaixaRefidelizacao | null {
  return faixasRefidelizacao(mesIso).find((f) => planos < f.planos) ?? null;
}
