import { describe, expect, it } from "vitest";
import { pedeDesfecho, situacaoPrazo, vencimentoDesfecho } from "./prazo-desfecho";

// seg–sáb úteis; domingo e 25/12 não
const diaUtil = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay() !== 0 && d !== "2026-12-25";

describe("vencimentoDesfecho", () => {
  it("48h corridas em dias úteis", () => {
    // seg 14/12 10:00 de Santarém → qua 16/12 10:00
    expect(vencimentoDesfecho("2026-12-14T13:00:00Z", diaUtil)).toBe("2026-12-16T13:00:00.000Z");
  });
  it("pula o domingo", () => {
    // sex 18/12 15:00 → sáb inteiro conta, domingo não → seg 21/12 tem 15h restantes? 9h(sex)+24(sáb)=33 → seg 15:00
    expect(vencimentoDesfecho("2026-12-18T18:00:00Z", diaUtil)).toBe("2026-12-21T18:00:00.000Z");
  });
  it("criado no domingo começa a contar na segunda", () => {
    expect(vencimentoDesfecho("2026-12-20T15:00:00Z", diaUtil)).toBe("2026-12-23T03:00:00.000Z");
  });
  it("pula feriado", () => {
    // qui 24/12 12:00 → 12h na quinta, 25 feriado, 24h no sábado 26, 27 domingo, 12h na seg 28
    expect(vencimentoDesfecho("2026-12-24T15:00:00Z", diaUtil)).toBe("2026-12-28T15:00:00.000Z");
  });
});

describe("situacaoPrazo", () => {
  const vig = "2026-12-01T03:00:00Z";
  const base = { criado_em: "2026-12-14T13:00:00Z", fechado_em: null, negociacao_ate: null };
  it("no prazo, vencido e fora", () => {
    expect(situacaoPrazo(base, Date.parse("2026-12-15T13:00:00Z"), diaUtil, vig).tipo).toBe("no_prazo");
    const v = situacaoPrazo(base, Date.parse("2026-12-16T14:00:00Z"), diaUtil, vig);
    expect(v.tipo).toBe("vencido");
    expect(pedeDesfecho(v)).toBe(true);
    expect(situacaoPrazo({ ...base, fechado_em: "2026-12-15T00:00:00Z" }, Date.now(), diaUtil, vig).tipo).toBe("fora");
    expect(situacaoPrazo(base, Date.parse("2026-12-20T00:00:00Z"), diaUtil, "2026-12-15T00:00:00Z").tipo).toBe("fora");
  });
  it("em negociação até a data e depois só fechar", () => {
    const t = { ...base, negociacao_ate: "2026-12-19T02:59:59Z" };
    expect(situacaoPrazo(t, Date.parse("2026-12-18T12:00:00Z"), diaUtil, vig).tipo).toBe("negociacao");
    const s = situacaoPrazo(t, Date.parse("2026-12-19T12:00:00Z"), diaUtil, vig);
    expect(s.tipo).toBe("negociacao_vencida");
    expect(pedeDesfecho(s)).toBe(true);
  });
});
