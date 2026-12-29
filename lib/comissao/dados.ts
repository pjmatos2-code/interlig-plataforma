import { criarClienteServidor } from "@/lib/supabase/server";
import { INICIO_LIGCHIP_FIXO, adicionaisLigchip, ehLigchip } from "@/lib/comissao/ligchip";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import {
  calcularComissao,
  type DegrauComissao,
  type GatilhoComissao,
  type ResultadoComissao,
  type VendaComissao,
  type AdicionalFixo,
} from "@/lib/indicadores/comissao";
import { vendasDoPeriodo, type ContratoIndicador } from "@/lib/indicadores/regras";
import { hojeIso, primeiroDiaDoMes, ultimoDiaDoMes, somarDias } from "@/lib/datas";

/** primeira competência em que a meta da coordenação conta as vendas do time (decisão de 30/11/2026) */
export const INICIO_META_POR_VENDAS_EQUIPE = "2026-12-01";

export type RegraComissao = {
  id: string;
  escopo: "global" | "pop" | "vendedora";
  referencia_id: string | null;
  vigencia_inicio: string;
  vigencia_fim: string | null;
  degraus: DegrauComissao[];
  gatilhos: GatilhoComissao[];
  estorno_dias: number;
  /** de onde sai a base: vendas próprias, equipe sob coordenação ou POP */
  base_calculo: "proprias" | "equipe" | "pop";
};

type ContratoC = ContratoIndicador & {
  id: string;
  sgp_contrato_id?: string | null;
  vendedor_id: string | null;
  plano_id: string | null;
  termo_adesao_assinado: boolean | null;
  fidelidade_assinada: boolean | null;
  assinatura_dispensada: boolean | null;
  planos: { nome: string; exige_assinatura: boolean | null } | null;
  clientes?: { nome: string; sgp_cliente_id: string | null } | null;
};

const dias = (de: string, ate: string) =>
  Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);

function apurado(
  c: ContratoC,
  situacao: SituacaoContrato,
  pendencias: string[],
  aprovacao: ContratoApurado["aprovacao"]
): ContratoApurado {
  return {
    id: c.id,
    sgpContratoId: c.sgp_contrato_id ?? null,
    sgpClienteId: c.clientes?.sgp_cliente_id ?? null,
    cliente: c.clientes?.nome ?? "—",
    plano: c.planos?.nome ?? null,
    valor: Number(c.valor_mensalidade ?? 0),
    dataVenda: c.data_venda,
    dataAtivacao: c.data_ativacao,
    status: c.status,
    situacao,
    pendencias,
    desistencia: Boolean(c.desistencia_em),
    aprovacao,
  };
}

/** Todas as regras vigentes num mês (o chamador resolve a precedência). */
export async function regrasVigentes(mesIso: string): Promise<RegraComissao[]> {
  const supabase = criarClienteServidor();
  const { data } = await supabase
    .from("regras_comissao")
    .select("id, escopo, referencia_id, vigencia_inicio, vigencia_fim, degraus, gatilhos, estorno_dias, base_calculo")
    .lte("vigencia_inicio", mesIso)
    .or(`vigencia_fim.is.null,vigencia_fim.gte.${mesIso}`);
  return (data ?? []) as unknown as RegraComissao[];
}

/** Precedência do PRD 6: vendedora > POP > global. */
export function regraPara(
  regras: RegraComissao[],
  vendedorId: string,
  popId: string | null
): RegraComissao | null {
  return (
    regras.find((r) => r.escopo === "vendedora" && r.referencia_id === vendedorId) ??
    regras.find((r) => r.escopo === "pop" && r.referencia_id === popId) ??
    regras.find((r) => r.escopo === "global") ??
    null
  );
}

/**
 * Onde cada contrato do mês caiu na apuração — sai do MESMO laço que alimenta
 * o cálculo, então a soma das situações bate sempre com o resultado.
 */
export type SituacaoContrato =
  | "aprovada" // liberada pela regra (assinado + ativo)
  | "aprovada_gestao" // liberada à mão pelo gestor (instalação no mês seguinte)
  | "pendente_assinatura" // conta na meta, não comissiona: falta Termo/Fidelidade
  | "pendente_ativacao" // conta na meta, ainda não ativou
  | "estornada" // cancelou dentro da janela de estorno: sai da meta
  | "nao_conta"; // cancelado antes de ativar por erro de cadastro/duplicidade

