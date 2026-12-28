import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { diasDaSemana, horaSantarem, mesDeReferencia, rotuloSemana, rotuloSemanaCurto, semanaDe, ultimaSemanaCompleta } from "./periodo";
import { contagemStatus, montarPlacar } from "./placar";
import { PARAMETROS_PADRAO, normalizarParametros } from "./parametros";
import { foraDasVendas } from "./dados";
import { lerDestinatarios, montarAvisoFalha, montarEmailRelatorio } from "./email";
import { VALIDADE_PDF_MS, assinarPdf, conferirAssinaturaPdf } from "./assinatura";
import type { DadosRelatorio, TextosRelatorio } from "./tipos";

describe("período do relatório", () => {
  it("hora de Santarém: o cron das 11h e das 12h UTC cai às 8h e às 9h", () => {
    expect(horaSantarem(new Date("2026-11-09T11:00:00Z"))).toBe(8);
    expect(horaSantarem(new Date("2026-11-09T12:05:00Z"))).toBe(9);
    expect(horaSantarem(new Date("2026-11-09T02:00:00Z"))).toBe(23);
  });
  it("a semana do relatório é a última completa, de segunda a domingo", () => {
    for (const hoje of ["2026-11-02", "2026-11-04", "2026-11-08"]) {
      expect(ultimaSemanaCompleta(hoje)).toEqual({ inicio: "2026-10-26", fim: "2026-11-01" });
    }
    expect(ultimaSemanaCompleta("2026-11-09")).toEqual({ inicio: "2026-11-02", fim: "2026-11-08" });
  });
  it("o mês de referência é o da segunda-feira (como no modelo da diretoria)", () => {
    expect(mesDeReferencia(semanaDe("2026-10-26"))).toMatchObject({ mes: "2026-10", nome: "outubro", fechado: true, ate: "2026-10-31" });
    expect(mesDeReferencia(semanaDe("2026-11-02"))).toMatchObject({ mes: "2026-11", fechado: false });
    expect(mesDeReferencia(semanaDe("2026-11-30"))).toMatchObject({ mes: "2026-11", fechado: true });
  });
  it("rótulos da semana e dos dias, com a virada do mês", () => {
    const s = semanaDe("2026-10-26");
    expect(rotuloSemana(s)).toBe("26/10 a 01/11/2026");
    expect(diasDaSemana(s).map((d) => d.rotulo)).toEqual(["Seg 26", "Ter 27", "Qua 28", "Qui 29", "Sex 30", "Sáb 31", "Dom 01/11"]);
  });
  it("semana só começa na segunda", () => {
    expect(() => semanaDe("2026-11-03")).toThrow();
  });
});

describe("Prefeitura e rede neutra ficam fora das vendas do comercial", () => {
  it("pelo nome do cliente e pelo plano", () => {
    expect(foraDasVendas("PREFEITURA MUNICIPAL DE ALTAMIRA", "FIBRA 400MB")).toBe("Prefeitura");
    expect(foraDasVendas("FUNDO MUNICIPAL DE SAUDE", null)).toBe("Prefeitura");
    expect(foraDasVendas("ESCOLA X", "PREF ATM 100MB")).toBe("Prefeitura");
    expect(foraDasVendas("CLIENTE", "REDE NEUTRA NETSKY 1GB")).toBe("rede neutra");
  });
  it("escolas, conselhos escolares e telecomunicações continuam", () => {
    expect(foraDasVendas("CONSELHO ESCOLAR DA ESCOLA MUNICIPAL Y", "FIBRA CORPORATE 200MB")).toBeNull();
    expect(foraDasVendas("ALTANET TELECOMUNICAÇÕES LTDA", "DEDICADO 500MB")).toBeNull();
  });
});

