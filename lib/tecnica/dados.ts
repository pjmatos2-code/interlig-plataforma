import "server-only";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { hojeIso, primeiroDiaDoMes, ultimoDiaDoMes } from "@/lib/datas";
import { INICIO_VALIDACAO_OCORRENCIA, pendenciaValidacao, type PendenciaValidacao } from "./validacao";

/**
 * Equipe Técnica — produtividade e comissão por OS encerrada no SGP.
 *
 * Régua (gestor, 01/09/2026):
 *   - Ativação (Instalação de equipamento) e Mudança de Endereço:
 *       ATM R$ 30 · BN R$ 15 · VTX R$ 15 (por OS encerrada)
 *   - Suporte (Preventiva, Corretiva, Atendimento Fortics, LOS, Sem Acesso,
 *     Instalação de roteador adicional, Troca de equipamento, Mudança de
 *     Comodo): R$ 10 por OS — só para técnicos com recebe_suporte (a partir
 *     de recebe_suporte_desde, quando preenchido: quem passou a fazer suporte
 *     no meio do caminho não reabre os meses anteriores).
 *   - Auxiliar pontua igual ao responsável (cada técnico da OS recebe).
 *   - Retorno em <72h (ajuste do gestor, 01/09): nova OS do MESMO contrato
 *     criada em até 72h após o encerramento anula a comissão da OS de origem.
 *   - Desde dez/2026: só comissiona OS encerrada PELO TÉCNICO com a ocorrência
 *     encerrada pela Qualidade — ver ./validacao.ts.
 */

export const VALOR_ATIVACAO: Record<string, number> = { atm: 30, bn: 15, vtx: 15 };
export const VALOR_SUPORTE = 10;

const MOTIVOS_ATIVACAO = ["instalação de equipamento", "instalacao de equipamento", "mudança endereço", "mudanca endereco", "mudança de endereço"];
const MOTIVOS_SUPORTE = [
  "preventiva", "corretiva", "atendimento fortics", "los", "sem acesso",
  "instalação de roteador adicional", "instalacao de roteador adicional",
  "troca de equipamento", "mudança de comodo", "mudanca de comodo",
];

