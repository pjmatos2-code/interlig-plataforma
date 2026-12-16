"use client";

import { Bar, BarChart, CartesianGrid, Cell, LabelList, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { farol, MEDIA_ISP4, METAS_ISP4, type Farol, type MesLiquido, type SerieLiquida } from "@/lib/dashboard/crescimento-liquido";

/**
 * Crescimento líquido (16/12/2026): adição líquida, churn mensal (perda
 * líquida) e ITC do último mês fechado, contra as metas da ISP4, com a
 * abertura por unidade e 12 meses de histórico. Cores só do tema.
 */

export type UnidadeLiquida = { unidade: string; serie: SerieLiquida };

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const nomeMes = (mes: string) => MESES[Number(mes.slice(5, 7)) - 1] ?? mes;
const mesCurto = (mes: string) => `${nomeMes(mes).slice(0, 3)}/${mes.slice(2, 4)}`;
const n0 = (v: number) => v.toLocaleString("pt-BR");
const sinal = (v: number) => (v > 0 ? `+${n0(v)}` : n0(v));
const pct = (v: number | null, casas = 1) =>
  v === null ? "—" : `${(v * 100).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`;
const pctSinal = (v: number | null) => (v === null ? "—" : `${v > 0 ? "+" : ""}${pct(v)}`);

const BORDA: Record<Farol, string> = {
  verde: "border-l-4 border-l-farol-verde",
  amarelo: "border-l-4 border-l-farol-amarelo",
  vermelho: "border-l-4 border-l-farol-vermelho",
};
const TEXTO: Record<Farol, string> = {
  verde: "text-farol-verde",
  amarelo: "text-farol-amarelo",
  vermelho: "text-farol-vermelho",
};
const ROTULO_FAROL: Record<Farol, string> = { verde: "na meta", amarelo: "perto da meta", vermelho: "longe da meta" };

function Cartao({
  titulo,
  valor,
  tom,
  linhas,
  delta,
}: {
  titulo: string;
  valor: string;
  tom: Farol | null;
  linhas: string[];
  delta: string | null;
}) {
  return (
    <div className={cn("min-w-0 rounded-lg border bg-card p-4", tom && BORDA[tom])}>
      <p className="text-xs font-medium text-muted-foreground">{titulo}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{valor}</p>
      {tom && <p className={cn("text-[11px] font-semibold", TEXTO[tom])}>{ROTULO_FAROL[tom]}</p>}
      {linhas.map((l) => (
        <p key={l} className="text-xs text-muted-foreground">
          {l}
        </p>
      ))}
      {delta && <p className="mt-1 text-[11px] text-muted-foreground">{delta}</p>}
    </div>
  );
}

function celula(indicador: "itc" | "churn" | "adicao", v: number | null, semMeta = false) {
  const f = semMeta ? null : farol(indicador, v);
  return cn("px-2 py-1.5 text-right tabular-nums", f && TEXTO[f], f === "vermelho" && "font-semibold");
}

export function CrescimentoLiquido({
  total,
  unidades,
  lidoEm,
  parcialAte = null,
}: {
  total: SerieLiquida;
  unidades: UnidadeLiquida[];
  lidoEm: string | null;
  /** mês escolhido ainda em andamento: "dd/mm" da última leitura (sem cor de meta) */
  parcialAte?: string | null;
}) {
  const emAndamento = parcialAte !== null;
  const cor = (indicador: "itc" | "churn" | "adicao", v: number | null) => (emAndamento ? null : farol(indicador, v));
  const ult = total.meses.at(-1);
  const ant = total.meses.at(-2);
  if (!ult) return null;
  const varPts = (a: number | null, b: number | null) =>
    a === null || b === null ? null : `${((a - b) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1, signDisplay: "always" })} p.p. vs ${nomeMes(ant!.mes)}`;
  const dadosGrafico = total.meses.map((m) => ({
    mes: mesCurto(m.mes),
    adicao: m.adicao,
    churn: m.churn === null ? null : Math.round(m.churn * 1000) / 10,
  }));
  const p = total.parcial;
  const tetoChurn = Math.max(3, Math.ceil(Math.max(...dadosGrafico.map((d) => d.churn ?? 0)) + 0.5));
  const lido = lidoEm ? new Date(lidoEm).toLocaleDateString("pt-BR", { timeZone: "America/Santarem", day: "2-digit", month: "2-digit" }) : null;

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <CardTitle className="text-sm">Crescimento líquido · {nomeMes(ult.mes)}/{ult.mes.slice(0, 4)}{emAndamento ? " (parcial)" : ""}</CardTitle>
          <span className="text-[11px] text-muted-foreground">
            {emAndamento ? `mês em andamento, parcial até ${parcialAte} · cores de meta só no mês fechado` : "mês fechado"} · metas ISP4: ITC ≥ {pct(METAS_ISP4.itc, 0)}, churn ≤ {pct(METAS_ISP4.churn)}, adição ≥ +{pct(METAS_ISP4.adicao)} ao mês
          </span>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Cartao
            titulo="Adição líquida"
            valor={`${sinal(ult.adicao)} clientes`}
            tom={cor("adicao", ult.adicaoPct)}
            linhas={[`${pctSinal(ult.adicaoPct)} da base · meta +${pct(METAS_ISP4.adicao)}`, `entraram ${n0(ult.novos)} · saíram ${n0(ult.perda)}`]}
            delta={ant ? `${sinal(ant.adicao)} em ${nomeMes(ant.mes)}` : null}
          />
          <Cartao
            titulo="Churn mensal"
            valor={pct(ult.churn)}
            tom={cor("churn", ult.churn)}
            linhas={[`${n0(ult.perda)} clientes saíram da base ativa`, `meta ≤ ${pct(METAS_ISP4.churn)} · média ISP4 ${pct(MEDIA_ISP4.churn)}`]}
            delta={varPts(ult.churn, ant?.churn ?? null)}
          />
          <Cartao
            titulo="ITC · tração comercial"
            valor={pct(ult.itc)}
            tom={cor("itc", ult.itc)}
            linhas={[`${n0(ult.novos)} novos sobre ${n0(ult.ativosInicio)} ativos`, `meta ≥ ${pct(METAS_ISP4.itc, 0)} · média ISP4 ${pct(MEDIA_ISP4.itc)}`]}
            delta={varPts(ult.itc, ant?.itc ?? null)}
          />
        </div>

        {unidades.length > 1 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-xs sm:text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="px-2 py-1.5 text-left font-medium">Unidade · {nomeMes(ult.mes)}</th>
                  <th className="px-2 py-1.5 text-right font-medium">Ativos</th>
                  <th className="px-2 py-1.5 text-right font-medium">Entraram</th>
                  <th className="px-2 py-1.5 text-right font-medium">Saíram</th>
                  <th className="px-2 py-1.5 text-right font-medium">Adição líquida</th>
                  <th className="px-2 py-1.5 text-right font-medium">ITC</th>
                  <th className="px-2 py-1.5 text-right font-medium">Churn</th>
                </tr>
              </thead>
              <tbody>
                {[...unidades.map((u) => ({ nome: u.unidade, m: u.serie.meses.find((x) => x.mes === ult.mes) })), { nome: "Total", m: ult }].map(
                  ({ nome, m }) =>
                    m && (
                      <tr key={nome} className={cn("border-b last:border-0", nome === "Total" && "font-semibold")}>
                        <td className="px-2 py-1.5">{nome}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{n0(m.ativosFim)}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{n0(m.novos)}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{n0(m.perda)}</td>
                        <td className={celula("adicao", m.adicaoPct, emAndamento)}>
                          {sinal(m.adicao)}
                          <span className="block text-[11px] font-normal">{pctSinal(m.adicaoPct)}</span>
                        </td>
                        <td className={celula("itc", m.itc, emAndamento)}>{pct(m.itc)}</td>
                        <td className={celula("churn", m.churn, emAndamento)}>{pct(m.churn)}</td>
                      </tr>
                    )
                )}
              </tbody>
            </table>
          </div>
        )}

        {p && (
          <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
            <strong className="text-foreground">{nomeMes(p.mes).replace(/^./, (c) => c.toUpperCase())} até {lido ?? "hoje"} (parcial, sem meta):</strong>{" "}
            entraram {n0(p.novos)}, saíram {n0(p.perda)}, adição {sinal(p.adicao)} ({pctSinal(p.adicaoPct)}).
          </p>
        )}

        {total.meses.length > 2 && (
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <p className="text-xs font-medium">Adição líquida por mês <span className="font-normal text-muted-foreground">(clientes)</span></p>
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dadosGrafico} margin={{ top: 16, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--grafico-grade)" />
                    <XAxis dataKey="mes" tick={{ fontSize: 10, fill: "var(--grafico-eixo)" }} tickLine={false} axisLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: "var(--grafico-eixo)" }} tickLine={false} axisLine={false} width={44} />
                    <ReferenceLine y={0} stroke="var(--grafico-eixo)" />
                    <Tooltip formatter={(v: number) => [sinal(v), "Adição líquida"]} />
                    <Bar dataKey="adicao" radius={[3, 3, 0, 0]} isAnimationActive={false}>
                      {dadosGrafico.map((d) => (
                        <Cell key={d.mes} fill={d.adicao >= 0 ? "var(--serie-ativos)" : "hsl(0 72% 51%)"} />
                      ))}
                      <LabelList dataKey="adicao" position="top" fontSize={10} fill="var(--grafico-rotulo)" formatter={(v: number) => sinal(v)} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div>
              <p className="text-xs font-medium">
                Churn mensal <span className="font-normal text-muted-foreground">(% da base; tracejado = meta {pct(METAS_ISP4.churn)})</span>
              </p>
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={dadosGrafico} margin={{ top: 16, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--grafico-grade)" />
                    <XAxis dataKey="mes" tick={{ fontSize: 10, fill: "var(--grafico-eixo)" }} tickLine={false} axisLine={false} />
                    <YAxis
                      domain={[0, tetoChurn]}
                      ticks={Array.from({ length: tetoChurn + 1 }, (_, i) => i)}
                      tick={{ fontSize: 10, fill: "var(--grafico-eixo)" }}
                      tickFormatter={(v: number) => `${v}%`}
                      tickLine={false}
                      axisLine={false}
                      width={36}
                    />
                    <ReferenceLine y={METAS_ISP4.churn * 100} stroke="var(--grafico-eixo)" strokeDasharray="4 4" />
                    <Tooltip formatter={(v: number) => [`${v.toLocaleString("pt-BR")}%`, "Churn"]} />
                    <Line dataKey="churn" stroke="var(--serie-cancelados)" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false}>
                      <LabelList dataKey="churn" position="top" fontSize={10} fill="var(--grafico-rotulo)" formatter={(v: number) => `${v.toLocaleString("pt-BR")}%`} />
                    </Line>
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}
        <p className="text-[11px] text-muted-foreground">
          Fonte: relatório Crescimento do SGP{lido ? `, lido em ${lido}` : ""}. Churn = quem deixou de estar ativo no mês (cancelados e suspensos,
          menos reativados) ÷ ativos do mês anterior. ITC = novos contratos ÷ ativos do mês anterior. ITC − churn = adição líquida.
        </p>
      </CardContent>
    </Card>
  );
}
