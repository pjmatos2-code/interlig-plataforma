"use server";

import { revalidatePath } from "next/cache";
import { ehAgenteCrm } from "@/lib/tipos";
import { redirect } from "next/navigation";
import { exigirUsuario, exigirPerfil } from "@/lib/auth";
import { criarClienteServidor } from "@/lib/supabase/server";
import { registrarLogMeuDia } from "@/lib/meu-dia/log";
import {
  normalizarCpf,
  normalizarTelefone,
  podeReabrir,
} from "@/lib/indicadores/crm";

export type EstadoAcao = {
  erro?: string;
  ok?: boolean;
  /** ticket aberto já existente para o mesmo telefone/CPF (anti-duplicidade) */
  ticketExistenteId?: string;
  /** ticket fechado há ≤30 dias que pode ser reaberto */
  ticketReabrivelId?: string;
};

function revalidar() {
  revalidatePath("/crm");
}

// ---------------------------------------------------------------------------
// Criação manual (PRD 3.9): formulário de 20 segundos + anti-duplicidade
// ---------------------------------------------------------------------------
export async function criarTicket(_e: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const usuario = await exigirUsuario();
  const supabase = criarClienteServidor();

  const nome = String(dados.get("cliente_nome") ?? "").trim();
  const telefone = String(dados.get("telefone") ?? "").trim();
  const cpf = String(dados.get("cpf") ?? "").trim();
  const email = String(dados.get("email") ?? "").trim().toLowerCase();
  const forcar = dados.get("forcar") === "sim";
  // venda externa: lead sondado na rua entra direto no funil Pré-Cadastro
  const preCadastro = dados.get("modo") === "pre_cadastro";

  if (!nome) return { erro: "Informe o nome do cliente." };
  if (!telefone && !cpf) return { erro: "Informe telefone ou CPF (obrigatório para reconciliar com o SGP)." };

  // ---------- anti-duplicidade ----------
  if (!forcar) {
    const tel = normalizarTelefone(telefone);
    const doc = normalizarCpf(cpf);
    const { data: candidatos } = await supabase
      .from("tickets")
      .select("id, etapa, desfecho, fechado_em, telefone, cpf")
      .order("criado_em", { ascending: false })
      .limit(500);

    const agora = new Date().toISOString();
    for (const t of candidatos ?? []) {
      const mesmoContato =
        (tel && normalizarTelefone(t.telefone) === tel) ||
        (doc && normalizarCpf(t.cpf) === doc);
      if (!mesmoContato) continue;
      if (t.etapa !== "fechado") return { ticketExistenteId: t.id };
      if (podeReabrir(t, agora)) return { ticketReabrivelId: t.id };
    }
  }

  // vendedora cria para si; supervisor/gestor podem deixar "não atribuído"
  const vendedorForm = String(dados.get("vendedor_id") ?? "");
  const vendedorId =
    ehAgenteCrm(usuario.perfil) ? usuario.vendedor_id : vendedorForm || null;

  let popId = usuario.pop_id;
  if (vendedorId) {
    const { data: v } = await supabase
      .from("vendedores").select("pop_id").eq("id", vendedorId).maybeSingle();
    popId = v?.pop_id ?? popId;
  }

  const { data: novo, error } = await supabase
    .from("tickets")
    .insert({
      origem_criacao: "manual",
      cliente_nome: nome,
      telefone: telefone || null,
      cpf: cpf || null,
      email: email || null,
      vendedor_id: vendedorId,
      pop_id: popId,
      etapa: preCadastro ? "pre_cadastro" : "novo",
    })
    .select("id")
    .single();

  if (error) return { erro: `Não foi possível criar: ${error.message}` };
  revalidar();
  redirect(`/crm/${novo.id}`);
}

// ---------------------------------------------------------------------------
// Etapas, notas, follow-up, reatribuição
// ---------------------------------------------------------------------------
const ETAPAS_ABERTAS = ["novo", "em_atendimento", "aguardando"]; // "proposta" virou a coluna Não convertido (24/09)

export async function mudarEtapa(ticketId: string, etapa: string): Promise<EstadoAcao> {
  await exigirUsuario();
  if (!ETAPAS_ABERTAS.includes(etapa))
    return { erro: "Para fechar, use o fechamento com desfecho." };
  const supabase = criarClienteServidor();
  const { error } = await supabase.from("tickets").update({ etapa }).eq("id", ticketId);
  if (error) return { erro: error.message };
  revalidar();
  revalidatePath(`/crm/${ticketId}`);
  return { ok: true };
}

export async function adicionarNota(_e: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const usuario = await exigirUsuario();
  const ticketId = String(dados.get("ticket_id") ?? "");
  const texto = String(dados.get("texto") ?? "").trim();
  if (!texto) return { erro: "Escreva a nota." };

  const supabase = criarClienteServidor();
  const { error } = await supabase.from("ticket_eventos").insert({
    ticket_id: ticketId,
    tipo: "nota",
    dados: { texto },
    usuario_id: usuario.id,
  });
  if (error) return { erro: error.message };
  // nota conta como interação: renova o relógio de inatividade
  await supabase
    .from("tickets")
    .update({ atualizado_em: new Date().toISOString() })
    .eq("id", ticketId);
  revalidatePath(`/crm/${ticketId}`);
  revalidar();
  return { ok: true };
}

export async function agendarFollowup(_e: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const usuario = await exigirUsuario();
  const ticketId = String(dados.get("ticket_id") ?? "");
  const quando = String(dados.get("followup_em") ?? "");
  if (!quando) return { erro: "Informe a data de retorno." };

  const supabase = criarClienteServidor();
  const { error } = await supabase
    .from("tickets")
    .update({ followup_em: `${quando}T12:00:00` })
    .eq("id", ticketId);
  if (error) return { erro: error.message };
  await registrarLogMeuDia({ usuarioId: usuario.id, ticketId, acao: "retorno_agendado", resultado: quando });
  revalidatePath(`/crm/${ticketId}`);
  revalidatePath("/meu-dia");
  revalidar();
  return { ok: true };
}