// a semana do modelo aprovado pela diretoria (26/10 a 01/11/2026)
function semanaDoModelo(): Omit<DadosRelatorio, "placar"> {
  const s = semanaDe("2026-10-26");
  const vendasDia = [32, 12, 10, 13, 16, 3, 0];
  return {
    versao: 1,
    leitura: { semana: s, mes: mesDeReferencia(s), mesAnterior: { mes: "2026-09", nome: "setembro" }, lidoEm: "2026-11-02T12:00:00Z" },
    vendas: {
      semana: 86,
      semanaAnterior: 58,
      porDia: diasDaSemana(s).map((d, i) => ({ data: d.data, rotulo: d.rotulo, vendas: vendasDia[i], expediente: i < 6 })),
      metaDiaria: 225 / 27,
      receitaSemana: 9402,
      ticketSemana: 110.61,
      ticketSemanaAnterior: 119.14,
      mes: 262,
      receitaMes: 31540,
      ticketMes: 120.38,
      metaMes: 225,
      diasExpedienteMes: 27,
      diasExpedienteDecorridos: 27,
      mesAntesDaSemana: 176,
      diasExpedienteDesdeASemana: 6,
      mesAnterior: 300,
      receitaMesAnterior: 36000,
      porVendedor: [
        { nome: "Karoline", praca: "Altamira", setor: "interno", vendasSemana: 34, ticketSemana: 113.39, semConsultaSemana: 9, vendasMes: 86, metaMes: 70 },
        { nome: "Damely", praca: "Altamira", setor: "interno", vendasSemana: 27, ticketSemana: 110.38, semConsultaSemana: 12, vendasMes: 88, metaMes: 70 },
        { nome: "Jessica Valentim", praca: "Altamira", setor: "externo", vendasSemana: 19, ticketSemana: 108.78, semConsultaSemana: 19, vendasMes: 51, metaMes: 25 },
        { nome: "Amanda Ribeiro", praca: "Brasil Novo", setor: "interno", vendasSemana: 4, ticketSemana: 99.9, semConsultaSemana: 1, vendasMes: 21, metaMes: 25 },
        { nome: "Aline Santos", praca: "Brasil Novo", setor: "interno", vendasSemana: 0, ticketSemana: null, semConsultaSemana: 0, vendasMes: 0, metaMes: 30 },
        { nome: "Marcelo Otávio", praca: "Altamira", setor: "externo", vendasSemana: 0, ticketSemana: null, semConsultaSemana: 0, vendasMes: 0, metaMes: 25 },
        { nome: "Railson", praca: "Vitória do Xingu", setor: "interno", vendasSemana: 0, ticketSemana: null, semConsultaSemana: 0, vendasMes: 0, metaMes: 30 },
      ],
      semVendedorSemana: 1,
      semVendedorMes: 3,
      semVendedorContratos: ["22990"],
      fora: { semana: [{ contrato: "22973", tipo: "Prefeitura", valor: 2305 }], mes: 2, receitaMes: 2400, mesPorTipo: { Prefeitura: 1, "rede neutra": 1 } },
      porPraca: [{ nome: "Altamira", semana: 69, mes: 214 }],
      mix: [{ nome: "400 MB", semana: 52, mes: 150 }],
      origem: [{ nome: "Outro", semana: 86, mes: 262 }],
    },
    consulta: { vendasSemana: 86, semConsultaSemana: 42, semConsultaMes: 120 },
    assinatura: {
      pendentesSemana: [3, 3, 4, 4, 5, 5, 7].map((idade, i) => ({ contrato: String(23000 + i), vendedor: "Damely", idadeDias: idade })),
      acima48hSemana: 7,
      antigasSemAssinar: 56,
      semana: { vendas: 86, noPrazo: 70, foraDoPrazo: 7, aguardando: 9 },
      mes: { vendas: 262, noPrazo: 233, foraDoPrazo: 20, aguardando: 9 },
    },
    esteira: {
      ativacoesSemana: 63,
      cancelamentosSemana: 20,
      diasVendaAtivacao: 0.2,
      aguardandoSemana: 18,
      paradasMais7Dias: 0,
      antigasAguardando: 574,
      medianaDias: 2,
      ate7Dias: 55,
      casosLongos: [{ contrato: "18000", dias: 946 }],
    },
    base: { ativos: 9214, suspensos: 650, porPraca: [{ nome: "Altamira", ativos: 7481, suspensos: 500 }], fechamento: null, meta: 10000, prazo: "2026-12-31", diasRestantes: 59, faltam: 786, ativosAnterior: null, porPracaAnterior: null },
    refidelizacao: [],
    conferir: [],
  };
}

