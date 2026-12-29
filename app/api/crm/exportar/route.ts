import { NextResponse } from "next/server";
import { exigirUsuario } from "@/lib/auth";
import { criarClienteServidor } from "@/lib/supabase/server";
import { ehAgenteCrm, ROTULO_ORIGEM, type CategoriaOrigem, type Perfil } from "@/lib/tipos";
import { foraDaConversao } from "@/lib/indicadores/crm";

export const dynamic = "force-dynamic";

/**
 * Exportação do CRM com filtros (26/09/2026): situação (abertos, vendidas,
 * perdidas ou tudo), etapa do funil, vendedora e intervalo de datas.
 * Planilha CSV que abre direto no Excel (BOM + ponto e vírgula). A RLS
 * recorta pelo perfil: gestor tudo, coordenador o time/POP, agente só o dela.
 *
 * Datas: abertos/todos filtram pela CRIAÇÃO do ticket; vendidas e perdidas,
 * pela data de FECHAMENTO (é a régua do contato posterior).
 *
 * Fechado como "Já é cliente da base" ou "Transferido" não é perdido
 * (17/11/2026): fica fora da planilha de perdidas e, em "todos", sai com a
 * situação "Fora da conversão".
 *
 * Remarketing (29/12/2026): motivos em seleção múltipla com Incluir/Exceto
 * (`motivos` + `motivo_modo`), vendedora "receptivo" (todo o comercial
 * interno), unidade (`pop`), e colunas de vendedora original e "Como
 * conheceu". Leitura em páginas de 1.000: antes a planilha parava no teto da
 * API sem avisar.
 */
const ETAPA_ROTULO: Record<string, string> = {
  pre_cadastro: "Pré-Cadastro",
  novo: "Sem contato",
  em_atendimento: "Contato inicial",
  proposta: "Interessado (antigo)",
  aguardando: "Criação do contrato",
};

