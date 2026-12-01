import { describe, expect, it } from "vitest";
import { juntarVendaNaRefidelizacao, pessoasEmMaisDeUmaApuracao, podeJuntar } from "./fechamento";

describe("um demonstrativo por pessoa por mês (17/11/2026)", () => {
  it("cada pessoa numa apuração só: nada a apontar", () => {
    expect(
      pessoasEmMaisDeUmaApuracao([
        { tipo: "venda", ids: ["karoline", "damely"] },
        { tipo: "refidelização", ids: ["talia", "myllena"] },
        { tipo: "retenção", ids: ["sandryne"] },
        { tipo: "gerência", ids: ["gestao"] },
      ])
    ).toEqual([]);
  });

  it("quem vende e refideliza no mesmo mês é apontada, com as duas comissões", () => {
    expect(
      pessoasEmMaisDeUmaApuracao([
        { tipo: "venda", ids: ["karoline", "talia"] },
        { tipo: "refidelização", ids: ["talia", "myllena"] },
      ])
    ).toEqual([{ id: "talia", tipos: ["venda", "refidelização"] }]);
  });

  it("aceita as chaves de um Map e não conta repetição dentro da mesma apuração", () => {
    const vendas = new Map([["talia", 1]]);
    expect(pessoasEmMaisDeUmaApuracao([{ tipo: "venda", ids: vendas.keys() }, { tipo: "venda2", ids: [] }])).toEqual([]);
    expect(pessoasEmMaisDeUmaApuracao([{ tipo: "venda", ids: ["talia", "talia"] }])).toEqual([]);
  });
});

describe("venda junto da refidelização", () => {
  const res = (total: number, n: number, pct: number) => ({
    atingimentoPct: 0, degrau: { atingimento_min: 0, atingimento_max: null, tipo: "percentual_receita" as const, valor: pct },
    vendasComissionaveis: n, vendasPendentes: 0, estornos: 0, valorBase: total, bonusFixo: 0, gatilhos: [],
    total, totalSeLiberar: total, debitoMeta: 0, metaEfetiva: 0,
  });
  const snap = (tipo: "venda" | "refidelizacao", total: number, n: number, pct: number) => ({
    competencia: "2026-11-01", tipo, vendedora: "Agente", pop: null,
    regra: { degraus: [], gatilhos: [], estornoDias: 0 }, meta: 0, resultado: res(total, n, pct),
    debito: { aplicado: false, quantidade: 0, coorte: "2026-11-01", observacao: null },
    contratos: [], assinaturasDispensadas: [], fechadoEm: "", fechadoPor: null,
  });
  it("soma as duas e guarda a de vendas", () => {
    const j = juntarVendaNaRefidelizacao(snap("refidelizacao", 1131.83, 191, 5), snap("venda", 278.79, 21, 10));
    expect(j.tipo).toBe("refidelizacao");
    expect(j.resultado.total).toBeCloseTo(1410.62, 2);
    expect(j.resultado.gatilhos).toEqual([{ descricao: "Comissão de vendas (comercial): 21 venda(s) aprovada(s) · 10%", adicional: 278.79 }]);
    expect(j.adicional?.resultado.total).toBe(278.79);
  });
  it("só junta venda com refidelização", () => {
    expect(podeJuntar(["venda", "refidelização"])).toBe(true);
    expect(podeJuntar(["venda", "gerência"])).toBe(false);
    expect(podeJuntar(["venda", "refidelização", "retenção"])).toBe(false);
  });
});