describe("placar da semana", () => {
  it("sete indicadores (22/12/2026): sem receita e ticket, sem time e sem fila de débito", () => {
    const placar = montarPlacar(semanaDoModelo());
    const status = Object.fromEntries(placar.map((p) => [p.chave, p.status]));
    expect(status).toEqual({
      vendas_mes: "ok",
      vendas_semana: "ok",
      consulta: "critico", // 51% com consulta
      assinatura: "ok", // 70 de 77 = 91%
      origem: "implantacao",
      base: "atencao", // +43 contra ≈ 94 por semana
      esteira: "atencao", // 55 de 63 = 87%
    });
    expect(contagemStatus(placar)).toMatchObject({ critico: 1, implantacao: 1 });
  });
  it("mês aberto compara com o esperado até a data, pelos dias de expediente", () => {
    const d = semanaDoModelo();
    d.leitura.mes = { ...d.leitura.mes, fechado: false };
    d.vendas.diasExpedienteDecorridos = 13; // metade do mês
    d.vendas.mes = 100; // projeção 208 de 225: 92% → atenção
    const item = montarPlacar(d).find((p) => p.chave === "vendas_mes")!;
    expect(item.status).toBe("atencao");
    expect(item.metaDetalhe).toContain("o mês fecha em ≈ 208, 92% da meta");
    d.vendas.mes = 80; // projeção 160: 71% → crítico
    expect(montarPlacar(d).find((p) => p.chave === "vendas_mes")?.status).toBe("critico");
  });
  it("vendas da semana contra o que faltava para fechar o mês (semana de 14 a 20/12/2026)", () => {
    const d = semanaDoModelo();
    d.vendas.metaMes = 285;
    d.vendas.mesAntesDaSemana = 114; // faltavam 171 em 15 dias: 11,4 por dia, 68 em 6 dias
    d.vendas.diasExpedienteDesdeASemana = 15;
    d.vendas.semana = 66;
    d.vendas.semanaAnterior = 66;
    const item = montarPlacar(d).find((p) => p.chave === "vendas_semana")!;
    expect(item.meta).toBe("68 na semana");
    expect(item.status).toBe("atencao"); // 97%: era "ok" pela meta diária fixa
    expect(item.realizado).toBe("66 vendas (igual da semana anterior, 66)");
    d.vendas.mesAntesDaSemana = 290;
    expect(montarPlacar(d).find((p) => p.chave === "vendas_semana")?.status).toBe("ok");
  });
  it("assinatura em percentual, esteira pelos 7 dias e régua dos parâmetros", () => {
    const d = semanaDoModelo();
    d.assinatura.semana = { vendas: 66, noPrazo: 50, foraDoPrazo: 8, aguardando: 8 }; // 86% → atenção
    const s1 = Object.fromEntries(montarPlacar(d).map((p) => [p.chave, p.status]));
    expect(s1.assinatura).toBe("atencao");
    const rigido = { ...PARAMETROS_PADRAO, assinaturaOk: 0.95, assinaturaAtencao: 0.9, esteiraOk: 0.8, esteiraAtencao: 0.7 };
    const s2 = Object.fromEntries(montarPlacar(d, rigido).map((p) => [p.chave, p.status]));
    expect([s2.assinatura, s2.esteira]).toEqual(["critico", "ok"]);
  });
  it("crescimento líquido = ativações menos cancelamentos; meta vencida fica sem meta", () => {
    const d = semanaDoModelo();
    d.esteira.ativacoesSemana = 53;
    d.esteira.cancelamentosSemana = 42;
    const item = montarPlacar(d).find((p) => p.chave === "base")!;
    expect(item.realizado).toBe("+11 clientes na semana (53 ativações − 42 cancelamentos)");
    d.esteira.cancelamentosSemana = 60;
    expect(montarPlacar(d).find((p) => p.chave === "base")?.status).toBe("critico");
    d.base.diasRestantes = 0;
    expect(montarPlacar(d).find((p) => p.chave === "base")?.status).toBe("sem_meta");
  });
  it("sem meta cadastrada, vendas do mês e da semana ficam sem meta", () => {
    const d = semanaDoModelo();
    d.vendas.metaMes = null;
    d.vendas.metaDiaria = null;
    const s = Object.fromEntries(montarPlacar(d).map((p) => [p.chave, p.status]));
    expect([s.vendas_mes, s.vendas_semana]).toEqual(["sem_meta", "sem_meta"]);
  });
  it("os textos do placar não mostram NaN nem undefined", () => {
    for (const p of montarPlacar(semanaDoModelo())) {
      expect(JSON.stringify(p)).not.toMatch(/NaN|undefined|Infinity/);
    }
  });
});