export type ContratoApurado = {
  id: string;
  sgpContratoId: string | null;
  sgpClienteId: string | null;
  cliente: string;
  plano: string | null;
  valor: number;
  dataVenda: string;
  dataAtivacao: string | null;
  status: string;
  situacao: SituacaoContrato;
  pendencias: string[];
  desistencia: boolean;
  aprovacao: { motivo: string; aprovadoPor: string | null } | null;
  /** avisos que não travam, ex.: "Consulta dispensada: Cliente com CNPJ" (2027) */
  etiquetas?: string[];
};

export type DetalheApuracao = {
  /** de onde sai a base: vendas próprias ou ativações do time/POP (liderança) */
  base: "proprias" | "equipe" | "pop";
  contratos: ContratoApurado[];
};

export type ComissaoVendedora = {
  vendedorId: string;
  nome: string;
  foto?: string | null;
  setor?: string | null;
  pop?: string | null;
  detalhe?: DetalheApuracao | null;
  metaMensal: number | null;
  regra: RegraComissao | null;
  resultado: ResultadoComissao | null;
  /** entrada pura para o simulador no navegador */
  entradaSimulador: {
    vendas: VendaComissao[];
    metaMensal: number;
    degraus: DegrauComissao[];
    gatilhos: GatilhoComissao[];
    debitoMeta: number;
    vendasParaMeta?: number;
    adicionaisFixos?: AdicionalFixo[];
  } | null;
};

/**
 * Comissão do mês por vendedora (estimativa em andamento). Estorno (PRD 6):
 * venda do mês cancelada em ≤ N dias (da ativação; sem ativação, da venda)
 * sai da base — casa com o churn precoce.
 */
