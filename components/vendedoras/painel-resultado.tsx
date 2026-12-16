"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AlertTriangle, ChevronDown, Info, ReceiptText, ShoppingBag, Wallet } from "lucide-react";
import type { LinhaVendedora } from "@/lib/vendedoras/dados";
import { ROTULO_SETOR, type SetorAgente } from "@/lib/tipos";
import { FotoPerfil } from "@/components/vendedoras/foto-perfil";
import { formatarMoeda, formatarNumero } from "@/lib/format";
import { cn } from "@/lib/utils";

type Farol = "verde" | "amarelo" | "vermelho" | "sem";

const ORDEM_SETOR: SetorAgente[] = [
  "comercial_interno",
  "comercial_externo",
  "atendimento",
  "retencao",
  "corporativo",
];

const FAROL: Record<Farol, { rotulo: string; barra: string; pilula: string; ponto: string }> = {
  verde: { rotulo: "No ritmo", barra: "bg-farol-verde", pilula: "bg-emerald-50 text-emerald-700", ponto: "bg-farol-verde" },
  amarelo: { rotulo: "Atenção", barra: "bg-farol-amarelo", pilula: "bg-amber-50 text-amber-700", ponto: "bg-farol-amarelo" },
  vermelho: { rotulo: "Abaixo", barra: "bg-farol-vermelho", pilula: "bg-rose-50 text-rose-700", ponto: "bg-farol-vermelho" },
  sem: { rotulo: "Sem meta", barra: "bg-slate-300", pilula: "bg-slate-100 text-slate-600", ponto: "bg-slate-400" },
};
const ORDEM_FAROL: Farol[] = ["verde", "amarelo", "vermelho", "sem"];

const farolDe = (l: LinhaVendedora): Farol => l.farol ?? "sem";

/** chave do grupo dos coordenadores (não é setor cadastrado) */
const COORDENACAO = "coordenacao";

/** unidade do "vendas" de cada setor: refidelização conta planos; retenção, retidos */
function unidade(setor: SetorAgente, n: number) {
  if (setor === "atendimento") return n === 1 ? "plano" : "planos";
  if (setor === "retencao") return n === 1 ? "retido" : "retidos";
  return n === 1 ? "venda" : "vendas";
}