describe("parâmetros do relatório", () => {
  it("o que vier errado fica no padrão; atenção nunca acima de ok", () => {
    expect(normalizarParametros(null)).toEqual(PARAMETROS_PADRAO);
    expect(normalizarParametros({ consultaOk: 2, assinaturaOk: "0.85", assinaturaAtencao: 0.95 })).toMatchObject({
      consultaOk: PARAMETROS_PADRAO.consultaOk,
      assinaturaOk: 0.85,
      assinaturaAtencao: 0.85,
    });
  });
});

describe("e-mail do relatório", () => {
  const dados = (): DadosRelatorio => {
    const d = semanaDoModelo();
    return { ...d, placar: montarPlacar(d) };
  };
  const textos = {
    email: {
      melhor: "Melhor indicador: vendas da semana, 86 (48% acima da anterior).",
      pior: "Pior indicador: fila de débito, 592 clientes e R$ 74,8 mil/mês em risco, sem nenhum contato.",
      base: "Base de ativos: 9.214 hoje, faltam 786 para 10.000.",
      criticos: "Um dos sete indicadores está crítico: consulta de crédito.",
      decidir: "Para decidir com o Paulo: quem contata a fila e quando.",
    },
  } as TextosRelatorio;
  const linkLista = "https://interlig-plataforma.vercel.app/relatorios";

  it("rótulo curto da semana, como no assunto do modelo", () => {
    expect(rotuloSemanaCurto(semanaDe("2026-10-19"))).toBe("19 a 25/10");
    expect(rotuloSemanaCurto(semanaDe("2026-10-26"))).toBe("26/10 a 01/11");
  });
  it("assunto, abertura com o nome, as cinco linhas e o fecho com o PDF", () => {
    const e = montarEmailRelatorio({ semana: semanaDe("2026-10-26"), dados: dados(), textos, saudacao: "Estevam" });
    expect(e.assunto).toBe("Relatório Comercial Semanal Interlig – semana de 26/10 a 01/11");
    const linhas = e.texto.split("\n");
    expect(linhas[0]).toBe("Estevam, o relatório da semana de 26/10 a 01/11 está pronto.");
    expect(linhas.slice(2, 7)).toEqual(Object.values(textos.email));
    expect(linhas.slice(7)).toEqual(["", "O relatório completo vai em PDF, em anexo.", "", "As perguntas para a reunião de segunda estão no fim do PDF."]);
    expect(e.arquivo).toBe("Relatório Comercial Semanal 26-10 a 01-11-2026.pdf");
  });
  it("sem link para a plataforma (o PDF basta, decisão de 04/11); sem nome, a abertura fica sem vocativo", () => {
    const e = montarEmailRelatorio({ semana: semanaDe("2026-10-26"), dados: dados(), textos, saudacao: "" });
    expect(e.texto.startsWith("O relatório da semana de 26/10 a 01/11 está pronto.")).toBe(true);
    expect(e.texto).not.toMatch(/https?:|plataforma|login/i);
    expect(e.html).not.toMatch(/<a |https?:/);
  });
  it("sem os textos do Claude, o resumo sai dos números", () => {
    const e = montarEmailRelatorio({ semana: semanaDe("2026-10-26"), dados: dados(), textos: null, saudacao: "Estevam" });
    expect(e.texto).toContain("Vendas: 86 vendas novas na semana e 262 no mês, 116% da meta de 225.");
    expect(e.texto).toContain("Um dos sete indicadores está crítico: Consulta de crédito feita.");
    expect(e.texto).not.toMatch(/Fila de débito/);
    expect(e.texto).not.toMatch(/NaN|undefined|null/);
  });
  it("o HTML escapa o que vem do texto", () => {
    const t = { email: { ...textos.email, melhor: "Melhor indicador: <b>vendas</b> & cia" } } as TextosRelatorio;
    const e = montarEmailRelatorio({ semana: semanaDe("2026-10-26"), dados: dados(), textos: t, saudacao: "Estevam" });
    expect(e.html).toContain("Melhor indicador: &lt;b&gt;vendas&lt;/b&gt; &amp; cia");
    expect(e.html).not.toContain("<b>vendas</b>");
  });
  it("aviso de falha da segunda: vai só para a caixa que envia, com o motivo e o caminho do botão", () => {
    const a = montarAvisoFalha({ semana: semanaDe("2026-10-26"), para: ["estevam@interlig.com"], motivo: "Não foi possível gerar o PDF <tempo esgotado>", link: linkLista });
    expect(a.assunto).toBe("Relatório da diretoria não foi enviado – semana de 26/10 a 01/11");
    expect(a.texto).toContain("nada foi enviado para estevam@interlig.com.");
    expect(a.texto).toContain("Motivo: Não foi possível gerar o PDF <tempo esgotado>");
    expect(a.texto).toContain(`"Enviar por e-mail": ${linkLista}`);
    expect(a.html).toContain("&lt;tempo esgotado&gt;");
    expect(a.html).toContain(`href="${linkLista}"`);
  });
  it("destinatários: separa por vírgula, ponto e vírgula ou espaço, tira repetidos e aponta os inválidos", () => {
    expect(lerDestinatarios("Estevam@Interlig.com; paulo@interlig.com, estevam@interlig.com\nfulano@")).toEqual({
      validos: ["estevam@interlig.com", "paulo@interlig.com"],
      invalidos: ["fulano@"],
    });
    expect(lerDestinatarios("")).toEqual({ validos: [], invalidos: [] });
  });
});