export async function GET(req: Request) {
  const usuario = await exigirUsuario();
  if (
    !["gestor", "supervisor", "direcao"].includes(usuario.perfil) &&
    !ehAgenteCrm(usuario.perfil as Perfil)
  )
    return NextResponse.json({ erro: "Sem permissão." }, { status: 403 });

  const { searchParams } = new URL(req.url);
  const hoje = new Date().toISOString().slice(0, 10);
  const valida = (v: string | null) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? "") ? v! : null);
  const de = valida(searchParams.get("de")) ?? `${hoje.slice(0, 7)}-01`;
  const ate = valida(searchParams.get("ate")) ?? hoje;
  const situacao = ["abertos", "convertido", "nao_convertido", "todos"].includes(
    searchParams.get("situacao") ?? ""
  )
    ? searchParams.get("situacao")!
    : "todos";
  const etapa = Object.keys(ETAPA_ROTULO).includes(searchParams.get("etapa") ?? "")
    ? searchParams.get("etapa")!
    : null;
  const vendedor = /^[0-9a-f-]{36}$/.test(searchParams.get("vendedor") ?? "")
    ? searchParams.get("vendedor")!
    : null;
  const uuid = (v: string | null) => (/^[0-9a-f-]{36}$/.test(v ?? "") ? v! : null);
  const receptivo = searchParams.get("vendedor") === "receptivo";
  const pop = uuid(searchParams.get("pop"));
  // motivos: lista (nova) ou um só (link antigo)
  const motivos = [
    ...new Set(
      (searchParams.get("motivos") ?? searchParams.get("motivo") ?? "")
        .split(",")
        .map((x) => x.trim())
        .filter((x) => /^[0-9a-f-]{36}$/.test(x))
    ),
  ];
  const motivoModo = searchParams.get("motivo_modo") === "exceto" ? "exceto" : "incluir";

  const supabase = criarClienteServidor();
  const { data: vendedoresTodos } = await supabase.from("vendedores").select("id, nome, setor");
  const nomeVendedor = new Map((vendedoresTodos ?? []).map((v) => [v.id as string, String(v.nome)]));
  const idsReceptivo = (vendedoresTodos ?? []).filter((v) => v.setor === "comercial_interno").map((v) => v.id as string);

  const montar = () => {
  let q = supabase
    .from("tickets")
    .select(
      `id, cliente_nome, telefone, cpf, email, etapa, desfecho, valor_estimado, origem_cadastro,
       origem_criacao, criado_em, fechado_em, etapa_encerramento, resumo_tratativa,
       proxima_abordagem, score, score_faixa, contrato_id, vendedor_id, motivo_id,
       vendedores(nome), pops(nome), motivos_nao_conversao(nome), planos(nome)`
    )
    ;

  if (situacao === "abertos") {
    q = q.neq("etapa", "fechado").gte("criado_em", `${de}T00:00:00`).lte("criado_em", `${ate}T23:59:59`);
    if (etapa) q = q.eq("etapa", etapa);
  } else if (situacao === "convertido" || situacao === "nao_convertido") {
    q = q
      .eq("etapa", "fechado")
      .eq("desfecho", situacao)
      .gte("fechado_em", `${de}T00:00:00`)
      .lte("fechado_em", `${ate}T23:59:59`)
      .order("fechado_em", { ascending: false });
    if (etapa) q = q.eq("etapa_encerramento", etapa);
  } else {
    q = q.gte("criado_em", `${de}T00:00:00`).lte("criado_em", `${ate}T23:59:59`);
    if (etapa) q = q.or(`etapa.eq.${etapa},etapa_encerramento.eq.${etapa}`);
  }
  if (vendedor) q = q.eq("vendedor_id", vendedor);
  else if (receptivo) q = q.in("vendedor_id", idsReceptivo.length ? idsReceptivo : ["00000000-0000-0000-0000-000000000000"]);
  if (pop) q = q.eq("pop_id", pop);
  if (motivos.length && motivoModo === "incluir") q = q.in("motivo_id", motivos);
  return q.order("criado_em", { ascending: false }).order("id", { ascending: true });
  };

  type Lido = { id: string; etapa: string; desfecho: "convertido" | "nao_convertido" | null; motivos_nao_conversao: { nome: string } | null };
  const lidos: Lido[] = [];
  for (let de0 = 0; ; de0 += 1000) {
    const { data, error } = await montar().range(de0, de0 + 999);
    if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
    lidos.push(...((data ?? []) as unknown as Lido[]));
    if (!data || data.length < 1000 || de0 >= 50_000) break;
  }
  // sem motivo escolhido, perdidas saem sem os "fora da conversão"; com
  // Incluir/Exceto quem decide é a lista
  // Exceto filtrado aqui (um segundo "or" na consulta colidiria com o da etapa)
  const excluir = new Set(motivoModo === "exceto" ? motivos : []);
  const tickets = lidos
    .filter((t) => !excluir.has((t as unknown as { motivo_id: string | null }).motivo_id ?? ""))
    .filter((t) => situacao !== "nao_convertido" || motivos.length > 0 || !foraDaConversao(t));

  // observação do fechamento (fica no histórico do ticket como nota)
  const ids = tickets.map((t) => t.id);
  const obsPorTicket = new Map<string, string>();
  // vendedora original: a primeira reatribuição diz de quem era (ou para quem foi, se nasceu sem dona)
  const originalPorTicket = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data: evs } = await supabase
      .from("ticket_eventos")
      .select("ticket_id, dados, criado_em")
      .in("ticket_id", ids.slice(i, i + 200))
      .eq("tipo", "reatribuicao")
      .order("criado_em", { ascending: true });
    for (const e of evs ?? []) {
      if (originalPorTicket.has(e.ticket_id as string)) continue;
      const d = (e.dados ?? {}) as { de?: string | null; para?: string | null };
      const id = d.de ?? d.para ?? null;
      if (id) originalPorTicket.set(e.ticket_id as string, nomeVendedor.get(id) ?? "");
    }
  }
  // "Como conheceu a Interlig" da venda (vendidas com contrato ligado)
  const comoPorContrato = new Map<string, string>();
  const contratoIds = [...new Set((tickets as unknown as { contrato_id: string | null }[]).map((t) => t.contrato_id).filter(Boolean))] as string[];
  for (let i = 0; i < contratoIds.length; i += 200) {
    const { data: cs } = await supabase.from("contratos").select("id, como_conheceu").in("id", contratoIds.slice(i, i + 200)).not("como_conheceu", "is", null);
    for (const c of cs ?? []) comoPorContrato.set(c.id as string, String(c.como_conheceu));
  }
  for (let i = 0; i < ids.length; i += 200) {
    const { data: evs } = await supabase
      .from("ticket_eventos")
      .select("ticket_id, dados, criado_em")
      .in("ticket_id", ids.slice(i, i + 200))
      .eq("tipo", "nota")
      .like("dados->>texto", "Observação do fechamento:%")
      .order("criado_em", { ascending: true });
    for (const e of evs ?? []) {
      const texto = String((e.dados as { texto?: string })?.texto ?? "");
      obsPorTicket.set(
        e.ticket_id as string,
        texto.replace(/^Observação do fechamento:\s*/, "")
      );
    }
  }

  const dataBr = (iso: string | null) =>
    iso
      ? new Date(iso).toLocaleString("pt-BR", {
          timeZone: "America/Santarem",
          day: "2-digit", month: "2-digit", year: "numeric",
          hour: "2-digit", minute: "2-digit",
        })
      : "";
  const campo = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;

  const cab = [
    "Cliente", "Telefone", "CPF", "E-mail", "Cidade (POP)", "Vendedora", "Vendedora original",
    "Situação", "Etapa", "Motivo da não conversão", "Observação do fechamento", "Plano", "Valor (R$)",
    "Score", "Faixa", "Origem", "Fonte do ticket", "Criado em", "Fechado em",
    "Resumo da tratativa", "Próxima abordagem", "Como conheceu a Interlig",
  ];
  type Linha = Record<string, unknown> & {
    vendedores: { nome: string } | null;
    pops: { nome: string } | null;
    motivos_nao_conversao: { nome: string } | null;
    planos: { nome: string } | null;
  };
  const linhas = (tickets as unknown as Linha[]).map((t) => {
    const fechado = t.etapa === "fechado";
    const situacaoTexto = !fechado
      ? "Em aberto"
      : t.desfecho === "convertido"
        ? "Vendida"
        : foraDaConversao(t as unknown as Lido)
          ? "Fora da conversão"
          : "Perdida";
    const etapaTexto = fechado
      ? t.desfecho === "convertido"
        ? "Contrato assinado"
        : ETAPA_ROTULO[t.etapa_encerramento as string] ?? "Não convertido"
      : ETAPA_ROTULO[t.etapa as string] ?? String(t.etapa);
    return [
      campo(t.cliente_nome),
      campo(t.telefone),
      campo(t.cpf),
      campo(t.email),
      campo(t.pops?.nome),
      campo(t.vendedores?.nome),
      campo(originalPorTicket.get(t.id as string) ?? t.vendedores?.nome ?? ""),
      campo(situacaoTexto),
      campo(etapaTexto),
      campo(t.motivos_nao_conversao?.nome),
      campo(obsPorTicket.get(t.id as string) ?? ""),
      campo(t.planos?.nome),
      campo(t.valor_estimado != null ? Number(t.valor_estimado).toFixed(2).replace(".", ",") : ""),
      campo(t.score ?? ""),
      campo(t.score_faixa ?? ""),
      campo(ROTULO_ORIGEM[t.origem_cadastro as CategoriaOrigem] ?? t.origem_cadastro ?? ""),
      campo(
        t.origem_criacao === "sz_auto" ? "WhatsApp / SZ Chat" : t.origem_criacao === "site" ? "Site" : "Manual"
      ),
      campo(dataBr(t.criado_em as string)),
      campo(dataBr(t.fechado_em as string)),
      campo(t.resumo_tratativa),
      campo(t.proxima_abordagem),
      campo(t.contrato_id ? comoPorContrato.get(t.contrato_id as string) ?? "" : ""),
    ].join(";");
  });

  const csv = "﻿" + "sep=;\n" + cab.map(campo).join(";") + "\n" + linhas.join("\n") + "\n";
  const nome = `crm-${situacao}-${de}-a-${ate}.csv`;
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${nome}"`,
    },
  });
}
