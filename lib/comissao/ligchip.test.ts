import { describe, expect, it } from "vitest";
import { adicionaisLigchip, valorLigchip } from "./ligchip";

describe("LIGCHIP", () => {
  it("paga só 10/20/35/60GB", () => {
    expect(valorLigchip("LIGCHIP 10GB | PÓS PAGO")).toBe(10);
    expect(valorLigchip("LIGCHIP 20GB | PÓS PAGO")).toBe(12);
    expect(valorLigchip("LIGCHIP 35GB | PÓS PAGO")).toBe(16);
    expect(valorLigchip("LIGCHIP 60GB | PÓS PAGO")).toBe(20);
    expect(valorLigchip("LIGCHIP PJ 3GB | PÓS PAGO")).toBe(0);
    expect(valorLigchip("LIGCHIP PJ 5GB | PÓS PAGO")).toBe(0);
    expect(valorLigchip("LIGCHIP TIM 8GB | PÓS PAGO")).toBe(0);
    expect(valorLigchip("PL-500MB FIBRA")).toBe(0);
  });
  it("agrupa por franquia", () => {
    expect(
      adicionaisLigchip(["LIGCHIP 20GB | PÓS PAGO", "LIGCHIP 10GB | PÓS PAGO", "LIGCHIP 20GB | PÓS PAGO", "LIGCHIP PJ 3GB | PÓS PAGO"])
    ).toEqual([
      { descricao: "LIGCHIP 10GB · 1 × R$ 10,00", valor: 10 },
      { descricao: "LIGCHIP 20GB · 2 × R$ 12,00", valor: 24 },
    ]);
  });
});
