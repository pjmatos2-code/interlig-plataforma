import "server-only";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { PainelSgp } from "@/lib/sgp/painel";

/**
 * Ocorrências de atendimento do SGP (10/10/2026). Os chamados de suporte
 * (Acesso lento, Link loss, Luz alta, Sem acesso, Outros, Chamado Fortics),
 * a cobrança e os pedidos de cancelamento/retenção nascem como OCORRÊNCIA no
 * SGP — só parte vira OS. É o histórico que alimenta o risco de cancelamento.
 */

const br = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/**
 * Lê as ocorrências cadastradas de `de` até `ate` (aaaa-mm-dd; a data final
 * NÃO entra, como no relatório do painel) e espelha em ocorrencias_sgp.
 *
 * Desde 04/12/2026 pela API com token (o painel passou a exigir verificação
 * anti-robô). A API não traz o id do cliente nem a hora do encerramento:
 *  - o cliente vem do contrato já sincronizado (ou fica o que já estava);
 *  - a hora da criação já gravada pelo painel fica; nas novas sai do número
 *    da ocorrência (aammddhhmm — bate com o painel em ~75% até 1 minuto;
 *    algumas ficam horas antes, então é aproximada);
 *  - o encerramento traz só o dia: se o banco já tem a hora daquele dia, fica;
 *    senão usa a baixa da OS ligada no mesmo dia, ou o início do dia (nunca
 *    antes da criação).
 * O parâmetro `_painel` ficou só pela compatibilidade das chamadas antigas.
 */