export async function comissoesDoMes(
  mesIso?: string,
  opcoes?: {
    /**
     * Lê com o client de serviço em vez da RLS. Usado pelo módulo Financeiro:
     * o perfil dele não passa em contratos_sel (app.no_escopo) e receberia
     * zeros em silêncio — pior que um erro. Quem chama assim devolve só o
     * resumo por vendedora, nunca a base crua.
     */
    ignorarRls?: boolean;
  }
): Promise<ComissaoVendedora[]> {
  const supabase = opcoes?.ignorarRls ? criarClienteAdmin() : criarClienteServidor();
  const hoje = hojeIso();
  const mes = mesIso ?? primeiroDiaDoMes(hoje);
  const fim = ultimoDiaDoMes(mes);
  const ateData = fim < hoje ? fim : hoje;

  const [{ data: vendedoras }, { data: contratosBrutos }, { data: metas }, regras] =
    await Promise.all([
      supabase
        .from("vendedores")
        .select("id, nome, pop_id, usuario_id, coordenador_id, foto_url, setor, pops(nome)")
        .eq("ativo", true)
        // a comissão do Atendimento tem régua própria (lib/refidelizacao)
        .in("setor", ["comercial_interno", "comercial_externo", "corporativo"])
        .order("nome"),
      supabase
        .from("contratos")
        .select(
          "id, sgp_contrato_id, data_venda, data_assinatura, data_ativacao, data_cancelamento, motivo_cancelamento, status, desistencia_em, valor_mensalidade, vendedor_id, pop_id, plano_id, termo_adesao_assinado, fidelidade_assinada, assinatura_dispensada, planos(nome, exige_assinatura), clientes(nome, sgp_cliente_id)"
        )
        .gte("data_venda", mes)
        .lte("data_venda", fim)
        .limit(5000),
      supabase
        .from("metas")
        .select("referencia_id, quantidade_vendas")
        .eq("escopo", "vendedora")
        .eq("mes_ano", mes),
      regrasVigentes(mes),
    ]);

  // critério D5 (revisado 28/08) + aprovação manual do gestor (29/08):
  // regra única em lib/comissao/liberacao.ts
  const { anexarConsulta, avaliarLiberacao, liberacoesManuais } = await import("@/lib/comissao/liberacao");
  const aprovacoes = await liberacoesManuais(mes);
  // débito por COORTE M-3 (adendo 28/08): a competência avalia só as vendas
  // de três meses atrás; status reavaliado até o fechamento.
  const { debitoPorCoorte } = await import("@/lib/comissao/debito");
  const coorte = await debitoPorCoorte(mes);
  const debitoPorVendedora = coorte.porVendedora;

  const contratos = await anexarConsulta((contratosBrutos ?? []) as unknown as ContratoC[]);

  // Comissão de liderança conta por ATIVAÇÃO: um contrato vendido em julho e
  // ativado em agosto entra aqui, e por isso não cabe na consulta acima (que
  // filtra por data de venda). Só busca se alguma regra vigente precisar.
  const temLideranca = regras.some((r) => r.base_calculo && r.base_calculo !== "proprias");
  let ativadosNoMes: ContratoC[] = [];
  if (temLideranca) {
    const { data } = await supabase
      .from("contratos")
      .select(
        "id, sgp_contrato_id, data_venda, data_assinatura, data_ativacao, data_cancelamento, motivo_cancelamento, status, desistencia_em, valor_mensalidade, vendedor_id, pop_id, plano_id, termo_adesao_assinado, fidelidade_assinada, assinatura_dispensada, planos(nome, exige_assinatura), clientes(nome, sgp_cliente_id)"
      )
      .gte("data_ativacao", mes)
      .lte("data_ativacao", ateData)
      .limit(5000);
    ativadosNoMes = (data ?? []) as unknown as ContratoC[];
  }
  const coordenadorDoVendedor = new Map(
    (vendedoras ?? []).map((v) => [v.id as string, (v.coordenador_id as string | null) ?? null])
  );
  const { contratosDaBase, ativadosNoPeriodo } = await import("@/lib/comissao/base");

  // coordenação a partir de dez/2026 (decisão do gestor em 30/11): o time do
  // coordenador é a EQUIPE (vínculo direto) + as agentes em APOIO
  // (coordenadores_extras). Assim a agente segue na coordenação da unidade
  // (ex.: Amanda com a Aline em Brasil Novo) e também conta para o coordenador
  // geral. Antes de dezembro o apoio não entra (regra de 16/11).
  const apoioPor = new Map<string, Set<string>>();
  if (temLideranca && mes >= INICIO_META_POR_VENDAS_EQUIPE) {
    const { data: extras } = await criarClienteAdmin().from("coordenadores_extras").select("usuario_id, vendedor_id");
    for (const x of extras ?? []) {
      const k = x.usuario_id as string;
      (apoioPor.get(k) ?? apoioPor.set(k, new Set()).get(k)!).add(x.vendedor_id as string);
    }
  }
  const doTime = (usuarioId: string | null) => (vendedorId: string | null) =>
    Boolean(usuarioId && vendedorId && (coordenadorDoVendedor.get(vendedorId) === usuarioId || apoioPor.get(usuarioId)?.has(vendedorId)));

  const metaPor = new Map(
    (metas ?? []).map((m) => [m.referencia_id as string, m.quantidade_vendas as number])
  );

  return (vendedoras ?? []).map((v) => {
    const meta = metaPor.get(v.id) ?? null;
    const regra = regraPara(regras, v.id, v.pop_id);
    const ident = {
      foto: (v.foto_url as string | null) ?? null,
      setor: (v.setor as string | null) ?? null,
      pop: (v.pops as unknown as { nome: string } | null)?.nome ?? null,
    };
    // regra de percentual FIXO (um degrau a partir de 0%) não depende de meta —
    // ex.: 10% sobre as vendas da Thalia em nov/2026, quando ela começou a
    // vender sem meta de vendas (pedido do Paulo, 01/12/2026)
    const semMeta =
      !meta && regra && regra.degraus.length > 0 && regra.degraus.every((d) => Number(d.atingimento_min) <= 0)
        ? 0
        : null;
    const metaUsada = meta || semMeta;
    if (metaUsada === null || !regra) {
      return {
        ...ident,
        detalhe: null,
        vendedorId: v.id,
        nome: v.nome,
        metaMensal: meta,
        regra,
        resultado: null,
        entradaSimulador: null,
      };
    }

    const base = regra.base_calculo ?? "proprias";
    const timeNovo = base === "equipe" && mes >= INICIO_META_POR_VENDAS_EQUIPE;
    const ehDoTime = doTime((v.usuario_id as string | null) ?? null);
    const proprias =
      base === "proprias"
        ? vendasDoPeriodo(contratos.filter((c) => c.vendedor_id === v.id), mes, ateData)
        : timeNovo
          ? ativadosNoPeriodo(ativadosNoMes.filter((c) => ehDoTime(c.vendedor_id)), mes, ateData)
          : contratosDaBase(
            base,
            ativadosNoMes,
            {
              vendedorId: v.id,
              usuarioId: (v.usuario_id as string | null) ?? null,
              popId: v.pop_id,
              coordenadorDoVendedor,
            },
            { de: mes, ate: ateData }
          );
    const apurados: ContratoApurado[] = [];
    // cancelados antes de ativar por erro/duplicidade: não são venda (5.1),
    // mas aparecem para a conta "cadastradas = vendidas + não contam" fechar
    if (base === "proprias") {
      const contaveis = new Set(proprias.map((c) => (c as ContratoC).id));
      for (const c of contratos) {
        if (c.vendedor_id !== v.id || c.data_venda > ateData || contaveis.has(c.id)) continue;
        apurados.push(apurado(c, "nao_conta", [], null));
      }
    }
    // LIGCHIP desde nov/2026 (retroativo): valor fixo por chip para quem vendeu, fora
    // da contagem de vendas e fora da base da coordenação/unidade
    const ehChip = (c: unknown) =>
      mes >= INICIO_LIGCHIP_FIXO && ehLigchip((c as ContratoC).planos?.nome);
    const chips = base === "proprias" ? proprias.filter(ehChip) : [];
    for (const c of chips) apurados.push(apurado(c as ContratoC, "aprovada", [], null));
    const vendas: VendaComissao[] = proprias.filter((c) => !ehChip(c)).map((contrato) => {
      const c = contrato as ContratoC;
      const referencia = c.data_ativacao ?? c.data_venda;
      const estornada =
        c.data_cancelamento !== null &&
        dias(referencia, c.data_cancelamento) <= regra.estorno_dias;

      // liberação D5/D8, com a aprovação manual do gestor sobrepondo as
      // pendências (venda do fim do mês que só instala no mês seguinte)
      // liderança remunera o que ATIVOU: o contrato já entrou na base, então
      // não se prende à assinatura de cada venda (isso é cobrança da agente)
      const veredito =
        base === "proprias"
          ? avaliarLiberacao(c, aprovacoes.get(c.id) ?? null)
          : { liberada: true, pendencias: [] as string[], bloqueioAbsoluto: false, aprovacaoManual: null, etiquetas: [] as string[] };
      const { liberada } = veredito;
      apurados.push(
        apurado(
          c,
          estornada
            ? "estornada"
            : liberada
              ? veredito.aprovacaoManual
                ? "aprovada_gestao"
                : "aprovada"
              : veredito.bloqueioAbsoluto
                ? "pendente_assinatura"
                : "pendente_ativacao",
          veredito.pendencias,
          veredito.aprovacaoManual
            ? { motivo: veredito.aprovacaoManual.motivo, aprovadoPor: veredito.aprovacaoManual.aprovadoPor }
            : null
        )
      );
      if (veredito.etiquetas.length) apurados[apurados.length - 1].etiquetas = veredito.etiquetas;

      return {
        valor_mensalidade: c.valor_mensalidade,
        plano: c.planos?.nome ?? null,
        estornada,
        liberada,
      };
    });

    const entrada = {
      vendas,
      metaMensal: metaUsada,
      degraus: regra.degraus,
      gatilhos: regra.gatilhos,
      debitoMeta: debitoPorVendedora.get(v.id) ?? 0,
      // coordenação a partir de dez/2026 (decisão do gestor em 30/11): a meta
      // é a soma das metas da equipe e conta as VENDAS do time no mês; o valor
      // continua saindo da receita ativada (os contratos acima)
      ...(timeNovo
        ? {
          vendasParaMeta: vendasDoPeriodo(
            contratos.filter((c) => ehDoTime(c.vendedor_id) && !ehChip(c)),
            mes,
            ateData
          ).length,
        }
        : {}),
      ...(chips.length
        ? { adicionaisFixos: adicionaisLigchip(chips.map((c) => (c as ContratoC).planos?.nome ?? null)) }
        : {}),
    };
    return {
      ...ident,
      detalhe: {
        base,
        contratos: apurados.sort((a, b) => (a.dataVenda < b.dataVenda ? -1 : 1)),
      },
      vendedorId: v.id,
      nome: v.nome,
      metaMensal: metaUsada,
      regra,
      resultado: calcularComissao(entrada),
      entradaSimulador: entrada,
    };
  });
}

