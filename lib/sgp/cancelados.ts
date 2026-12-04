import "server-only";
import { criarClienteAdmin } from "@/lib/supabase/admin";

/**
 * Cancelamentos oficiais (10/10/2026). A API da URA não informa QUANDO o
 * contrato foi cancelado — o sync carimba a data em que percebeu a mudança, e
 * antes carimbava a data da venda. Esta rotina lê os cancelamentos do SGP e
 * corrige data e motivo em `contratos`, guardando também a situação anterior
 * (Ativo = pediu para sair; Suspenso = débito).
 *
 * Desde 04/12/2026 pela API com token (o relatório "Contratos Cancelados" do
 * painel passou a exigir verificação anti-robô): a lista de contratos por data
 * de alteração traz o status, a data/hora do status e o motivo. Conferido com
 * o relatório de novembro: 216 de 217 com a mesma data e o mesmo motivo.
 * A API não traz a situação anterior nem quem cancelou: a situação anterior é
 * a que a plataforma ainda tem do contrato (o acompanhamento de 5 em 5 min lê
 * os cancelamentos do dia antes da varredura de contratos mudar o status);
 * o que já estava gravado não é apagado.
 */

const somarDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const STATUS_PLATAFORMA: Record<string, string> = { ativo: "Ativo", suspenso: "Suspenso", inativo: "Inativo", novo: "Novo" };

/** de/ate em aaaa-mm-dd (inclusivos); o período é lido em trechos de até 30 dias (limite da API) */
export async function atualizarCancelamentos(
  de: string,
  ate: string,
  _painel?: unknown
): Promise<{ ok: boolean; lidos: number; corrigidos: number; erro?: string }> {
  void _painel;
  const admin = criarClienteAdmin();
  try {
    const { conectarApiSgp, listarContratosAlterados } = await import("@/lib/sgp/api-leitura");
    const api = await conectarApiSgp();
    const lidos: import("@/lib/sgp/api-leitura").ContratoApi[] = [];
    for (let ini = de; ini <= ate; ) {
      const fimTrecho = somarDias(ini, 29) < ate ? somarDias(ini, 29) : ate;
      lidos.push(...(await listarContratosAlterados(api, ini, fimTrecho)));
      ini = somarDias(fimTrecho, 1);
    }
    const linhas = lidos
      .filter((c) => /cancelad/i.test(c.status ?? "") && c.data_status && c.data_status.slice(0, 10) >= de && c.data_status.slice(0, 10) <= ate)
      .map((c) => ({ contrato: String(c.id_contrato), data: c.data_status!.slice(0, 10), motivo: (c.motivo_status ?? "").trim(), cliente: (c.nome ?? "").trim() }));

    // o que já está gravado (situação anterior e usuário do relatório antigo) e o status atual na plataforma
    const ids0 = [...new Set(linhas.map((l) => l.contrato))];
    const gravado = new Map<string, { status_anterior: string | null; usuario: string | null }>();
    const statusAtual = new Map<string, string>();
    for (let i = 0; i < ids0.length; i += 300) {
      const parte = ids0.slice(i, i + 300);
      const [{ data: ja }, { data: cts }] = await Promise.all([
        admin.from("cancelamentos_sgp").select("sgp_contrato_id, data_cancelamento, status_anterior, usuario").in("sgp_contrato_id", parte),
        admin.from("contratos").select("sgp_contrato_id, status").in("sgp_contrato_id", parte),
      ]);
      for (const r of ja ?? []) gravado.set(`${r.sgp_contrato_id}|${r.data_cancelamento}`, r as { status_anterior: string | null; usuario: string | null });
      for (const c of cts ?? []) statusAtual.set(String(c.sgp_contrato_id), String(c.status ?? ""));
    }
    const agora = new Date().toISOString();
    const registros = linhas.map((l) => {
      const ja = gravado.get(`${l.contrato}|${l.data}`);
      const naPlataforma = STATUS_PLATAFORMA[(statusAtual.get(l.contrato) ?? "").toLowerCase()] ?? null;
      return {
        sgp_contrato_id: l.contrato,
        data_cancelamento: l.data,
        motivo: l.motivo || null,
        usuario: ja?.usuario ?? null,
        status_anterior: ja?.status_anterior ?? naPlataforma,
        cliente: l.cliente || null,
        lido_em: agora,
      };
    });
    for (let i = 0; i < registros.length; i += 500) {
      const { error } = await admin
        .from("cancelamentos_sgp")
        .upsert(registros.slice(i, i + 500), { onConflict: "sgp_contrato_id,data_cancelamento" });
      if (error) return { ok: false, lidos: linhas.length, corrigidos: 0, erro: error.message };
    }

    // o cancelamento mais recente de cada contrato (pode ter sido reativado e
    // cancelado de novo) — só corrige quem está cancelado HOJE na plataforma
    const ultimo = new Map<string, (typeof registros)[number]>();
    for (const r of registros) {
      const a = ultimo.get(r.sgp_contrato_id);
      if (!a || r.data_cancelamento > a.data_cancelamento) ultimo.set(r.sgp_contrato_id, r);
    }
    const ids = [...ultimo.keys()];
    let corrigidos = 0;
    for (let i = 0; i < ids.length; i += 300) {
      const { data: cts, error } = await admin
        .from("contratos")
        .select("id, sgp_contrato_id, data_venda, data_cancelamento, motivo_cancelamento")
        .eq("status", "cancelado")
        .in("sgp_contrato_id", ids.slice(i, i + 300));
      if (error) return { ok: false, lidos: linhas.length, corrigidos, erro: error.message };
      for (const c of cts ?? []) {
        const r = ultimo.get(c.sgp_contrato_id as string)!;
        // um cancelamento mais novo já registrado (fora deste período) vale mais
        if (c.data_cancelamento && (c.data_cancelamento as string) > r.data_cancelamento && (c.data_cancelamento as string) > ate) continue;
        // o banco exige cancelamento ≥ venda (contrato refeito com data nova)
        if (r.data_cancelamento < (c.data_venda as string)) continue;
        const motivo = r.motivo ?? (c.motivo_cancelamento as string | null);
        if (c.data_cancelamento === r.data_cancelamento && c.motivo_cancelamento === motivo) continue;
        const { error: e2 } = await admin
          .from("contratos")
          .update({ data_cancelamento: r.data_cancelamento, motivo_cancelamento: motivo })
          .eq("id", c.id as string);
        if (e2) {
          console.error(`cancelamento ${c.sgp_contrato_id}:`, e2.message);
          continue;
        }
        corrigidos++;
      }
    }
    return { ok: true, lidos: linhas.length, corrigidos };
  } catch (e) {
    return { ok: false, lidos: 0, corrigidos: 0, erro: e instanceof Error ? e.message : String(e) };
  }
}
