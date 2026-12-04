import { describe, expect, it } from "vitest";
import { montarBaseUnidades, unidadeDoPop } from "./base-unidades-conta";

const base = {
  mes: "2026-12-01",
  ref: "2026-12-04",
  statusAnterior: new Map<string, string | null>(),
  ativadosNaPlataforma: new Set<string>(),
  novos: { Altamira: 28 },
  acumAnterior: { Altamira: 6000, "Vitória do Xingu": 890 },
  acumAtual: { "Brasil Novo": 178 },
};

describe("unidadeDoPop", () => {
  it("junta POP residencial e corporativo", () => {
    expect(unidadeDoPop(1)).toBe("Altamira");
    expect(unidadeDoPop("16")).toBe("Altamira");
    expect(unidadeDoPop(17)).toBe("Vitória do Xingu");
    expect(unidadeDoPop(18)).toBe("Brasil Novo");
    expect(unidadeDoPop(99)).toBeNull();
  });
});

describe("montarBaseUnidades", () => {
  it("conta ativos e suspensos por unidade, ignorando POP de fora e status trocado", () => {
    const l = montarBaseUnidades({
      ...base,
      ativos: [
        { id_contrato: 1, pop_id: 1, status: "Ativo" },
        { id_contrato: 2, pop_id: 16, status: "Ativo" },
        { id_contrato: 3, pop_id: 99, status: "Ativo" },
        { id_contrato: 4, pop_id: 2, status: "Suspenso" },
      ],
      suspensos: [{ id_contrato: 5, pop_id: 12, status: "Suspenso" }],
      alterados: [],
    });
    const alt = l.find((x) => x.unidade === "Altamira")!;
    expect(alt.ativos).toBe(2);
    expect(alt.novos).toBe(28);
    expect(l.find((x) => x.unidade === "Vitória do Xingu")!.ativos).toBe(0);
    expect(l.find((x) => x.unidade === "Brasil Novo")!.suspensos).toBe(1);
  });

  it("cancelado no mês só conta se estava ativo ou suspenso; o acumulado conta todos", () => {
    const statusAnterior = new Map<string, string | null>([
      ["10", "Ativo"],
      ["11", "Suspenso"],
      ["12", "Inativo"],
      ["13", "Novo"],
      ["14", null],
      ["15", null],
    ]);
    const l = montarBaseUnidades({
      ...base,
      statusAnterior,
      ativadosNaPlataforma: new Set(["14"]),
      ativos: [],
      suspensos: [],
      alterados: [
        { id_contrato: 10, pop_id: 1, status: "Cancelado", data_status: "2026-12-02 10:00:00" },
        { id_contrato: 11, pop_id: 1, status: "Cancelado", data_status: "2026-12-03 10:00:00" },
        { id_contrato: 12, pop_id: 1, status: "Cancelado", data_status: "2026-12-03 10:00:00" },
        { id_contrato: 13, pop_id: 1, status: "Cancelado", data_status: "2026-12-03 10:00:00" },
        { id_contrato: 14, pop_id: 1, status: "Cancelado", data_status: "2026-12-04 10:00:00" },
        { id_contrato: 15, pop_id: 1, status: "Cancelado", data_status: "2026-12-04 10:00:00" },
        { id_contrato: 10, pop_id: 1, status: "Cancelado", data_status: "2026-12-02 10:00:00" }, // repetido
        { id_contrato: 16, pop_id: 1, status: "Cancelado", data_status: "2026-12-05 08:00:00" }, // depois do dia de referência
        { id_contrato: 17, pop_id: 1, status: "Cancelado", data_status: "2026-11-30 08:00:00" }, // mês anterior
        { id_contrato: 18, pop_id: 2, status: "Ativo", data_status: "2026-12-02 08:00:00" },
      ],
    });
    const alt = l.find((x) => x.unidade === "Altamira")!;
    expect(alt.cancelados_mes).toBe(3); // 10, 11 e 14 (ativado na plataforma)
    expect(alt.cancelados_acum).toBe(6006); // 6000 + 6 cancelados no mês
    expect(l.find((x) => x.unidade === "Vitória do Xingu")!.cancelados_acum).toBe(890);
    // sem mês anterior gravado: mantém o acumulado que já estava no mês
    expect(l.find((x) => x.unidade === "Brasil Novo")!.cancelados_acum).toBe(178);
  });
});
