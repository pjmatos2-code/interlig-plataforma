import { describe, expect, it } from "vitest";
import { faixaRecolhimento, lerServicoPrestado, situacaoReativacao } from "./regras";

describe("recolhimento", () => {
  it("faixas 20/25/30/40% → R$ 3/5/7/10", () => {
    expect(faixaRecolhimento(19.9)).toBeNull();
    expect(faixaRecolhimento(20)?.valor).toBe(3);
    expect(faixaRecolhimento(24.99)?.valor).toBe(3);
    expect(faixaRecolhimento(25.1)?.valor).toBe(5);
    expect(faixaRecolhimento(30)?.valor).toBe(7);
    expect(faixaRecolhimento(40)?.valor).toBe(10);
  });
  it("lê o serviço prestado", () => {
    expect(lerServicoPrestado("TERMO DE DEVOLUÇÃO EQUIPAMENTOS. Vem, por meio deste")).toBe("termo");
    expect(lerServicoPrestado("titular não encontrada no endereço sem informações")).toBe("nao_encontrado");
    expect(lerServicoPrestado("titular nao encontrada")).toBe("nao_encontrado");
    expect(lerServicoPrestado("titular informou que irá efetuar pagamento até dia 10/11")).toBe("vai_pagar");
    expect(lerServicoPrestado("equipamento recolhido com o filho")).toBe("recolhido");
    expect(lerServicoPrestado("-")).toBeNull();
    expect(lerServicoPrestado("Titular reagendou recolhimento para 01/12")).toBeNull();
    expect(lerServicoPrestado("titular ficou de remarcar o recolhimento do aparelho")).toBeNull();
  });
  it("reativação paga no mês em que completa 30 dias ativo", () => {
    const base = { visita: "2026-12-05", contratoAtivo: true };
    expect(situacaoReativacao({ ...base, pagamento: "2026-12-10", hoje: "2027-01-08" })).toEqual({ paga: false, motivo: "completa 30 dias ativo em 09/01/2027" });
    expect(situacaoReativacao({ ...base, pagamento: "2026-12-10", hoje: "2027-01-09" })).toEqual({ paga: true, competencia: "2027-01-01" });
    expect(situacaoReativacao({ ...base, pagamento: "2027-01-10", hoje: "2027-03-01" })).toEqual({ paga: false, motivo: "pagou depois de 30 dias da visita" });
    expect(situacaoReativacao({ ...base, contratoAtivo: false, pagamento: "2026-12-10", hoje: "2027-02-01" })).toEqual({ paga: false, motivo: "contrato não está ativo" });
    expect(situacaoReativacao({ ...base, pagamento: null, hoje: "2027-02-01" })).toEqual({ paga: false, motivo: "sem fatura paga depois da visita" });
  });
});
