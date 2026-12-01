import { describe, expect, it } from "vitest";
import {
  calcularComissao,
  encontrarDegrau,
  simularMaisVendas,
  proximoDegrau,
  type DegrauComissao,
  type GatilhoComissao,
  type VendaComissao,
} from "./comissao";

// regra do seed: 3 degraus + 2 gatilhos (PRD seção 6)
const DEGRAUS: DegrauComissao[] = [
  { atingimento_min: 0, atingimento_max: 79, tipo: "valor_por_venda", valor: 25, bonus_fixo: 0 },
  { atingimento_min: 80, atingimento_max: 99, tipo: "valor_por_venda", valor: 40, bonus_fixo: 0 },
  { atingimento_min: 100, atingimento_max: null, tipo: "valor_por_venda", valor: 55, bonus_fixo: 300 },
];
const GATILHOS: GatilhoComissao[] = [
  { condicao: "ticket_medio_min", valor: 110, adicional: 150 },
  { condicao: "plano_premium", plano: "Fibra 1 Giga", adicional: 20 },
];

const venda = (valor: number, plano: string | null = null, estornada = false): VendaComissao => ({
  valor_mensalidade: valor,
  plano,
  estornada,
});
const pendente = (valor: number): VendaComissao => ({
  valor_mensalidade: valor,
  plano: null,
  estornada: false,
  liberada: false,
});

describe("degraus por atingimento", () => {
  it("seleciona pelo % da meta, com arredondamento (classificação por volume)", () => {
    expect(encontrarDegrau(DEGRAUS, 0)!.valor).toBe(25);
    expect(encontrarDegrau(DEGRAUS, 79)!.valor).toBe(25);
    expect(encontrarDegrau(DEGRAUS, 79.4)!.valor).toBe(25); // arredonda p/ 79
    expect(encontrarDegrau(DEGRAUS, 79.5)!.valor).toBe(40); // arredonda p/ 80
    expect(encontrarDegrau(DEGRAUS, 80)!.valor).toBe(40);
    expect(encontrarDegrau(DEGRAUS, 99.4)!.valor).toBe(40);
    // 99,5%+ ≈ meta batida — a Instrução classifica pelo volume (ex.: 100
    // vendas de 70 = 142,86% conta como Desafio ≥143%)
    expect(encontrarDegrau(DEGRAUS, 99.9)!.valor).toBe(55);
    expect(encontrarDegrau(DEGRAUS, 100)!.valor).toBe(55);
    expect(encontrarDegrau(DEGRAUS, 150)!.valor).toBe(55);
  });
});

describe("cálculo da comissão", () => {
  it("degrau baixo: valor por venda simples", () => {
    // meta 20, 10 vendas = 50% → R$ 25/venda
    const r = calcularComissao({
      vendas: Array.from({ length: 10 }, () => venda(90)),
      metaMensal: 20,
      degraus: DEGRAUS,
      gatilhos: GATILHOS,
    });
    expect(r.atingimentoPct).toBe(50);
    expect(r.valorBase).toBe(250);
    expect(r.total).toBe(250);
  });

  it("meta batida: degrau cheio + bônus fixo", () => {
    // meta 10, 10 vendas = 100% → 10×55 + 300
    const r = calcularComissao({
      vendas: Array.from({ length: 10 }, () => venda(90)),
      metaMensal: 10,
      degraus: DEGRAUS,
      gatilhos: GATILHOS,
    });
    expect(r.valorBase).toBe(550);
    expect(r.bonusFixo).toBe(300);
    expect(r.total).toBe(850);
  });

  it("gatilho de ticket médio soma uma vez; premium soma por venda", () => {
    // 5 vendas de 120 (ticket 120 ≥ 110 → +150) sendo 2 do 1 Giga (+20 cada)
    const vendas = [
      venda(120, "Fibra 1 Giga"),
      venda(120, "Fibra 1 Giga"),
      venda(120),
      venda(120),
      venda(120),
    ];
    const r = calcularComissao({ vendas, metaMensal: 10, degraus: DEGRAUS, gatilhos: GATILHOS });
    expect(r.gatilhos).toHaveLength(2);
    expect(r.gatilhos.reduce((s, g) => s + g.adicional, 0)).toBe(150 + 40);
    expect(r.total).toBe(5 * 25 + 190);
  });

  it("estorno: venda estornada sai da base, do atingimento e da receita", () => {
    // 10 vendas, 2 estornadas → 8 válidas; meta 10 → 80% → R$ 40/venda
    const vendas = [
      ...Array.from({ length: 8 }, () => venda(90)),
      venda(90, null, true),
      venda(90, null, true),
    ];
    const r = calcularComissao({ vendas, metaMensal: 10, degraus: DEGRAUS, gatilhos: GATILHOS });
    expect(r.estornos).toBe(2);
    expect(r.vendasComissionaveis).toBe(8);
    expect(r.atingimentoPct).toBe(80);
    expect(r.valorBase).toBe(8 * 40);
  });

  it("percentual da receita", () => {
    const r = calcularComissao({
      vendas: [venda(100), venda(200)],
      metaMensal: 10,
      degraus: [{ atingimento_min: 0, atingimento_max: null, tipo: "percentual_receita", valor: 10 }],
      gatilhos: [],
    });
    expect(r.valorBase).toBeCloseTo(30);
  });
});

