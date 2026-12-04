/**
 * Conta da base das unidades a partir das listas da API do SGP (sem E/S).
 * Ver lib/sgp/base-unidades-api.ts.
 */

/** unidade = POP residencial + POP corporativo da mesma cidade (ids do SGP), como no relatório Crescimento */
export const UNIDADES_POPS: [string, number[]][] = [
  ["Altamira", [1, 16]],
  ["Vitória do Xingu", [2, 17]],
  ["Brasil Novo", [12, 18]],
];

export function unidadeDoPop(pop: number | string | null | undefined): string | null {
  const n = Number(pop);
  for (const [u, pops] of UNIDADES_POPS) if (pops.includes(n)) return u;
  return null;
}

export type ContratoBase = {
  id_contrato: number | string;
  pop_id?: number | null;
  status?: string | null;
  data_status?: string | null;
};

export type LinhaBase = {
  mes: string;
  unidade: string;
  ativos: number;
  suspensos: number;
  novos: number;
  cancelados_mes: number;
  cancelados_acum: number;
};

/** situações de antes do cancelamento que o relatório conta (nunca ativado não entra) */
const CONTA_NO_CANCELADO = new Set(["ativo", "suspenso"]);

export function montarBaseUnidades(e: {
  mes: string; // aaaa-mm-01
  ref: string; // último dia contado (aaaa-mm-dd)
  ativos: ContratoBase[];
  suspensos: ContratoBase[];
  alterados: ContratoBase[];
  /** contrato → situação antes de cancelar (null = não se sabe) */
  statusAnterior: Map<string, string | null>;
  /** contratos que a plataforma sabe que foram ativados (para situação anterior desconhecida) */
  ativadosNaPlataforma: Set<string>;
  novos: Record<string, number>;
  acumAnterior: Record<string, number>;
  acumAtual: Record<string, number>;
}): LinhaBase[] {
  const zero = () => Object.fromEntries(UNIDADES_POPS.map(([u]) => [u, 0])) as Record<string, number>;
  const ativos = zero();
  const suspensos = zero();
  const canceladosMes = zero();
  const canceladosTodos = zero();
  for (const c of e.ativos) {
    const u = unidadeDoPop(c.pop_id);
    if (u && c.status === "Ativo") ativos[u] += 1;
  }
  for (const c of e.suspensos) {
    const u = unidadeDoPop(c.pop_id);
    if (u && c.status === "Suspenso") suspensos[u] += 1;
  }
  const vistos = new Set<string>();
  for (const c of e.alterados) {
    const u = unidadeDoPop(c.pop_id);
    const dia = String(c.data_status ?? "").slice(0, 10);
    const id = String(c.id_contrato);
    if (!u || c.status !== "Cancelado" || dia < e.mes || dia > e.ref || vistos.has(id)) continue;
    vistos.add(id);
    canceladosTodos[u] += 1;
    const antes = e.statusAnterior.get(id);
    const conta = antes ? CONTA_NO_CANCELADO.has(antes.toLowerCase()) : e.ativadosNaPlataforma.has(id);
    if (conta) canceladosMes[u] += 1;
  }
  return UNIDADES_POPS.map(([u]) => ({
    mes: e.mes,
    unidade: u,
    ativos: ativos[u],
    suspensos: suspensos[u],
    novos: e.novos[u] ?? 0,
    cancelados_mes: canceladosMes[u],
    // total em status cancelado: o do mês anterior + os cancelados deste mês
    cancelados_acum: u in e.acumAnterior ? e.acumAnterior[u] + canceladosTodos[u] : e.acumAtual[u] ?? 0,
  }));
}
