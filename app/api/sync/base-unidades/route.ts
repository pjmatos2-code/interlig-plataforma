import { NextResponse } from "next/server";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { relogioSantarem } from "@/lib/sync/agenda";

export const dynamic = "force-dynamic";
// a lista de contratos ativos da API do SGP leva ~90 s (sem paginação)
export const maxDuration = 300;

/**
 * Base das unidades pela API do SGP (lib/sgp/base-unidades-api.ts), 1x por
 * dia de madrugada: cron às 00:05 e, se falhar, 00:35 de Santarém
 * (vercel.json). Fora da madrugada não lê — à tarde o número pegaria o corte
 * do dia pela metade. Mesma autenticação do /api/sync (CRON_SECRET).
 */
export async function GET(request: Request) {
  const segredo = process.env.CRON_SECRET;
  if (segredo && request.headers.get("authorization") !== `Bearer ${segredo}`) {
    return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  }
  const agora = Date.now();
  const { hora, dia } = relogioSantarem(agora);
  if (hora >= 6) return NextResponse.json({ resultado: "fora_da_madrugada" });

  const admin = criarClienteAdmin();
  const { data: cfgRow } = await admin.from("integracoes_config").select("config").eq("sistema", "sgp").maybeSingle();
  const cfg = (cfgRow?.config ?? {}) as Record<string, unknown>;
  if (cfg.base_unidades_api_dia === dia) return NextResponse.json({ resultado: "ja_lida_hoje" });

  const ini = Date.now();
  const { atualizarBaseUnidadesApi } = await import("@/lib/sgp/base-unidades-api");
  const r = await atualizarBaseUnidadesApi(agora);
  if (r.ok) await admin.rpc("mesclar_config", { p_sistema: "sgp", p_patch: { base_unidades_api_dia: dia } });
  await admin.from("sync_runs").insert({
    entidade: "crescimento_base",
    iniciado_em: new Date(ini).toISOString(),
    finalizado_em: new Date().toISOString(),
    registros: r.gravados,
    status: r.ok ? "sucesso" : "erro",
    erro: r.ok ? null : r.erro ?? "falhou",
  });
  console.log("base das unidades (API):", r.ok ? r.resumo : r.erro, `${((Date.now() - ini) / 1000).toFixed(1)} s`);
  return NextResponse.json(r, { status: r.ok ? 200 : 500 });
}

export const POST = GET;