describe("simulador (PRD 3.7)", () => {
  const base = {
    vendas: Array.from({ length: 7 }, () => venda(100)),
    metaMensal: 10,
    degraus: DEGRAUS,
    gatilhos: [] as GatilhoComissao[],
  };

  it("mais N vendas pode trocar de degrau e recalcular tudo", () => {
    // 7/10 = 70% (25/venda). +1 → 8/10 = 80% (40/venda): 8×40 = 320
    const r = simularMaisVendas(base, 1);
    expect(r.atual.total).toBe(175);
    expect(r.simulado.total).toBe(320);
    expect(r.delta).toBe(145);
  });

  it("próximo degrau: quantas faltam e quanto passa a valer", () => {
    const p = proximoDegrau(base)!;
    expect(p.faltamVendas).toBe(1); // 80% de 10 = 8 vendas
    expect(p.degrau.atingimento_min).toBe(80);
    expect(p.totalLa).toBe(320);
  });

  it("no último degrau não há próximo", () => {
    expect(
      proximoDegrau({ ...base, vendas: Array.from({ length: 12 }, () => venda(100)) })
    ).toBeNull();
  });
});

describe("comissão pendente (assinaturas/ativação)", () => {
  it("venda pendente PONTUA a meta mas não entra na comissão", () => {
    // meta 10: 8 liberadas + 2 pendentes → atingimento 100% (degrau 55 + bônus 300)
    // mas a base paga só considera as 8 liberadas
    const vendas = [
      ...Array.from({ length: 8 }, () => venda(100)),
      pendente(100),
      pendente(100),
    ];
    const r = calcularComissao({ vendas, metaMensal: 10, degraus: DEGRAUS, gatilhos: [] });
    expect(r.atingimentoPct).toBe(100);
    expect(r.vendasComissionaveis).toBe(8);
    expect(r.vendasPendentes).toBe(2);
    expect(r.valorBase).toBe(8 * 55);
    expect(r.total).toBe(8 * 55 + 300);
    expect(r.totalSeLiberar).toBe(10 * 55 + 300);
  });

  it("percentual da receita: receita pendente fica fora", () => {
    const vendas = [venda(100), pendente(200)];
    const r = calcularComissao({
      vendas,
      metaMensal: 2,
      degraus: [{ atingimento_min: 0, atingimento_max: null, tipo: "percentual_receita", valor: 10 }],
      gatilhos: [],
    });
    expect(r.valorBase).toBeCloseTo(10);
    expect(r.totalSeLiberar).toBeCloseTo(30);
  });

  it("estornada não pontua nem libera; pendente pontua", () => {
    const vendas = [venda(100), pendente(100), venda(100, null, true)];
    const r = calcularComissao({ vendas, metaMensal: 10, degraus: DEGRAUS, gatilhos: [] });
    expect(r.estornos).toBe(1);
    expect(r.vendasPendentes).toBe(1);
    expect(r.atingimentoPct).toBe(20); // 2 válidas de meta 10
  });
});

