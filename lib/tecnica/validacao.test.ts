import { describe, expect, it } from "vitest";
import { encerradaPorTecnico, pendenciaValidacao } from "./validacao";

const dez = "2026-12-01";
const osTec = { finalizadoPor: "tecnico.cleyson", checkin: "2026-12-02T10:00:00-03:00" };

describe("validação da OS para a comissão técnica", () => {
  it("login de técnico", () => {
    expect(encerradaPorTecnico("tecnico.rafaeloliveira")).toBe(true);
    expect(encerradaPorTecnico("rayssa.nascimento")).toBe(false);
    expect(encerradaPorTecnico(null)).toBe(false);
  });
  it("novembro não muda", () =>
    expect(pendenciaValidacao("2026-11-01", { finalizadoPor: "rayssa.nascimento", checkin: null }, undefined)).toBeNull());
  it("OS do técnico + ocorrência encerrada vale", () => expect(pendenciaValidacao(dez, osTec, "Encerrada")).toBeNull());
  it("ocorrência ainda em execução", () =>
    expect(pendenciaValidacao(dez, osTec, "Em execução Online")).toBe("ocorrencia_aberta"));
  it("sem ocorrência ligada", () => expect(pendenciaValidacao(dez, osTec, undefined)).toBe("sem_ocorrencia"));
  it("baixa dada pela Qualidade", () =>
    expect(pendenciaValidacao(dez, { ...osTec, finalizadoPor: "rayssa.nascimento" }, "Encerrada")).toBe(
      "nao_encerrada_pelo_tecnico"
    ));
  it("check-in em novembro segue a regra antiga", () =>
    expect(
      pendenciaValidacao(dez, { finalizadoPor: "rayssa.nascimento", checkin: "2026-11-30T19:22:00-03:00" }, "Em execução")
    ).toBeNull());
  it("check-in na virada (01/12 00:10) já é regra nova", () =>
    expect(
      pendenciaValidacao(dez, { finalizadoPor: "rayssa.nascimento", checkin: "2026-12-01T00:10:00-03:00" }, "Encerrada")
    ).toBe("nao_encerrada_pelo_tecnico"));
  it("sem check-in e baixa de outro login não vale", () =>
    expect(pendenciaValidacao(dez, { finalizadoPor: "jose.galdino", checkin: null }, "Encerrada")).toBe(
      "nao_encerrada_pelo_tecnico"
    ));
});
