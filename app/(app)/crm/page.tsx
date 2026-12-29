import Link from "next/link";
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  Flag,
  MessageSquare,
  PhoneOff,
  Plus,
  Search,
  SlidersHorizontal,
  Target,
  Trophy,
  Users,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { exigirUsuario } from "@/lib/auth";
import { resolverPeriodo } from "@/lib/datas";
import { carregarCrm, type CartaoTicket, type FiltrosCrm } from "@/lib/crm/dados";
import { metaDoMes } from "@/lib/crm/meta-mes";
import { conversaoDoDia, type ConversaoDoDia } from "@/lib/crm/conversao-dados";
import { mensagemRanking, RANKING_MINIMO_DESFECHOS } from "@/lib/crm/conversao-dia";
import { executarRotinasCrm } from "@/lib/crm/rotinas";
import { criarClienteServidor } from "@/lib/supabase/server";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { templateLinkSgp } from "@/lib/sgp/links-server";
import { aplicarLinkSgp } from "@/lib/sgp/links";
import { formatarMoeda, formatarPercentual } from "@/lib/format";
import { cn } from "@/lib/utils";
import { type EtapaTicket, ehAgenteCrm } from "@/lib/tipos";
import { AtualizarSz } from "@/components/crm/atualizar-sz";
import { ExportarCsv } from "@/components/crm/exportar-csv";
import { AcoesCartao } from "@/components/crm/acoes-cartao";

export const dynamic = "force-dynamic";
export const maxDuration = 120; // ação "Atualizar do SZ" (robô sob demanda)

/*
 * CRM operacional (reformulação 05/12/2026): ferramenta de trabalho do agente,
 * não painel gerencial. Identidade própria em azul-marinho sólido, IGUAL nos
 * modos claro e escuro (decisão do Paulo): todas as cores aqui são valores
 * fixos (bg-[#…]), que o tema escuro gerado (app/tema-escuro.css) não troca.
 * Indicadores de equipe saíram desta tela; seguem no Dashboard, Gerência, GRR,
 * Ranking e Relatório da diretoria.
 */

/** cores do CRM (paleta aprovada pelo Paulo, 05/12/2026) */
const ETAPAS: Record<
  string,
  { rotulo: string; fundo: string; texto: string; contagem: string; icone: LucideIcon }
> = {
  pre_cadastro: { rotulo: "Pré-cadastro", fundo: "bg-[#475569]", texto: "text-[#FFFFFF]", contagem: "text-[#475569]", icone: Flag },
  novo: { rotulo: "Sem contato", fundo: "bg-[#FBBF24]", texto: "text-[#1C1917]", contagem: "text-[#92400E]", icone: PhoneOff },
  em_atendimento: { rotulo: "Contato inicial", fundo: "bg-[#0052FF]", texto: "text-[#FFFFFF]", contagem: "text-[#0052FF]", icone: MessageSquare },
  fechado: { rotulo: "Contrato assinado", fundo: "bg-[#059669]", texto: "text-[#FFFFFF]", contagem: "text-[#059669]", icone: CheckCircle2 },
  proposta: { rotulo: "Não convertido", fundo: "bg-[#DC2626]", texto: "text-[#FFFFFF]", contagem: "text-[#DC2626]", icone: XCircle },
};

// "Criação do contrato" saiu do quadro (02/12/2026) e cai em Contato inicial.
// "Não convertido" sai do quadro de trabalho: abre pelo filtro.
const COLUNAS_QUADRO: EtapaTicket[] = ["pre_cadastro", "novo", "em_atendimento", "fechado", "proposta"];

const ETIQUETA: Record<"vermelho" | "amarelo" | "azul" | "roxo" | "verde" | "cinza", string> = {
  vermelho: "bg-[#FEE2E2] text-[#B91C1C]",
  amarelo: "bg-[#FEF3C7] text-[#92400E]",
  azul: "bg-[#DBEAFE] text-[#1D4ED8]",
  roxo: "bg-[#EDE9FE] text-[#6D28D9]",
  verde: "bg-[#D1FAE5] text-[#047857]",
  cinza: "bg-[#F1F5F9] text-[#475569]",
};

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
/** hora de Santarém; retorno só com data (gravado ao meio-dia UTC) não tem hora */
const horaLocal = (iso: string) => {
  const d = new Date(Date.parse(iso));
  if (d.getUTCHours() === 12 && d.getUTCMinutes() === 0) return null;
  return new Date(d.getTime() - 3 * 3_600_000).toISOString().slice(11, 16);
};
const diaLocal = (iso: string) => new Date(Date.parse(iso) - 3 * 3_600_000).toISOString().slice(0, 10);
const tempo = (dias: number) => (dias <= 0 ? "hoje" : dias === 1 ? "há 1 dia" : `há ${dias} dias`);

