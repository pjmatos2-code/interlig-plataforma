import { NextResponse } from "next/server";
import { exigirUsuario } from "@/lib/auth";
import { criarClienteServidor } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Motivos de não conversão para o filtro da exportação (29/12/2026): todos
 * os ativos e, dos inativos, só os que têm ticket fechado no período (ex.:
 * "Sem resposta" em tickets antigos).
 */
export async function GET(req: Request) {
  await exigirUsuario();
  const { searchParams } = new URL(req.url);
  const valida = (v: string | null) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? "") ? v! : null);
  const de = valida(searchParams.get("de"));
  const ate = valida(searchParams.get("ate"));
  const supabase = criarClienteServidor();
  const { data: motivos } = await supabase.from("motivos_nao_conversao").select("id, nome, ativo").order("ordem");
  const inativos = (motivos ?? []).filter((m) => !m.ativo);
  const comTicket = new Set<string>();
  if (de && ate && inativos.length) {
    await Promise.all(
      inativos.map(async (m) => {
        const { count } = await supabase
          .from("tickets")
          .select("id", { count: "exact", head: true })
          .eq("motivo_id", m.id)
          .gte("fechado_em", `${de}T00:00:00`)
          .lte("fechado_em", `${ate}T23:59:59`);
        if (count) comTicket.add(m.id as string);
      })
    );
  }
  return NextResponse.json({
    motivos: (motivos ?? [])
      .filter((m) => m.ativo || comTicket.has(m.id as string))
      .map((m) => ({ id: m.id as string, nome: String(m.nome), ativo: Boolean(m.ativo) })),
  });
}
