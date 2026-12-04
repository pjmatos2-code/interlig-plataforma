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
  const admin = criarClienteAdmin();
  try {
    const { conectarApiSgp, listarOcorrencias, criadaPeloNumero } = await import("@/lib/sgp/api-leitura");
    const api = await conectarApiSgp();
    // `ate` é exclusivo: a API recebe o dia anterior (inclusivo)
    const ateIncl = new Date(Date.parse(`${ate}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    if (ateIncl < de) return { ok: true, lidas: 0 };
    const lista = await listarOcorrencias(api, de, ateIncl);
    if (lista.length === 0) return { ok: true, lidas: 0 };

    // o que já está no banco (cliente e hora exata do encerramento lida antes pelo painel)
    const ids = lista.map((o) => String(o.id));
    const antes = new Map<string, { sgp_cliente_id: string | null; criada_em: string | null; encerrada_em: string | null }>();
    for (let i = 0; i < ids.length; i += 300) {
      const { data } = await admin
        .from("ocorrencias_sgp")
        .select("sgp_ocorrencia_id, sgp_cliente_id, criada_em, encerrada_em")
        .in("sgp_ocorrencia_id", ids.slice(i, i + 300));
      for (const r of data ?? []) antes.set(String(r.sgp_ocorrencia_id), r as { sgp_cliente_id: string | null; criada_em: string | null; encerrada_em: string | null });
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

    const agora = new Date().toISOString();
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
export async function marcarSetorInfraestrutura(de: string, ateExclusivo: string): Promise<{ ok: boolean; marcadas: number; erro?: string }> {
  const admin = criarClienteAdmin();
  try {
    const { data: cfgRow } = await admin.from("integracoes_config").select("config").eq("sistema", "sgp").maybeSingle();
    const cfg = (cfgRow?.config ?? {}) as Record<string, string>;
    if (!cfg.painel_usuario || !cfg.painel_senha) return { ok: false, marcadas: 0, erro: "credencial do painel do SGP não configurada" };
    const painel = new PainelSgp(String(cfg.base_url ?? "").replace(/\/+$/, "").replace(/\/admin$/, ""), cfg.painel_usuario, cfg.painel_senha);
    const ids = await painel.idsOcorrenciasDoSetor(SETOR_INFRAESTRUTURA_SGP, br(de), br(ateExclusivo));
    const ini = `${de}T00:00:00-03:00`;
    const fim = `${ateExclusivo}T00:00:00-03:00`;
    // tira a marca de quem saiu do setor no intervalo
    const { data: marcadas } = await admin.from("ocorrencias_sgp").select("sgp_ocorrencia_id").eq("setor_sgp", "Infraestrutura").gte("criada_em", ini).lt("criada_em", fim);
    const sairam = (marcadas ?? []).map((m) => String(m.sgp_ocorrencia_id)).filter((id) => !ids.includes(id));
    if (sairam.length) await admin.from("ocorrencias_sgp").update({ setor_sgp: null }).in("sgp_ocorrencia_id", sairam);
    for (let i = 0; i < ids.length; i += 300) {
      const { error } = await admin.from("ocorrencias_sgp").update({ setor_sgp: "Infraestrutura" }).in("sgp_ocorrencia_id", ids.slice(i, i + 300));
      if (error) return { ok: false, marcadas: i, erro: error.message };
    }
    return { ok: true, marcadas: ids.length };
  } catch (e) {
    return { ok: false, marcadas: 0, erro: e instanceof Error ? e.message : String(e) };
  }
}
