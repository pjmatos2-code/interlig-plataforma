import { describe, expect, it } from "vitest";
import { dataBrParaIso, faixaPorFim, planoInternet } from "@/lib/sgp/fidelidade-api-conta";

describe("faixaPorFim (Fidelidade pela API)", () => {
  const hoje = "2026-12-07";
  it("sem data de fim ou já vencida = sem fidelidade", () => {
    expect(faixaPorFim(null, hoje)).toEqual({ faixa: "sem", fim: null, dias: null });
    expect(faixaPorFim("", hoje)?.faixa).toBe("sem");
    expect(faixaPorFim("07/12/2026", hoje)?.faixa).toBe("sem"); // vence hoje: 0 dias restantes
    expect(faixaPorFim("01/09/2025", hoje)?.faixa).toBe("sem");
  });
  it("faixas de 1–30, 31–60 e 61–90 dias, sem sobreposição", () => {
    expect(faixaPorFim("08/12/2026", hoje)).toEqual({ faixa: "ate30", fim: "2026-12-08", dias: 1 });
    expect(faixaPorFim("06/01/2027", hoje)).toMatchObject({ faixa: "ate30", dias: 30 });
    expect(faixaPorFim("07/01/2027", hoje)).toMatchObject({ faixa: "ate60", dias: 31 });
    expect(faixaPorFim("05/02/2027", hoje)).toMatchObject({ faixa: "ate60", dias: 60 });
    expect(faixaPorFim("06/02/2027", hoje)).toMatchObject({ faixa: "ate90", dias: 61 });
    expect(faixaPorFim("07/03/2027", hoje)).toMatchObject({ faixa: "ate90", dias: 90 });
  });
  it("mais de 90 dias fica fora das faixas", () => {
    expect(faixaPorFim("08/03/2027", hoje)).toBeNull();
    expect(faixaPorFim("01/09/2027", hoje)).toBeNull();
  });
  it("converte a data do SGP", () => {
    expect(dataBrParaIso("01/09/2027")).toBe("2027-09-01");
    expect(dataBrParaIso("2027-09-01")).toBeNull();
  });
});

describe("planoInternet", () => {
  it("prefere o plano de internet ativo e ignora o SVA Interlig Play", () => {
    expect(
      planoInternet([
        { tipo: "internet", status: "Ativo", plano: { descricao: "INTERLIG PLAY ISENTO" } },
        { tipo: "internet", status: "Cancelado", plano: { descricao: "FIBRA 400MB | PÓS PAGO" } },
        { tipo: "internet", status: "Ativo", plano: { descricao: "1GB SPEEDMAX INDIVIDUAL | PÓS PAGO" } },
      ])
    ).toBe("1GB SPEEDMAX INDIVIDUAL | PÓS PAGO");
  });
  it("sem serviço de internet = sem plano", () => {
    expect(planoInternet([{ tipo: "telefonia", plano: { descricao: "FONE" } }])).toBeNull();
    expect(planoInternet([])).toBeNull();
  });
});