describe("link assinado da página de impressão", () => {
  const segredo = "segredo-de-teste";
  const id = "0f8c2a5e-1111-4222-8333-944455556666";
  it("abre com a assinatura certa, dentro do prazo", () => {
    const agora = 1_800_000_000_000;
    const exp = agora + VALIDADE_PDF_MS;
    expect(conferirAssinaturaPdf(id, String(exp), assinarPdf(id, exp, segredo), agora, segredo)).toBe(true);
  });
  it("recusa vencido, adulterado, de outro relatório, sem assinatura ou com prazo longo demais", () => {
    const agora = 1_800_000_000_000;
    const exp = agora + 60_000;
    const sig = assinarPdf(id, exp, segredo);
    expect(conferirAssinaturaPdf(id, String(exp), sig, exp + 1, segredo)).toBe(false);
    expect(conferirAssinaturaPdf(id, String(exp + 1), sig, agora, segredo)).toBe(false);
    expect(conferirAssinaturaPdf("0f8c2a5e-1111-4222-8333-944455550000", String(exp), sig, agora, segredo)).toBe(false);
    expect(conferirAssinaturaPdf(id, undefined, sig, agora, segredo)).toBe(false);
    expect(conferirAssinaturaPdf(id, String(exp), sig.replace(/^./, "0") === sig ? sig.replace(/^./, "1") : sig.replace(/^./, "0"), agora, segredo)).toBe(false);
    const longe = agora + 24 * 3600_000;
    expect(conferirAssinaturaPdf(id, String(longe), assinarPdf(id, longe, segredo), agora, segredo)).toBe(false);
  });
});
