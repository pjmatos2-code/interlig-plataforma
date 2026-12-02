"use client";

import { useEffect, useRef, useState } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import {
  adicionarNota,
  adicionarProposta,
  agendarFollowup,
  excluirTicket,
  fecharTicket,
  registrarTratativa,
  atualizarTicketDoSgp,
  type ResumoSgp,
  mudarEtapa,
  reabrirTicket,
  reatribuirTicket,
  type EstadoAcao,
} from "../acoes";
import { formatarMoeda } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { CheckCircle2, PlusCircle, Trash2, XCircle } from "lucide-react";
import { ROTULO_ETAPA, ROTULO_ORIGEM, type CategoriaOrigem, type EtapaTicket } from "@/lib/tipos";
import { motivoForaDaConversao } from "@/lib/indicadores/crm";

const inicial: EstadoAcao = {};
// "Criação do contrato" saiu do funil (02/12/2026); ticket que ainda está
// nela aparece marcado em Contato inicial
const ETAPAS: EtapaTicket[] = ["novo", "em_atendimento"];

function BotaoEnviar({
  rotulo,
  variante,
  className,
  icone,
}: {
  rotulo: string;
  variante?: "default" | "destructive";
  className?: string;
  icone?: React.ReactNode;
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variante} disabled={pending} className={cn("gap-2", className)}>
      {!pending && icone}
      {pending ? "Enviando…" : rotulo}
    </Button>
  );
}

function Erro({ estado }: { estado: EstadoAcao }) {
  if (!estado.erro) return null;
  return (
    <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{estado.erro}</p>
  );
}

