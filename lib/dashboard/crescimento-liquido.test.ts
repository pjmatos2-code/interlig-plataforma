import { describe, expect, it } from "vitest";
import { farol, serieLiquida, somarUnidades } from "./crescimento-liquido";

const alt = [
  { mes: "2026-09-01", ativos: 7419, novos: 213 },
  { mes: "2026-10-01", ativos: 7476, novos: 205 },
  { mes: "2026-11-01", ativos: 7455, novos: 214 },
  { mes: "2026-12-01", ativos: 7490, novos: 106 },
];

describe("serieLiquida", () => {
  it("adição, perda, churn e ITC; dezembro à parte", () => {
    const s = serieLiquida(alt, "2026-12");
    expect(s.meses.map((m) => m.mes)).toEqual(["2026-10", "2026-11"]);
    const nov = s.meses[1];
    expect(nov).toMatchObject({ adicao: -21, perda: 235, ativosInicio: 7476 });
    expect(nov.churn).toBeCloseTo(235 / 7476);
    expect(nov.itc! - nov.churn!).toBeCloseTo(nov.adicaoPct!);
    expect(s.parcial).toMatchObject({ mes: "2026-12", adicao: 35, perda: 71 });
  });
  it("base zero não divide", () => {
    const s = serieLiquida([{ mes: "2024-01-01", ativos: 0, novos: 0 }, { mes: "2024-02-01", ativos: 2, novos: 2 }], "2026-12");
    expect(s.meses[0]).toMatchObject({ adicao: 2, churn: null, itc: null });
  });
});

describe("somarUnidades e farol", () => {
  it("soma só meses comuns", () => {
    const t = somarUnidades([alt, [{ mes: "2026-11-01", ativos: 425, novos: 24 }, { mes: "2026-12-01", ativos: 430, novos: 14 }]]);
    expect(t).toEqual([
      { mes: "2026-11", ativos: 7880, novos: 238 },
      { mes: "2026-12", ativos: 7920, novos: 120 },
    ]);
  });
  it("faixas das metas ISP4", () => {
    expect(farol("churn", 0.017)).toBe("verde");
    expect(farol("churn", 0.021)).toBe("amarelo");
    expect(farol("churn", 0.034)).toBe("vermelho");
    expect(farol("itc", 0.031)).toBe("verde");
    expect(farol("itc", 0.025)).toBe("amarelo");
    expect(farol("adicao", 0.005)).toBe("amarelo");
    expect(farol("adicao", -0.005)).toBe("vermelho");
  });
});