/** uma situação por cartão: a que pede mais atenção */
function situacao(t: CartaoTicket, horasSla: number): { texto: string; cor: keyof typeof ETIQUETA } {
  if (t.etapa === "fechado") {
    if (t.desfecho === "convertido") return { texto: "Vendida", cor: "verde" };
    if (t.foraDaConversao) return { texto: t.motivo ?? "Não conta na conversão", cor: "cinza" };
    return { texto: t.motivo ? `Perdida · ${t.motivo}` : "Perdida", cor: "vermelho" };
  }
  if (t.atrasado) {
    if (t.followup_em) return { texto: `Retorno vencido ${ddmm(diaLocal(t.followup_em))}`, cor: "vermelho" };
    const horas = Math.floor((Date.now() - Date.parse(t.atualizado_em)) / 3_600_000);
    return {
      texto: horas >= 48 ? `Sem contato há ${Math.floor(horas / 24)} dias` : `Sem contato há ${Math.max(horas, horasSla)}h`,
      cor: "vermelho",
    };
  }
  if (t.retornoHoje) {
    const h = horaLocal(t.followup_em!);
    return { texto: h ? `Retorno hoje ${h}` : "Retorno hoje", cor: "amarelo" };
  }
  if (t.consulta === "divergencia") return { texto: "Divergência de titular", cor: "vermelho" };
  if (t.urgencia) return { texto: `Follow-up sugerido (${t.urgencia})`, cor: t.urgencia === "alta" ? "vermelho" : "amarelo" };
  if (t.etapa === "aguardando") return { texto: "Criação do contrato", cor: "roxo" };
  if (t.etapa === "em_atendimento") return { texto: "Em atendimento", cor: "azul" };
  return { texto: "Aguardando contato", cor: "amarelo" };
}

function Cartao({
  t,
  horasSla,
  linkTemplate,
  linkSz,
  mostrarVendedora,
  podeExcluir,
}: {
  t: CartaoTicket;
  horasSla: number;
  linkTemplate: string;
  linkSz: string;
  mostrarVendedora: boolean;
  podeExcluir: boolean;
}) {
  const s = situacao(t, horasSla);
  const fechado = t.etapa === "fechado";
  const vendida = fechado && t.desfecho === "convertido";
  const linkSgp = t.sgpContratoId
    ? aplicarLinkSgp(linkTemplate, { clienteId: t.sgpClienteId, contratoId: t.sgpContratoId, cpf: t.cpf })
    : null;
  const origem = t.origem_criacao === "sz_auto" ? "WhatsApp" : t.origem_criacao === "site" ? "Site" : "Manual";
  const quando = fechado
    ? `Fechado ${tempo(t.diasNaEtapa)}`
    : t.followup_em && !t.retornoHoje && !t.atrasado
      ? `Retorno ${ddmm(diaLocal(t.followup_em))}`
      : `Última interação ${tempo(t.diasNaEtapa)}`;
  return (
    <div className={cn("relative rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3 transition-colors hover:border-[#0052FF]", fechado && !vendida && "opacity-80")}>
      <div className="flex items-start justify-between gap-2">
        {/* o nome cobre o cartão inteiro: clique abre o ticket */}
        <Link
          href={`/crm/${t.id}`}
          className="min-w-0 truncate text-sm font-semibold text-[#0F172A] after:absolute after:inset-0 after:rounded-lg after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-[#0052FF]"
        >
          {t.cliente_nome}
        </Link>
        {t.valor != null && t.valor > 0 && (
          <span className={cn("shrink-0 text-sm font-bold tabular-nums", vendida ? "text-[#059669]" : "text-[#0F172A]")}>
            {formatarMoeda(t.valor)}
          </span>
        )}
      </div>
      <p className="mt-0.5 truncate text-xs text-[#64748B]">
        {fechado && !vendida ? (t.plano ?? "—") : (t.plano ?? "Plano a definir")}
        {vendida && t.clienteSgpNome && t.clienteSgpNome.toLowerCase() !== t.cliente_nome.toLowerCase() && (
          <span title={`Titular no SGP: ${t.clienteSgpNome}`}> · titular {t.clienteSgpNome}</span>
        )}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className={cn("max-w-full truncate rounded-md px-2 py-0.5 text-[11px] font-semibold", ETIQUETA[s.cor])}>{s.texto}</span>
        {vendida && !t.sgpContratoId && (
          <span className="rounded-md bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-semibold text-[#92400E]">aguardando SGP</span>
        )}
      </div>
      <p className="mt-1.5 truncate text-[11px] text-[#94A3B8]">
        {quando} · {origem}
        {t.pop ? ` · ${t.pop}` : ""}
      </p>
      {(mostrarVendedora || t.consulta === "sem_consulta" || t.consulta === "adiantamento_pendente" || (!fechado && t.aviso === "fechar")) && (
        <p className="truncate text-[11px] text-[#94A3B8]">
          {mostrarVendedora && (t.vendedora ?? "Sem vendedora")}
          {t.consulta === "sem_consulta" && <span className="font-semibold text-[#DC2626]">{mostrarVendedora ? " · " : ""}sem consulta</span>}
          {t.consulta === "adiantamento_pendente" && <span className="font-semibold text-[#B45309]">{mostrarVendedora ? " · " : ""}adiantamento pendente</span>}
          {!fechado && t.aviso === "fechar" && (
            <span className="font-semibold text-[#DC2626]"> · fecha sozinho em {Math.max(t.fechaEmDias, 0)}d</span>
          )}
        </p>
      )}
      <div className="mt-2 border-t border-[#F1F5F9] pt-2">
        <AcoesCartao
          ticketId={t.id}
          cliente={t.cliente_nome}
          telefone={t.telefone}
          linkSz={linkSz}
          linkSgp={linkSgp}
          fechado={fechado}
          podeExcluir={podeExcluir}
        />
      </div>
    </div>
  );
}


