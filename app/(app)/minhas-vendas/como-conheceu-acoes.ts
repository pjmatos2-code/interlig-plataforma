"use server";

import { revalidatePath } from "next/cache";
import { exigirUsuario } from "@/lib/auth";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { normalizarComoConheceu, pedeComoConheceu } from "@/lib/vendas/como-conheceu";

/**
 * Grava "Como conheceu a Interlig" na venda. A agente só grava na própria
 * venda; gestor e supervisor, em qualquer uma. Guarda quem e quando. O sync
 * do SGP não lista estas colunas, então não as apaga.
 */
export async function salvarComoConheceu(contratoId: string, texto: string): Promise<{ erro?: string; ok?: string }> {
  const usuario = await exigirUsuario();
  if (!/^[0-9a-f-]{36}$/.test(contratoId)) return { erro: "Venda inválida." };
  const valor = normalizarComoConheceu(texto);
  if (!valor) return { erro: "Escreva de 2 a 300 caracteres." };

  const admin = criarClienteAdmin();
  const { data: c } = await admin
    .from("contratos")
    .select("id, vendedor_id, data_venda, data_assinatura")
    .eq("id", contratoId)
    .maybeSingle();
  if (!c) return { erro: "Venda não encontrada." };
  const gestao = ["gestor", "supervisor"].includes(usuario.perfil);
  if (!gestao && (!usuario.vendedor_id || c.vendedor_id !== usuario.vendedor_id)) return { erro: "Essa venda não é sua." };
  if (!pedeComoConheceu(c as { data_venda: string; data_assinatura: string | null }))
    return { erro: "O campo abre depois da assinatura do contrato." };

  const { error } = await admin
    .from("contratos")
    .update({ como_conheceu: valor, como_conheceu_em: new Date().toISOString(), como_conheceu_por: usuario.id })
    .eq("id", contratoId);
  if (error) return { erro: error.message };
  revalidatePath("/minhas-vendas");
  revalidatePath("/crm/[id]", "page");
  return { ok: "Salvo." };
}