// ---------------------------------------------------------------------------
// Conferência com o SGP: status oficial (elegível/pendente/glosado importado do
// PDF "Detalhe Comissão") lado a lado com a nossa validação D5.
// ---------------------------------------------------------------------------
export type ConferenciaVendedora = {
  nome: string;
  total: number;
  sgpElegivel: number;
  sgpPendente: number;
  sgpGlosado: number;
  nossaLiberada: number;
  divergencias: number;
};

export type ConferenciaItem = {
  sgpContratoId: string;
  sgpClienteId: string | null;
  cliente: string | null;
  vendedora: string;
  plano: string | null;
  dataVenda: string | null;
  vlBase: number;
  statusSgp: "elegivel" | "pendente" | "glosado";
  nossaLiberada: boolean;
  diverge: boolean;
  /** o que está segurando a liberação (acionável antes do fechamento) */
  pendencias: string[];
};

export type ConferenciaSgp = {
  competencia: string;
  temDados: boolean;
  importadoEm: string | null;
  totais: {
    total: number;
    sgpElegivel: number;
    sgpPendente: number;
    sgpGlosado: number;
    nossaLiberada: number;
    divergencias: number;
    receitaBaseElegivel: number;
  };
  porVendedora: ConferenciaVendedora[];
  motivosResumo: { motivo: string; quantidade: number }[];
  itens: ConferenciaItem[];
};

