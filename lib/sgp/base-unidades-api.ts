import "server-only";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { montarBaseUnidades, type ContratoBase } from "@/lib/sgp/base-unidades-conta";

/**
 * Base das unidades pela API com token (04/12/2026), no lugar do relatório
 * Crescimento do painel do SGP (que passou a exigir verificação anti-robô).
 *
 * Conferido em 04/12 contra o relatório lido à 00:01 do mesmo dia:
 *  - ativos + suspensos batem nas três unidades (diferença de até 1) depois de
 *    desfazer as ativações e os cancelamentos do dia — o corte das 09h só move
 *    contratos de ativo para suspenso;
 *  - novos = contratos ativados no mês (dez 01–03: 28/2/4, iguais);
 *  - cancelados no mês = só os que estavam ativos ou suspensos (nov Altamira:
 *    160 x 158; a API também traz 13 que nunca foram ativados).
 *
 * A API não guarda o status de dias passados: só o mês corrente é escrito, e
 * a leitura é de madrugada (00:05 de Santarém), como a do relatório — o dia de
 * referência é ONTEM e o número não pega o corte do dia pela metade. Meses
 * fechados ficam como o relatório deixou.
 */
export async function atualizarBaseUnidadesApi(
  agora = Date.now()
): Promise<{ ok: boolean; gravados: number; mes?: string; resumo?: string; erro?: string }> {
  const admin = criarClienteAdmin();
  try {
    const { conectarApiSgp, listarContratosPorStatus, listarContratosAlterados, diaSantarem } = await import("@/lib/sgp/api-leitura");
    const ref = diaSantarem(-1, agora);
    const mes = `${ref.slice(0, 8)}01`;
    const mesAnterior = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 2, 1)).toISOString().slice(0, 10);

    // a lista de ativos leva ~90 s e a API não pagina: uma tentativa, com folga
    const api = await conectarApiSgp({ timeoutMs: 200_000, tentativas: 1 });
    const [ativos, suspensos, alterados] = await Promise.all([
      listarContratosPorStatus(api, 1),
      listarContratosPorStatus(api, 4),
      listarContratosAlterados(api, mes, ref),
    ]);

    // situação anterior dos cancelados do mês (gravada pela leitura de cancelamentos)
    const idsCancelados = alterados
      .filter((c) => c.status === "Cancelado" && String(c.data_status ?? "").slice(0, 10) >= mes && String(c.data_status ?? "").slice(0, 10) <= ref)
      .map((c) => String(c.id_contrato));
    const statusAnterior = new Map<string, string | null>();
    const ativadosNaPlataforma = new Set<string>();
    for (let i = 0; i < idsCancelados.length; i += 300) {
      const fatia = idsCancelados.slice(i, i + 300);
      const { data: canc, error: e1 } = await admin.from("cancelamentos_sgp").select("sgp_contrato_id, status_anterior").in("sgp_contrato_id", fatia);
      if (e1) throw new Error(e1.message);
      for (const r of canc ?? []) statusAnterior.set(String(r.sgp_contrato_id), (r.status_anterior as string | null) ?? null);
      const { data: ctr, error: e2 } = await admin.from("contratos").select("sgp_contrato_id").in("sgp_contrato_id", fatia).not("data_ativacao", "is", null);
      if (e2) throw new Error(e2.message);
      for (const r of ctr ?? []) ativadosNaPlataforma.add(String(r.sgp_contrato_id));
    }

    // novos = ativados no mês, pela unidade (POP) da plataforma
    const { data: pops } = await admin.from("pops").select("id, nome");
    const nomePop = new Map((pops ?? []).map((p) => [String(p.id), String(p.nome)]));
    const { data: ativ, error: e3 } = await admin
      .from("contratos")
      .select("pop_id")
      .gte("data_ativacao", mes)
      .lte("data_ativacao", ref)
      .range(0, 19_999);
    if (e3) throw new Error(e3.message);
    const novos: Record<string, number> = {};
    for (const r of ativ ?? []) {
      const u = nomePop.get(String(r.pop_id));
      if (u) novos[u] = (novos[u] ?? 0) + 1;
    }

    const { data: anteriores } = await admin.from("crescimento_base").select("mes, unidade, ativos, cancelados_acum").in("mes", [mesAnterior, mes]);
    const acumAnterior: Record<string, number> = {};
    const acumAtual: Record<string, number> = {};
    const ativosAntes: Record<string, number> = {};
    for (const r of anteriores ?? []) {
      const alvo = String(r.mes).slice(0, 10) === mes ? acumAtual : acumAnterior;
      alvo[r.unidade as string] = Number(r.cancelados_acum ?? 0);
      if (String(r.mes).slice(0, 10) === mesAnterior) ativosAntes[r.unidade as string] = Number(r.ativos ?? 0);
    }

    const linhas = montarBaseUnidades({
      mes,
      ref,
      ativos: ativos as ContratoBase[],
      suspensos: suspensos as ContratoBase[],
      alterados: alterados as ContratoBase[],
      statusAnterior,
      ativadosNaPlataforma,
      novos,
      acumAnterior,
      acumAtual,
    });

    // proteção do número oficial: resposta incompleta da API não sobrescreve
    for (const l of linhas) {
      const antes = ativosAntes[l.unidade];
      if (!l.ativos || (antes && l.ativos < antes * 0.9)) {
        throw new Error(`${l.unidade}: ${l.ativos} ativos pela API (mês anterior ${antes ?? "?"}) — resposta incompleta? nada gravado`);
      }
    }

    const atualizado_em = new Date().toISOString();
    const { error } = await admin.from("crescimento_base").upsert(linhas.map((l) => ({ ...l, atualizado_em })));
    if (error) throw new Error(error.message);
    return {
      ok: true,
      gravados: linhas.length,
      mes,
      resumo: linhas.map((l) => `${l.unidade}: ${l.ativos} ativos, ${l.suspensos} suspensos, ${l.novos} novos, ${l.cancelados_mes} cancelados`).join("; "),
    };
  } catch (e) {
    return { ok: false, gravados: 0, erro: e instanceof Error ? e.message : String(e) };
  }
}