export async function atualizarOcorrencias(
  de: string,
  ate: string,
  _painel?: PainelSgp
): Promise<{ ok: boolean; lidas: number; erro?: string }> {
  void _painel;
  try {
    const { conectarApiSgp, listarOcorrencias } = await import("@/lib/sgp/api-leitura");
    const api = await conectarApiSgp();
    // `ate` é exclusivo: a API recebe o dia anterior (inclusivo)
    const ateIncl = new Date(Date.parse(`${ate}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    if (ateIncl < de) return { ok: true, lidas: 0 };
    return await atualizarOcorrenciasDaLista(await listarOcorrencias(api, de, ateIncl));
  } catch (e) {
    return { ok: false, lidas: 0, erro: e instanceof Error ? e.message : String(e) };
  }
}

/** espelha em ocorrencias_sgp uma lista de ocorrências já lida da API */
export async function atualizarOcorrenciasDaLista(
  lista: import("@/lib/sgp/api-leitura").OcorrenciaApi[]
): Promise<{ ok: boolean; lidas: number; erro?: string }> {
  const admin = criarClienteAdmin();
  try {
    const { criadaPeloNumero } = await import("@/lib/sgp/api-leitura");
    const { carimboDirecionamento, TIPOS_DIRECIONAMENTO } = await import("@/lib/operacao/direcionamento");
    if (lista.length === 0) return { ok: true, lidas: 0 };

    // o que já está no banco (cliente e hora exata do encerramento lida antes pelo painel)
    const ids = lista.map((o) => String(o.id));
    type Antes = {
      sgp_cliente_id: string | null;
      criada_em: string | null;
      encerrada_em: string | null;
      responsavel: string | null;
      lido_em: string | null;
      direcionada_em: string | null;
      direcionada_para: string | null;
      direcionamento_origem: string | null;
    };
    const antes = new Map<string, Antes>();
    for (let i = 0; i < ids.length; i += 300) {
      const { data } = await admin
        .from("ocorrencias_sgp")
        .select("sgp_ocorrencia_id, sgp_cliente_id, criada_em, encerrada_em, responsavel, lido_em, direcionada_em, direcionada_para, direcionamento_origem")
        .in("sgp_ocorrencia_id", ids.slice(i, i + 300));
      for (const r of data ?? []) antes.set(String(r.sgp_ocorrencia_id), r as Antes);
    }
    // cliente pelo contrato
    const contratos = [...new Set(lista.map((o) => (o.contrato != null ? String(o.contrato) : "")).filter(Boolean))];
    const clienteDoContrato = new Map<string, string>();
    for (let i = 0; i < contratos.length; i += 300) {
      const { data } = await admin
        .from("contratos")
        .select("sgp_contrato_id, clientes(sgp_cliente_id)")
        .in("sgp_contrato_id", contratos.slice(i, i + 300));
      for (const r of data ?? []) {
        const cli = (r.clientes as unknown as { sgp_cliente_id: string | null } | null)?.sgp_cliente_id;
        if (cli) clienteDoContrato.set(String(r.sgp_contrato_id), String(cli));
      }
    }

    // hora exata da baixa das OS ligadas (os_tecnicas é lida antes, na mesma rotina)
    const osIds = [...new Set(lista.map((o) => (o.ordens_servicos ?? [])[0]?.id).filter((x) => x != null).map(String))];
    const baixaDaOs = new Map<string, string>();
    for (let i = 0; i < osIds.length; i += 300) {
      const { data } = await admin.from("os_tecnicas").select("sgp_os_id, encerrada_em").in("sgp_os_id", osIds.slice(i, i + 300));
      for (const r of data ?? []) if (r.encerrada_em) baixaDaOs.set(String(r.sgp_os_id), String(r.encerrada_em));
    }

    const instante = Date.now();
    const agora = new Date(instante).toISOString();
    const registros = lista.map((o) => {
      const id = String(o.id);
      const ja = antes.get(id);
      // hora já lida pelo painel fica; ocorrência nova: hora tirada do número
      const criada = ja?.criada_em ?? criadaPeloNumero(o.numero, o.data_cadastro);
      const diaFim = (o.data_finalizacao ?? "").slice(0, 10);
      let encerrada: string | null = null;
      if (diaFim) {
        if (ja?.encerrada_em && dataLocal(ja.encerrada_em) === diaFim) encerrada = ja.encerrada_em;
        else {
          const osId = (o.ordens_servicos ?? [])[0]?.id;
          const baixa = osId != null ? baixaDaOs.get(String(osId)) : undefined;
          encerrada = baixa && dataLocal(baixa) === diaFim ? baixa : `${diaFim}T00:00:00-03:00`;
          if (criada && Date.parse(encerrada) < Date.parse(criada)) encerrada = criada;
        }
      }
      const contrato = o.contrato != null ? String(o.contrato) : null;
      // hora do direcionamento ao gestor técnico, vista pelo acompanhamento (ver carimboDirecionamento)
      const carimbo = TIPOS_DIRECIONAMENTO.includes(o.tipo ?? "")
        ? carimboDirecionamento(ja, { responsavel: o.responsavel || null, criada_em: criada }, instante)
        : null;
      return {
        sgp_ocorrencia_id: id,
        sgp_contrato_id: contrato,
        sgp_cliente_id: (contrato && clienteDoContrato.get(contrato)) || ja?.sgp_cliente_id || null,
        tipo: o.tipo || null,
        metodo: o.metodo || null,
        status: o.status || null,
        criada_em: criada,
        encerrada_em: encerrada,
        usuario: o.usuario || null,
        responsavel: o.responsavel || null,
        pop: o.pop || null,
        sgp_os_id: (o.ordens_servicos ?? [])[0]?.id != null ? String((o.ordens_servicos ?? [])[0].id) : null,
        lido_em: agora,
        direcionada_em: carimbo?.em ?? ja?.direcionada_em ?? null,
        direcionada_para: carimbo?.para ?? ja?.direcionada_para ?? null,
        direcionamento_origem: carimbo?.origem ?? ja?.direcionamento_origem ?? null,
      };
    });
    for (let i = 0; i < registros.length; i += 500) {
      const { error } = await admin
        .from("ocorrencias_sgp")
        .upsert(registros.slice(i, i + 500), { onConflict: "sgp_ocorrencia_id" });
      if (error) return { ok: false, lidas: i, erro: error.message };
    }
    return { ok: true, lidas: registros.length };
  } catch (e) {
    return { ok: false, lidas: 0, erro: e instanceof Error ? e.message : String(e) };
  }
}

/** dia (aaaa-mm-dd) de um instante, no fuso do SGP */
const dataLocal = (iso: string) => new Date(Date.parse(iso) - 3 * 3_600_000).toISOString().slice(0, 10);

/** id do setor "Infraestrutura" no SGP (lista de setores do relatório de ocorrências, 23/11/2026) */
export const SETOR_INFRAESTRUTURA_SGP = "14";

/**
 * Marca as ocorrências do setor Infraestrutura (23/11/2026): o relatório do SGP
 * não traz a coluna do setor, então lê só os ids filtrados pelo setor e grava
 * setor_sgp. As que saíram do setor no intervalo voltam a ficar sem marca.
 * Só leitura no SGP. de/ateExclusivo em aaaa-mm-dd (a data final não entra).
 */
export async function marcarSetorInfraestrutura(_de?: string, _ateExclusivo?: string): Promise<{ ok: boolean; marcadas: number; erro?: string }> {
  void _de;
  void _ateExclusivo;
  // Desde 04/12/2026 pela API: o setor da ocorrência é o da OS ligada a ela
  // (conferido com as 37 marcadas pelo painel: 37 de 37). A lista de OS
  // abertas leva ~30 s, então é lida no máximo 1x por hora; as encerradas de
  // ontem e hoje são marcadas a cada leitura de OS (completarOsEncerradas).
  const admin = criarClienteAdmin();
  try {
    const { data: cfgRow } = await admin.from("integracoes_config").select("config").eq("sistema", "sgp").maybeSingle();
    const ultima = ((cfgRow?.config ?? {}) as Record<string, unknown>).setor_os_abertas_lido_em as string | undefined;
    if (ultima && Date.now() - Date.parse(ultima) < 60 * 60_000) return { ok: true, marcadas: 0 };
    await admin.rpc("mesclar_config", { p_sistema: "sgp", p_patch: { setor_os_abertas_lido_em: new Date().toISOString() } });
    const { conectarApiSgp, listarOsAbertasComSetor, marcarSetorPelasOs } = await import("@/lib/sgp/api-leitura");
    const abertas = await listarOsAbertasComSetor(await conectarApiSgp());
    return { ok: true, marcadas: await marcarSetorPelasOs(abertas) };
  } catch (e) {
    return { ok: false, marcadas: 0, erro: e instanceof Error ? e.message : String(e) };
  }
}
