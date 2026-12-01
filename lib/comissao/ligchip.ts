/**
 * LIGCHIP na comissão do time comercial (decisão do Paulo, 01/12/2026):
 *
 * - valor FIXO por chip vendido, pela tabela abaixo; só esses quatro planos
 *   pagam (PJ 3GB, PJ 5GB e TIM 8GB não comissionam);
 * - paga a partir da venda — não espera ativação nem assinatura;
 * - não conta na quantidade de vendas (meta/faixa) de nenhum setor;
 * - entra só na comissão da agente que vendeu e na base da gerência
 *   (override); fica fora da coordenação (Marcelo) e das unidades (Aline,
 *   Railson).
 *
 * Vale desde novembro/2026 (retroativo, pedido do Paulo em 01/12/2026). Até
 * outubro o chip seguia como venda comum.
 */

export const INICIO_LIGCHIP_FIXO = "2026-11-01";

export const VALOR_LIGCHIP: Record<string, number> = { "10GB": 10, "20GB": 12, "35GB": 16, "60GB": 20 };

export function ehLigchip(plano: string | null | undefined): boolean {
  return /LIGCHIP/i.test(plano ?? "");
}

/** franquia do chip comissionável ("20GB") ou null se o plano não paga */
export function franquiaLigchip(plano: string | null | undefined): string | null {
  const m = /LIGCHIP\s+(\d+)\s*GB/i.exec(plano ?? "");
  const f = m ? `${m[1]}GB` : null;
  return f && f in VALOR_LIGCHIP ? f : null;
}

export function valorLigchip(plano: string | null | undefined): number {
  const f = franquiaLigchip(plano);
  return f ? VALOR_LIGCHIP[f] : 0;
}

/** linhas de adicional por franquia: "LIGCHIP 20GB · 2 × R$ 12,00" */
export function adicionaisLigchip(planos: (string | null)[]): { descricao: string; valor: number }[] {
  const porFranquia = new Map<string, number>();
  for (const p of planos) {
    const f = franquiaLigchip(p);
    if (f) porFranquia.set(f, (porFranquia.get(f) ?? 0) + 1);
  }
  return [...porFranquia.entries()]
    .sort((a, b) => VALOR_LIGCHIP[a[0]] - VALOR_LIGCHIP[b[0]])
    .map(([f, n]) => ({
      descricao: `LIGCHIP ${f} · ${n} × R$ ${VALOR_LIGCHIP[f].toFixed(2).replace(".", ",")}`,
      valor: n * VALOR_LIGCHIP[f],
    }));
}
