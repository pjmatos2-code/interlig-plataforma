import "server-only";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { hojeIso, primeiroDiaDoMes } from "@/lib/datas";
import {
  AGENTE_RECOLHIMENTO,
  INICIO_RECOLHIMENTO,
  VALOR_REATIVACAO,
  faixaRecolhimento,
  lerServicoPrestado,
  situacaoReativacao,
  type Coluna,
  type Leitura,
} from "./regras";

/**
 * Quadro do recolhimento (01/12/2026) — dentro da Retenção. Os dados da OS
 * vêm de os_tecnicas (leitura do SGP); recolhimento_os guarda a competência
 * (quando a OS chegou ao agente) e a coluna confirmada pela retenção.
 */

type Admin = ReturnType<typeof criarClienteAdmin>;

/** "2026-12-01T09:00:00-03:00" → "2026-12" no fuso do SGP */
const mesLocal = (iso: string) =>
  new Date(iso).toLocaleDateString("sv-SE", { timeZone: "America/Santarem" }).slice(0, 7);
const diaLocal = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("sv-SE", { timeZone: "America/Santarem" }) : null;

/** OS de recolhimento com o agente como responsável (qualquer status) */
async function osDoAgente(admin: Admin) {
  const linhas: Record<string, unknown>[] = [];
  for (let de = 0; de < 50_000; de += 1000) {
    const { data, error } = await admin
      .from("os_tecnicas")
      .select("sgp_os_id, sgp_contrato_id, cliente_nome, bairro, status, criada_em, checkin, encerrada_em, responsavel, servico_prestado")
      .ilike("motivo", "%recolher equipamento%")
      .eq("responsavel", AGENTE_RECOLHIMENTO)
      .order("sgp_os_id")
      .range(de, de + 999);
    if (error) throw new Error(error.message);
    linhas.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return linhas;
}

const encerrada = (status: unknown) => /encerrad/i.test(String(status ?? ""));

/**
 * Registra no quadro as OS de recolhimento do agente. Competência = mês de
 * CADASTRO da OS no SGP (decisão do Paulo, 01/12/2026): é o que a agenda do
 * SGP mostra quando a retenção filtra o mês pelo técnico. OS antiga que
 * passa a ser dele fica no mês em que foi criada.
 */
export async function registrarDirecionadas(admin: Admin = criarClienteAdmin()): Promise<number> {
  const os = await osDoAgente(admin);
  const { data: ja } = await admin.from("recolhimento_os").select("sgp_os_id");
  const conhecidas = new Set((ja ?? []).map((r) => r.sgp_os_id as string));
  const novas = os
    .filter((o) => !conhecidas.has(o.sgp_os_id as string) && o.criada_em)
    .map((o) => {
      const iso = new Date(o.criada_em as string).toISOString();
      return { sgp_os_id: o.sgp_os_id as string, direcionada_em: iso, competencia: `${mesLocal(iso)}-01` };
    });
  for (let i = 0; i < novas.length; i += 500) {
    const { error } = await admin.from("recolhimento_os").upsert(novas.slice(i, i + 500), { onConflict: "sgp_os_id", ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
  return novas.length;
}

export type CardRecolhimento = {
  sgpOsId: string;
  sgpContratoId: string | null;
  cliente: string;
  bairro: string | null;
  statusOs: string;
  encerrada: boolean;
  comCheckin: boolean;
  criadaEm: string | null;
  visita: string | null;
  direcionadaEm: string;
  servicoPrestado: string | null;
  leitura: Leitura;
  contratoStatus: string | null;
  pagamentoApos: string | null;
  coluna: Coluna;
  sugestao: Coluna | null;
  decididoPor: string | null;
  decididoEm: string | null;
  observacao: string | null;
  /** só para reativados: paga no mês X ou o motivo de ainda não pagar */
  reativacao: { paga: true; competencia: string } | { paga: false; motivo: string } | null;
  /** recolhido validado pelo termo de devolução do SGP, sem precisar confirmar */
  validadoPorTermo: boolean;
  /** recolhido confirmado que não conta (OS ainda aberta) */
  alertaRecolhido: string | null;
};

export type QuadroRecolhimento = {
  competencia: string;
  vigente: boolean;
  cards: CardRecolhimento[];
  placar: {
    direcionadas: number;
    recolhidos: number;
    taxaPct: number;
    faixa: { nome: string; min: number; valor: number } | null;
    valorRecolhimento: number;
    reativacoes: number;
    valorReativacao: number;
    total: number;
    aConfirmar: number;
  };
  /** reativações pagas neste mês que vieram de OS de outros meses */
  reativacoesDoMes: CardRecolhimento[];
};

async function montarCards(admin: Admin, linhas: Record<string, unknown>[]): Promise<CardRecolhimento[]> {
  if (!linhas.length) return [];
  const ids = linhas.map((l) => l.sgp_os_id as string);
  const osPor = new Map<string, Record<string, unknown>>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await admin
      .from("os_tecnicas")
      .select("sgp_os_id, sgp_contrato_id, cliente_nome, bairro, status, criada_em, checkin, encerrada_em, servico_prestado")
      .in("sgp_os_id", ids.slice(i, i + 300));
    for (const o of data ?? []) osPor.set(o.sgp_os_id as string, o);
  }
  const contratosSgp = [...new Set([...osPor.values()].map((o) => o.sgp_contrato_id as string | null).filter(Boolean))] as string[];
  const contratoPor = new Map<string, { id: string; status: string }>();
  for (let i = 0; i < contratosSgp.length; i += 300) {
    const { data } = await admin.from("contratos").select("id, sgp_contrato_id, status").in("sgp_contrato_id", contratosSgp.slice(i, i + 300));
    for (const c of data ?? []) contratoPor.set(c.sgp_contrato_id as string, { id: c.id as string, status: c.status as string });
  }
  const contratoIds = [...contratoPor.values()].map((c) => c.id);
  const pagamentosPor = new Map<string, string[]>();
  const menorCriacao = [...osPor.values()].map((o) => String(o.criada_em ?? "").slice(0, 10)).filter(Boolean).sort()[0] ?? INICIO_RECOLHIMENTO;
  for (let i = 0; i < contratoIds.length; i += 300) {
    const { data } = await admin
      .from("titulos")
      .select("contrato_id, data_pagamento")
      .in("contrato_id", contratoIds.slice(i, i + 300))
      .gte("data_pagamento", menorCriacao);
    for (const t of data ?? []) {
      const k = t.contrato_id as string;
      (pagamentosPor.get(k) ?? pagamentosPor.set(k, []).get(k)!).push(t.data_pagamento as string);
    }
  }
  const quem = [...new Set(linhas.map((l) => l.decidido_por as string | null).filter(Boolean))] as string[];
  const nomePor = new Map<string, string>();
  if (quem.length) {
    const { data } = await admin.from("usuarios").select("id, nome").in("id", quem);
    for (const u of data ?? []) nomePor.set(u.id as string, u.nome as string);
  }
  const hoje = hojeIso();

  return linhas.map((l) => {
    const o = osPor.get(l.sgp_os_id as string) ?? {};
    const fechada = encerrada(o.status);
    const visita = diaLocal((o.checkin as string | null) ?? (o.encerrada_em as string | null) ?? null);
    const contrato = o.sgp_contrato_id ? contratoPor.get(o.sgp_contrato_id as string) ?? null : null;
    const pagamentoApos =
      contrato && visita ? (pagamentosPor.get(contrato.id) ?? []).filter((d) => d >= visita).sort()[0] ?? null : null;
    const leitura = lerServicoPrestado(o.servico_prestado as string | null);
    const ativo = contrato?.status === "ativo";
    // termo de devolução no encerramento valida o recolhido (decisão do Paulo, 05/12/2026):
    // a OS ainda não decidida vai sozinha para "recolhido"; a retenção pode mover para outra coluna
    const validadoPorTermo = l.coluna === "direcionada" && fechada && leitura === "termo";
    const coluna = validadoPorTermo ? "recolhido" : (l.coluna as Coluna);

    // sugestão do SGP (só para OS encerrada ainda sem decisão)
    let sugestao: Coluna | null = null;
    if (fechada) {
      if (ativo && pagamentoApos) sugestao = "reativado";
      else if (leitura === "termo" || leitura === "recolhido") sugestao = "recolhido";
      else if (leitura === "nao_encontrado" || leitura === "vai_pagar") sugestao = "nao_recolhido";
    }
    const comCheckin = Boolean(o.checkin);
    return {
      sgpOsId: l.sgp_os_id as string,
      sgpContratoId: (o.sgp_contrato_id as string | null) ?? null,
      cliente: (o.cliente_nome as string | null) ?? "—",
      bairro: (o.bairro as string | null) ?? null,
      statusOs: String(o.status ?? "—"),
      encerrada: fechada,
      comCheckin,
      criadaEm: diaLocal((o.criada_em as string | null) ?? null),
      visita,
      direcionadaEm: diaLocal(l.direcionada_em as string)!,
      servicoPrestado: (o.servico_prestado as string | null) ?? null,
      leitura,
      contratoStatus: contrato?.status ?? null,
      pagamentoApos,
      coluna,
      sugestao: coluna === "direcionada" ? sugestao : null,
      validadoPorTermo,
      decididoPor: l.decidido_por ? nomePor.get(l.decidido_por as string) ?? null : null,
      decididoEm: (l.decidido_em as string | null) ?? null,
      observacao: (l.observacao as string | null) ?? null,
      reativacao: coluna === "reativado" ? situacaoReativacao({ visita, pagamento: pagamentoApos, contratoAtivo: ativo, hoje }) : null,
      alertaRecolhido:
        coluna === "recolhido" && !fechada
          ? "OS ainda aberta no SGP — só conta depois de encerrada"
          : null,
    };
  });
}

export async function quadroRecolhimento(mesIso?: string): Promise<QuadroRecolhimento> {
  const admin = criarClienteAdmin();
  const competencia = primeiroDiaDoMes(mesIso ?? hojeIso());
  await registrarDirecionadas(admin).catch((e) => console.error("recolhimento: registrar", e));

  const { data: doMes } = await admin
    .from("recolhimento_os")
    .select("sgp_os_id, direcionada_em, competencia, coluna, decidido_por, decidido_em, observacao")
    .eq("competencia", competencia);
  const cards = await montarCards(admin, doMes ?? []);

  // reativados de meses anteriores que completam 30 dias ativo neste mês
  const { data: reat } = await admin
    .from("recolhimento_os")
    .select("sgp_os_id, direcionada_em, competencia, coluna, decidido_por, decidido_em, observacao")
    .eq("coluna", "reativado")
    .gte("competencia", INICIO_RECOLHIMENTO)
    .neq("competencia", competencia);
  const outros = await montarCards(admin, reat ?? []);
  const pagaNoMes = (c: CardRecolhimento) => c.reativacao?.paga === true && c.reativacao.competencia === competencia;
  const reativacoesDoMes = outros.filter(pagaNoMes);

  const vigente = competencia >= INICIO_RECOLHIMENTO;
  const direcionadas = cards.length;
  // check-in não é exigido no recolhimento (decisão do Paulo, 05/12/2026): a visita é
  // rápida e a API do SGP não traz o check-in; vale a OS encerrada com o termo de
  // devolução ou o recolhido confirmado pela retenção
  const recolhidos = cards.filter((c) => c.coluna === "recolhido" && c.encerrada).length;
  const taxaPct = direcionadas ? (recolhidos / direcionadas) * 100 : 0;
  const faixa = faixaRecolhimento(taxaPct);
  const valorRecolhimento = vigente && faixa ? faixa.valor * recolhidos : 0;
  const reativacoes = vigente ? cards.filter(pagaNoMes).length + reativacoesDoMes.length : 0;
  const valorReativacao = reativacoes * VALOR_REATIVACAO;

  return {
    competencia,
    vigente,
    cards: cards.sort((a, b) => (a.direcionadaEm < b.direcionadaEm ? 1 : -1)),
    placar: {
      direcionadas,
      recolhidos,
      taxaPct,
      faixa: faixa ? { nome: faixa.nome, min: faixa.min, valor: faixa.valor } : null,
      valorRecolhimento,
      reativacoes,
      valorReativacao,
      total: valorRecolhimento + valorReativacao,
      aConfirmar: cards.filter((c) => c.coluna === "direcionada" && c.encerrada).length,
    },
    reativacoesDoMes,
  };
}