describe("estorno por quantidade (débito de meta)", () => {
  it("débito soma na meta: 10 suspensos → precisa vender 10 a mais", () => {
    // meta 70, débito 10 → meta efetiva 80. 64 vendas = 80% de 80 → degrau 7%
    const vendas = Array.from({ length: 64 }, () => venda(100));
    const r = calcularComissao({
      vendas,
      metaMensal: 70,
      degraus: [
        { atingimento_min: 80, atingimento_max: 100, tipo: "percentual_receita", valor: 7 },
        { atingimento_min: 101, atingimento_max: null, tipo: "percentual_receita", valor: 8 },
      ],
      gatilhos: [],
      debitoMeta: 10,
    });
    expect(r.metaEfetiva).toBe(80);
    expect(r.atingimentoPct).toBeCloseTo(80);
    expect(r.valorBase).toBeCloseTo(0.07 * 6400);
  });

  it("mesmas vendas SEM débito bateriam faixa maior — o débito nunca desconta valor, só exige volume", () => {
    const vendas = Array.from({ length: 64 }, () => venda(100));
    const sem = calcularComissao({
      vendas, metaMensal: 70,
      degraus: [{ atingimento_min: 80, atingimento_max: null, tipo: "percentual_receita", valor: 7 }],
      gatilhos: [],
    });
    const com = calcularComissao({
      vendas, metaMensal: 70,
      degraus: [{ atingimento_min: 80, atingimento_max: null, tipo: "percentual_receita", valor: 7 }],
      gatilhos: [], debitoMeta: 15,
    });
    expect(sem.atingimentoPct).toBeGreaterThan(com.atingimentoPct);
    // com débito 15 → meta efetiva 85 → 64/85 = 75% → abaixo do piso → zero
    expect(com.total).toBe(0);
    expect(sem.total).toBeGreaterThan(0);
  });

  it("próximo degrau considera a meta efetiva", () => {
    const p = proximoDegrau({
      vendas: Array.from({ length: 60 }, () => venda(100)),
      metaMensal: 70,
      degraus: [{ atingimento_min: 80, atingimento_max: null, tipo: "percentual_receita", valor: 7 }],
      gatilhos: [],
      debitoMeta: 10,
    })!;
    expect(p.faltamVendas).toBe(4); // 80% de 80 = 64
  });

  // ---- Instrução Geral AGO/2026: gatilho de ativação zera abaixo do piso ----
  const REGUA_INTERNA = [
    { atingimento_min: 80, atingimento_max: 100, tipo: "percentual_receita" as const, valor: 7 },
    { atingimento_min: 101, atingimento_max: 120, tipo: "percentual_receita" as const, valor: 8 },
    { atingimento_min: 121, atingimento_max: 142, tipo: "percentual_receita" as const, valor: 10 },
    { atingimento_min: 143, atingimento_max: null, tipo: "percentual_receita" as const, valor: 15 },
  ];
  const REGUA_EXTERNA = [
    { atingimento_min: 64, atingimento_max: 79, tipo: "percentual_receita" as const, valor: 10 },
    { atingimento_min: 80, atingimento_max: 95, tipo: "percentual_receita" as const, valor: 15 },
    { atingimento_min: 96, atingimento_max: 159, tipo: "percentual_receita" as const, valor: 20 },
    { atingimento_min: 160, atingimento_max: null, tipo: "percentual_receita" as const, valor: 30 },
  ];
  const vendasDe = (n: number) => Array.from({ length: n }, () => venda(100));

  it("interno: 55 vendas de 70 zera; 56 paga 7% (Instrução AGO/2026)", () => {
    const base = { metaMensal: 70, degraus: REGUA_INTERNA, gatilhos: [], debitoMeta: 0 };
    expect(calcularComissao({ ...base, vendas: vendasDe(55) }).total).toBe(0);
    const bronze = calcularComissao({ ...base, vendas: vendasDe(56) });
    expect(bronze.total).toBeCloseTo(0.07 * 56 * 100, 2);
  });

  it("externo: 15 vendas de 25 zera; 16 paga 10%", () => {
    const base = { metaMensal: 25, degraus: REGUA_EXTERNA, gatilhos: [], debitoMeta: 0 };
    expect(calcularComissao({ ...base, vendas: vendasDe(15) }).total).toBe(0);
    const inicial = calcularComissao({ ...base, vendas: vendasDe(16) });
    expect(inicial.total).toBeCloseTo(0.1 * 16 * 100, 2);
  });

  it("faixa Desafio é retroativa: um único percentual sobre TODA a base", () => {
    const interna = calcularComissao({
      metaMensal: 70, degraus: REGUA_INTERNA, gatilhos: [], debitoMeta: 0,
      vendas: vendasDe(100), // ≥143%
    });
    expect(interna.degrau?.valor).toBe(15);
    expect(interna.total).toBeCloseTo(0.15 * 100 * 100, 2); // 15% de tudo, sem faixas somadas
    const externa = calcularComissao({
      metaMensal: 25, degraus: REGUA_EXTERNA, gatilhos: [], debitoMeta: 0,
      vendas: vendasDe(40), // 160%
    });
    expect(externa.degrau?.valor).toBe(30);
    expect(externa.total).toBeCloseTo(0.3 * 40 * 100, 2);
  });
});

