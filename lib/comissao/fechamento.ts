import type { SnapshotComissao } from "@/lib/comissao/snapshot";

/**
 * O fechamento grava UM demonstrativo por pessoa por mês (comissoes_fechadas,
 * chave vendedor + competência). Venda, refidelização, retenção e gerência
 * são apurados em separado e depois reunidos; se a mesma pessoa aparecer em
 * dois deles, o segundo apagaria o primeiro sem aviso.
 *
 * Isso passou a ser possível em 17/11/2026, quando uma agente da refidelização
 * começou a vender no comercial. Enquanto ela não tem meta de venda só existe
 * a comissão de refidelização; no mês em que tiver as duas, o fechamento para
 * aqui em vez de perder uma delas.
 */
export function pessoasEmMaisDeUmaApuracao(
  apuracoes: { tipo: string; ids: Iterable<string> }[]
): { id: string; tipos: string[] }[] {
  const tiposPor = new Map<string, string[]>();
  for (const a of apuracoes) {
    for (const id of new Set(a.ids)) {
      tiposPor.set(id, [...(tiposPor.get(id) ?? []), a.tipo]);
    }
  }
  return [...tiposPor.entries()].filter(([, tipos]) => tipos.length > 1).map(([id, tipos]) => ({ id, tipos }));
}

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * Junta a comissão de vendas ao demonstrativo da refidelização da mesma
 * pessoa (01/12/2026 — a Thalia vende e refideliza). O total soma as duas; a
 * de vendas aparece como uma linha própria e fica inteira em `adicional`.
 */
export function juntarVendaNaRefidelizacao(refid: SnapshotComissao, venda: SnapshotComissao): SnapshotComissao {
  const r = venda.resultado;
  const faixa = r.degrau ? `${r.degrau.valor}%` : "sem faixa";
  const linha = {
    descricao: `Comissão de vendas (comercial): ${r.vendasComissionaveis} venda(s) aprovada(s) · ${faixa}`,
    adicional: r.total,
  };
  return {
    ...refid,
    resultado: {
      ...refid.resultado,
      gatilhos: [...refid.resultado.gatilhos, linha],
      total: refid.resultado.total + r.total,
      totalSeLiberar: refid.resultado.totalSeLiberar + r.totalSeLiberar,
    },
    adicional: venda,
  };
}

/** venda + refidelização da mesma pessoa podem ir juntas; outras combinações não */
export function podeJuntar(tipos: string[]): boolean {
  return tipos.length === 2 && tipos.includes("venda") && tipos.includes("refidelização");
}