export async function conferenciaSgp(mesIso: string): Promise<ConferenciaSgp> {
  const supabase = criarClienteServidor();
  const { data: itens } = await supabase
    .from("comissao_sgp_itens")
    .select(
      "sgp_contrato_id, contrato_id, vendedor_nome, plano, data_venda, vl_base, status_sgp, servico_sgp, importado_em"
    )
    .eq("competencia", mesIso);

  const vazio: ConferenciaSgp = {
    competencia: mesIso,
    temDados: false,
    importadoEm: null,
    totais: {
      total: 0,
      sgpElegivel: 0,
      sgpPendente: 0,
      sgpGlosado: 0,
      nossaLiberada: 0,
      divergencias: 0,
      receitaBaseElegivel: 0,
    },
    porVendedora: [],
    motivosResumo: [],
    itens: [],
  };
  if (!itens || itens.length === 0) return vazio;

  // dados dos contratos casados, para rodar a nossa validação
  const contratoIds = itens.map((i) => i.contrato_id).filter(Boolean) as string[];
  const { data: contratos } = await supabase
    .from("contratos")
    .select(
      "id, status, termo_adesao_assinado, fidelidade_assinada, assinatura_dispensada, plano_id, vendedor_id, data_venda, planos(nome, exige_assinatura), clientes(nome, sgp_cliente_id)"
    )
    .in("id", contratoIds.length ? contratoIds : ["00000000-0000-0000-0000-000000000000"]);

  const contratoPor = new Map((contratos ?? []).map((c) => [c.id, c]));
  const porVend = new Map<string, ConferenciaVendedora>();
  const motivos = new Map<string, number>();
  const detalhes: ConferenciaItem[] = [];
  const t = { ...vazio.totais };

  for (const it of itens) {
    t.total++;
    const pagavelSgp = it.status_sgp === "elegivel";
    if (it.status_sgp === "elegivel") t.sgpElegivel++;
    else if (it.status_sgp === "pendente") t.sgpPendente++;
    else t.sgpGlosado++;
    if (pagavelSgp) t.receitaBaseElegivel += Number(it.vl_base ?? 0);

    // nossa validação (adendo 29/08): a vendedora é a do SGP — ticket do CRM
    // não julga mais a venda. Assinatura e ativação continuam valendo.
    const c = it.contrato_id ? contratoPor.get(it.contrato_id) : undefined;
    const assinaturasOk =
      c?.termo_adesao_assinado === true && c?.fidelidade_assinada === true;
    const nossaLiberada = Boolean(c) && assinaturasOk && c?.status === "ativo";
    if (nossaLiberada) t.nossaLiberada++;

    const diverge = pagavelSgp !== nossaLiberada;
    if (diverge) {
      t.divergencias++;
      // motivos: por que a nossa validação segura o que o SGP liberou (ou vice-versa)
      if (pagavelSgp && !nossaLiberada) {
        if (!c) motivos.set("contrato ainda não sincronizado", (motivos.get("contrato ainda não sincronizado") ?? 0) + 1);
        else {
          if (!assinaturasOk) motivos.set("assinatura eletrônica pendente", (motivos.get("assinatura eletrônica pendente") ?? 0) + 1);
          if (c.status !== "ativo") motivos.set(`serviço ${c.status}`, (motivos.get(`serviço ${c.status}`) ?? 0) + 1);
        }
      } else {
        motivos.set(`nós liberamos, SGP marcou ${it.status_sgp}`, (motivos.get(`nós liberamos, SGP marcou ${it.status_sgp}`) ?? 0) + 1);
      }
    }

    // ---- item detalhado (drill-down clicável no painel) ----
    const rel = c as unknown as
      | { data_venda?: string; planos?: { nome: string } | null; clientes?: { nome: string; sgp_cliente_id: string | null } | null }
      | undefined;
    const pendencias: string[] = [];
    if (!c) pendencias.push("contrato ainda não sincronizado na plataforma");
    else {
      if (c.termo_adesao_assinado !== true) pendencias.push("Termo de Adesão sem assinatura");
      if (c.fidelidade_assinada !== true) pendencias.push("Contrato de Fidelidade sem assinatura");
      if (c.status !== "ativo") pendencias.push(`serviço ${c.status.replace(/_/g, " ")}`);
    }
    if (pendencias.length === 0 && it.status_sgp === "pendente")
      pendencias.push("nada pendente do nosso lado — conferir o motivo no SGP");
    detalhes.push({
      sgpContratoId: String(it.sgp_contrato_id),
      sgpClienteId: rel?.clientes?.sgp_cliente_id ?? null,
      cliente: rel?.clientes?.nome ?? null,
      vendedora: it.vendedor_nome,
      plano: rel?.planos?.nome ?? ((it as { plano?: string | null }).plano ?? null),
      dataVenda: rel?.data_venda ?? ((it as { data_venda?: string | null }).data_venda ?? null),
      vlBase: Number(it.vl_base ?? 0),
      statusSgp: it.status_sgp as ConferenciaItem["statusSgp"],
      nossaLiberada,
      diverge,
      pendencias,
    });

    const chave = it.vendedor_nome;
    const v =
      porVend.get(chave) ??
      { nome: chave, total: 0, sgpElegivel: 0, sgpPendente: 0, sgpGlosado: 0, nossaLiberada: 0, divergencias: 0 };
    v.total++;
    if (it.status_sgp === "elegivel") v.sgpElegivel++;
    else if (it.status_sgp === "pendente") v.sgpPendente++;
    else v.sgpGlosado++;
    if (nossaLiberada) v.nossaLiberada++;
    if (diverge) v.divergencias++;
    porVend.set(chave, v);
  }

  return {
    competencia: mesIso,
    temDados: true,
    importadoEm: (itens[0] as { importado_em: string }).importado_em ?? null,
    totais: t,
    porVendedora: [...porVend.values()].sort((a, b) => b.total - a.total),
    motivosResumo: [...motivos.entries()]
      .map(([motivo, quantidade]) => ({ motivo, quantidade }))
      .sort((a, b) => b.quantidade - a.quantidade),
    itens: detalhes.sort((a, b) => (a.dataVenda ?? "") < (b.dataVenda ?? "") ? -1 : 1),
  };
}