const norm = (s: string | null | undefined) =>
  (s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

const ehAtivacao = (motivo: string | null) => {
  const m = norm(motivo);
  return MOTIVOS_ATIVACAO.some((x) => norm(x) === m || m.includes(norm(x)));
};
const ehSuporte = (motivo: string | null) => {
  const m = norm(motivo);
  return MOTIVOS_SUPORTE.some((x) => norm(x) === m || m === norm(x)) || MOTIVOS_SUPORTE.some((x) => m.includes(norm(x)));
};

export type OsLinha = {
  id: string;
  sgpOsId: string;
  sgpContratoId: string | null;
  cliente: string | null;
  pop: string | null;
  motivo: string | null;
  tipo: string | null;
  status: string | null;
  criadaEm: string | null;
  agendamento: string | null;
  checkin: string | null;
  encerradaEm: string | null;
  responsavel: string | null;
  auxiliares: string | null;
  categoria: "ativacao" | "suporte" | "outros";
  /** encerrada DENTRO da competência — só essa entra nas contagens/comissão */
  encerradaNoMes: boolean;
  /** login do SGP que deu a baixa */
  finalizadoPor: string | null;
  /** desde dez/2026: o que falta para a OS encerrada comissionar (null = vale) */
  pendencia: PendenciaValidacao | null;
  /** OS que caracterizou o retorno (anula a comissão desta) */
  retornoOsId: string | null;
  /** retorno que a gestão aprovou: a OS volta a pontuar */
  retornoAprovadoOsId: string | null;
  valorPorTecnico: Record<string, number>; // técnico.id -> R$
  /** técnicos cadastrados que participam desta OS (responsável ou auxiliar) */
  tecnicoIds: string[];
};

export type ResultadoTecnico = {
  tecnicoId: string;
  nome: string;
  unidade: string;
  recebeSuporte: boolean;
  foto: string | null;
  ativacoes: number;
  suportes: number;
  outras: number;
  anuladasRetorno: number;
  /** encerradas no mês que ainda não valem (validação OS + ocorrência) */
  pendentesValidacao: number;
  /** R$ que os retornos <72h tiraram deste técnico no mês */
  valorAnuladoRetorno: number;
  comissao: number;
  /** ajuste manual da gestão aplicado à competência (substitui ou soma) */
  ajuste: { modo: "somar" | "substituir"; valor: number; motivo: string } | null;
  tempoMedioHoras: number | null; // agendamento -> encerramento
};

export type TecnicaMes = {
  competencia: string;
  tecnicos: ResultadoTecnico[];
  linhas: OsLinha[];
  totais: {
    encerradas: number;
    ativacoes: number;
    suportes: number;
    anuladasRetorno: number;
    /** encerradas no mês que ainda não valem (validação OS + ocorrência) */
    pendentesValidacao: number;
    comissao: number;
    /** encerradas do mês anterior (comparativo do KPI); null sem base */
    encerradasMesAnterior: number | null;
    /** quebra da comissão por categoria */
    quebra: { valorAtivacoes: number; valorSuportes: number; ajustes: number };
    /** impacto em R$ das OS anuladas por retorno */
    impactoRetornos: number;
  };
  /** OS encerradas por mês (tendência — meses com dado na base) */
  tendencia: { mes: string; encerradas: number }[];
};

/**
 * Técnicos que atuaram na OS: o responsável casa pelo nome exato do SGP
 * (nome_sgp); os auxiliares vêm CONCATENADOS sem separador — o match é por
 * substring do nome completo normalizado.
 */
function tecnicosDaOs(
  responsavel: string | null,
  auxiliares: string | null,
  cadastrados: { id: string; nomeSgp: string }[]
): string[] {
  const resp = norm(responsavel);
  const aux = norm(auxiliares);
  const ids: string[] = [];
  for (const t of cadastrados) {
    if (!t.nomeSgp) continue;
    if (resp === t.nomeSgp || resp.includes(t.nomeSgp) || aux.includes(t.nomeSgp)) ids.push(t.id);
  }
  return ids;
}

export async function tecnicaDoMes(mesIso?: string): Promise<TecnicaMes> {
  const admin = criarClienteAdmin();
  const mes = primeiroDiaDoMes(mesIso ?? hojeIso());
  const fim = `${ultimoDiaDoMes(mes)}T23:59:59-03:00`;

  // pontua pelo mês do ENCERRAMENTO (OS criada em julho e encerrada em agosto
  // paga em agosto); as criadas no mês entram para acompanhamento. O PostgREST
  // corta respostas em 1000 linhas — por isso a paginação por range.
  const os: Record<string, unknown>[] = [];
  for (let de = 0; de < 20_000; de += 1000) {
    const { data: pagina } = await admin
      .from("os_tecnicas")
      .select("*")
      .or(
        `and(encerrada_em.gte.${mes},encerrada_em.lte.${fim}),and(criada_em.gte.${mes},criada_em.lte.${fim})`
      )
      .order("criada_em", { ascending: false })
      .range(de, de + 999);
    os.push(...((pagina ?? []) as Record<string, unknown>[]));
    if (!pagina || pagina.length < 1000) break;
  }

  const [{ data: tecnicos }, { data: seguintes }, { data: ajustes }, { data: aprovadas }] = await Promise.all([
    admin.from("tecnicos").select("*").eq("ativo", true).order("nome"),
    // OS do início do mês seguinte: um encerramento no fim do mês pode ter
    // retorno já na virada (janela de 72h)
    admin
      .from("os_tecnicas")
      .select("sgp_os_id, sgp_contrato_id, criada_em, motivo")
      .gt("criada_em", fim)
      .limit(1000),
    admin.from("ajustes_tecnica").select("*").eq("competencia", mes),
    admin.from("tecnica_os_aprovadas").select("sgp_os_id"),
  ]);
  // habilitação de suporte com data de início (0108)
  const recebeSuporte = (t: Record<string, unknown>) =>
    Boolean(t.recebe_suporte) && (!t.recebe_suporte_desde || String(t.recebe_suporte_desde) <= mes);
  const aprovadasSet = new Set((aprovadas ?? []).map((a) => a.sgp_os_id as string));

  // status da ocorrência ligada a cada OS encerrada no mês (regra desde dez/2026)
  const statusOcorrencia = new Map<string, string | null>();
  if (mes >= INICIO_VALIDACAO_OCORRENCIA) {
    const ids = os
      .filter((o) => o.encerrada_em && (o.encerrada_em as string) >= mes && (o.encerrada_em as string) <= fim)
      .map((o) => o.sgp_os_id as string);
    for (let i = 0; i < ids.length; i += 200) {
      const { data: oc } = await admin
        .from("ocorrencias_sgp")
        .select("sgp_os_id, status, encerrada_em")
        .in("sgp_os_id", ids.slice(i, i + 200));
      for (const c of oc ?? []) {
        // mais de uma ocorrência na mesma OS: basta uma encerrada
        const atual = statusOcorrencia.get(c.sgp_os_id as string);
        if (atual?.toLowerCase() === "encerrada") continue;
        statusOcorrencia.set(c.sgp_os_id as string, (c.status as string | null) ?? null);
      }
    }
  }

  // tendência: encerramentos por mês em toda a base (colunas leves, paginado)
  const tendMap = new Map<string, number>();
  for (let de = 0; de < 30_000; de += 1000) {
    const { data: pg } = await admin
      .from("os_tecnicas")
      .select("encerrada_em")
      .not("encerrada_em", "is", null)
      .order("id") // paginar sem ordem repete e pula linhas entre páginas
      .range(de, de + 999);
    for (const r of pg ?? []) {
      const m = String(r.encerrada_em).slice(0, 7);
      tendMap.set(m, (tendMap.get(m) ?? 0) + 1);
    }
    if (!pg || pg.length < 1000) break;
  }
  const tendencia = [...tendMap.entries()]
    .sort()
    .slice(-6)
    .map(([m, encerradas]) => ({ mes: `${m}-01`, encerradas }));
  const mesAnterior = `${mes.slice(0, 7)}` === "" ? null : (() => {
    const d = new Date(`${mes}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - 1);
    return d.toISOString().slice(0, 7);
  })();
  const encerradasMesAnterior = mesAnterior ? tendMap.get(mesAnterior) ?? null : null;

  const cad = (tecnicos ?? []).map((t) => ({
    id: t.id as string,
    nomeSgp: norm((t.nome_sgp as string | null) ?? (t.nome as string)),
  }));
  const porContrato = new Map<string, { sgp_os_id: string; criada_em: string; motivo: string | null }[]>();
  for (const o of [...(os ?? []), ...(seguintes ?? [])]) {
    const ct = (o.sgp_contrato_id as string | null) ?? "";
    if (!ct) continue;
    const lista = porContrato.get(ct) ?? [];
    lista.push({
      sgp_os_id: o.sgp_os_id as string,
      criada_em: o.criada_em as string,
      motivo: (o.motivo as string | null) ?? null,
    });
    porContrato.set(ct, lista);
  }

  const linhas: OsLinha[] = [];
  for (const o of os ?? []) {
    const categoria = ehAtivacao(o.motivo as string) ? "ativacao" : ehSuporte(o.motivo as string) ? "suporte" : "outros";
    const encerrada =
      norm(o.status as string) === "encerrada" &&
      o.encerrada_em &&
      (o.encerrada_em as string) >= mes &&
      (o.encerrada_em as string) <= fim;

    // retorno <72h: outra OS do mesmo contrato criada até 72h após o
    // encerramento. A partir de set/2026 (decisão do gestor, 16/09), só
    // penaliza se a nova OS for QUEDA DE CONEXÃO (LOS / link loss / sem
    // acesso) — segundo roteador, troca de senha etc. são serviços comuns e
    // não julgam a qualidade da instalação. Agosto foi pago pela régua
    // antiga (qualquer motivo) e permanece como fechado.
    const soQuedaConexao = mes >= "2026-09-01";
    const ehQuedaConexao = (m: string | null) => {
      const n = norm(m);
      return n === "los" || n.includes("link loss") || n.includes("sem acesso");
    };
    let retornoOsId: string | null = null;
    if (encerrada && o.sgp_contrato_id) {
      const enc = Date.parse(o.encerrada_em as string);
      for (const outra of porContrato.get(o.sgp_contrato_id as string) ?? []) {
        if (outra.sgp_os_id === o.sgp_os_id) continue;
        if (soQuedaConexao && !ehQuedaConexao(outra.motivo)) continue;
        const dt = Date.parse(outra.criada_em) - enc;
        if (dt > 0 && dt <= 72 * 3600 * 1000) {
          retornoOsId = outra.sgp_os_id;
          break;
        }
      }
    }

    // gestão aprovou a OS apesar do retorno: volta a pontuar
    let retornoAprovadoOsId: string | null = null;
    if (retornoOsId && aprovadasSet.has(o.sgp_os_id as string)) {
      retornoAprovadoOsId = retornoOsId;
      retornoOsId = null;
    }

    // desde dez/2026: baixa do técnico + ocorrência encerrada pela Qualidade
    // (OS sem técnico cadastrado — suporte remoto do call center — não paga
    // a ninguém, então não aparece como pendência)
    const pendencia =
      encerrada && tecnicosDaOs(o.responsavel as string | null, o.auxiliares as string | null, cad).length > 0
      ? pendenciaValidacao(
          mes,
          { finalizadoPor: (o.finalizado_por as string | null) ?? null, checkin: (o.checkin as string | null) ?? null },
          statusOcorrencia.has(o.sgp_os_id as string) ? statusOcorrencia.get(o.sgp_os_id as string) : undefined
        )
      : null;

    // quem pontua nesta OS: responsável + auxiliares cadastrados
    const idsOs = tecnicosDaOs(o.responsavel as string | null, o.auxiliares as string | null, cad);

    const valorPorTecnico: Record<string, number> = {};
    if (encerrada && !retornoOsId && !pendencia && categoria !== "outros") {
      for (const id of idsOs) {
        const t = (tecnicos ?? []).find((x) => x.id === id)!;
        if (categoria === "ativacao") valorPorTecnico[id] = VALOR_ATIVACAO[t.unidade as string] ?? 0;
        else if (categoria === "suporte" && recebeSuporte(t)) valorPorTecnico[id] = VALOR_SUPORTE;
      }
    }

    linhas.push({
      id: o.id as string,
      sgpOsId: o.sgp_os_id as string,
      sgpContratoId: (o.sgp_contrato_id as string) ?? null,
      cliente: (o.cliente_nome as string) ?? null,
      pop: (o.pop as string) ?? null,
      motivo: (o.motivo as string) ?? null,
      tipo: (o.tipo as string) ?? null,
      status: (o.status as string) ?? null,
      criadaEm: (o.criada_em as string) ?? null,
      agendamento: (o.agendamento as string) ?? null,
      checkin: (o.checkin as string) ?? null,
      encerradaEm: (o.encerrada_em as string) ?? null,
      responsavel: (o.responsavel as string) ?? null,
      auxiliares: (o.auxiliares as string) ?? null,
      categoria,
      encerradaNoMes: Boolean(encerrada),
      finalizadoPor: (o.finalizado_por as string | null) ?? null,
      pendencia,
      retornoOsId,
      retornoAprovadoOsId,
      valorPorTecnico,
      tecnicoIds: idsOs,
    });
  }

  const resultado: ResultadoTecnico[] = (tecnicos ?? []).map((t) => {
    const eu = cad.find((c) => c.id === t.id)!;
    const minhas = linhas.filter((l) => tecnicosDaOs(l.responsavel, l.auxiliares, [eu]).length > 0);
    const encerradas = minhas.filter((l) => l.encerradaNoMes);
    // OS ainda sem validação (desde dez/2026) não conta como ativação/suporte
    const pendentes = encerradas.filter((l) => l.pendencia && l.categoria !== "outros");
    const valendo = encerradas.filter((l) => !l.pendencia);
    const ativacoes = valendo.filter((l) => l.categoria === "ativacao" && !l.retornoOsId).length;
    const suportes = recebeSuporte(t)
      ? valendo.filter((l) => l.categoria === "suporte" && !l.retornoOsId).length
      : 0;
    const anuladasLinhas = valendo.filter((l) => l.retornoOsId && l.categoria !== "outros");
    const anuladas = anuladasLinhas.length;
    // quanto os retornos custaram: o valor que a OS pagaria se não anulada
    const valorAnuladoRetorno = anuladasLinhas.reduce((s2, l) => {
      if (l.categoria === "ativacao") return s2 + (VALOR_ATIVACAO[t.unidade as string] ?? 0);
      if (l.categoria === "suporte" && recebeSuporte(t)) return s2 + VALOR_SUPORTE;
      return s2;
    }, 0);
    const calculada = linhas.reduce((s2, l) => s2 + (l.valorPorTecnico[t.id as string] ?? 0), 0);
    const aj = (ajustes ?? []).find((a) => a.tecnico_id === t.id);
    const comissao = aj
      ? aj.modo === "substituir"
        ? Number(aj.valor)
        : calculada + Number(aj.valor)
      : calculada;
    const tempos = encerradas
      .filter((l) => l.agendamento && l.encerradaEm)
      .map((l) => (Date.parse(l.encerradaEm!) - Date.parse(l.agendamento!)) / 3_600_000)
      .filter((h) => h >= 0 && h < 24 * 14);
    return {
      tecnicoId: t.id as string,
      nome: t.nome as string,
      unidade: t.unidade as string,
      recebeSuporte: recebeSuporte(t),
      foto: (t.foto_url as string | null) ?? null,
      ativacoes,
      suportes,
      outras: encerradas.length - ativacoes - suportes - anuladas - pendentes.length,
      anuladasRetorno: anuladas,
      pendentesValidacao: pendentes.length,
      valorAnuladoRetorno,
      comissao,
      ajuste: aj
        ? { modo: aj.modo as "somar" | "substituir", valor: Number(aj.valor), motivo: aj.motivo as string }
        : null,
      tempoMedioHoras: tempos.length ? tempos.reduce((s, h) => s + h, 0) / tempos.length : null,
    };
  });

  const encerradasTotal = linhas.filter((l) => l.encerradaNoMes);
  const valorAtivacoes = linhas
    .filter((l) => l.categoria === "ativacao")
    .reduce((s2, l) => s2 + Object.values(l.valorPorTecnico).reduce((a, v) => a + v, 0), 0);
  const valorSuportes = linhas
    .filter((l) => l.categoria === "suporte")
    .reduce((s2, l) => s2 + Object.values(l.valorPorTecnico).reduce((a, v) => a + v, 0), 0);
  const comissaoTotal = resultado.reduce((s2, t) => s2 + t.comissao, 0);
  return {
    competencia: mes,
    tecnicos: resultado.sort((a, b) => b.comissao - a.comissao || a.nome.localeCompare(b.nome)),
    linhas,
    totais: {
      encerradas: encerradasTotal.length,
      ativacoes: encerradasTotal.filter((l) => l.categoria === "ativacao" && !l.retornoOsId && !l.pendencia).length,
      suportes: encerradasTotal.filter((l) => l.categoria === "suporte" && !l.retornoOsId && !l.pendencia).length,
      anuladasRetorno: encerradasTotal.filter((l) => l.retornoOsId && l.categoria !== "outros" && !l.pendencia).length,
      pendentesValidacao: encerradasTotal.filter((l) => l.pendencia && l.categoria !== "outros").length,
      comissao: comissaoTotal,
      encerradasMesAnterior,
      quebra: {
        valorAtivacoes,
        valorSuportes,
        ajustes: comissaoTotal - valorAtivacoes - valorSuportes,
      },
      impactoRetornos: resultado.reduce((s2, t) => s2 + t.valorAnuladoRetorno, 0),
    },
    tendencia,
  };
}