export async function reatribuirTicket(_e: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  await exigirPerfil(["gestor", "supervisor"]); // PRD seção 2: reatribuição é do supervisor/gestor
  const ticketId = String(dados.get("ticket_id") ?? "");
  const vendedorId = String(dados.get("vendedor_id") ?? "");
  if (!vendedorId) return { erro: "Selecione a vendedora." };

  const supabase = criarClienteServidor();
  const { data: v } = await supabase
    .from("vendedores").select("pop_id").eq("id", vendedorId).maybeSingle();
  const { error } = await supabase
    .from("tickets")
    .update({ vendedor_id: vendedorId, pop_id: v?.pop_id ?? null })
    .eq("id", ticketId);
  if (error) return { erro: error.message };
  revalidatePath(`/crm/${ticketId}`);
  revalidar();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Fechamento obrigatório com desfecho (regra central do módulo)
// ---------------------------------------------------------------------------
export async function fecharTicket(_e: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const usuarioFechamento = await exigirUsuario();
  const ticketId = String(dados.get("ticket_id") ?? "");
  const desfecho = String(dados.get("desfecho") ?? "");
  // tratativa que levou ao desfecho (Meu Dia: Vendido/Perdido saem da tratativa)
  const tratativa = String(dados.get("tratativa") ?? "").trim();

  const supabase = criarClienteServidor();

  // padrão RD: perdida fica na coluna do funil onde parou (com o selo);
  // guardamos a etapa atual antes de fechar
  const { data: atual } = await supabase
    .from("tickets")
    .select("etapa, score, score_origem, vendedor_id, vendedores(setor)")
    .eq("id", ticketId)
    .maybeSingle();
  const etapaEncerramento =
    atual && atual.etapa !== "fechado" ? (atual.etapa as string) : null;

  // filtro de entrada (17/09/2026): venda residencial só fecha como Vendida
  // com o score lançado — corporativo fica fora da régua. Vale apenas no
  // fechamento MANUAL; as automações (robô/reconciliação) não são travadas.
  if (desfecho === "convertido") {
    // Fase de IMPLANTAÇÃO do filtro de entrada (01/10/2026, decisão do
    // gestor): fechar sem a consulta NÃO bloqueia — só sinaliza (selo 🔴 no
    // card, chip e contadores) e registra no histórico. Quando a migração
    // terminar, a trava pode voltar aqui.
    const setor = (atual?.vendedores as unknown as { setor?: string } | null)?.setor ?? null;
    const corporativo = setor === "corporativo";
    const temConsulta =
      atual?.score !== null &&
      atual?.score !== undefined &&
      (atual as { score_origem?: string | null })?.score_origem === "consulta";
    if (!corporativo && !temConsulta) {
      const usuarioAtual = await exigirUsuario();
      const { criarClienteAdmin } = await import("@/lib/supabase/admin");
      await criarClienteAdmin().from("ticket_eventos").insert({
        ticket_id: ticketId,
        tipo: "nota",
        dados: {
          texto:
            "🔴 Fechada como Vendida SEM a consulta Consult Center (fase de implantação — sinalização apenas; anexe o PDF quando possível).",
        },
        usuario_id: usuarioAtual.id,
      });
    }
  }

  if (desfecho === "convertido") {
    const planoId = String(dados.get("plano_id") ?? "");
    const origem = String(dados.get("origem_cadastro") ?? "");
    const cpf = String(dados.get("cpf") ?? "").trim();
  const email = String(dados.get("email") ?? "").trim().toLowerCase();
    const telefone = String(dados.get("telefone") ?? "").trim();

    if (!planoId) return { erro: "Convertido exige o plano vendido." };
    if (!origem) return { erro: "Convertido exige a origem de entrada." };
    if (!cpf && !telefone)
      return { erro: "Convertido exige CPF ou telefone para reconciliar com o SGP." };

    const { error } = await supabase
      .from("tickets")
      .update({
        etapa: "fechado",
        etapa_encerramento: etapaEncerramento,
        desfecho: "convertido",
        fechado_por: "vendedora",
        plano_id: planoId,
        origem_cadastro: origem,
        cpf: cpf || null,
      email: email || null,
        telefone: telefone || null,
      })
      .eq("id", ticketId);
    if (error) return { erro: `O banco recusou o fechamento: ${error.message}` };
  } else if (desfecho === "nao_convertido") {
    const motivoId = String(dados.get("motivo_id") ?? "");
    const observacao = String(dados.get("observacao") ?? "").trim();
    if (!motivoId) return { erro: "Não convertido exige o motivo." };
    // 14/10/2026: a descrição do motivo também é obrigatória
    if (observacao.replace(/\s+/g, " ").length < 10)
      return { erro: "Descreva o motivo do não convertido (mínimo 10 caracteres): o que aconteceu e o que foi tentado." };
    const { data: motivo } = await supabase
      .from("motivos_nao_conversao")
      .select("nome, ativo, ordem")
      .eq("id", motivoId)
      .maybeSingle();
    // motivo desativado (ex.: "Sem resposta", 14/10/2026) ou só da rotina automática
    if (!motivo || !motivo.ativo || Number(motivo.ordem) >= 90)
      return { erro: "Este motivo não está mais disponível. Recarregue a página e escolha outro." };
    // "Outra cidade" (03/10/2026): a cidade é obrigatória — demanda por expansão
    const cidadeBruta = String(dados.get("cidade_fora_area") ?? "").trim().replace(/\s+/g, " ");
    const cidade = cidadeBruta
      ? cidadeBruta.toLowerCase().replace(/(^|\s)(\S)/g, (_, esp: string, c: string) => esp + c.toUpperCase())
      : null;
    if (motivo?.nome === "Outra cidade" && !cidade) return { erro: "Informe a cidade do cliente." };

    const { error } = await supabase
      .from("tickets")
      .update({
        etapa: "fechado",
        etapa_encerramento: etapaEncerramento,
        desfecho: "nao_convertido",
        fechado_por: "vendedora",
        motivo_id: motivoId,
        cidade_fora_area: motivo?.nome === "Outra cidade" ? cidade : null,
      })
      .eq("id", ticketId);
    if (error) return { erro: `O banco recusou o fechamento: ${error.message}` };

    const textoObs = [motivo?.nome === "Outra cidade" && cidade ? `Cidade: ${cidade}` : "", observacao].filter(Boolean).join(" · ");
    if (textoObs) {
      const usuario = await exigirUsuario();
      await supabase.from("ticket_eventos").insert({
        ticket_id: ticketId,
        tipo: "nota",
        dados: { texto: `Observação do fechamento: ${textoObs}` },
        usuario_id: usuario.id,
      });
    }
  } else {
    return { erro: "Não existe fechar sem desfecho (PRD 3.9)." };
  }

  // no Perdido a tratativa costuma ser a própria descrição do motivo: não repete a nota
  const observacaoFechamento = String(dados.get("observacao") ?? "").trim();
  if (tratativa && tratativa !== observacaoFechamento) {
    await supabase.from("ticket_eventos").insert({
      ticket_id: ticketId,
      tipo: "nota",
      dados: { texto: `📞 Tratativa: ${tratativa} · ${desfecho === "convertido" ? "Vendido" : "Perdido"}`, desfecho: desfecho === "convertido" ? "vendido" : "perdido" },
      usuario_id: usuarioFechamento.id,
    });
  }
  await registrarLogMeuDia({
    usuarioId: usuarioFechamento.id,
    ticketId,
    acao: "fechamento",
    resultado: desfecho === "convertido" ? "vendido" : "perdido",
    motivo: desfecho === "nao_convertido" ? String(dados.get("observacao") ?? "").trim() || null : null,
    dados: { motivo_id: dados.get("motivo_id") ?? null, plano_id: dados.get("plano_id") ?? null },
  });
  revalidatePath("/meu-dia");
  revalidatePath(`/crm/${ticketId}`);
  revalidar();
  return { ok: true };
}

export async function reabrirTicket(ticketId: string): Promise<EstadoAcao> {
  await exigirUsuario();
  const supabase = criarClienteServidor();

  const { data: t } = await supabase
    .from("tickets")
    .select("etapa, desfecho, fechado_em")
    .eq("id", ticketId)
    .maybeSingle();
  if (!t) return { erro: "Ticket não encontrado." };
  if (!podeReabrir(t, new Date().toISOString()))
    return { erro: "Só é possível reabrir ticket não convertido fechado há até 30 dias." };

  const { error } = await supabase
    .from("tickets")
    .update({ etapa: "em_atendimento" }) // trigger limpa desfecho/motivo/fechado_em
    .eq("id", ticketId);
  if (error) return { erro: error.message };
  revalidatePath(`/crm/${ticketId}`);
  revalidar();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Tratativa (histórico/agenda): nota datada + retorno combinado opcional.
// Cliente corporativo leva mais tempo — cada contato fica registrado no
// histórico do ticket, e o retorno combinado vira ação agendada com lembrete.
// ---------------------------------------------------------------------------
export async function registrarTratativa(_e: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const usuario = await exigirUsuario();
  const ticketId = String(dados.get("ticket_id") ?? "");
  const texto = String(dados.get("texto") ?? "").trim();
  const desfecho = String(dados.get("desfecho") ?? "");
  const retornoData = String(dados.get("retorno_data") ?? "");
  const retornoHora = String(dados.get("retorno_hora") ?? "");
  if (!texto) return { erro: "Descreva a tratativa (o que foi conversado)." };
  // Meu Dia (14/10/2026): toda tratativa termina em Vendido, Perdido ou
  // Reagendado. Vendido e Perdido seguem pelo fechamento do ticket (que grava
  // a tratativa junto); aqui chega só o Reagendado, que cria o novo retorno.
  if (desfecho !== "reagendado")
    return { erro: "Escolha o desfecho da tratativa: Vendido, Perdido ou Reagendado." };
  if (!retornoData || !retornoHora) return { erro: "Reagendado exige a data e a hora do novo retorno." };
  const quando = `${retornoData}T${retornoHora}:00-03:00`;
  if (Number.isNaN(Date.parse(quando)) || Date.parse(quando) < Date.now() - 5 * 60_000)
    return { erro: "O novo retorno precisa ser numa data e hora futuras." };

  const supabase = criarClienteServidor();
  const { data: t } = await supabase.from("tickets").select("etapa, urgencia").eq("id", ticketId).maybeSingle();
  if (!t) return { erro: "Ticket não encontrado." };
  if (t.etapa === "fechado") return { erro: "Ticket fechado não recebe tratativa — reabra antes." };

  const { error } = await supabase.from("ticket_eventos").insert({
    ticket_id: ticketId,
    tipo: "nota",
    dados: {
      texto: `📞 Tratativa: ${texto} · Reagendado para ${retornoData.split("-").reverse().join("/")} às ${retornoHora}`,
      desfecho: "reagendado",
    },
    usuario_id: usuario.id,
  });
  if (error) return { erro: error.message };

  const agora = new Date().toISOString();
  const campos: Record<string, unknown> = { followup_em: quando, atualizado_em: agora };
  // 1ª tratativa tira o ticket de "Sem contato" (o gatilho carimba a 1ª tratativa)
  if (t.etapa === "novo") campos.etapa = "em_atendimento";
  // a tratativa também resolve o follow-up sugerido pela IA
  if (t.urgencia) Object.assign(campos, { urgencia: null, followup_feito_em: agora });
  const { error: e2 } = await supabase.from("tickets").update(campos).eq("id", ticketId);
  if (e2) return { erro: e2.message };

  await registrarLogMeuDia({
    usuarioId: usuario.id,
    ticketId,
    acao: "tratativa",
    resultado: "reagendado",
    dados: { retorno: quando, primeira: t.etapa === "novo" },
  });
  revalidatePath(`/crm/${ticketId}`);
  revalidatePath("/meu-dia");
  revalidar();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Follow-up pendente: marcar como FEITO com o retorno obtido
// ---------------------------------------------------------------------------
export async function concluirFollowupIa(_e: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const usuario = await exigirUsuario();
  const ticketId = String(dados.get("ticket_id") ?? "");
  const retorno = String(dados.get("retorno") ?? "").trim();

  const supabase = criarClienteServidor();
  const { error } = await supabase
    .from("tickets")
    .update({
      urgencia: null, // sai da fila de follow-ups pendentes
      followup_feito_em: new Date().toISOString(),
      atualizado_em: new Date().toISOString(),
    })
    .eq("id", ticketId);
  if (error) return { erro: error.message };

  await supabase.from("ticket_eventos").insert({
    ticket_id: ticketId,
    tipo: "nota",
    dados: {
      texto: `✅ Follow-up concluído${retorno ? ` · retorno: ${retorno}` : ""}.`,
    },
    usuario_id: usuario.id,
  });
  await registrarLogMeuDia({ usuarioId: usuario.id, ticketId, acao: "followup_ia_feito", resultado: retorno || null });
  revalidatePath("/meu-dia");
  revalidatePath(`/crm/${ticketId}`);
  revalidar();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Ações agendadas do ticket ("ligar amanhã às 10:00") com lembrete
// ---------------------------------------------------------------------------
export async function criarAcaoTicket(_e: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const usuario = await exigirUsuario();
  const ticketId = String(dados.get("ticket_id") ?? "");
  const descricao = String(dados.get("descricao") ?? "").trim();
  const data = String(dados.get("data") ?? "");
  const hora = String(dados.get("hora") ?? "");
  if (!descricao) return { erro: "Descreva a ação (ex.: ligar para o cliente)." };
  if (!data || !hora) return { erro: "Informe data e hora do lembrete." };

  const supabase = criarClienteServidor();
  const { error } = await supabase.from("ticket_acoes").insert({
    ticket_id: ticketId,
    descricao,
    quando: `${data}T${hora}:00-03:00`, // horário de Santarém
    criado_por: usuario.id,
  });
  if (error) return { erro: error.message };
  revalidatePath(`/crm/${ticketId}`);
  return { ok: true };
}

export async function concluirAcaoTicket(acaoId: string, ticketId: string): Promise<EstadoAcao> {
  const usuario = await exigirUsuario();
  const supabase = criarClienteServidor();
  const { error } = await supabase
    .from("ticket_acoes")
    .update({ concluida_em: new Date().toISOString() })
    .eq("id", acaoId);
  if (error) return { erro: error.message };
  await registrarLogMeuDia({ usuarioId: usuario.id, ticketId, acao: "lembrete_feito", dados: { acao_id: acaoId } });
  revalidatePath("/meu-dia");
  revalidatePath(`/crm/${ticketId}`);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Atualizar do SGP sob demanda: força a busca do status do contrato
// (ativo/inativo), assinaturas e OS/agendamento — sem esperar o sync.
// ---------------------------------------------------------------------------
export type ResumoSgp = {
  erro?: string;
  statusSgp?: string;
  termoAssinado?: boolean;
  fidelidadeAssinada?: boolean;
  osAbertas?: { protocolo: string | null; agendamento: string | null; responsavel: string | null }[];
};

export async function atualizarTicketDoSgp(ticketId: string): Promise<ResumoSgp> {
  await exigirUsuario();
  const supabase = criarClienteServidor();
  const { data: t } = await supabase
    .from("tickets")
    .select("contrato_id, cpf, telefone")
    .eq("id", ticketId)
    .maybeSingle();
  let contratoId = t?.contrato_id as string | null;
  if (!contratoId) {
    // sem vínculo ainda: busca ATIVA no SGP pelo CPF do ticket, importa o
    // cliente/contrato na hora e reconcilia — sem esperar a varredura passar
    if (!t?.cpf)
      return {
        erro: "Ticket sem CPF — inclua o CPF do cliente para buscar o contrato no SGP.",
      };
    const { importarClientePorCpf } = await import("@/lib/sgp/importar");
    const imp = await importarClientePorCpf(t.cpf);
    if (!imp.ok) return { erro: `Busca no SGP: ${imp.erro}` };
    const { reconciliarTickets } = await import("@/lib/crm/rotinas");
    await reconciliarTickets();
    const { data: depois } = await supabase
      .from("tickets")
      .select("contrato_id")
      .eq("id", ticketId)
      .maybeSingle();
    contratoId = (depois?.contrato_id as string | null) ?? null;
    if (!contratoId)
      return {
        erro:
          imp.contratos > 0 || imp.clientes > 0
            ? "Cadastro encontrado no SGP, mas nenhum contrato casou com a janela deste ticket — confira o CPF e a data da venda."
            : "CPF encontrado, mas sem contrato novo no SGP ainda.",
      };
  }

  const { atualizarContratoDoSgp } = await import("@/lib/sgp/atualizar");
  const r = await atualizarContratoDoSgp(contratoId);
  if (!r.ok) return { erro: r.erro ?? "Falha ao consultar o SGP." };
  revalidatePath(`/crm/${ticketId}`);
  revalidar();
  return {
    statusSgp: r.statusSgp,
    termoAssinado: r.termoAssinado,
    fidelidadeAssinada: r.fidelidadeAssinada,
    osAbertas: r.osAbertas,
  };
}

// Exclusão administrativa (só gestor): remove o ticket e seus filhos.
// A regra geral é "ticket não se exclui" (auditoria); esta é a exceção do
// Administrador para limpeza (ex.: apagar tickets de teste). RLS + gatilho
// (migração 0029) garantem que só o gestor consegue.
export async function excluirTicket(ticketId: string): Promise<EstadoAcao> {
  await exigirPerfil(["gestor"]);
  const supabase = criarClienteServidor();
  // apaga os filhos primeiro (FKs on delete restrict)
  await supabase.from("ticket_eventos").delete().eq("ticket_id", ticketId);
  await supabase.from("ticket_propostas").delete().eq("ticket_id", ticketId);
  await supabase.from("visitas_externas").delete().eq("ticket_id", ticketId);
  const { error } = await supabase.from("tickets").delete().eq("id", ticketId);
  if (error) return { erro: `Não foi possível excluir: ${error.message}` };
  revalidar();
  redirect("/crm");
}

export async function adicionarProposta(_e: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const usuario = await exigirUsuario();
  const ticketId = String(dados.get("ticket_id") ?? "");
  const planoId = String(dados.get("plano_id") ?? "") || null;
  const descricao = String(dados.get("descricao") ?? "").trim() || null;
  const valor = Number(dados.get("valor"));
  const observacao = String(dados.get("observacao") ?? "").trim() || null;

  if (!Number.isFinite(valor) || valor <= 0) return { erro: "Informe o valor da proposta." };
  if (!planoId && !descricao) return { erro: "Escolha o plano ou descreva o produto." };

  const supabase = criarClienteServidor();
  const { error } = await supabase.from("ticket_propostas").insert({
    ticket_id: ticketId,
    plano_id: planoId,
    descricao,
    valor,
    observacao,
    criado_por: usuario.id,
  });
  if (error) return { erro: error.message };

  // valor da negociação = última proposta (aparece no card/kanban)
  await supabase.from("tickets").update({ valor_estimado: valor, atualizado_em: new Date().toISOString() }).eq("id", ticketId);
  // registra na trilha
  await supabase.from("ticket_eventos").insert({
    ticket_id: ticketId,
    tipo: "nota",
    dados: { texto: `Proposta registrada: R$ ${valor.toFixed(2)}${descricao ? ` — ${descricao}` : ""}` },
    usuario_id: usuario.id,
  });
  revalidatePath(`/crm/${ticketId}`);
  revalidar();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Fechar o dia: concluir/empurrar follow-ups sem abrir o ticket
// ---------------------------------------------------------------------------
export async function concluirFollowup(ticketId: string): Promise<EstadoAcao> {
  const usuario = await exigirUsuario();
  const supabase = criarClienteServidor();
  const { error } = await supabase
    .from("tickets")
    .update({ followup_em: null, atualizado_em: new Date().toISOString() })
    .eq("id", ticketId);
  if (error) return { erro: error.message };
  await supabase.from("ticket_eventos").insert({
    ticket_id: ticketId,
    tipo: "nota",
    dados: { texto: "Retorno realizado (fechar o dia)." },
    usuario_id: usuario.id,
  });
  // o retorno some do ticket, mas fica registrado quem fez e quando
  await registrarLogMeuDia({ usuarioId: usuario.id, ticketId, acao: "retorno_feito" });
  revalidatePath("/meu-dia");
  revalidar();
  return { ok: true };
}

export async function adiarFollowup(ticketId: string, dias: number): Promise<EstadoAcao> {
  const usuario = await exigirUsuario();
  const quando = new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10);
  const supabase = criarClienteServidor();
  const { error } = await supabase
    .from("tickets")
    .update({ followup_em: `${quando}T12:00:00` })
    .eq("id", ticketId);
  if (error) return { erro: error.message };
  await registrarLogMeuDia({ usuarioId: usuario.id, ticketId, acao: "retorno_adiado", resultado: quando });
  revalidatePath("/meu-dia");
  revalidar();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Follow-up por IA (analista de conversas)
// ---------------------------------------------------------------------------

/** Analisa a conversa SZ deste ticket e grava a sugestão de follow-up nele. */
export async function analisarFollowup(ticketId: string): Promise<{ erro?: string; ok?: string }> {
  const usuario = await exigirUsuario();
  if (!["gestor", "supervisor", "vendedora", "vendedora_externa", "agente_corporativo"].includes(usuario.perfil))
    return { erro: "Sem permissão." };
  const { analisarFollowupTicket } = await import("@/lib/crm/followup-ia");
  const r = await analisarFollowupTicket(ticketId);
  if (!r.ok) return { erro: r.erro };
  revalidar();
  return { ok: "Conversa analisada — sugestão de follow-up gravada no ticket." };
}

/** Lote do gestor: analisa os tickets abertos com conversa nova sem análise. */
export async function analisarFollowupsEmLote(): Promise<{ erro?: string; ok?: string }> {
  await exigirPerfil(["gestor", "supervisor"]);
  const { analisarFollowupsPendentes } = await import("@/lib/crm/followup-ia");
  const r = await analisarFollowupsPendentes(20);
  revalidar();
  return {
    ok: `${r.analisados} ticket(s) analisado(s)${r.erros ? ` · ${r.erros} com erro (${r.detalhes.join("; ")})` : ""}`,
  };
}

const TIPOS_ANEXO = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

/**
 * Complemento MANUAL da visita pelo ticket (prospecção lançada da base):
 * fotos da casa e do documento (frente/verso) e endereço informado pelo
 * cliente — para o pré-cadastro sair mesmo sem a agente estar no local.
 */
export async function anexarVisitaManual(_e: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const usuario = await exigirUsuario();
  if (!["gestor", "supervisor"].includes(usuario.perfil) && !ehAgenteCrm(usuario.perfil))
    return { erro: "Sem permissão." };

  const ticketId = String(dados.get("ticket_id") ?? "");
  if (!ticketId) return { erro: "Ticket ausente." };
  const endereco = String(dados.get("endereco_manual") ?? "").trim();

  const { criarClienteAdmin } = await import("@/lib/supabase/admin");
  const admin = criarClienteAdmin();

  const { data: t } = await admin
    .from("tickets")
    .select("id, vendedor_id, pop_id, etapa")
    .eq("id", ticketId)
    .maybeSingle();
  if (!t) return { erro: "Ticket não encontrado." };
  // agente só mexe no próprio ticket; gestor/coordenador em qualquer um
  if (ehAgenteCrm(usuario.perfil) && t.vendedor_id && t.vendedor_id !== usuario.vendedor_id)
    return { erro: "Este ticket é de outra agente." };

  const subir = async (campo: string, sufixo: string): Promise<string | null | { erro: string }> => {
    const arquivo = dados.get(campo);
    if (!(arquivo instanceof File) || arquivo.size === 0) return null;
    const ext = TIPOS_ANEXO.get(arquivo.type);
    if (!ext) return { erro: "Foto precisa ser JPG, PNG ou WebP." };
    if (arquivo.size > 8 * 1024 * 1024) return { erro: "Foto acima de 8 MB." };
    const path = `visitas/${ticketId}/${sufixo}.${ext}`;
    const { error } = await admin.storage
      .from("venda-externa")
      .upload(path, arquivo, { upsert: true, contentType: arquivo.type });
    return error ? { erro: error.message } : path;
  };

  const casa = await subir("foto_casa", "casa");
  if (casa && typeof casa === "object") return { erro: `Foto da casa: ${casa.erro}` };
  const doc = await subir("foto_doc", "documento");
  if (doc && typeof doc === "object") return { erro: `Documento: ${doc.erro}` };
  const verso = await subir("foto_doc_verso", "documento-verso");
  if (verso && typeof verso === "object") return { erro: `Verso: ${verso.erro}` };

  if (!casa && !doc && !verso && !endereco)
    return { erro: "Anexe ao menos uma foto ou informe o endereço." };

  // completa a visita existente ou cria o registro do zero (sem GPS)
  const { data: visita } = await admin
    .from("visitas_externas")
    .select("id")
    .eq("ticket_id", ticketId)
    .order("criado_em", { ascending: false })
    .limit(1)
    .maybeSingle();

  const campos: Record<string, unknown> = {};
  if (casa) campos.foto_casa_path = casa;
  if (doc) campos.foto_doc_path = doc;
  if (verso) campos.foto_doc_verso_path = verso;
  if (endereco) campos.endereco_manual = endereco;

  const { error } = visita
    ? await admin.from("visitas_externas").update(campos).eq("id", visita.id)
    : await admin.from("visitas_externas").insert({
        setor: "pap",
        ticket_id: ticketId,
        vendedor_id: t.vendedor_id,
        criado_por: usuario.id,
        ...campos,
      });
  if (error) return { erro: error.message };

  const partes = [
    casa ? "foto da casa" : null,
    doc ? "documento" : null,
    verso ? "verso do documento" : null,
    endereco ? `endereço informado: ${endereco}` : null,
  ].filter(Boolean);
  await admin.from("ticket_eventos").insert({
    ticket_id: ticketId,
    tipo: "nota",
    dados: { texto: `📎 Anexos do pré-cadastro incluídos manualmente (${partes.join(" · ")}).` },
    usuario_id: usuario.id,
  });

  revalidatePath(`/crm/${ticketId}`);
  revalidatePath("/crm");
  return { ok: true };
}


/** Inclui ou corrige o e-mail do cliente no ticket (opcional em todos). */
/**
 * DESATIVADO em 01/10/2026 (decisão do gestor): o score manual saiu de cena —
 * a única porta é o PDF da Consult Center (extração valida CPF, pendências e
 * dívida com outro provedor). A função fica para histórico/reativação.
 */
export async function salvarScoreTicket(_e: EstadoAcao, _dados: FormData): Promise<EstadoAcao> {
  return {
    erro: "Score manual foi desativado (01/10/2026) — anexe o PDF da consulta Consult Center no painel 'Consulta de crédito'.",
  };
}

async function _salvarScoreTicketDesativado(_e: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const usuario = await exigirUsuario();
  if (!["gestor", "supervisor"].includes(usuario.perfil) && !ehAgenteCrm(usuario.perfil))
    return { erro: "Sem permissão." };
  const ticketId = String(dados.get("ticket_id") ?? "");
  const score = Number(String(dados.get("score") ?? "").replace(/\D/g, ""));
  if (!ticketId) return { erro: "Ticket ausente." };
  if (!Number.isFinite(score) || score < 0 || score > 1000)
    return { erro: "Score inválido — informe um número de 0 a 1000." };

  const { criarClienteAdmin } = await import("@/lib/supabase/admin");
  const admin = criarClienteAdmin();

  // score vindo de consulta processada não tem edição manual comum
  // (política de crédito 21/09/2026): o caminho é anexar nova consulta
  const { data: tAtual } = await admin
    .from("tickets").select("score_origem").eq("id", ticketId).maybeSingle();
  if (tAtual?.score_origem === "consulta")
    return { erro: "Este score veio da consulta Consult Center — anexe uma nova consulta para atualizar." };

  const { data: regua } = await admin
    .from("score_regua")
    .select("faixa, score_min, score_max, valor")
    .order("ordem");
  const faixa = (regua ?? []).find((f) => score >= f.score_min && score <= f.score_max);
  if (!faixa) return { erro: "Régua de score não configurada para esse valor." };

  const supabase = criarClienteServidor();
  const { error } = await supabase
    .from("tickets")
    .update({
      score,
      score_faixa: faixa.faixa,
      adiantamento_valor: Number(faixa.valor),
      score_origem: "manual",
      atualizado_em: new Date().toISOString(),
    })
    .eq("id", ticketId);
  if (error) return { erro: error.message };

  await admin.from("ticket_eventos").insert({
    ticket_id: ticketId,
    tipo: "nota",
    dados: {
      texto: `🎯 Score lançado: ${score} → faixa ${faixa.faixa.toUpperCase()}${
        Number(faixa.valor) > 0
          ? ` — adiantamento de mensalidade de R$ ${Number(faixa.valor).toFixed(2).replace(".", ",")} antes da ativação (vira crédito nas faturas)`
          : " — sem antecipação"
      }.`,
    },
    usuario_id: usuario.id,
  });
  revalidatePath(`/crm/${ticketId}`);
  revalidar();
  return { ok: true };
}

/** Vendedora confirma o recebimento do adiantamento (decisão do gestor, 17/09). */
export async function confirmarAdiantamentoTicket(ticketId: string): Promise<EstadoAcao> {
  const usuario = await exigirUsuario();
  if (!["gestor", "supervisor"].includes(usuario.perfil) && !ehAgenteCrm(usuario.perfil))
    return { erro: "Sem permissão." };

  const { criarClienteAdmin } = await import("@/lib/supabase/admin");
  const admin = criarClienteAdmin();
  const { data: t } = await admin
    .from("tickets")
    .select("id, vendedor_id, adiantamento_valor, adiantamento_recebido_em")
    .eq("id", ticketId)
    .maybeSingle();
  if (!t) return { erro: "Ticket não encontrado." };
  if (ehAgenteCrm(usuario.perfil) && t.vendedor_id && t.vendedor_id !== usuario.vendedor_id)
    return { erro: "Este ticket é de outra agente." };
  if (!t.adiantamento_valor || Number(t.adiantamento_valor) <= 0)
    return { erro: "Este ticket não tem adiantamento a receber." };
  if (t.adiantamento_recebido_em) return { erro: "Recebimento já confirmado." };

  const agora = new Date().toISOString();
  const { error } = await admin
    .from("tickets")
    .update({ adiantamento_recebido_em: agora, adiantamento_recebido_por: usuario.id, atualizado_em: agora })
    .eq("id", ticketId);
  if (error) return { erro: error.message };
  await admin.from("ticket_eventos").insert({
    ticket_id: ticketId,
    tipo: "nota",
    dados: {
      texto: `💰 Adiantamento de R$ ${Number(t.adiantamento_valor).toFixed(2).replace(".", ",")} recebido — liberar ativação; valor vira crédito nas faturas.`,
    },
    usuario_id: usuario.id,
  });
  revalidatePath(`/crm/${ticketId}`);
  revalidar();
  return { ok: true };
}

export async function salvarTelefoneTicket(_e: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const usuario = await exigirUsuario();
  if (!["gestor", "supervisor"].includes(usuario.perfil) && !ehAgenteCrm(usuario.perfil))
    return { erro: "Sem permissão." };
  const ticketId = String(dados.get("ticket_id") ?? "");
  const bruto = String(dados.get("telefone") ?? "").trim();
  if (!ticketId) return { erro: "Ticket ausente." };
  let digitos = bruto.replace(/\D/g, "");
  if (digitos.startsWith("55") && digitos.length >= 12) digitos = digitos.slice(2);
  if (bruto && digitos.length !== 10 && digitos.length !== 11)
    return { erro: "Telefone inválido — use DDD + número (10 ou 11 dígitos)." };

  const supabase = criarClienteServidor();
  const { error } = await supabase
    .from("tickets")
    .update({ telefone: bruto ? digitos : null, atualizado_em: new Date().toISOString() })
    .eq("id", ticketId);
  if (error) return { erro: error.message };
  revalidatePath(`/crm/${ticketId}`);
  revalidar();
  return { ok: true };
}

export async function salvarCpfTicket(_e: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const usuario = await exigirUsuario();
  if (!["gestor", "supervisor"].includes(usuario.perfil) && !ehAgenteCrm(usuario.perfil))
    return { erro: "Sem permissão." };
  const ticketId = String(dados.get("ticket_id") ?? "");
  const cpf = String(dados.get("cpf") ?? "").trim();
  if (!ticketId) return { erro: "Ticket ausente." };
  const digitos = cpf.replace(/\D/g, "");
  if (cpf && digitos.length !== 11 && digitos.length !== 14)
    return { erro: "Documento inválido — CPF tem 11 dígitos, CNPJ tem 14." };

  const supabase = criarClienteServidor();
  const { error } = await supabase
    .from("tickets")
    .update({ cpf: cpf || null, atualizado_em: new Date().toISOString() })
    .eq("id", ticketId);
  if (error) return { erro: error.message };
  revalidatePath(`/crm/${ticketId}`);
  revalidar();
  return { ok: true };
}

export async function salvarEmailTicket(_e: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const usuario = await exigirUsuario();
  if (!["gestor", "supervisor"].includes(usuario.perfil) && !ehAgenteCrm(usuario.perfil))
    return { erro: "Sem permissão." };
  const ticketId = String(dados.get("ticket_id") ?? "");
  const email = String(dados.get("email") ?? "").trim().toLowerCase();
  if (!ticketId) return { erro: "Ticket ausente." };
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { erro: "E-mail inválido." };

  const supabase = criarClienteServidor();
  const { error } = await supabase
    .from("tickets")
    .update({ email: email || null, atualizado_em: new Date().toISOString() })
    .eq("id", ticketId);
  if (error) return { erro: error.message };
  revalidatePath(`/crm/${ticketId}`);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Consulta de crédito Consult Center (21/09/2026) — fase MONITORAMENTO:
// identifica, classifica, alerta e registra. NUNCA bloqueia a venda.
// ---------------------------------------------------------------------------

/** URL assinada (1h) do PDF da consulta — bucket privado, sem link permanente. */
export async function urlConsultaCredito(consultaId: string): Promise<EstadoAcao & { url?: string }> {
  const usuario = await exigirUsuario();
  if (
    !["gestor", "supervisor", "direcao"].includes(usuario.perfil) &&
    !ehAgenteCrm(usuario.perfil)
  )
    return { erro: "Sem permissão." };

  const { criarClienteAdmin } = await import("@/lib/supabase/admin");
  const admin = criarClienteAdmin();
  const { data: c } = await admin
    .from("consultas_credito")
    .select("arquivo_path, ticket_id, tickets(vendedor_id)")
    .eq("id", consultaId)
    .maybeSingle();
  if (!c) return { erro: "Consulta não encontrada." };
  if (ehAgenteCrm(usuario.perfil)) {
    const dono = (c.tickets as unknown as { vendedor_id: string | null })?.vendedor_id;
    if (dono && usuario.vendedor_id && dono !== usuario.vendedor_id)
      return { erro: "Este ticket é de outra agente." };
  }
  const { data: assinada, error } = await admin.storage
    .from("consultas-credito")
    .createSignedUrl(c.arquivo_path, 3600);
  if (error || !assinada?.signedUrl) return { erro: "Não consegui gerar o link do PDF." };
  return { ok: true, url: assinada.signedUrl };
}

/**
 * Registro do prosseguimento SEM pagamento confirmado (alerta não bloqueante,
 * decisão deliberada da gestão para a fase inicial): a venda segue e fica o
 * rastro estruturado para o piloto medir quantas avançaram sem o adiantamento.
 */
export async function registrarProsseguimentoSemPagamento(ticketId: string): Promise<EstadoAcao> {
  const usuario = await exigirUsuario();
  if (!["gestor", "supervisor"].includes(usuario.perfil) && !ehAgenteCrm(usuario.perfil))
    return { erro: "Sem permissão." };

  const { criarClienteAdmin } = await import("@/lib/supabase/admin");
  const admin = criarClienteAdmin();
  const { data: t } = await admin
    .from("tickets")
    .select("score_faixa, adiantamento_valor, adiantamento_recebido_em")
    .eq("id", ticketId)
    .maybeSingle();
  if (!t) return { erro: "Ticket não encontrado." };

  const status = t.adiantamento_recebido_em
    ? "pagamento_confirmado"
    : (t.adiantamento_valor ?? 0) > 0
      ? "aguardando_pagamento"
      : "nao_exigido";
  await admin.from("credito_prosseguimentos").insert({
    ticket_id: ticketId,
    usuario_id: usuario.id,
    faixa: t.score_faixa,
    valor_recomendado: t.adiantamento_valor,
    status_pagamento: status,
  });
  await admin.from("ticket_eventos").insert({
    ticket_id: ticketId,
    tipo: "nota",
    dados: {
      texto: `⚠️ Atendimento prosseguiu sem confirmação do adiantamento (faixa ${String(t.score_faixa ?? "?").toUpperCase()}, recomendado R$ ${Number(t.adiantamento_valor ?? 0).toFixed(2).replace(".", ",")}, status: ${status.replace(/_/g, " ")}).`,
    },
    usuario_id: usuario.id,
  });
  revalidatePath(`/crm/${ticketId}`);
  return { ok: true };
}

/** Pedido de revisão do score à gestão (a vendedora não edita score de consulta). */
export async function solicitarRevisaoScore(ticketId: string, motivo: string): Promise<EstadoAcao> {
  const usuario = await exigirUsuario();
  if (!["gestor", "supervisor"].includes(usuario.perfil) && !ehAgenteCrm(usuario.perfil))
    return { erro: "Sem permissão." };
  const texto = motivo.trim().slice(0, 400);
  if (!texto) return { erro: "Descreva o motivo da revisão." };

  const { criarClienteAdmin } = await import("@/lib/supabase/admin");
  const admin = criarClienteAdmin();
  await admin.from("ticket_eventos").insert({
    ticket_id: ticketId,
    tipo: "nota",
    dados: { texto: `🔎 Revisão de score solicitada à gestão: ${texto}` },
    usuario_id: usuario.id,
  });
  revalidatePath(`/crm/${ticketId}`);
  return { ok: true };
}

/**
 * Atualização forçada do SZ Chat (01/10/2026): dispara na hora o robô das
 * conversas encerradas + o enriquecimento dos tickets abertos, sem esperar o
 * ciclo (~9 min). Guarda de 2 min contra cliques em sequência.
 *
 * Limite conhecido: conversa ABERTA que não passou pelo fluxo do 0800 não é
 * listável pelo SZ — vira ticket quando encerrar (robô) ou pelo fluxo.
 */
export async function atualizarDoSzAgora(): Promise<
  EstadoAcao & { criados?: number; enriquecidos?: number; detalhe?: string }
> {
  const usuario = await exigirUsuario();
  if (!["gestor", "supervisor"].includes(usuario.perfil) && !ehAgenteCrm(usuario.perfil))
    return { erro: "Sem permissão." };

  const { criarClienteAdmin } = await import("@/lib/supabase/admin");
  const admin = criarClienteAdmin();
  const { data: cfgRow } = await admin
    .from("integracoes_config")
    .select("config")
    .eq("sistema", "szchat")
    .maybeSingle();
  const cfg = (cfgRow?.config ?? {}) as Record<string, unknown>;
  const ultima = typeof cfg.robo_diurno_em === "string" ? Date.parse(cfg.robo_diurno_em) : 0;
  if (Date.now() - ultima < 2 * 60_000)
    return { ok: true, criados: 0, enriquecidos: 0, detalhe: "Atualizado há menos de 2 min — aguarde um instante." };

  await admin.rpc("mesclar_config", {
    p_sistema: "szchat",
    p_patch: { robo_diurno_em: new Date().toISOString() },
  });

  // conversas EM ATENDIMENTO viram ticket na hora (painel de Monitoramento)
  const { sincronizarAtendimentosAbertos } = await import("@/lib/sz/monitor");
  const mon = await sincronizarAtendimentosAbertos().catch(() => ({ ok: false, abertas: 0, criados: 0, vinculados: 0 }));

  // enriquecimento: é rápido (busca por protocolo, ~600ms cada) e é o
  // que de fato atualiza os tickets abertos — assim o clique sempre entrega
  // algo, mesmo que o robô das encerradas estoure o tempo depois
  const { enriquecerTicketsAbertos } = await import("@/lib/sz/enriquecer");
  const enr = await enriquecerTicketsAbertos(20_000).catch(() => ({ ok: false, verificados: 0, atualizados: 0 }));

  const { rodarRoboSz } = await import("@/lib/sz/robo");
  const robo = await rodarRoboSz(undefined, 50_000).catch((e) => ({
    ok: false as const, criados: 0, erro: String(e),
  }));

  revalidar();
  const criados = ((robo as { criados?: number }).criados ?? 0) + (mon.criados ?? 0);
  const enriquecidos = ((enr as { atualizados?: number }).atualizados ?? 0) + (mon.vinculados ?? 0);
  const roboFalhou = (robo as { ok?: boolean }).ok === false;
  const erroRobo = String((robo as { erro?: string }).erro ?? "");
  // timeout do relatório do SZ não é erro do usuário — a busca das encerradas
  // segue no ciclo automático; mostra uma mensagem tranquila
  const foiTimeout = /timeout|aborted|abort/i.test(erroRobo);

  let detalhe: string | undefined;
  if (roboFalhou && foiTimeout) {
    detalhe =
      enriquecidos > 0
        ? "tickets abertos atualizados; a busca de encerradas segue em segundo plano"
        : "a busca no SZ está demorando e segue em segundo plano — recarregue em instantes";
  } else if (roboFalhou) {
    detalhe = `não foi possível concluir agora (${erroRobo.slice(0, 60)})`;
  }

  return { ok: true, criados, enriquecidos, detalhe };
}

// ---------------------------------------------------------------------------
// Prazo de desfecho (15/12/2026): "Em negociação" é a única prorrogação das
// 48 horas úteis. A agente escolhe a data do retorno; vencida, só fechar.
// ---------------------------------------------------------------------------
export async function marcarEmNegociacao(ticketId: string, dia: string, observacao: string): Promise<EstadoAcao> {
  const usuario = await exigirUsuario();
  const { fimDoDiaLocal } = await import("@/lib/crm/prazo-desfecho");
  const { hojeIso } = await import("@/lib/datas");
  const obs = observacao.replace(/\s+/g, " ").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return { erro: "Escolha a data do próximo contato." };
  if (dia < hojeIso()) return { erro: "A data do próximo contato não pode ser no passado." };
  if (obs.length < 10) return { erro: "Conte em poucas palavras o que falta para fechar (mínimo 10 caracteres)." };

  const supabase = criarClienteServidor();
  const { data: t } = await supabase
    .from("tickets")
    .select("fechado_em, negociacao_em")
    .eq("id", ticketId)
    .maybeSingle();
  if (!t) return { erro: "Ticket não encontrado." };
  if (t.fechado_em) return { erro: "Este ticket já foi fechado." };
  if (t.negociacao_em) return { erro: "Este ticket já foi prorrogado uma vez. Agora é preciso dar o desfecho." };

  const { error } = await supabase
    .from("tickets")
    .update({
      negociacao_ate: fimDoDiaLocal(dia),
      negociacao_obs: obs,
      negociacao_em: new Date().toISOString(),
      followup_em: `${dia}T12:00:00`,
    })
    .eq("id", ticketId);
  if (error) return { erro: `O banco recusou: ${error.message}` };
  await supabase.from("ticket_eventos").insert({
    ticket_id: ticketId,
    tipo: "nota",
    dados: { texto: `⏳ Em negociação até ${dia.slice(8, 10)}/${dia.slice(5, 7)}: ${obs}` },
    usuario_id: usuario.id,
  });
  revalidatePath(`/crm/${ticketId}`);
  revalidar();
  return { ok: true };
}

/** tickets da agente com o prazo de desfecho vencido (aviso obrigatório) */
export async function pendenciasDesfecho() {
  const usuario = await exigirUsuario();
  if (!ehAgenteCrm(usuario.perfil)) return [];
  const { ticketsPedindoDesfecho } = await import("@/lib/crm/prazo-dados");
  return ticketsPedindoDesfecho(usuario.vendedor_id);
}