describe("coordenação: meta pelas vendas do time, valor pela receita ativada (dez/2026)", () => {
  const FAIXAS = [
    { atingimento_min: 80, atingimento_max: 99, tipo: "percentual_receita" as const, valor: 3 },
    { atingimento_min: 100, atingimento_max: 119, tipo: "percentual_receita" as const, valor: 4 },
    { atingimento_min: 120, atingimento_max: 142, tipo: "percentual_receita" as const, valor: 5 },
    { atingimento_min: 143, atingimento_max: null, tipo: "percentual_receita" as const, valor: 8 },
  ];
  it("atingimento vem de vendasParaMeta, não da quantidade de ativados", () => {
    // 200 ativados de R$ 100 = R$ 20.000; 257 vendas ÷ 260 = 98,8% → 99% → 3%
    const r = calcularComissao({ vendas: Array.from({ length: 200 }, () => venda(100)), metaMensal: 260, degraus: FAIXAS, gatilhos: [], vendasParaMeta: 257 });
    expect(Math.round(r.atingimentoPct)).toBe(99);
    expect(r.total).toBeCloseTo(600, 2);
  });
  it("abaixo do mínimo não paga, mesmo com receita ativada", () => {
    const r = calcularComissao({ vendas: Array.from({ length: 200 }, () => venda(100)), metaMensal: 260, degraus: FAIXAS, gatilhos: [], vendasParaMeta: 200 });
    expect(r.total).toBe(0);
  });
  it("próximo degrau conta pelas vendas do time", () => {
    const p = proximoDegrau({ vendas: Array.from({ length: 200 }, () => venda(100)), metaMensal: 260, degraus: FAIXAS, gatilhos: [], vendasParaMeta: 257 })!;
    expect(p.degrau.valor).toBe(4);
    expect(p.faltamVendas).toBe(3);
  });
});


describe("adicionais fixos (LIGCHIP)", () => {
  const degraus = [{ atingimento_min: 80, atingimento_max: null, tipo: "percentual_receita" as const, valor: 10 }];
  const venda = { valor_mensalidade: 100, plano: null, estornada: false };
  it("somam no total mesmo abaixo do piso e não contam na meta", () => {
    const r = calcularComissao({
      vendas: [venda],
      metaMensal: 10,
      degraus,
      gatilhos: [],
      adicionaisFixos: [{ descricao: "LIGCHIP 20GB · 2 × R$ 12,00", valor: 24 }],
    });
    expect(r.atingimentoPct).toBe(10);
    expect(r.degrau).toBeNull();
    expect(r.total).toBe(24);
    expect(r.totalSeLiberar).toBe(24);
    expect(r.gatilhos).toEqual([{ descricao: "LIGCHIP 20GB · 2 × R$ 12,00", adicional: 24 }]);
  });
  it("somam por cima da faixa", () => {
    const r = calcularComissao({
      vendas: Array.from({ length: 8 }, () => venda),
      metaMensal: 10,
      degraus,
      gatilhos: [],
      adicionaisFixos: [{ descricao: "LIGCHIP 10GB · 1 × R$ 10,00", valor: 10 }],
    });
    expect(r.total).toBe(80 + 10);
  });
});
