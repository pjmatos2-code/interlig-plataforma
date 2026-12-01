"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, ExternalLink, Sparkles, Undo2, AlertTriangle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { formatarMoeda } from "@/lib/format";
import { COLUNAS, FAIXAS_RECOLHIMENTO, VALOR_REATIVACAO, type Coluna } from "@/lib/recolhimento/regras";
import type { CardRecolhimento, QuadroRecolhimento as Quadro } from "@/lib/recolhimento/dados";
import { atualizarDoSgp, moverCard } from "./acoes";

const CURTO: Record<Coluna, string> = {
  direcionada: "Direcionada",
  recolhido: "Recolhido",
  reativado: "Reativado",
  nao_recolhido: "Não recolhido",
};
const COR: Record<Coluna, string> = {
  direcionada: "bg-interlig-ceu",
  recolhido: "bg-farol-verde",
  reativado: "bg-interlig-azul",
  nao_recolhido: "bg-slate-400",
};

const dataBr = (iso: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");
const pct = (n: number) => `${n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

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

  // régua da taxa: 0–50%, marcas nas faixas
  const escala = Math.max(50, p.taxaPct + 5);
  const pos = (v: number) => `${(Math.min(v, escala) / escala) * 100}%`;

  return (
    <div className="space-y-4 text-foreground">
      {/* barra de controle */}
      <div className="flex flex-wrap items-end gap-2">
        <form method="get" className="flex items-end gap-2">
          <label className="text-sm">
            <span className="mb-1 block text-xs text-muted-foreground">Mês</span>
            <input
              type="month"
              name="mes"
              defaultValue={mes}
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            />
          </label>
          <button type="submit" className="h-9 rounded-md border px-3 text-sm font-medium hover:bg-muted">
            Ver
          </button>
        </form>
        <button
          type="button"
          onClick={atualizar}
          disabled={pendente}
          className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-md bg-interlig-azul px-3 text-sm font-medium text-white hover:opacity-90 disabled:opacity-60"
        >
          <RefreshCw className={cn("h-4 w-4", pendente && "animate-spin")} aria-hidden />
          Atualizar do SGP
        </button>
      </div>
      {aviso && (
        <p
          role="status"
          className={cn(
            "rounded-md px-3 py-2 text-sm",
            aviso.tipo === "erro" ? "bg-farol-vermelho/10 text-farol-vermelho" : "bg-muted text-foreground"
          )}
        >
          {aviso.texto}
        </p>
      )}

      {!quadro.vigente && (
        <p className="rounded-md bg-farol-amarelo/15 px-3 py-2 text-sm">
          A comissão do recolhimento vale a partir de dezembro/2026. Este mês aparece só para conferência.
        </p>
      )}

      {/* placar do mês */}
      <Card>
        <CardContent className="space-y-4 p-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Numero rotulo="Direcionadas" valor={String(p.direcionadas)} detalhe={p.aConfirmar ? `${p.aConfirmar} encerrada(s) a confirmar` : "OS do agente no mês"} />
            <Numero rotulo="Recolhidos" valor={String(p.recolhidos)} detalhe={`taxa de ${pct(p.taxaPct)}`} />
            <Numero
              rotulo="Recolhimento"
              valor={formatarMoeda(p.valorRecolhimento)}
              detalhe={p.faixa ? `${p.faixa.nome} · ${formatarMoeda(p.faixa.valor)} por aparelho` : "abaixo de 20%: sem comissão"}
            />
            <Numero
              rotulo="Reativação"
              valor={formatarMoeda(p.valorReativacao)}
              detalhe={`${p.reativacoes} × ${formatarMoeda(VALOR_REATIVACAO)}`}
            />
          </div>
          <div>
            <div className="relative pb-8 pt-1">
              <div className="h-3 overflow-hidden rounded-full bg-muted">
                <div
                  className={cn("h-full rounded-full", p.faixa ? "bg-farol-verde" : "bg-farol-amarelo")}
                  style={{ width: pos(p.taxaPct) }}
                />
              </div>
              {FAIXAS_RECOLHIMENTO.map((f) => (
                <div key={f.min} className="absolute top-0 flex -translate-x-1/2 flex-col items-center" style={{ left: pos(f.min) }}>
                  <span className="h-5 w-0.5 bg-foreground/50" />
                  <span className="mt-0.5 whitespace-nowrap text-[11px] font-semibold tabular-nums">{f.min}%</span>
                  <span className="whitespace-nowrap text-[10px] text-muted-foreground">R$ {f.valor}</span>
                </div>
              ))}
            </div>
            <p className="text-sm">
              Total do mês: <b className="tabular-nums">{formatarMoeda(p.total)}</b>
              <span className="text-muted-foreground"> · conta só o que a retenção confirmou no quadro</span>
            </p>
          </div>
        </CardContent>
      </Card>

      {/* filtros */}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar cliente, contrato ou OS"
          className="h-9 w-full sm:w-64"
          aria-label="Buscar cliente, contrato ou OS"
        />
        <div className="flex gap-1" role="group" aria-label="Filtrar direcionadas">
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
                "h-8 rounded-full border px-3 text-xs font-medium",
                filtro === k ? "border-interlig-ceu bg-interlig-ceu/10 text-foreground" : "text-muted-foreground hover:bg-muted"
              )}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* no celular: uma coluna por vez */}
      <div className="flex gap-1 overflow-x-auto md:hidden" role="tablist" aria-label="Colunas do quadro">
        {COLUNAS.map((c) => (
          <button
            key={c.chave}
            type="button"
            role="tab"
            aria-selected={colunaMovel === c.chave}
            onClick={() => setColunaMovel(c.chave)}
            className={cn(
              "shrink-0 rounded-md border px-2.5 py-1.5 text-xs font-medium",
              colunaMovel === c.chave ? "border-interlig-ceu bg-interlig-ceu/10" : "text-muted-foreground"
            )}
          >
            {CURTO[c.chave]} <span className="tabular-nums">({total(c.chave)})</span>
          </button>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-4">
        {COLUNAS.map((col) => (
          <section
            key={col.chave}
            aria-label={col.rotulo}
            className={cn(
              "min-w-0 rounded-lg border bg-muted/30 p-2",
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
            <header className="mb-2 flex items-center gap-2 px-1">
              <span className={cn("h-2.5 w-2.5 rounded-full", COR[col.chave])} aria-hidden />
              <h3 className="text-sm font-semibold">{col.rotulo}</h3>
              <span className="ml-auto text-xs tabular-nums text-muted-foreground">{total(col.chave)}</span>
            </header>
            <div className="space-y-2 md:max-h-[70vh] md:overflow-y-auto md:pr-1">
              {porColuna(col.chave).length === 0 ? (
                <p className="px-1 py-6 text-center text-xs text-muted-foreground">Nenhuma OS aqui.</p>
              ) : (
                porColuna(col.chave).map((c) => (
                  <CardOs
                    key={c.sgpOsId}
                    c={c}
                    baseSgp={baseSgp}
                    ocupado={pendente}
                    onMover={mover}
                    onArrastar={setArrastando}
                  />
                ))
              )}
            </div>
          </section>
        ))}
      </div>

      {quadro.reativacoesDoMes.length > 0 && (
        <Card>
          <CardContent className="p-4">
            <h3 className="mb-2 text-sm font-semibold">Reativações de meses anteriores pagas neste mês</h3>
            <ul className="space-y-1 text-sm">
              {quadro.reativacoesDoMes.map((c) => (
                <li key={c.sgpOsId} className="flex flex-wrap gap-x-2">
                  <span className="font-medium">{c.cliente}</span>
                  <span className="text-muted-foreground">contrato {c.sgpContratoId ?? "—"} · pagou {dataBr(c.pagamentoApos)}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <p className="text-xs text-muted-foreground">
        A plataforma sugere a coluna pelo SGP (texto do encerramento da OS e fatura paga depois da visita), mas só conta na comissão o que for
        confirmado aqui. Recolhido exige OS encerrada com check-in; reativação exige pagamento até 30 dias depois da visita e 30 dias de
        serviço ativo, e paga no mês em que completa os 30 dias.
      </p>
    </div>
  );
}

function Numero({ rotulo, valor, detalhe }: { rotulo: string; valor: string; detalhe: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{rotulo}</p>
      <p className="text-xl font-bold tabular-nums">{valor}</p>
      <p className="truncate text-xs text-muted-foreground" title={detalhe}>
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
  const destinos = COLUNAS.filter((d) => d.chave !== c.coluna && d.chave !== "direcionada");
  return (
    <article
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", c.sgpOsId);
        onArrastar(c.sgpOsId);
      }}
      onDragEnd={() => onArrastar(null)}
      className="rounded-md border bg-card p-2.5 text-sm text-card-foreground shadow-sm"
    >
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 font-medium leading-snug">{c.cliente}</p>
        <Badge variant={c.encerrada ? "secondary" : "amarelo"} className="shrink-0 text-[10px]">
          {c.encerrada ? "Encerrada" : "Em aberto"}
        </Badge>
      </div>
      <p className="mt-0.5 text-xs text-muted-foreground">
        Contrato {c.sgpContratoId ?? "—"}
        {c.bairro ? ` · ${c.bairro}` : ""}
      </p>
      <p className="text-xs text-muted-foreground tabular-nums">
        Direcionada {dataBr(c.direcionadaEm)}
        {c.visita ? ` · visita ${dataBr(c.visita)}` : ""}
        {c.encerrada && !c.comCheckin ? " · sem check-in" : ""}
      </p>
      {c.servicoPrestado && c.servicoPrestado !== "-" && (
        <p className="mt-1 line-clamp-2 text-xs italic text-muted-foreground" title={c.servicoPrestado}>
          “{c.servicoPrestado}”
        </p>
      )}
      {(c.contratoStatus || c.pagamentoApos) && (
        <p className="mt-1 text-xs">
          Contrato <b>{c.contratoStatus ?? "—"}</b>
          {c.pagamentoApos ? ` · pagou ${dataBr(c.pagamentoApos)}` : ""}
        </p>
      )}
      {c.reativacao && (
        <p className={cn("mt-1 text-xs", c.reativacao.paga ? "text-farol-verde" : "text-yellow-700")}>
          {c.reativacao.paga
            ? `Reativação paga em ${c.reativacao.competencia.slice(5, 7)}/${c.reativacao.competencia.slice(0, 4)}`
            : `Reativação ainda não paga: ${c.reativacao.motivo}`}
        </p>
      )}
      {c.alertaRecolhido && (
        <p className="mt-1 flex items-center gap-1 text-xs text-farol-vermelho">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {c.alertaRecolhido}
        </p>
      )}
      {c.decididoPor && (
        <p className="mt-1 text-[11px] text-muted-foreground">
          Confirmado por {c.decididoPor}
          {c.decididoEm ? ` em ${dataBr(c.decididoEm)}` : ""}
        </p>
      )}

      {c.sugestao && (
        <button
          type="button"
          disabled={ocupado}
          onClick={() => onMover(c.sgpOsId, c.sugestao!)}
          className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-interlig-ceu bg-interlig-ceu/10 px-2 py-1.5 text-xs font-medium hover:bg-interlig-ceu/20 disabled:opacity-60"
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden />
          SGP sugere: confirmar “{CURTO[c.sugestao]}”
        </button>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-1">
        {destinos
          .filter((d) => d.chave !== c.sugestao)
          .map((d) => (
            <button
              key={d.chave}
              type="button"
              disabled={ocupado}
              onClick={() => onMover(c.sgpOsId, d.chave)}
              className="rounded border px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-60"
            >
              {CURTO[d.chave]}
            </button>
          ))}
        {c.coluna !== "direcionada" && (
          <button
            type="button"
            disabled={ocupado}
            onClick={() => onMover(c.sgpOsId, "direcionada")}
            className="inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-60"
          >
            <Undo2 className="h-3 w-3" aria-hidden />
            Desfazer
          </button>
        )}
        <a
          href={`${baseSgp}/atendimento/relatorios/ocorrencia/os/?os_id=${c.sgpOsId}`}
          target="_blank"
          rel="noopener noreferrer"
          className="ml-auto inline-flex items-center gap-1 text-[11px] text-interlig-ceu hover:underline"
        >
          OS {c.sgpOsId}
          <ExternalLink className="h-3 w-3" aria-hidden />
        </a>
      </div>
    </article>
  );
}