// ---------------------------------------------------------------------------
export function BarraEtapas({ ticketId, etapaAtual }: { ticketId: string; etapaAtual: EtapaTicket }) {
  const router = useRouter();
  const [aguardando, setAguardando] = useState<string | null>(null);

  if (etapaAtual === "fechado") return null;

  // etapas em seta (modelo de 10/10/2026); clicar muda a etapa
  return (
    <div className="grid grid-cols-2">
      {ETAPAS.map((etapa, i) => {
        const atual =
          etapa === etapaAtual || (etapa === "em_atendimento" && etapaAtual === "aguardando");
        return (
          <button
            key={etapa}
            type="button"
            disabled={atual || aguardando !== null}
            onClick={async () => {
              setAguardando(etapa);
              await mudarEtapa(ticketId, etapa);
              setAguardando(null);
              router.refresh();
            }}
            style={{
              clipPath:
                i === 0
                  ? "polygon(0 0, calc(100% - 14px) 0, 100% 50%, calc(100% - 14px) 100%, 0 100%)"
                  : i === ETAPAS.length - 1
                    ? "polygon(0 0, 100% 0, 100% 100%, 0 100%, 14px 50%)"
                    : "polygon(0 0, calc(100% - 14px) 0, 100% 50%, calc(100% - 14px) 100%, 0 100%, 14px 50%)",
            }}
            className={cn(
              "-mr-2 flex min-h-[44px] items-center justify-center gap-1.5 py-2 pl-2 pr-4 text-[11px] font-medium transition-colors last:mr-0 last:pr-2 sm:gap-2 sm:px-4 sm:text-sm",
              i > 0 && "pl-5 sm:pl-6",
              atual ? "bg-interlig-azul text-white" : "bg-slate-100 text-foreground hover:bg-sky-100",
              aguardando === etapa && "opacity-50"
            )}
          >
            <span
              className={cn(
                "flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold sm:h-6 sm:w-6 sm:text-xs",
                atual ? "bg-white text-interlig-azul" : "bg-card text-foreground shadow-sm"
              )}
            >
              {i + 1}
            </span>
            <span className="text-left leading-tight">{ROTULO_ETAPA[etapa]}</span>
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
export function FormularioFechamento({
  ticketId,
  telefone,
  cpf,
  planos,
  motivos,
  scoreFaixa,
  adiantamentoValor,
  adiantamentoRecebido,
  modoCredito = "monitoring",
}: {
  ticketId: string;
  telefone: string | null;
  cpf: string | null;
  planos: { id: string; nome: string }[];
  motivos: { id: string; nome: string }[];
  scoreFaixa?: string | null;
  adiantamentoValor?: number | null;
  adiantamentoRecebido?: boolean;
  /** "monitoring" (fase atual: alerta, nunca trava) | "enforced" (futuro) */
  modoCredito?: "monitoring" | "enforced";
}) {
  const [estado, acao] = useFormState(fecharTicket, inicial);
  const [desfecho, setDesfecho] = useState<"convertido" | "nao_convertido" | "">("");
  // tratativa que veio do "Registrar tratativa" (Vendido/Perdido) — gravada junto
  const [tratativa, setTratativa] = useState("");
  const [obs, setObs] = useState("");
  useEffect(() => {
    const ouvir = (e: Event) => {
      const d = (e as CustomEvent<{ desfecho: "convertido" | "nao_convertido"; texto: string }>).detail;
      setDesfecho(d.desfecho);
      setTratativa(d.texto);
      if (d.desfecho === "nao_convertido") setObs((atual) => atual || d.texto);
    };
    window.addEventListener("tratativa-desfecho", ouvir);
    return () => window.removeEventListener("tratativa-desfecho", ouvir);
  }, []);
  const [motivoSel, setMotivoSel] = useState("");
  // "Outra cidade": a cidade é obrigatória — mede a demanda por expansão da rede
  const ehOutraCidade = motivos.find((m) => m.id === motivoSel)?.nome === "Outra cidade";
  // "Já é cliente da base" e "Transferido" (17/11/2026): não foi oportunidade de venda
  const motivoNaoConta = motivoForaDaConversao(motivos.find((m) => m.id === motivoSel)?.nome);
  // política de crédito (fase monitoramento): fechar Vendida com adiantamento
  // pendente mostra uma confirmação simples — NUNCA bloqueia o prosseguimento
  const [confirmarCredito, setConfirmarCredito] = useState(false);
  const [creditoOk, setCreditoOk] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const precisaConfirmarCredito =
    desfecho === "convertido" &&
    !creditoOk &&
    !adiantamentoRecebido &&
    (adiantamentoValor ?? 0) > 0 &&
    (scoreFaixa === "amarelo" || scoreFaixa === "vermelho");

  return (
    <form
      ref={formRef}
      action={acao}
      onSubmit={(e) => {
        if (precisaConfirmarCredito) {
          e.preventDefault();
          setConfirmarCredito(true);
        }
      }}
      className="space-y-3"
    >
      <input type="hidden" name="ticket_id" value={ticketId} />

      {confirmarCredito && (
        <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
          <p className="font-medium text-amber-900">
            Pagamento antecipado ainda não confirmado.
          </p>
          <p className="text-amber-900">
            A condição recomendada para este cliente é{" "}
            <strong>R$ {Number(adiantamentoValor ?? 0).toFixed(2).replace(".", ",")}</strong> de
            adiantamento de fatura. Deseja continuar mesmo assim?
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setConfirmarCredito(false)}
              className="rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-white"
            >
              Voltar e conferir pagamento
            </button>
            {/* arquitetura preparada para o modo enforced (futuro, decisão da
                gestão): nele o prosseguimento sem pagamento não é oferecido.
                Hoje TODAS as unidades operam em monitoring. */}
            {modoCredito === "monitoring" && (
            <button
              type="button"
              onClick={async () => {
                // registra o prosseguimento (auditoria do piloto) e segue —
                // decisão da gestão: a venda não é travada nesta fase
                const { registrarProsseguimentoSemPagamento } = await import("../acoes");
                await registrarProsseguimentoSemPagamento(ticketId).catch(() => null);
                setCreditoOk(true);
                setConfirmarCredito(false);
                setTimeout(() => formRef.current?.requestSubmit(), 0);
              }}
              className="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white"
            >
              Continuar atendimento
            </button>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => setDesfecho("convertido")}
          aria-pressed={desfecho === "convertido"}
          className={cn(
            "flex items-center gap-3 rounded-lg border-2 px-4 py-3 text-left transition-colors",
            desfecho === "convertido"
              ? "border-farol-verde bg-farol-verde/15 ring-2 ring-farol-verde/30"
              : "border-farol-verde/30 bg-farol-verde/5 hover:border-farol-verde/60"
          )}
        >
          <CheckCircle2 className="h-9 w-9 shrink-0 fill-farol-verde text-white" />
          <span>
            <span className="block text-sm font-semibold text-farol-verde">Convertido</span>
            <span className="block text-xs text-muted-foreground">Cliente virou contrato</span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => setDesfecho("nao_convertido")}
          aria-pressed={desfecho === "nao_convertido"}
          className={cn(
            "flex items-center gap-3 rounded-lg border-2 px-4 py-3 text-left transition-colors",
            desfecho === "nao_convertido"
              ? "border-farol-vermelho bg-farol-vermelho/15 ring-2 ring-farol-vermelho/30"
              : "border-farol-vermelho/30 bg-farol-vermelho/5 hover:border-farol-vermelho/60"
          )}
        >
          <XCircle className="h-9 w-9 shrink-0 fill-farol-vermelho text-white" />
          <span>
            <span className="block text-sm font-semibold text-farol-vermelho">Não convertido</span>
            <span className="block text-xs text-muted-foreground">Prospect não avançou</span>
          </span>
        </button>
      </div>
      <input type="hidden" name="desfecho" value={desfecho} />
      <input type="hidden" name="tratativa" value={tratativa} />
      {tratativa && (
        <p className="rounded-md bg-sky-50 px-3 py-2 text-xs text-sky-900">
          Tratativa que será registrada: “{tratativa}”
        </p>
      )}

      {desfecho === "convertido" && (
        <div className="space-y-3 rounded-md border bg-muted/30 p-3">
          <div className="space-y-1.5">
            <Label htmlFor="plano_id">Plano vendido *</Label>
            <select
              id="plano_id"
              name="plano_id"
              required
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">Selecione…</option>
              {planos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="origem_cadastro">Origem de entrada *</Label>
            <select
              id="origem_cadastro"
              name="origem_cadastro"
              required
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">Selecione…</option>
              {(Object.keys(ROTULO_ORIGEM) as CategoriaOrigem[]).map((o) => (
                <option key={o} value={o}>
                  {ROTULO_ORIGEM[o]}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="cpf">CPF</Label>
              <Input id="cpf" name="cpf" defaultValue={cpf ?? ""} placeholder="p/ reconciliar" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="telefone">Telefone</Label>
              <Input id="telefone" name="telefone" defaultValue={telefone ?? ""} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            CPF ou telefone é obrigatório — é o que cruza este ticket com o contrato no SGP (5.17).
          </p>
        </div>
      )}

      {desfecho === "nao_convertido" && (
        <div className="space-y-3 rounded-md border bg-muted/30 p-3">
          <div className="space-y-1.5">
            <Label htmlFor="motivo_id">Motivo *</Label>
            <select
              id="motivo_id"
              name="motivo_id"
              required
              value={motivoSel}
              onChange={(e) => setMotivoSel(e.target.value)}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">Selecione…</option>
              {motivos.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nome}
                </option>
              ))}
            </select>
            {motivoNaoConta && (
              <p className="text-xs text-muted-foreground">
                Este motivo não conta na conversão nem entra nos perdidos.
              </p>
            )}
          </div>
          {ehOutraCidade && (
            <div className="space-y-1.5">
              <Label htmlFor="cidade_fora_area">Cidade do cliente *</Label>
              <Input
                id="cidade_fora_area"
                name="cidade_fora_area"
                required
                placeholder="Ex.: Anapu, Medicilândia, Uruará…"
              />
              <p className="text-xs text-muted-foreground">
                Usada para medir a procura em cidades onde ainda não atendemos (página Mapa).
              </p>
            </div>
          )}
          <div className="space-y-1.5">
            {/* 14/10/2026: o gestor exigiu o motivo descrito — "Sem resposta" sozinho não diz o que foi tentado */}
            <Label htmlFor="observacao">Descreva o motivo *</Label>
            <textarea
              id="observacao"
              name="observacao"
              required
              minLength={10}
              rows={2}
              value={obs}
              onChange={(e) => setObs(e.target.value)}
              placeholder="Ex.: liguei 3 vezes e mandei WhatsApp, sem retorno · achou caro, ficou com a operadora atual"
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            />
            <p className="text-xs text-muted-foreground">Obrigatório: o que aconteceu e o que foi tentado (mínimo 10 caracteres).</p>
          </div>
        </div>
      )}

      <Erro estado={estado} />
      {desfecho !== "" && <BotaoEnviar rotulo="Fechar ticket" />}
      {desfecho === "" && (
        <p className="rounded-md bg-sky-50 px-3 py-2.5 text-xs text-sky-900">
          Selecione o desfecho — não existe fechar sem desfecho (PRD 3.9).
        </p>
      )}
    </form>
  );
}

// ---------------------------------------------------------------------------
export type PlanoOpcao = { id: string; nome: string; velocidade: string | null; valor_referencia: number | null };

export function FormularioProposta({ ticketId, planos }: { ticketId: string; planos: PlanoOpcao[] }) {
  const [estado, acao] = useFormState(adicionarProposta, inicial);
  const [planoId, setPlanoId] = useState("");
  const [valor, setValor] = useState("");

  function aoTrocarPlano(id: string) {
    setPlanoId(id);
    const p = planos.find((x) => x.id === id);
    // sugere o preço de tabela; a vendedora ainda pode editar (valor negociado)
    if (p?.valor_referencia) setValor(String(p.valor_referencia));
  }

  return (
    <form
      action={acao}
      className="space-y-2.5"
      key={estado.ok ? Date.now() : "proposta"} // limpa após salvar
    >
      <input type="hidden" name="ticket_id" value={ticketId} />
      <p className="text-sm font-semibold">Adicionar proposta</p>
      <div className="space-y-1.5">
        <Label htmlFor="proposta_plano_id" className="sr-only">Plano / produto</Label>
        <select
          id="proposta_plano_id"
          name="plano_id"
          value={planoId}
          onChange={(e) => aoTrocarPlano(e.target.value)}
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">Selecione um plano…</option>
          {planos.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome}
              {p.velocidade ? ` · ${p.velocidade}` : ""}
              {p.valor_referencia ? ` — ${formatarMoeda(p.valor_referencia)}` : ""}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-2.5 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="proposta_valor">Valor mensal (R$) *</Label>
          <Input
            id="proposta_valor"
            name="valor"
            type="number"
            step="0.01"
            min="0"
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            placeholder="0,00"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="proposta_observacao">Observação</Label>
          <Input id="proposta_observacao" name="observacao" placeholder="condição, desconto…" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <BotaoEnviar rotulo="Registrar proposta" icone={<PlusCircle className="h-4 w-4" />} />
        <span className="max-w-[16rem] text-xs text-muted-foreground">
          O valor da última proposta aparece no card do funil.
        </span>
      </div>
      <Erro estado={estado} />
    </form>
  );
}

// ---------------------------------------------------------------------------
export function FormularioNota({ ticketId }: { ticketId: string }) {
  const [estado, acao] = useFormState(adicionarNota, inicial);
  return (
    <form
      action={acao}
      className="flex gap-2"
      key={estado.ok ? Date.now() : "nota"} // limpa o campo após salvar
    >
      <input type="hidden" name="ticket_id" value={ticketId} />
      <Input name="texto" placeholder="Registrar tratativa / nota…" className="flex-1" />
      <BotaoEnviar rotulo="Anotar" />
      <Erro estado={estado} />
    </form>
  );
}

export function FormularioFollowup({ ticketId, atual }: { ticketId: string; atual: string | null }) {
  const [estado, acao] = useFormState(agendarFollowup, inicial);
  return (
    <form action={acao} className="flex items-center gap-2">
      <input type="hidden" name="ticket_id" value={ticketId} />
      <Input
        type="date"
        name="followup_em"
        defaultValue={atual ? atual.slice(0, 10) : ""}
        className="w-40"
      />
      <BotaoEnviar rotulo="Agendar retorno" className="bg-interlig-azul hover:bg-interlig-azul/90" />
      <Erro estado={estado} />
    </form>
  );
}

export function FormularioReatribuir({
  ticketId,
  vendedoras,
  atualId,
}: {
  ticketId: string;
  vendedoras: { id: string; nome: string }[];
  atualId: string | null;
}) {
  const [estado, acao] = useFormState(reatribuirTicket, inicial);
  return (
    <form action={acao} className="flex items-center gap-2">
      <input type="hidden" name="ticket_id" value={ticketId} />
      <select
        name="vendedor_id"
        defaultValue={atualId ?? ""}
        className="flex h-10 flex-1 rounded-md border border-input bg-background px-3 text-sm"
      >
        <option value="">Selecione a vendedora…</option>
        {vendedoras.map((v) => (
          <option key={v.id} value={v.id}>
            {v.nome}
          </option>
        ))}
      </select>
      <BotaoEnviar rotulo="Reatribuir" className="bg-sky-100 text-interlig-azul hover:bg-sky-200" />
      <Erro estado={estado} />
    </form>
  );
}

export function BotaoReabrir({ ticketId }: { ticketId: string }) {
  const router = useRouter();
  const [aguardando, setAguardando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <Button
        variant="outline"
        disabled={aguardando}
        onClick={async () => {
          setAguardando(true);
          const r = await reabrirTicket(ticketId);
          setErro(r.erro ?? null);
          setAguardando(false);
          router.refresh();
        }}
      >
        {aguardando ? "Reabrindo…" : "Reabrir ticket"}
      </Button>
      {erro && <p className="text-sm text-destructive">{erro}</p>}
    </div>
  );
}

/** Exclusão administrativa — só aparece para o Administrador (gestor). */
export function BotaoExcluir({ ticketId, cliente }: { ticketId: string; cliente: string }) {
  const [aguardando, setAguardando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <Button
        variant="outline"
        className="gap-2 border-2 border-destructive/70 px-5 font-semibold text-destructive hover:bg-destructive/10 hover:text-destructive"
        disabled={aguardando}
        onClick={async () => {
          if (
            !confirm(
              `Excluir definitivamente o ticket de "${cliente}"? Esta ação é permanente e apaga o histórico do ticket.`
            )
          )
            return;
          setAguardando(true);
          const r = await excluirTicket(ticketId);
          // sucesso redireciona para /crm; só chega aqui se deu erro
          setErro(r?.erro ?? "Falha ao excluir.");
          setAguardando(false);
        }}
      >
        {!aguardando && <Trash2 className="h-4 w-4" />}
        {aguardando ? "Excluindo…" : "Excluir ticket (admin)"}
      </Button>
      {erro && <p className="text-sm text-destructive">{erro}</p>}
    </div>
  );
}


/**
 * Registrar tratativa — o diário do ticket (essencial no corporativo):
 * "liguei, pediu retorno" vira nota datada no histórico e, se houver retorno
 * combinado, agenda o lembrete automaticamente.
 */
export function FormularioTratativa({ ticketId }: { ticketId: string }) {
  const router = useRouter();
  const [texto, setTexto] = useState("");
  // Meu Dia (14/10/2026): toda tratativa termina em Vendido, Perdido ou Reagendado
  const [desfecho, setDesfecho] = useState<"" | "reagendado" | "vendido" | "perdido">("");
  const [data, setData] = useState("");
  const [hora, setHora] = useState("");
  const [aguardando, setAguardando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  async function salvar() {
    setErro(null);
    if (!texto.trim()) return setErro("Descreva a tratativa (o que foi conversado).");
    if (!desfecho) return setErro("Escolha o desfecho: Vendido, Perdido ou Reagendado.");
    if (desfecho !== "reagendado") {
      // Vendido/Perdido: segue para o cartão de desfecho, que grava a tratativa junto
      window.dispatchEvent(
        new CustomEvent("tratativa-desfecho", {
          detail: { desfecho: desfecho === "vendido" ? "convertido" : "nao_convertido", texto: texto.trim() },
        })
      );
      document.getElementById("desfecho-ticket")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    setAguardando(true);
    setOk(false);
    const fd = new FormData();
    fd.set("ticket_id", ticketId);
    fd.set("texto", texto);
    fd.set("desfecho", "reagendado");
    fd.set("retorno_data", data);
    fd.set("retorno_hora", hora);
    const r = await registrarTratativa({}, fd);
    setErro(r.erro ?? null);
    setAguardando(false);
    if (!r.erro) {
      setTexto(""); setData(""); setHora(""); setDesfecho(""); setOk(true);
      setTimeout(() => setOk(false), 4000);
      router.refresh();
    }
  }

  const opcao = (valor: "reagendado" | "vendido" | "perdido", rotulo: string, cor: string) => (
    <button
      type="button"
      onClick={() => setDesfecho(valor)}
      aria-pressed={desfecho === valor}
      className={cn(
        "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
        desfecho === valor ? cor : "bg-card text-muted-foreground hover:bg-muted"
      )}
    >
      {rotulo}
    </button>
  );

  return (
    <div className="space-y-2">
      <textarea
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        placeholder="O que foi conversado? (ex.: liguei, cliente pediu retorno na sexta · reunião feita, vai avaliar a proposta)"
        rows={3}
        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
      />
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium">Desfecho *</span>
        {opcao("reagendado", "Reagendado", "border-interlig-azul bg-interlig-azul text-white")}
        {opcao("vendido", "Vendido", "border-farol-verde bg-farol-verde text-white")}
        {opcao("perdido", "Perdido", "border-farol-vermelho bg-farol-vermelho text-white")}
      </div>
      {desfecho === "reagendado" && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Novo retorno:</span>
          <input type="date" value={data} onChange={(e) => setData(e.target.value)} required
            className="h-9 rounded-md border border-input bg-background px-2.5 text-sm" />
          <input type="time" value={hora} onChange={(e) => setHora(e.target.value)} required
            className="h-9 rounded-md border border-input bg-background px-2.5 text-sm" />
        </div>
      )}
      {(desfecho === "vendido" || desfecho === "perdido") && (
        <p className="text-xs text-muted-foreground">
          {desfecho === "vendido" ? "Você vai completar o fechamento como Convertido (plano e origem)." : "Você vai escolher o motivo da perda."} A tratativa é gravada junto.
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {ok && <span className="text-xs font-medium text-farol-verde">registrada ✓</span>}
        <Button onClick={salvar} disabled={aguardando} className="bg-interlig-azul hover:bg-interlig-azul/90">
          {aguardando ? "Registrando…" : desfecho === "vendido" || desfecho === "perdido" ? "Continuar no desfecho" : "Registrar tratativa"}
        </Button>
      </div>
      {erro && <p className="text-xs text-destructive">{erro}</p>}
    </div>
  );
}


/** Força a atualização do contrato no SGP (status, assinaturas, OS/agendamento). */
export function BotaoAtualizarSgp({ ticketId }: { ticketId: string }) {
  const router = useRouter();
  const [aguardando, setAguardando] = useState(false);
  const [resumo, setResumo] = useState<ResumoSgp | null>(null);

  return (
    <div className="space-y-1.5">
      <Button
        variant="outline"
        size="sm"
        disabled={aguardando}
        onClick={async () => {
          setAguardando(true);
          const r = await atualizarTicketDoSgp(ticketId);
          setResumo(r);
          setAguardando(false);
          if (!r.erro) router.refresh();
        }}
      >
        {aguardando ? "Consultando o SGP…" : "⟳ Atualizar do SGP"}
      </Button>
      {resumo?.erro && <p className="text-xs text-destructive">{resumo.erro}</p>}
      {resumo && !resumo.erro && (
        <p className="text-xs text-muted-foreground">
          Serviço <span className="font-semibold">{resumo.statusSgp}</span> · Termo{" "}
          {resumo.termoAssinado ? "✓" : "✗"} · Fidelidade {resumo.fidelidadeAssinada ? "✓" : "✗"}
          {resumo.osAbertas && resumo.osAbertas.length > 0 && (
            <>
              {" "}· OS {resumo.osAbertas[0].protocolo ?? "aberta"}
              {resumo.osAbertas[0].agendamento
                ? ` agendada ${new Date(resumo.osAbertas[0].agendamento).toLocaleString("pt-BR", { timeZone: "America/Santarem", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`
                : " sem agendamento"}
            </>
          )}
        </p>
      )}
    </div>
  );
}
