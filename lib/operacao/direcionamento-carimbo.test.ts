import { describe, expect, it } from "vitest";
import { carimboDirecionamento } from "./direcionamento";

const t = Date.parse("2026-12-04T15:00:00-03:00");
const min = 60_000;

describe("carimboDirecionamento", () => {
  it("nova já com gestor, vista logo: hora da criação", () =>
    expect(carimboDirecionamento(undefined, { responsavel: "jose.galdino", criada_em: new Date(t - 3 * min).toISOString() }, t)).toEqual({
      em: new Date(t - 3 * min).toISOString(), para: "jose.galdino", origem: "abertura",
    }));
  it("nova vista tarde: não carimba", () =>
    expect(carimboDirecionamento(undefined, { responsavel: "jose.galdino", criada_em: new Date(t - 90 * min).toISOString() }, t)).toBeNull());
  it("virou gestor entre leituras próximas: meio do intervalo", () =>
    expect(
      carimboDirecionamento({ responsavel: "talia.marques", lido_em: new Date(t - 6 * min).toISOString(), direcionada_em: null }, { responsavel: "Railson.Costa", criada_em: null }, t)
    ).toEqual({ em: new Date(t - 3 * min).toISOString(), para: "railson.costa", origem: "acompanhamento" }));
  it("leitura anterior antiga: não carimba", () =>
    expect(carimboDirecionamento({ responsavel: null, lido_em: new Date(t - 3 * 60 * min).toISOString(), direcionada_em: null }, { responsavel: "aline.moraes", criada_em: null }, t)).toBeNull());
  it("já era gestor: não carimba", () =>
    expect(carimboDirecionamento({ responsavel: "aline.moraes", lido_em: new Date(t - 5 * min).toISOString(), direcionada_em: null }, { responsavel: "aline.moraes", criada_em: null }, t)).toBeNull());
  it("já carimbada: mantém", () =>
    expect(carimboDirecionamento({ responsavel: null, lido_em: new Date(t - 5 * min).toISOString(), direcionada_em: "2026-12-04T10:00:00-03:00" }, { responsavel: "aline.moraes", criada_em: null }, t)).toBeNull());
  it("responsável que não é gestor: não carimba", () =>
    expect(carimboDirecionamento({ responsavel: null, lido_em: new Date(t - 5 * min).toISOString(), direcionada_em: null }, { responsavel: "talia.marques", criada_em: null }, t)).toBeNull());
});