const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);

/**
 * Faixa "Meu dia" (15/12/2026): números de hoje da agente pela conversão REAL
 * (só leads de conversa) e a posição dela no ranking do dia. Ela não vê os
 * números das colegas.
 */
function MeuDia({ conv, vendedorId }: { conv: ConversaoDoDia; vendedorId: string }) {
  const eu = conv.linhas.find((l) => l.vendedorId === vendedorId);
  const d = eu?.dia ?? { recebidos: 0, atendidos: 0, convertidos: 0, perdidos: 0, taxa: null };
  const rk = mensagemRanking(conv.linhas, vendedorId);
  const primeiro = eu?.posicao === 1;
  const itens: { rotulo: string; valor: string; cor?: string }[] = [
    { rotulo: "Recebidos", valor: String(d.recebidos) },
    { rotulo: "Atendidos", valor: String(d.atendidos) },
    { rotulo: "Convertidos", valor: String(d.convertidos), cor: "text-[#34D399]" },
    { rotulo: "Perdidos", valor: String(d.perdidos), cor: "text-[#F87171]" },
    { rotulo: "Conversão hoje", valor: pct(d.taxa) },
    { rotulo: "Conversão no mês", valor: pct(eu?.mes.taxa ?? null) },
  ];
  return (
    <section aria-label="Meu dia" className="grid gap-3 rounded-xl border border-[#263C60] bg-[#112448] p-3 lg:grid-cols-[1fr_auto]">
      <div>
        <p className="px-1 text-xs font-semibold text-[#94A3B8]">
          Meu dia · {ddmm(conv.dia)}
          {eu && eu.vendasSemLead > 0 && (
            <span className="font-normal"> · +{eu.vendasSemLead} {eu.vendasSemLead === 1 ? "venda" : "vendas"} sem lead (não contam na conversão)</span>
          )}
        </p>
        <dl className="mt-1.5 grid grid-cols-3 gap-2 sm:grid-cols-6">
          {itens.map((i) => (
            <div key={i.rotulo} className="rounded-lg bg-[#07152F] px-2.5 py-2">
              <dt className="text-[11px] leading-tight text-[#94A3B8]">{i.rotulo}</dt>
              <dd className={cn("text-xl font-bold tabular-nums leading-tight text-[#FFFFFF]", i.cor)}>{i.valor}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div
        className={cn(
          "flex items-center gap-3 rounded-lg px-4 py-3 lg:w-80",
          primeiro ? "bg-[#FBBF24] text-[#1C1917]" : "bg-[#0052FF] text-[#FFFFFF]"
        )}
      >
        <Trophy className="h-8 w-8 shrink-0" aria-hidden />
        <div className="min-w-0">
          <p className="text-sm font-bold leading-snug">{rk.titulo}</p>
          {rk.detalhe && <p className="mt-0.5 text-xs opacity-90">{rk.detalhe}</p>}
        </div>
      </div>
    </section>
  );
}

/** visão da gestão: a mesma conta por vendedora, com o ranking completo */
function DiaDaEquipe({ conv, destaque }: { conv: ConversaoDoDia; destaque: string | null }) {
  const linhas = conv.linhas.filter((l) => l.dia.recebidos + l.dia.atendidos + l.dia.convertidos + l.dia.perdidos + l.vendasSemLead + l.mes.convertidos > 0);
  const soma = (f: (l: (typeof linhas)[number]) => number) => linhas.reduce((a, l) => a + f(l), 0);
  const tc = soma((l) => l.dia.convertidos);
  const tp = soma((l) => l.dia.perdidos);
  const mc = soma((l) => l.mes.convertidos);
  const mp = soma((l) => l.mes.perdidos);
  const th = "px-2 py-1.5 text-right font-semibold";
  const td = "px-2 py-1.5 text-right tabular-nums";
  return (
    <details className="group rounded-xl border border-[#263C60] bg-[#112448]" open>
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        <Trophy className="h-4 w-4 text-[#FBBF24]" aria-hidden />
        Dia da equipe · {ddmm(conv.dia)}
        <span className="font-normal text-[#94A3B8]">
          · conversão real hoje {pct(tc + tp ? tc / (tc + tp) : null)} · no mês {pct(mc + mp ? mc / (mc + mp) : null)}
        </span>
        <span className="ml-auto text-xs font-normal text-[#94A3B8] group-open:hidden">mostrar</span>
      </summary>
      <div className="overflow-x-auto px-3 pb-3">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="text-xs text-[#94A3B8]">
            <tr className="border-b border-[#263C60]">
              <th className="px-2 py-1.5 text-left font-semibold">Ranking do dia</th>
              <th className={th}>Recebidos</th>
              <th className={th}>Atendidos</th>
              <th className={th}>Convertidos</th>
              <th className={th}>Perdidos</th>
              <th className={th}>Conversão do dia</th>
              <th className={th}>Conversão do mês</th>
              <th className={th} title="Vendas lançadas no SGP ou à mão, sem lead de conversa: não entram na conversão">Vendas sem lead</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={l.vendedorId} className={cn("border-b border-[#1A3260]", destaque === l.vendedorId && "bg-[#1A3260]")}>
                <td className="px-2 py-1.5">
                  <span className={cn("mr-2 inline-block w-7 text-xs font-bold", l.posicao === 1 ? "text-[#FBBF24]" : "text-[#94A3B8]")}>
                    {l.posicao ? `${l.posicao}º` : "—"}
                  </span>
                  {l.nome}
                </td>
                <td className={td}>{l.dia.recebidos}</td>
                <td className={td}>{l.dia.atendidos}</td>
                <td className={cn(td, "text-[#34D399]")}>{l.dia.convertidos}</td>
                <td className={cn(td, "text-[#F87171]")}>{l.dia.perdidos}</td>
                <td className={cn(td, "font-bold")}>{pct(l.dia.taxa)}</td>
                <td className={td}>{pct(l.mes.taxa)}</td>
                <td className={cn(td, "text-[#94A3B8]")}>{l.vendasSemLead || "—"}</td>
              </tr>
            ))}
            {linhas.length === 0 && (
              <tr>
                <td colSpan={8} className="px-2 py-4 text-center text-[#94A3B8]">Nenhum movimento hoje ainda.</td>
              </tr>
            )}
          </tbody>
        </table>
        <p className="mt-2 text-[11px] text-[#94A3B8]">
          Conversão real: só leads que chegaram por conversa. Entra no ranking quem tem pelo menos {RANKING_MINIMO_DESFECHOS} desfechos no dia.
        </p>
      </div>
    </details>
  );
}

