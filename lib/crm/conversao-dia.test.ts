import { describe, expect, it } from "vitest";
import { conversaoPorVendedora, mensagemRanking, vendasParaPassar, type TicketDia } from "./conversao-dia";

const T = (v: string, extra: Partial<TicketDia>): TicketDia => ({
  vendedor_id: v,
  origem_criacao: "sz_auto",
  criado_em: "2026-12-15T13:00:00Z",
  primeira_tratativa_em: null,
  fechado_em: null,
  desfecho: null,
  motivo: null,
  ...extra,
});
const fecha = (v: string, desfecho: "convertido" | "nao_convertido", motivo: string | null = null) =>
  T(v, { fechado_em: "2026-12-15T18:00:00Z", desfecho, motivo, primeira_tratativa_em: "2026-12-15T14:00:00Z" });

describe("conversaoPorVendedora", () => {
  it("conta só leads de conversa e separa vendas sem lead", () => {
    const l = conversaoPorVendedora(
      [
        fecha("a", "convertido"),
        fecha("a", "nao_convertido"),
        fecha("a", "nao_convertido", "Transferido"),
        T("a", { origem_criacao: "sgp_auto", fechado_em: "2026-12-15T18:00:00Z", desfecho: "convertido" }),
        T("a", {}),
      ],
      "2026-12-15",
      "2026-12-01"
    );
    const a = l.find((x) => x.vendedorId === "a")!;
    expect(a.dia).toMatchObject({ recebidos: 4, atendidos: 3, convertidos: 1, perdidos: 1, taxa: 0.5 });
    expect(a.vendasSemLead).toBe(1);
    expect(a.posicao).toBeNull(); // só 2 desfechos
  });
  it("ranking com mínimo de 3 desfechos, desempate por vendas", () => {
    const tickets = [
      ...[1, 2].map(() => fecha("a", "convertido")), fecha("a", "nao_convertido"), // 2/3
      ...[1, 2, 3, 4].map(() => fecha("b", "convertido")), ...[1, 2].map(() => fecha("b", "nao_convertido")), // 4/6
      fecha("c", "convertido"), ...[1, 2, 3].map(() => fecha("c", "nao_convertido")), // 1/4
      fecha("d", "convertido"), // 1/1, fora
    ];
    const l = conversaoPorVendedora(tickets, "2026-12-15", "2026-12-01");
    const pos = Object.fromEntries(l.map((x) => [x.vendedorId, x.posicao]));
    expect(pos).toEqual({ b: 1, a: 2, c: 3, d: null });
    expect(mensagemRanking(l, "b").titulo).toBe("Você está em 1º lugar na conversão de hoje");
    expect(mensagemRanking(l, "c").detalhe).toBe("Faltam 5 vendas para passar o 2º lugar.");
    expect(mensagemRanking(l, "d").detalhe).toMatch(/Faltam 2 desfechos/);
  });
  it("vendasParaPassar", () => {
    expect(vendasParaPassar({ recebidos: 0, atendidos: 0, convertidos: 1, perdidos: 1, taxa: 0.5 }, { recebidos: 0, atendidos: 0, convertidos: 2, perdidos: 1, taxa: 2 / 3 })).toBe(2);
  });
});
