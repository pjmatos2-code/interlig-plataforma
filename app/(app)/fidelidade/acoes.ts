"use server";

import { revalidatePath } from "next/cache";
import { exigirPerfilAtendimento } from "@/lib/auth";
import { passoFidelidadeApi } from "@/lib/sgp/fidelidade-api";

/**
 * Desde 07/12/2026 pela API do SGP: a base inteira leva ~8 min, então cada
 * clique lê uma parte (~1 min e meio) e continua de onde parou — a mesma
 * leitura que a rotina da madrugada faz sozinha.
 */
export async function atualizarFidelidadeAgora(): Promise<{ erro?: string; ok?: string }> {
  await exigirPerfilAtendimento(["gestor", "direcao", "agente_atendimento"]);
  const r = await passoFidelidadeApi(110_000, true);
  revalidatePath("/fidelidade", "layout"); // inclui a lista de clientes
  revalidatePath("/meu-painel");
  if (!r.ok) return { erro: `A leitura do SGP falhou (${r.progresso ?? 0}% lido): ${r.erro}. Clique de novo para continuar.` };
  if (r.concluida) return { ok: "Atualizado com o SGP." };
  if (r.parado) return { ok: `A leitura já está em andamento (${r.progresso ?? 0}% da base). Aguarde 1 minuto e clique de novo.` };
  return { ok: `Lendo o SGP: ${r.progresso ?? 0}% da base. Clique de novo para continuar — os números mudam quando a leitura terminar.` };
}
