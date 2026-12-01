"use server";

import { revalidatePath } from "next/cache";
import { exigirPerfil } from "@/lib/auth";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import type { Coluna } from "@/lib/recolhimento/regras";

export type Resultado = { erro?: string; ok?: string };

const COLUNAS_VALIDAS: Coluna[] = ["direcionada", "recolhido", "reativado", "nao_recolhido"];

/**
 * A retenção confirma o desfecho da OS de recolhimento movendo o card. Só o
 * que está confirmado aqui conta na comissão do agente; voltar para
 * "Direcionadas" desfaz a decisão.
 */
export async function moverCard(sgpOsId: string, coluna: Coluna, observacao?: string): Promise<Resultado> {
  const usuario = await exigirPerfil(["gestor", "agente_retencao"]);
  if (!sgpOsId || !COLUNAS_VALIDAS.includes(coluna)) return { erro: "Movimento inválido." };
  const voltar = coluna === "direcionada";
  const { data, error } = await criarClienteAdmin()
    .from("recolhimento_os")
    .update({
      coluna,
      decidido_por: voltar ? null : usuario.id,
      decidido_em: voltar ? null : new Date().toISOString(),
      observacao: voltar ? null : observacao?.trim() || null,
    })
    .eq("sgp_os_id", sgpOsId)
    .select("sgp_os_id");
  if (error) return { erro: error.message };
  if (!data?.length) return { erro: "OS não encontrada no quadro." };
  revalidatePath("/retencao/recolhimento");
  return { ok: voltar ? "Decisão desfeita." : "Card movido." };
}

/** relê do SGP as OS de recolhimento (abertas + encerradas nos últimos 45 dias) */
export async function atualizarDoSgp(): Promise<Resultado> {
  await exigirPerfil(["gestor", "agente_retencao"]);
  const { sincronizarRecolhimento } = await import("@/lib/sgp/os");
  const r = await sincronizarRecolhimento();
  if (!r.ok) return { erro: `SGP: ${r.erro ?? "falhou"}` };
  const { registrarDirecionadas } = await import("@/lib/recolhimento/dados");
  const novas = await registrarDirecionadas();
  revalidatePath("/retencao/recolhimento");
  return { ok: `${r.lidas} OS lidas do SGP${novas ? ` · ${novas} nova(s) no quadro` : ""}.` };
}
