/**
 * Crescimento líquido no Dashboard (decisões do Paulo, 16/12/2026):
 * adição líquida, churn mensal e ITC, com as metas da ISP4.
 *
 * - adição líquida = ativos no fim do mês − ativos no fim do mês anterior;
 * - churn (perda líquida) = (novos − adição líquida) ÷ ativos do mês anterior.
 *   Mede quem deixou de estar ativo no mês (cancelado ou suspenso, menos os
 *   reativados). Não usa `cancelados_mes`: o SGP cancela em lote (out/2026:
 *   402 em Altamira) e o churn pelo cancelamento oscila sem sentido;
 * - ITC = novos ÷ ativos do mês anterior. Fecha a conta: ITC − churn = adição.
 *
 * Fonte: `crescimento_base` (relatório Crescimento do SGP, lido 1x/dia).
 * Comparações só com meses ENCERRADOS; o mês em andamento vai à parte.
 * Funções puras, testadas em crescimento-liquido.test.ts.
 */

/** metas da mentoria ISP4 (frações ao mês) */
export const METAS_ISP4 = { itc: 0.03, churn: 0.018, adicao: 0.012 } as const;
/** referência de mercado ISP4 (dados até 09/2026) */
export const MEDIA_ISP4 = { itc: 0.0259, churn: 0.0169 } as const;

export type LinhaCrescimento = { mes: string; ativos: number; novos: number };

export type MesLiquido = {
  /** "aaaa-mm" */
  mes: string;
  ativosInicio: number;
  ativosFim: number;
  novos: number;
  adicao: number;
  /** clientes que saíram da base ativa no mês (novos − adição) */
  perda: number;
  /** frações; null sem base no início */
  adicaoPct: number | null;
  churn: number | null;
  itc: number | null;
};

export type Farol = "verde" | "amarelo" | "vermelho";

/** cor contra a meta da ISP4 */
export function farol(indicador: "itc" | "churn" | "adicao", valor: number | null): Farol | null {
  if (valor === null) return null;
  if (indicador === "churn") return valor <= METAS_ISP4.churn ? "verde" : valor <= METAS_ISP4.churn * 1.25 ? "amarelo" : "vermelho";
  if (indicador === "itc") return valor >= METAS_ISP4.itc ? "verde" : valor >= METAS_ISP4.itc * 0.75 ? "amarelo" : "vermelho";
  return valor >= METAS_ISP4.adicao ? "verde" : valor >= 0 ? "amarelo" : "vermelho";
}

const conta = (mes: string, inicio: number, fim: number, novos: number): MesLiquido => {
  const adicao = fim - inicio;
  const perda = novos - adicao;
  return {
    mes,
    ativosInicio: inicio,
    ativosFim: fim,
    novos,
    adicao,
    perda,
    adicaoPct: inicio > 0 ? adicao / inicio : null,
    churn: inicio > 0 ? perda / inicio : null,
    itc: inicio > 0 ? novos / inicio : null,
  };
};

export type SerieLiquida = {
  /** meses encerrados, do mais antigo ao mais recente */
  meses: MesLiquido[];
  /** mês em andamento (parcial), fora das comparações */
  parcial: MesLiquido | null;
};

/**
 * Série de uma unidade OU do total: some as linhas das unidades antes
 * (somarUnidades) para o total.
 * @param mesAtual "aaaa-mm" (Santarém)
 */
export function serieLiquida(linhas: LinhaCrescimento[], mesAtual: string, janela = 12): SerieLiquida {
  const ord = [...linhas].sort((a, b) => a.mes.localeCompare(b.mes));
  const meses: MesLiquido[] = [];
  let parcial: MesLiquido | null = null;
  for (let i = 1; i < ord.length; i++) {
    const m = ord[i].mes.slice(0, 7);
    const r = conta(m, ord[i - 1].ativos, ord[i].ativos, ord[i].novos);
    if (m === mesAtual) parcial = r;
    else if (m < mesAtual) meses.push(r);
  }
  return { meses: meses.slice(-janela), parcial };
}

/** soma as unidades mês a mês (só meses presentes em todas) */
export function somarUnidades(porUnidade: LinhaCrescimento[][]): LinhaCrescimento[] {
  if (porUnidade.length === 0) return [];
  const mapas = porUnidade.map((ls) => new Map(ls.map((l) => [l.mes.slice(0, 7), l])));
  const meses = [...mapas[0].keys()].filter((m) => mapas.every((mp) => mp.has(m))).sort();
  return meses.map((m) => ({
    mes: m,
    ativos: mapas.reduce((s, mp) => s + Number(mp.get(m)!.ativos), 0),
    novos: mapas.reduce((s, mp) => s + Number(mp.get(m)!.novos), 0),
  }));
}
