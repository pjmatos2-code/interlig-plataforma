import { describe, expect, it } from "vitest";
import { faixaDe, proximaFaixa } from "./regras";

describe("faixas da refidelização", () => {
  it("até novembro/2026 equivale à régua antiga por % da meta (arredondado)", () => {
    const antigas = [
      { min: 80, pct: 3.5 },
      { min: 101, pct: 4 },
      { min: 121, pct: 5 },
      { min: 167, pct: 7 },
    ];
    for (let n = 0; n <= 400; n++) {
      const p = Math.round((n / 150) * 100);
      const esperado = [...antigas].reverse().find((f) => p >= f.min)?.pct ?? null;
      expect(faixaDe(n, "2026-11-01")?.pct ?? null).toBe(esperado);
    }
  });

  it("desde dezembro/2026 comissiona a partir de 150 planos: 150/170/200/250", () => {
    const m = "2026-12-01";
    expect(faixaDe(149, m)).toBeNull();
    expect(faixaDe(150, m)?.pct).toBe(3.5);
    expect(faixaDe(169, m)?.pct).toBe(3.5);
    expect(faixaDe(170, m)?.pct).toBe(4);
    expect(faixaDe(199, m)?.pct).toBe(4);
    expect(faixaDe(200, m)?.pct).toBe(5);
    expect(faixaDe(249, m)?.pct).toBe(5);
    expect(faixaDe(250, m)?.pct).toBe(7);
    expect(faixaDe(130, "2027-01-15")).toBeNull();
    expect(proximaFaixa(160, m)?.planos).toBe(170);
    expect(proximaFaixa(260, m)).toBeNull();
  });
});
