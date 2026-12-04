import "server-only";
import { criarClienteAdmin } from "@/lib/supabase/admin";

/**
 * Acompanhamento do SGP de 5 em 5 minutos, pela API com token (04/12/2026).
 *
 * O painel do SGP (que passou a exigir verificação anti-robô no login)
 * guardava o HISTÓRICO de cada OS e ocorrência: hora do check-in, quem deu a
 * baixa, quando a ocorrência foi para o gestor técnico. A API mostra só o
 * estado ATUAL — então a plataforma olha com frequência e anota o momento em
 * que cada mudança aparece:
 *
 *  - check-in: OS "Em execução" no SGP é OS com check-in do técnico (antes da
 *    troca, 13 de 13 em execução tinham check-in; 5 de 1006 abertas). A
 *    primeira vez que a OS aparece em execução vira o check-in (±5 min).
 *  - quem deu a baixa: as OS encerradas hoje são lidas aqui, e o "finalizado
 *    por" da primeira leitura depois da baixa fica (ver gravarOsApi).
 *  - direcionamento ao gestor técnico: ocorrências de instalação dos últimos
 *    20 dias (ver carimboDirecionamento).
 *  - cancelamentos do dia, com a situação anterior que a plataforma ainda tem.
 *
 * Só rotas de listagem; nada é alterado no SGP. ~7 s por vez (~16 s quando
 * lê os cancelamentos).
 */
export async function acompanharSgp(): Promise<{ ok: boolean; registros: number; erro?: string }> {
  const admin = criarClienteAdmin();
  try {
    const { conectarApiSgp, listarOs, listarOcorrencias, diaSantarem } = await import("@/lib/sgp/api-leitura");
    const { gravarOsApi } = await import("@/lib/sgp/os");
    const api = await conectarApiSgp();
    const hoje = diaSantarem(0);

    // 1. OS em execução + encerradas hoje
    const emExecucao = await listarOs(api, { status: 2 });
    const encerradasHoje = await listarOs(api, { data_finalizacao_inicio: hoje, data_finalizacao_fim: hoje });
    const os = await gravarOsApi([...emExecucao, ...encerradasHoje]);
    if (!os.ok) throw new Error(`OS: ${os.erro}`);

    // check-in = primeira vez vista em execução (só onde ainda não tem)
    const ids = emExecucao.map((o) => String(o.id));
    let checkins = 0;
    for (let i = 0; i < ids.length; i += 300) {
      const { data, error } = await admin
        .from("os_tecnicas")
        .update({ checkin: new Date().toISOString() })
        .in("sgp_os_id", ids.slice(i, i + 300))
        .is("checkin", null)
        .select("sgp_os_id");
      if (error) throw new Error(error.message);
      checkins += data?.length ?? 0;
    }

    // 2. ocorrências de instalação dos últimos 20 dias (direcionamento ao gestor)
    const { atualizarOcorrenciasDaLista } = await import("@/lib/sgp/ocorrencias");
    const instalacoes = await listarOcorrencias(api, diaSantarem(-20), hoje, { tipo: [TIPO_INSTALACAO_SGP] });
    const oc = await atualizarOcorrenciasDaLista(instalacoes);
    if (!oc.ok) throw new Error(`ocorrências: ${oc.erro}`);

    // 3. cancelamentos do dia: a situação anterior (ativo/suspenso) sai da
    // plataforma antes de a varredura de contratos trocar o status
    // (~9 s: lida no máximo a cada 15 min)
    let cancelados = 0;
    const { data: cfgRow } = await admin.from("integracoes_config").select("config").eq("sistema", "sgp").maybeSingle();
    const ultima = ((cfgRow?.config ?? {}) as Record<string, unknown>).cancelamentos_dia_lido_em as string | undefined;
    if (!ultima || Date.now() - Date.parse(ultima) >= 15 * 60_000) {
      await admin.rpc("mesclar_config", { p_sistema: "sgp", p_patch: { cancelamentos_dia_lido_em: new Date().toISOString() } });
      const { atualizarCancelamentos } = await import("@/lib/sgp/cancelados");
      const canc = await atualizarCancelamentos(hoje, hoje);
      if (!canc.ok) throw new Error(`cancelamentos: ${canc.erro}`);
      cancelados = canc.lidos;
    }

    return { ok: true, registros: os.lidas + checkins + oc.lidas + cancelados };
  } catch (e) {
    return { ok: false, registros: 0, erro: e instanceof Error ? e.message : String(e) };
  }
}

/** id do tipo "Operacional - Instalação equipamento" no SGP (lista de tipos da API, 04/12/2026) */
export const TIPO_INSTALACAO_SGP = 14;