export default async function CrmPage({
  searchParams,
}: {
  searchParams: Record<string, string | undefined>;
}) {
  const usuario = await exigirUsuario();
  const periodo = resolverPeriodo(searchParams);
  await executarRotinasCrm();

  const filtros: FiltrosCrm = {
    busca: searchParams.q || undefined,
    popId: searchParams.pop || null,
    vendedorId: searchParams.vend || null,
    origem: (searchParams.origem as FiltrosCrm["origem"]) || null,
    meus: searchParams.meus === "1",
    semVendedor: searchParams.sem_vendedor === "1",
    semContato24h: searchParams.sem_contato === "1",
    emRisco: searchParams.risco === "1",
    altoValor: searchParams.alto_valor === "1",
    perdidos: searchParams.perdidos === "1",
    foraDaConversao: searchParams.fora === "1",
    semConsulta: searchParams.sem_consulta === "1",
    retornoHoje: searchParams.retorno_hoje === "1",
    atrasados: searchParams.atrasados === "1",
    ativos: searchParams.ativos === "1",
    followupIa: searchParams.ia === "1",
    ordem: searchParams.ordem === "chegada" ? "chegada" : "prioridade",
  };
  const ehVend = ehAgenteCrm(usuario.perfil);

  const supabase = criarClienteServidor();
  const [d, meta, { data: pops }, { data: vendedoras }, linkTemplate, { data: motivosExport }, { data: cfgSz }, conv] =
    await Promise.all([
      carregarCrm(periodo, usuario, filtros),
      metaDoMes(usuario, { vendedorId: filtros.vendedorId, popId: filtros.popId }),
      supabase.from("pops").select("id, nome").order("nome"),
      supabase.from("vendedores").select("id, nome").eq("ativo", true).order("nome"),
      templateLinkSgp(),
      // filtro por motivo na exportação (30/11/2026): inclui os inativos, que ainda aparecem em tickets antigos
      supabase.from("motivos_nao_conversao").select("id, nome, ativo").order("ordem"),
      // contato com o cliente só pelo SZ Chat (14/10/2026)
      criarClienteAdmin().from("integracoes_config").select("config").eq("sistema", "szchat").maybeSingle(),
      // conversão real e ranking do dia (15/12/2026)
      conversaoDoDia().catch(() => null),
    ]);
  const linkSz = String((cfgSz?.config as Record<string, unknown> | null)?.base_url ?? "https://interlig.sz.chat").replace(/\/+$/, "");
  const horasSla = d.agente.horasSemContato;

  // helpers de URL preservando filtros
  const baseQs = new URLSearchParams();
  for (const [k, v] of Object.entries(searchParams)) if (v) baseQs.set(k, v);
  const comChip = (chave: string) => {
    const qs = new URLSearchParams(baseQs);
    if (qs.get(chave) === "1") qs.delete(chave);
    else qs.set(chave, "1");
    return `/crm?${qs.toString()}`;
  };
  const comValor = (chave: string, valor: string | null) => {
    const qs = new URLSearchParams(baseQs);
    if (valor === null) qs.delete(chave);
    else qs.set(chave, valor);
    if (chave === "periodo") {
      qs.delete("de");
      qs.delete("ate");
    }
    return `/crm?${qs.toString()}`;
  };
  const chipAtivo = (chave: string) => searchParams[chave] === "1";
  const periodoAtivo = searchParams.periodo ?? "mes";

  const filtrosExtras: { chave: string; rotulo: string }[] = [
    ...(usuario.vendedor_id && !ehVend ? [{ chave: "meus", rotulo: "Meus tickets" }] : []),
    { chave: "atrasados", rotulo: "Atendimentos atrasados" },
    { chave: "retorno_hoje", rotulo: "Retornos de hoje" },
    { chave: "sem_contato", rotulo: `Sem contato há ${horasSla}h` },
    { chave: "sem_consulta", rotulo: "Sem consulta" },
    { chave: "risco", rotulo: "Em risco" },
    { chave: "alto_valor", rotulo: "Alto valor" },
    { chave: "ia", rotulo: "Follow-up sugerido pela IA" },
    ...(!ehVend ? [{ chave: "sem_vendedor", rotulo: "Sem responsável" }] : []),
    { chave: "perdidos", rotulo: "Não convertidos" },
    { chave: "fora", rotulo: "Fora da conversão" },
  ];
  const extrasAtivos = filtrosExtras.filter((c) => chipAtivo(c.chave)).length;
  const temFiltro = [...baseQs.keys()].some((k) => !["periodo", "de", "ate", "ordem"].includes(k));

  const verNaoConvertidos = Boolean(filtros.perdidos || filtros.foraDaConversao);
  const colunas: EtapaTicket[] = verNaoConvertidos ? ["proposta"] : COLUNAS_QUADRO;
  const primeiroNome = usuario.nome.trim().split(/\s+/)[0] ?? "";
  const nomeMes = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" }).format(new Date(`${meta.mes}T12:00:00Z`));
  const pctMeta = meta.meta ? meta.vendas / meta.meta : null;
  const hojeRotulo = ddmm(new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10));

  // aviso de virada de mês (últimos 3 dias): o que ficar aberto fecha no dia 1º
  const stm = new Date(Date.now() - 3 * 3600_000);
  const fimMes = new Date(Date.UTC(stm.getUTCFullYear(), stm.getUTCMonth() + 1, 0));
  const diasParaFim = fimMes.getUTCDate() - stm.getUTCDate();

  const cartoes: {
    chave: string | null;
    href: string | null;
    titulo: string;
    icone: LucideIcon;
    cor: string;
    valor: string;
    sufixo?: string;
    detalhe: string;
    barra?: number | null;
  }[] = [
    {
      chave: null,
      href: ehVend ? "/minhas-vendas" : null,
      titulo: meta.escopo === "time" ? "Meta do time no mês" : meta.escopo === "vendedora" ? "Meta da vendedora no mês" : "Minha meta do mês",
      icone: Target,
      cor: "bg-[#0052FF] text-[#FFFFFF]",
      valor: meta.meta ? `${meta.vendas} de ${meta.meta}` : String(meta.vendas),
      sufixo: meta.vendas === 1 ? "venda" : "vendas",
      detalhe: meta.meta
        ? `${Math.round((pctMeta ?? 0) * 100)}% da meta · ${nomeMes} até hoje`
        : `Meta não definida · ${nomeMes} até hoje`,
      barra: pctMeta,
    },
    {
      chave: "ativos",
      href: comChip("ativos"),
      titulo: ehVend ? "Meus leads ativos" : "Leads ativos",
      icone: Users,
      cor: "bg-[#17428D] text-[#FFFFFF]",
      valor: String(d.agente.ativos),
      detalhe: "Oportunidades em andamento agora",
    },
    {
      chave: "retorno_hoje",
      href: comChip("retorno_hoje"),
      titulo: "Retornos de hoje",
      icone: CalendarClock,
      cor: "bg-[#FBBF24] text-[#1C1917]",
      valor: String(d.agente.retornosHoje),
      detalhe: `Contatos agendados para ${hojeRotulo}`,
    },
    {
      chave: "atrasados",
      href: comChip("atrasados"),
      titulo: "Atendimentos atrasados",
      icone: Clock,
      cor: "bg-[#DC2626] text-[#FFFFFF]",
      valor: String(d.agente.atrasados),
      detalhe: `Retorno vencido ou ${horasSla}h sem contato`,
    },
  ];

  const selectCls =
    "h-9 rounded-lg border border-[#263C60] bg-[#07152F] px-2.5 text-sm text-[#F8FAFC] outline-none focus-visible:ring-2 focus-visible:ring-[#0052FF]";
  const segmento = (ativo: boolean) =>
    cn(
      "rounded-md px-3 py-1.5 text-sm font-medium",
      ativo ? "bg-[#0052FF] text-[#FFFFFF]" : "text-[#CBD5E1] hover:bg-[#1A3260]"
    );

  return (
    <div className="crm-marinho -m-4 flex min-h-[calc(100dvh-3.5rem)] flex-col bg-[#07152F] text-[#F8FAFC] lg:-m-6 lg:min-h-[max(calc(100%+3rem),calc(100dvh-3.5rem))]">
      <div className="shrink-0 space-y-3 px-4 pt-4 lg:px-6">
        {/* cabeçalho */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-bold tracking-tight text-[#FFFFFF]">Olá, {primeiroNome}!</h1>
            <p className="text-sm text-[#94A3B8]">
              {ehVend
                ? "Gerencie suas oportunidades e acompanhe suas vendas."
                : "Oportunidades do time. Use os filtros para ver uma vendedora ou cidade."}
            </p>
          </div>
          <form method="get" className="flex h-10 w-full items-center gap-2 rounded-lg border border-[#263C60] bg-[#112448] px-3 sm:w-80 lg:w-96">
            {[...baseQs.entries()]
              .filter(([k]) => k !== "q")
              .map(([k, v]) => (
                <input key={k} type="hidden" name={k} value={v} />
              ))}
            <Search className="h-4 w-4 shrink-0 text-[#94A3B8]" aria-hidden />
            <input
              name="q"
              defaultValue={searchParams.q ?? ""}
              placeholder="Buscar cliente, telefone ou contrato"
              aria-label="Buscar cliente, telefone ou contrato"
              className="w-full bg-transparent text-sm text-[#F8FAFC] outline-none placeholder:text-[#94A3B8]"
            />
          </form>
          <Link
            href="/crm/novo"
            className="flex h-10 items-center gap-1.5 rounded-lg bg-[#0052FF] px-4 text-sm font-semibold text-[#FFFFFF] hover:bg-[#0047DB]"
          >
            <Plus className="h-4 w-4" /> Nova oportunidade
          </Link>
        </div>

        {/* indicadores do agente (clicáveis: viram filtro do quadro) */}
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {cartoes.map((c) => {
            const ativo = c.chave ? chipAtivo(c.chave) : false;
            const Icone = c.icone;
            const corpo = (
              <>
                <Icone className="mt-0.5 hidden h-7 w-7 shrink-0 opacity-90 sm:block" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold leading-tight opacity-95 sm:truncate">{c.titulo}</p>
                  <p className="mt-0.5 text-xl font-bold tabular-nums leading-tight sm:text-2xl">
                    {c.valor}
                    {c.sufixo && <span className="ml-1.5 text-sm font-medium opacity-90">{c.sufixo}</span>}
                  </p>
                  {c.barra != null && (
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#FFFFFF]/25">
                      <div className="h-full rounded-full bg-[#FFFFFF]" style={{ width: `${Math.min(c.barra * 100, 100)}%` }} />
                    </div>
                  )}
                  <p className="mt-1 line-clamp-2 text-xs opacity-90 sm:line-clamp-none sm:truncate">{c.detalhe}</p>
                </div>
              </>
            );
            const classe = cn(
              "flex items-start gap-3 rounded-xl p-3 sm:p-3.5",
              c.cor,
              ativo && "ring-2 ring-[#FFFFFF] ring-offset-2 ring-offset-[#07152F]"
            );
            return c.href ? (
              <Link
                key={c.titulo}
                href={c.href}
                aria-pressed={c.chave ? ativo : undefined}
                title={c.chave ? (ativo ? "Clique para tirar o filtro" : "Clique para filtrar o quadro") : "Abrir Minhas vendas"}
                className={cn(classe, "transition-opacity hover:opacity-95")}
              >
                {corpo}
              </Link>
            ) : (
              <div key={c.titulo} className={classe}>
                {corpo}
              </div>
            );
          })}
        </div>

        {/* conversão real e ranking do dia (15/12/2026) */}
        {conv && ehVend && usuario.vendedor_id && <MeuDia conv={conv} vendedorId={usuario.vendedor_id} />}
        {conv && !ehVend && <DiaDaEquipe conv={conv} destaque={filtros.vendedorId ?? null} />}

        {/* barra de filtros */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#263C60] bg-[#112448] p-2">
          <div className="flex rounded-lg bg-[#07152F] p-0.5" title="Período dos contratos fechados; os abertos aparecem sempre">
            {[
              { p: "hoje", r: "Hoje" },
              { p: "semana", r: "Semana" },
              { p: "mes", r: "Mês" },
            ].map(({ p, r }) => (
              <Link key={p} href={comValor("periodo", p)} className={segmento(periodoAtivo === p)}>
                {r}
              </Link>
            ))}
          </div>
          <form method="get" className="flex flex-wrap items-center gap-2">
            {[...baseQs.entries()]
              .filter(([k]) => !["pop", "vend", "origem"].includes(k))
              .map(([k, v]) => (
                <input key={k} type="hidden" name={k} value={v} />
              ))}
            <select name="pop" defaultValue={searchParams.pop ?? ""} className={selectCls} aria-label="Cidade (POP)">
              <option value="">POP: todos</option>
              {(pops ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  POP: {p.nome}
                </option>
              ))}
            </select>
            {!ehVend && (
              <select name="vend" defaultValue={searchParams.vend ?? ""} className={selectCls} aria-label="Vendedora">
                <option value="">Vendedora: todas</option>
                {(vendedoras ?? []).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.nome}
                  </option>
                ))}
              </select>
            )}
            <select name="origem" defaultValue={searchParams.origem ?? ""} className={selectCls} aria-label="Origem">
              <option value="">Origem: todas</option>
              <option value="sz_auto">Origem: WhatsApp</option>
              <option value="site">Origem: Site</option>
              <option value="manual">Origem: Manual</option>
            </select>
            <button type="submit" className="h-9 rounded-lg border border-[#263C60] px-3 text-sm font-semibold text-[#F8FAFC] hover:bg-[#1A3260]">
              Aplicar
            </button>
          </form>
          <details className="relative">
            <summary
              className={cn(
                "flex h-9 cursor-pointer list-none items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold [&::-webkit-details-marker]:hidden",
                extrasAtivos > 0 ? "border-[#0052FF] bg-[#0052FF] text-[#FFFFFF]" : "border-[#263C60] text-[#F8FAFC] hover:bg-[#1A3260]"
              )}
            >
              <SlidersHorizontal className="h-4 w-4" /> Filtros{extrasAtivos > 0 ? ` (${extrasAtivos})` : ""}
            </summary>
            <div className="absolute left-0 z-30 mt-1.5 w-64 rounded-lg border border-[#263C60] bg-[#0B1D40] p-1.5 shadow-lg">
              {filtrosExtras.map((c) => (
                <Link
                  key={c.chave}
                  href={comChip(c.chave)}
                  aria-pressed={chipAtivo(c.chave)}
                  className={cn(
                    "flex items-center justify-between rounded-md px-2.5 py-1.5 text-sm",
                    chipAtivo(c.chave) ? "bg-[#0052FF] text-[#FFFFFF]" : "text-[#CBD5E1] hover:bg-[#1A3260]"
                  )}
                >
                  {c.rotulo}
                  {chipAtivo(c.chave) && <span aria-hidden>✓</span>}
                </Link>
              ))}
            </div>
          </details>
          <div className="flex rounded-lg bg-[#07152F] p-0.5" aria-label="Ordem dos cartões">
            <Link href={comValor("ordem", null)} className={segmento(filtros.ordem !== "chegada")} title="Atrasados, retornos de hoje e pendências primeiro">
              Prioridade
            </Link>
            <Link href={comValor("ordem", "chegada")} className={segmento(filtros.ordem === "chegada")} title="Os mais novos primeiro">
              Mais novos
            </Link>
          </div>
          {temFiltro && (
            <Link href={`/crm${searchParams.periodo ? `?periodo=${searchParams.periodo}` : ""}`} className="px-1.5 text-sm font-medium text-[#93C5FD] hover:underline">
              Limpar filtros
            </Link>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <AtualizarSz />
            <ExportarCsv
              vendedoras={vendedoras ?? []}
              motivos={motivosExport ?? []}
              pops={pops ?? []}
              de={periodo.de}
              ate={periodo.ate}
              mostrarVendedora={!ehVend}
            />
            <a
              href={`/api/crm/exportar?situacao=nao_convertido&de=${periodo.de}&ate=${periodo.ate}`}
              className="rounded-lg border border-[#263C60] bg-[#112448] px-3 py-1.5 text-xs font-semibold text-[#F8FAFC] hover:bg-[#1A3260]"
              title="Baixa a planilha (CSV) com os perdidos do período para contato posterior"
            >
              ⬇ Perdidos
            </a>
            {!ehVend && (
              <span className="rounded-lg bg-[#064E3B] px-2.5 py-1.5 text-xs font-semibold text-[#A7F3D0]" title="Vendas do período já casadas com o contrato do SGP">
                Reconciliação SGP{" "}
                {d.kpis.reconciliacao.taxa === null ? "—" : formatarPercentual(d.kpis.reconciliacao.taxa, 0)}
              </span>
            )}
          </div>
        </div>

        {diasParaFim <= 3 && d.agente.ativos > 0 && (
          <p className="rounded-lg bg-[#FBBF24] px-3 py-2 text-xs text-[#1C1917]">
            <strong>Virada de mês:</strong> {d.agente.ativos} negociação(ões) em aberto precisam de desfecho até{" "}
            {ddmm(fimMes.toISOString().slice(0, 10))}. O que ficar aberto fecha sozinho como &quot;Mês encerrado sem
            conversão&quot; no dia 1º (dá para reabrir em até 30 dias).
          </p>
        )}
      </div>

      {/* quadro: ocupa o resto da tela; cada coluna rola sozinha */}
      <div className="min-h-0 flex-1 px-4 pb-6 pt-3 lg:h-[max(660px,calc(100dvh-20rem))] lg:flex-none lg:px-6 lg:pb-8">
        <div className="flex h-full snap-x snap-mandatory gap-3 overflow-x-auto pb-1 lg:snap-none">
          {colunas.map((etapa) => {
            const e = ETAPAS[etapa === "proposta" && filtros.foraDaConversao ? "pre_cadastro" : etapa];
            const Icone = e.icone;
            const itens = d.colunas[etapa];
            const rotulo = etapa === "proposta" && filtros.foraDaConversao ? "Fora da conversão" : e.rotulo;
            const unica = colunas.length === 1;
            return (
              <section
                key={etapa}
                aria-label={rotulo}
                className={cn(
                  "flex min-w-[264px] flex-1 snap-start lg:min-w-[220px] flex-col overflow-hidden rounded-xl border border-[#263C60] bg-[#112448]",
                )}
              >
                <header className={cn("flex shrink-0 items-center gap-2 px-3 py-2.5", e.fundo, e.texto)}>
                  <Icone className="h-4 w-4 shrink-0" aria-hidden />
                  <h2 className="min-w-0 flex-1 truncate text-sm font-bold">{rotulo}</h2>
                  <span className={cn("rounded-full bg-[#FFFFFF] px-2 py-0.5 text-xs font-bold tabular-nums", e.contagem)}>
                    {itens.length}
                  </span>
                </header>
                <div
                  className={cn(
                    "min-h-0 flex-1 overflow-y-auto p-2 max-lg:max-h-[70vh]",
                    unica ? "grid content-start gap-2 sm:grid-cols-2 xl:grid-cols-4" : "flex flex-col gap-2"
                  )}
                >
                  {itens.map((t) => (
                    <Cartao
                      key={t.id}
                      t={t}
                      horasSla={horasSla}
                      linkTemplate={linkTemplate}
                      linkSz={linkSz}
                      mostrarVendedora={!ehVend}
                      podeExcluir={usuario.perfil === "gestor"}
                    />
                  ))}
                  {itens.length === 0 && (
                    <div className="flex flex-col items-center gap-3 px-2 py-10 text-center">
                      <p className="text-sm text-[#94A3B8]">Nenhuma oportunidade nesta etapa</p>
                      {etapa === "pre_cadastro" && (
                        <Link
                          href="/crm/novo"
                          className="flex items-center gap-1.5 rounded-lg border border-[#0052FF] px-3 py-1.5 text-sm font-semibold text-[#93C5FD] hover:bg-[#0052FF] hover:text-[#FFFFFF]"
                        >
                          <Plus className="h-4 w-4" /> Adicionar cliente
                        </Link>
                      )}
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