export function PainelResultado({
  linhas,
  fotos,
  podeEditarFoto,
}: {
  linhas: LinhaVendedora[];
  fotos: Record<string, string | null>;
  podeEditarFoto: boolean;
}) {
  const [filtroFarol, setFiltroFarol] = useState<Farol | null>(null);
  const [recolhidos, setRecolhidos] = useState<Set<string>>(new Set());

  // totais: cada pessoa entra só com o que é dela (coordenador = vendas
  // próprias; retenção fica fora, retido não é venda)
  const totais = useMemo(() => {
    const t = linhas.reduce(
      (a, l) => ({
        vendas: a.vendas + l.noTotal.vendas,
        receita: a.receita + l.noTotal.receita,
        semConsulta: a.semConsulta + l.noTotal.semConsulta,
      }),
      { vendas: 0, receita: 0, semConsulta: 0 }
    );
    return { ...t, ticket: t.vendas > 0 ? t.receita / t.vendas : 0 };
  }, [linhas]);

  const contagem = useMemo(() => {
    const c: Record<Farol, number> = { verde: 0, amarelo: 0, vermelho: 0, sem: 0 };
    for (const l of linhas) c[farolDe(l)]++;
    return c;
  }, [linhas]);

  const grupos = useMemo(() => {
    // coordenadores ficam num grupo próprio, no topo, fora dos setores (16/12/2026)
    const grupoDe = (l: LinhaVendedora): string => (l.coordenacao ? COORDENACAO : l.setor);
    const ordem = (g: string) => {
      if (g === COORDENACAO) return -1;
      const i = ORDEM_SETOR.indexOf(g as SetorAgente);
      return i < 0 ? 99 : i;
    };
    const setores = [...new Set(linhas.map(grupoDe))].sort((a, b) => ordem(a) - ordem(b) || a.localeCompare(b));
    return setores.map((setor) => {
      const todas = linhas.filter((l) => grupoDe(l) === setor);
      // retenção soma o que mostra (retidos); os demais, o que é de cada um
      const vendas = todas.reduce((t, l) => t + (setor === "retencao" ? l.vendas : l.noTotal.vendas), 0);
      const receita = todas.reduce((t, l) => t + (setor === "retencao" ? l.receita : l.noTotal.receita), 0);
      const visiveis = todas
        .filter((l) => !filtroFarol || farolDe(l) === filtroFarol)
        .sort((a, b) => b.vendas - a.vendas || b.receita - a.receita || a.nome.localeCompare(b.nome));
      return { setor, total: todas.length, vendas, receita, visiveis };
    });
  }, [linhas, filtroFarol]);

  function alternar(setor: string) {
    setRecolhidos((r) => {
      const n = new Set(r);
      if (n.has(setor)) n.delete(setor);
      else n.add(setor);
      return n;
    });
  }

  return (
    <>
      {/* ---------- indicadores gerais ---------- */}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-[1fr_1.35fr_1.2fr_1fr_2.4fr]">
        <Indicador icone={<ShoppingBag className="h-4 w-4" />} titulo="Vendas" valor={formatarNumero(totais.vendas)} />
        <Indicador icone={<Wallet className="h-4 w-4" />} titulo="Receita" valor={formatarMoeda(totais.receita)} />
        <Indicador icone={<ReceiptText className="h-4 w-4" />} titulo="Ticket médio" valor={formatarMoeda(totais.ticket)} />
        <Indicador
          icone={<AlertTriangle className="h-4 w-4 text-orange-600" />}
          titulo="Sem consulta"
          valor={formatarNumero(totais.semConsulta)}
        />
        <div className="col-span-2 rounded-xl border bg-card p-4 lg:col-span-1">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-sm font-semibold">Projeção da equipe</p>
            <p className="text-xs text-muted-foreground">{linhas.length} no total</p>
          </div>
          <div className="mt-3 flex gap-1" aria-hidden>
            {ORDEM_FAROL.flatMap((f) =>
              Array.from({ length: contagem[f] }, (_, i) => (
                <span
                  key={`${f}${i}`}
                  className={cn(
                    "h-2 flex-1 rounded-full transition-opacity",
                    FAROL[f].barra,
                    filtroFarol && filtroFarol !== f && "opacity-25"
                  )}
                />
              ))
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
            {ORDEM_FAROL.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFiltroFarol((atual) => (atual === f ? null : f))}
                aria-pressed={filtroFarol === f}
                title={filtroFarol === f ? "Mostrar todos" : `Mostrar só ${FAROL[f].rotulo.toLowerCase()}`}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-1 text-sm transition-colors hover:text-foreground",
                  filtroFarol === f ? "bg-sky-50 font-semibold text-foreground" : "text-muted-foreground",
                  filtroFarol && filtroFarol !== f && "opacity-60"
                )}
              >
                <span className={cn("h-2 w-2 rounded-full", FAROL[f].ponto)} />
                {FAROL[f].rotulo}
                <span className="font-semibold tabular-nums text-foreground">{contagem[f]}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {filtroFarol && (
        <div className="mb-2 flex items-center gap-2 text-sm text-muted-foreground">
          Mostrando só <strong className="text-foreground">{FAROL[filtroFarol].rotulo.toLowerCase()}</strong>
          <button type="button" onClick={() => setFiltroFarol(null)} className="text-interlig-ceu hover:underline">
            limpar filtro
          </button>
        </div>
      )}

      {/* ---------- tabela por setor ---------- */}
      <div className="max-h-[calc(100vh-11rem)] overflow-auto rounded-xl border bg-card">
        <table className="w-full min-w-[1040px] text-[13px]">
          <thead className="sticky top-0 z-10 whitespace-nowrap bg-slate-50 text-left text-[13px] text-muted-foreground shadow-[0_1px_0_hsl(var(--border))]">
            <tr>
              <th className="sticky left-0 z-[1] bg-slate-50 px-3 py-3 font-medium sm:static">Vendedora</th>
              <th className="px-2.5 py-3 font-medium">POP</th>
              <th className="px-2.5 py-3 font-medium">Setor</th>
              <th className="px-2.5 py-3 text-right font-medium">Vendas</th>
              <th className="px-2.5 py-3 text-right font-medium">Receita</th>
              <th className="whitespace-normal px-2.5 py-2 text-right font-medium leading-tight">Ticket<br />médio</th>
              <th className="whitespace-normal px-2.5 py-2 text-center font-medium leading-tight">Sem<br />consulta</th>
              <th className="px-2.5 py-3 font-medium">Meta mensal</th>
              <th className="px-2.5 py-3 text-right font-medium">
                <span
                  className="inline-flex items-center gap-1"
                  title="Média de vendas por dia útil que ainda falta para bater a meta do mês"
                >
                  Pace <Info className="h-3.5 w-3.5" />
                </span>
              </th>
              <th className="px-3 py-3 text-center font-medium">Projeção</th>
            </tr>
          </thead>
          {grupos.map((g) => {
            // com o filtro de projeção, o setor sem ninguém naquela faixa some
            if (filtroFarol && g.visiveis.length === 0) return null;
            const aberto = !recolhidos.has(g.setor);
            return (
              <tbody key={g.setor}>
                <tr className="border-y bg-sky-50">
                  <td colSpan={10} className="border-l-4 border-l-interlig-ceu p-0">
                    <button
                      type="button"
                      onClick={() => alternar(g.setor)}
                      aria-expanded={aberto}
                      className="sticky left-0 flex w-full max-w-[calc(100vw-3.5rem)] items-center gap-2.5 px-4 py-2.5 text-left sm:static sm:max-w-none"
                    >
                      <ChevronDown
                        className={cn("h-4 w-4 text-interlig-ceu transition-transform", !aberto && "-rotate-90")}
                      />
                      <span className="font-semibold text-sky-800">
                        {g.setor === COORDENACAO ? "Coordenadores" : (ROTULO_SETOR[g.setor as SetorAgente] ?? g.setor)}
                      </span>
                      <span className="rounded-md bg-interlig-ceu/15 px-1.5 text-xs font-semibold text-sky-800">
                        {g.total}
                      </span>
                      {g.setor === COORDENACAO ? (
                        // o resultado do coordenador é o da equipe, já somado nas agentes
                        <span className="ml-2 whitespace-nowrap text-xs font-medium text-sky-800 sm:ml-auto">
                          meta e resultado das equipes
                        </span>
                      ) : (
                        <span className="ml-2 flex items-center gap-3 whitespace-nowrap text-sm font-semibold tabular-nums text-sky-800 sm:ml-auto">
                          <span>
                            {formatarNumero(g.vendas)} {unidade(g.setor as SetorAgente, g.vendas)}
                          </span>
                          <span className="h-4 w-px bg-sky-300" aria-hidden />
                          <span>{formatarMoeda(g.receita)}</span>
                        </span>
                      )}
                    </button>
                  </td>
                </tr>
                {aberto &&
                  g.visiveis.map((l) => (
                    <Linha key={l.id} l={l} foto={fotos[l.id] ?? null} podeEditarFoto={podeEditarFoto} />
                  ))}
              </tbody>
            );
          })}
          {linhas.length === 0 && (
            <tbody>
              <tr>
                <td colSpan={10} className="px-4 py-10 text-center text-muted-foreground">
                  Nenhuma vendedora no escopo.
                </td>
              </tr>
            </tbody>
          )}
        </table>
      </div>

      <p className="mt-3 flex items-start gap-1.5 text-xs text-muted-foreground">
        <Info className="mt-px h-3.5 w-3.5 shrink-0" />
        A meta, o pace e a projeção consideram sempre o mês atual. Coordenadores respondem pela meta e pelo
        resultado da equipe (somados às vendas próprias); nos totais, cada venda conta uma vez. Retenção mostra
        retidos e receita retida do mês.
      </p>
    </>
  );
}

