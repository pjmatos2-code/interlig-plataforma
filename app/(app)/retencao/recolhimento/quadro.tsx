"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Ban,
  CalendarDays,
  Coins,
  ExternalLink,
  FileText,
  MapPin,
  Package,
  RefreshCw,
  Search,
  Sparkles,
  Undo2,
  Users,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatarMoeda } from "@/lib/format";
import { COLUNAS, FAIXAS_RECOLHIMENTO, INICIO_RECOLHIMENTO, VALOR_REATIVACAO, type Coluna } from "@/lib/recolhimento/regras";
import type { CardRecolhimento, QuadroRecolhimento as Quadro } from "@/lib/recolhimento/dados";
import { atualizarDoSgp, moverCard } from "./acoes";

type Icone = LucideIcon;

const CURTO: Record<Coluna, string> = {
  direcionada: "Direcionada",
  recolhido: "Recolhido",
  reativado: "Reativado",
  nao_recolhido: "Não recolhido",
};
const ICONE: Record<Coluna, Icone> = {
  direcionada: Users,
  recolhido: Package,
  reativado: RefreshCw,
  nao_recolhido: Ban,
};
const VAZIO: Record<Coluna, string> = {
  direcionada: "Nenhuma OS direcionada.",
  recolhido: "Nenhum recolhimento confirmado.",
  reativado: "Nenhuma reativação confirmada.",
  nao_recolhido: "Nenhum registro nesta etapa.",
};

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const rotuloMes = (aaaaMm: string) => {
  const [a, m] = aaaaMm.split("-").map(Number);
  const nome = MESES[m - 1];
  return `${nome.charAt(0).toUpperCase()}${nome.slice(1)} de ${a}`;
};
const dataBr = (iso: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");
const pct = (n: number) => `${n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

/** "JONNY SILVA DE MORAES" → "Jonny Silva de Moraes" */
const MINUSCULAS = new Set(["de", "da", "do", "das", "dos", "e"]);
const nomeProprio = (nome: string) =>
  nome
    .toLowerCase()
    .split(/\s+/)
    .map((p, i) => (i > 0 && MINUSCULAS.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(" ");

/** meses do seletor: de um mês antes da vigência (conferência) até o atual */
function mesesDoSeletor(atual: string): string[] {
  const hoje = new Date();
  let a = hoje.getFullYear();
  let m = hoje.getMonth() + 1;
  const [ai, mi] = INICIO_RECOLHIMENTO.slice(0, 7).split("-").map(Number);
  const limite = (mi === 1 ? ai - 1 : ai) * 12 + (mi === 1 ? 12 : mi - 1);
  const lista: string[] = [];
  while (a * 12 + m >= limite && lista.length < 24) {
    lista.push(`${a}-${String(m).padStart(2, "0")}`);
    m -= 1;
    if (m === 0) {
      m = 12;
      a -= 1;
    }
  }
  if (!lista.includes(atual)) lista.push(atual);
  return lista;
}

export function QuadroRecolhimento({ quadro, baseSgp }: { quadro: Quadro; baseSgp: string }) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [aviso, setAviso] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<"todas" | "confirmar" | "abertas">("todas");
  const [colunaMovel, setColunaMovel] = useState<Coluna>("direcionada");
  const [arrastando, setArrastando] = useState<string | null>(null);

  const p = quadro.placar;
  const mes = quadro.competencia.slice(0, 7);

  const visiveis = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return quadro.cards.filter((c) => {
      if (q && !(c.cliente.toLowerCase().includes(q) || (c.sgpContratoId ?? "").includes(q) || c.sgpOsId.includes(q))) return false;
      if (c.coluna !== "direcionada" || filtro === "todas") return true;
      return filtro === "confirmar" ? c.encerrada : !c.encerrada;
    });
  }, [quadro.cards, busca, filtro]);

  const porColuna = (k: Coluna) => visiveis.filter((c) => c.coluna === k);
  const total = (k: Coluna) => quadro.cards.filter((c) => c.coluna === k).length;

  function mover(id: string, coluna: Coluna) {
    iniciar(async () => {
      const r = await moverCard(id, coluna);
      setAviso(r.erro ? { tipo: "erro", texto: r.erro } : { tipo: "ok", texto: r.ok ?? "Feito." });
      router.refresh();
    });
  }
  function atualizar() {
    setAviso({ tipo: "ok", texto: "Lendo o SGP… leva cerca de 30 segundos." });
    iniciar(async () => {
      const r = await atualizarDoSgp();
      setAviso(r.erro ? { tipo: "erro", texto: r.erro } : { tipo: "ok", texto: r.ok ?? "Atualizado." });
      router.refresh();
    });
  }

  // régua da taxa: de 15% até um pouco além da última faixa, para as marcas
  // 20/25/30/40% ficarem espaçadas (abaixo de 15% a barra fica vazia)
  const ini = 15;
  const fim = Math.max(43, p.taxaPct + 3);
  const pos = (v: number) => `${(Math.min(Math.max(v - ini, 0), fim - ini) / (fim - ini)) * 100}%`;

  return (
    <div className="space-y-5 text-foreground">
      {/* título + controles */}
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight text-interlig-marinho dark:text-foreground lg:text-3xl">
            Recolhimento de equipamentos
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">Acompanhe as OS e confirme o desfecho de cada atendimento.</p>
        </div>
        <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto">
          <label className="relative">
            <span className="sr-only">Mês</span>
            <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <select
              value={mes}
              onChange={(e) => router.push(`/retencao/recolhimento?mes=${e.target.value}`)}
              className="h-10 w-full appearance-none rounded-lg border border-input bg-card pl-9 pr-8 text-sm font-medium sm:w-52"
            >
              {mesesDoSeletor(mes).map((m) => (
                <option key={m} value={m}>
                  {rotuloMes(m)}
                </option>
              ))}
            </select>
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground" aria-hidden>
              ▾
            </span>
          </label>
          <button
            type="button"
            onClick={atualizar}
            disabled={pendente}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border-2 border-interlig-azul bg-card px-4 text-sm font-semibold text-interlig-azul hover:bg-interlig-azul/5 disabled:opacity-60 dark:border-interlig-ceu dark:text-interlig-claro"
          >
            <RefreshCw className={cn("h-4 w-4", pendente && "animate-spin")} aria-hidden />
            Atualizar do SGP
          </button>
        </div>
      </div>

      {aviso && (
        <p
          role="status"
          className={cn("rounded-lg px-3 py-2 text-sm", aviso.tipo === "erro" ? "bg-farol-vermelho/10 text-farol-vermelho" : "bg-muted")}
        >
          {aviso.texto}
        </p>
      )}
      {!quadro.vigente && (
        <p className="rounded-lg bg-farol-amarelo/15 px-3 py-2 text-sm">
          A comissão do recolhimento vale a partir de dezembro/2026. Este mês aparece só para conferência.
        </p>
      )}

      {/* indicadores */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Indicador Icone={Users} rotulo="Direcionadas" valor={String(p.direcionadas)} detalhe={p.aConfirmar ? `${p.aConfirmar} encerrada(s) a confirmar` : "OS do agente no mês"} />
        <Indicador Icone={Package} rotulo="Recolhidos" valor={String(p.recolhidos)} detalhe={`Taxa de ${pct(p.taxaPct)}`} />
        <Indicador
          Icone={Coins}
          rotulo="Comissão por recolhimento"
          valor={formatarMoeda(p.valorRecolhimento)}
          detalhe={p.faixa ? `${p.faixa.nome}: ${formatarMoeda(p.faixa.valor)} por aparelho` : "Abaixo de 20%: sem comissão"}
        />
        <Indicador
          Icone={RefreshCw}
          rotulo="Comissão por reativação"
          valor={formatarMoeda(p.valorReativacao)}
          detalhe={`${p.reativacoes} × ${formatarMoeda(VALOR_REATIVACAO)}`}
        />
      </div>

      {/* faixas + total */}
      <section className="flex flex-col gap-4 rounded-xl border bg-card p-4 shadow-sm 2xl:flex-row 2xl:items-stretch">
        <div className="flex flex-1 flex-col gap-4 sm:flex-row sm:items-center">
          <div className="shrink-0 sm:w-40">
            <h2 className="text-base font-semibold">Faixas de comissão</h2>
            <p className="text-sm text-muted-foreground">Taxa atual: {pct(p.taxaPct)}</p>
          </div>
          <div className="relative mx-4 flex-1 pb-10 pt-1">
            <div className="h-2.5 overflow-hidden rounded-full bg-muted">
              <div
                className={cn("h-full rounded-full", p.faixa ? "bg-farol-verde" : "bg-interlig-ceu")}
                style={{ width: pos(p.taxaPct) }}
              />
            </div>
            {FAIXAS_RECOLHIMENTO.map((f) => (
              <div key={f.min} className="absolute top-0 flex -translate-x-1/2 flex-col items-center" style={{ left: pos(f.min) }}>
                <span className="h-5 w-px bg-foreground/50" />
                <span className="mt-1 whitespace-nowrap text-xs font-semibold tabular-nums">{f.min}%</span>
                <span className="whitespace-nowrap text-xs text-muted-foreground">R$ {f.valor}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-lg bg-interlig-ceu/10 px-4 py-3 2xl:w-80">
          <p className="text-sm font-semibold">Total confirmado do mês</p>
          <p className="text-3xl font-bold tabular-nums text-interlig-marinho dark:text-foreground">{formatarMoeda(p.total)}</p>
          <p className="text-xs text-muted-foreground">Conta apenas o que a retenção confirmou.</p>
        </div>
      </section>

      {/* ordens de serviço */}
      <div className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-xl font-bold tracking-tight">Ordens de serviço</h2>
          <span className="text-sm text-muted-foreground tabular-nums">{quadro.cards.length} OS no período</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative w-full sm:w-80">
            <span className="sr-only">Buscar cliente, contrato ou OS</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar cliente, contrato ou OS"
              className="h-10 w-full rounded-lg border border-input bg-card pl-9 pr-3 text-sm"
            />
          </label>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar direcionadas">
            {(
              [
                ["todas", "Todas"],
                ["confirmar", "A confirmar"],
                ["abertas", "Em aberto no SGP"],
              ] as const
            ).map(([k, r]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFiltro(k)}
                aria-pressed={filtro === k}
                className={cn(
                  "h-10 rounded-lg border px-3 text-sm font-medium",
                  filtro === k ? "border-interlig-ceu bg-interlig-ceu/10 text-foreground" : "bg-card text-foreground hover:bg-muted"
                )}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* celular: uma coluna por vez */}
      <div className="flex gap-1 overflow-x-auto md:hidden" role="tablist" aria-label="Colunas do quadro">
        {COLUNAS.map((c) => (
          <button
            key={c.chave}
            type="button"
            role="tab"
            aria-selected={colunaMovel === c.chave}
            onClick={() => setColunaMovel(c.chave)}
            className={cn(
              "shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-medium",
              colunaMovel === c.chave ? "border-interlig-ceu bg-interlig-ceu/10" : "bg-card text-muted-foreground"
            )}
          >
            {CURTO[c.chave]} <span className="tabular-nums">({total(c.chave)})</span>
          </button>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-4">
        {COLUNAS.map((col) => {
          const Ic = ICONE[col.chave];
          const lista = porColuna(col.chave);
          return (
            <section
              key={col.chave}
              aria-label={col.rotulo}
              className={cn(
                "min-w-0 overflow-hidden rounded-xl border border-t-4 bg-muted/30",
                col.chave === "nao_recolhido" ? "border-t-slate-400" : "border-t-interlig-azul dark:border-t-interlig-ceu",
                colunaMovel !== col.chave && "hidden md:block",
                arrastando && "transition-colors"
              )}
              onDragOver={(e) => {
                if (arrastando) e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData("text/plain");
                setArrastando(null);
                const card = quadro.cards.find((c) => c.sgpOsId === id);
                if (card && card.coluna !== col.chave) mover(id, col.chave);
              }}
            >
              <header className="flex items-center gap-2 px-3 py-3">
                <Ic className="h-5 w-5 shrink-0" aria-hidden strokeWidth={1.75} />
                <h3 className="min-w-0 flex-1 truncate text-base font-semibold">{col.rotulo}</h3>
                <span className="rounded-full bg-interlig-ceu/15 px-2.5 py-0.5 text-xs font-semibold tabular-nums">{total(col.chave)}</span>
              </header>
              <div className="space-y-2 px-2 pb-2 md:max-h-[70vh] md:overflow-y-auto">
                {lista.length === 0 ? (
                  <div className="flex flex-col items-center gap-3 px-4 py-14 text-center text-muted-foreground">
                    <Ic className="h-12 w-12" aria-hidden strokeWidth={1.25} />
                    <p className="text-sm">{VAZIO[col.chave]}</p>
                  </div>
                ) : (
                  lista.map((c) => (
                    <CardOs key={c.sgpOsId} c={c} baseSgp={baseSgp} ocupado={pendente} onMover={mover} onArrastar={setArrastando} />
                  ))
                )}
              </div>
            </section>
          );
        })}
      </div>

      {quadro.reativacoesDoMes.length > 0 && (
        <section className="rounded-xl border bg-card p-4 shadow-sm">
          <h3 className="mb-2 text-sm font-semibold">Reativações de meses anteriores pagas neste mês</h3>
          <ul className="space-y-1 text-sm">
            {quadro.reativacoesDoMes.map((c) => (
              <li key={c.sgpOsId} className="flex flex-wrap gap-x-2">
                <span className="font-medium">{nomeProprio(c.cliente)}</span>
                <span className="text-muted-foreground">contrato {c.sgpContratoId ?? "—"} · pagou {dataBr(c.pagamentoApos)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-xs text-muted-foreground">
        OS encerrada com termo de devolução no SGP conta como recolhido sozinha. As demais a plataforma sugere pelo SGP (texto do
        encerramento e fatura paga depois da visita), e só contam depois de confirmadas aqui. Reativação exige pagamento até 30 dias depois da visita e 30 dias de
        serviço ativo, e paga no mês em que completa os 30 dias.
      </p>
    </div>
  );
}

function Indicador({ Icone, rotulo, valor, detalhe }: { Icone: Icone; rotulo: string; valor: string; detalhe: string }) {
  return (
    <div className="relative min-w-0 rounded-xl border bg-card p-4 shadow-sm">
      <span className="absolute left-4 top-0 h-1 w-24 rounded-b bg-interlig-azul dark:bg-interlig-ceu" aria-hidden />
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 text-sm font-semibold text-muted-foreground">{rotulo}</p>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-interlig-ceu/10 text-interlig-azul dark:text-interlig-claro">
          <Icone className="h-5 w-5" aria-hidden strokeWidth={1.75} />
        </span>
      </div>
      <p className="mt-1 truncate text-2xl font-bold tabular-nums sm:text-3xl">{valor}</p>
      <p className="mt-1 truncate text-xs text-muted-foreground sm:text-sm" title={detalhe}>
        {detalhe}
      </p>
    </div>
  );
}

function CardOs({
  c,
  baseSgp,
  ocupado,
  onMover,
  onArrastar,
}: {
  c: CardRecolhimento;
  baseSgp: string;
  ocupado: boolean;
  onMover: (id: string, coluna: Coluna) => void;
  onArrastar: (id: string | null) => void;
}) {
  // destinos possíveis a partir desta coluna (a sugestão do SGP vem destacada)
  const destinos = COLUNAS.filter((d) => d.chave !== c.coluna && d.chave !== "direcionada").map((d) => d.chave);
  return (
    <article
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", c.sgpOsId);
        onArrastar(c.sgpOsId);
      }}
      onDragEnd={() => onArrastar(null)}
      className="rounded-lg border bg-card p-3 text-sm text-card-foreground shadow-sm"
    >
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 text-base font-semibold leading-snug">{nomeProprio(c.cliente)}</p>
        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
            c.encerrada ? "bg-secondary text-secondary-foreground" : "bg-farol-amarelo/20 text-yellow-700"
          )}
        >
          {c.encerrada ? "OS encerrada" : "OS em aberto"}
        </span>
      </div>
      <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
        <li className="flex items-center gap-1.5">
          <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden />
          Contrato {c.sgpContratoId ?? "—"}
        </li>
        {c.bairro && (
          <li className="flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="truncate">{nomeProprio(c.bairro)}</span>
          </li>
        )}
        <li className="flex items-center gap-1.5 tabular-nums">
          <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden />
          Direcionada em {dataBr(c.direcionadaEm)}
          {c.visita ? ` · visita ${dataBr(c.visita)}` : ""}
        </li>
      </ul>
      {c.servicoPrestado && c.servicoPrestado !== "-" && (
        <p className="mt-1.5 line-clamp-2 text-xs italic text-muted-foreground" title={c.servicoPrestado}>
          “{c.servicoPrestado}”
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
        {c.contratoStatus && (
          <span className="whitespace-nowrap rounded bg-muted px-1.5 py-0.5 text-[11px] font-semibold">Contrato {c.contratoStatus}</span>
        )}
        {c.pagamentoApos && <span className="whitespace-nowrap text-[11px] text-muted-foreground">pagou {dataBr(c.pagamentoApos)}</span>}
        <a
          href={`${baseSgp}/atendimento/relatorios/ocorrencia/os/?os_id=${c.sgpOsId}`}
          target="_blank"
          rel="noopener noreferrer"
          className="ml-auto inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-interlig-azul underline-offset-2 hover:underline dark:text-interlig-claro"
        >
          OS {c.sgpOsId}
          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
        </a>
      </div>
      {c.reativacao && (
        <p className={cn("mt-1.5 text-xs", c.reativacao.paga ? "text-farol-verde" : "text-yellow-700")}>
          {c.reativacao.paga
            ? `Reativação paga em ${c.reativacao.competencia.slice(5, 7)}/${c.reativacao.competencia.slice(0, 4)}`
            : `Reativação ainda não paga: ${c.reativacao.motivo}`}
        </p>
      )}
      {c.alertaRecolhido && (
        <p className="mt-1.5 flex items-center gap-1 text-xs text-farol-vermelho">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {c.alertaRecolhido}
        </p>
      )}
      {c.validadoPorTermo && (
        <p className="mt-1.5 text-[11px] text-muted-foreground">Validado pelo termo de devolução no SGP</p>
      )}
      {c.decididoPor && (
        <p className="mt-1.5 text-[11px] text-muted-foreground">
          Confirmado por {c.decididoPor}
          {c.decididoEm ? ` em ${dataBr(c.decididoEm)}` : ""}
        </p>
      )}
      {c.sugestao && (
        <p className="mt-2 flex items-center gap-1 text-[11px] font-medium text-interlig-azul dark:text-interlig-claro">
          <Sparkles className="h-3.5 w-3.5" aria-hidden />
          O SGP sugere “{CURTO[c.sugestao]}”
        </p>
      )}
      <div className="mt-2 flex gap-1.5">
        {destinos.map((d) => (
          <button
            key={d}
            type="button"
            disabled={ocupado}
            onClick={() => onMover(c.sgpOsId, d)}
            className={cn(
              "h-8 min-w-0 flex-1 truncate rounded-md border px-1.5 text-xs font-medium disabled:opacity-60",
              c.sugestao === d
                ? "border-interlig-ceu bg-interlig-ceu/15 font-semibold text-interlig-azul underline underline-offset-2 dark:text-interlig-claro"
                : "bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            {CURTO[d]}
          </button>
        ))}
        {c.coluna !== "direcionada" && !c.validadoPorTermo && (
          <button
            type="button"
            disabled={ocupado}
            onClick={() => onMover(c.sgpOsId, "direcionada")}
            className="inline-flex h-8 items-center gap-1 rounded-md border bg-card px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-60"
            title="Volta para Direcionadas"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden />
            Desfazer
          </button>
        )}
      </div>
    </article>
  );
}