function Indicador({ icone, titulo, valor }: { icone: React.ReactNode; titulo: string; valor: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <span className="text-interlig-ceu">{icone}</span>
        {titulo}
      </p>
      <p className="mt-2 text-xl font-semibold tabular-nums tracking-tight sm:text-2xl lg:text-[26px]">{valor}</p>
    </div>
  );
}

function Linha({ l, foto, podeEditarFoto }: { l: LinhaVendedora; foto: string | null; podeEditarFoto: boolean }) {
  const f = farolDe(l);
  // percentualMeta vem como fração (0,59 = 59%)
  const pct = l.percentualMeta === null ? null : l.percentualMeta * 100;
  const ehRetencao = l.setor === "retencao";
  return (
    <tr className="border-b transition-colors last:border-0 hover:bg-accent/40">
      <td className="sticky left-0 z-[1] bg-card px-3 py-2.5 sm:static sm:bg-transparent">
        <span className="flex items-center gap-3">
          <FotoPerfil
            vendedorId={l.id}
            nome={l.nome}
            fotoUrl={foto}
            podeEditar={podeEditarFoto}
            tamanho="h-[38px] w-[38px]"
          />
          <span className="min-w-0">
            <Link href={`/vendedoras/${l.id}`} className="font-semibold text-foreground hover:text-interlig-ceu hover:underline">
              {l.nome}
            </Link>
            {l.coordenacao && (
              <span className="block max-w-[140px] text-xs leading-snug text-sky-700">
                Coordenação · {l.coordenacao.equipe.join(", ")}
              </span>
            )}
            {l.refidelizacao && (
              <span className="block whitespace-nowrap text-xs text-sky-700">
                Refidelização, {formatarNumero(l.refidelizacao.planos)} de {l.refidelizacao.meta}
              </span>
            )}
            {l.retencao && (
              <span className="block max-w-[140px] text-xs leading-snug text-muted-foreground">
                {formatarNumero(l.retencao.casos)} casos no mês
                {l.retencao.retidos > 0 && ` · taxa ${l.retencao.taxaPct.toFixed(0)}%`}
              </span>
            )}
          </span>
        </span>
      </td>
      <td className="whitespace-nowrap px-2.5 py-2.5 text-muted-foreground">{l.pop}</td>
      <td className="whitespace-nowrap px-2.5 py-2.5 text-muted-foreground">{ROTULO_SETOR[l.setor] ?? l.setor}</td>
      <td className="px-2.5 py-2.5 text-right tabular-nums">
        <span className="text-[15px] font-bold">{formatarNumero(l.vendas)}</span>
        {ehRetencao && <span className="block text-[11px] text-muted-foreground">retidos</span>}
      </td>
      <td className="px-2.5 py-2.5 text-right tabular-nums">{formatarMoeda(l.receita)}</td>
      <td className="px-2.5 py-2.5 text-right tabular-nums">{formatarMoeda(l.ticketMedio)}</td>
      <td className="px-2.5 py-2.5 text-center tabular-nums">
        {l.semConsulta > 0 ? (
          <span className="font-semibold text-orange-600">{formatarNumero(l.semConsulta)}</span>
        ) : (
          <span className="text-muted-foreground">0</span>
        )}
      </td>
      <td className="px-2.5 py-2.5">
        {l.metaMensal && pct !== null ? (
          <div className="min-w-[118px]">
            <div className="flex items-baseline justify-between gap-2 whitespace-nowrap text-[13px] tabular-nums">
              <span>
                {formatarNumero(Math.round((pct / 100) * l.metaMensal))} de {formatarNumero(l.metaMensal)}
              </span>
              <span className="font-semibold text-interlig-ceu">{pct.toFixed(0)}%</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200">
              <div className="h-full rounded-full bg-interlig-ceu" style={{ width: `${Math.min(100, pct)}%` }} />
            </div>
          </div>
        ) : (
          <span className="text-muted-foreground">{ehRetencao ? "Retidos e receita" : "Sem meta"}</span>
        )}
      </td>
      <td className="px-2.5 py-2.5 text-right tabular-nums">
        {l.pace === null ? (
          <span className="text-muted-foreground">—</span>
        ) : l.pace === 0 ? (
          <span className="font-medium text-emerald-700">batida</span>
        ) : (
          `${l.pace.toFixed(1).replace(".", ",")}/dia`
        )}
      </td>
      <td className="px-3 py-2.5 text-center">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold",
            FAROL[f].pilula
          )}
        >
          <span className={cn("h-1.5 w-1.5 rounded-full", FAROL[f].ponto)} />
          {FAROL[f].rotulo}
        </span>
      </td>
    </tr>
  );
}
