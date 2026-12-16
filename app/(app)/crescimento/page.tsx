import { exigirPerfil } from "@/lib/auth";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { hojeIso } from "@/lib/datas";
import { CabecalhoPagina } from "@/components/layout/cabecalho-pagina";
import { BaseUnidades } from "@/components/dashboard/base-unidades";
import { CrescimentoLiquido } from "@/components/dashboard/crescimento-liquido";
import { serieLiquida, somarUnidades } from "@/lib/dashboard/crescimento-liquido";
import { montarBaseDaUnidade } from "@/lib/dashboard/base-unidades";

export const dynamic = "force-dynamic";

const UNIDADES = ["Altamira", "Vitória do Xingu", "Brasil Novo"];

/**
 * Crescimento (16/12/2026): saiu do Dashboard para um módulo próprio.
 * Crescimento líquido (adição, churn e ITC com metas ISP4) e a base das
 * unidades nos últimos 6 meses, lidos do relatório Crescimento do SGP
 * (crescimento_base, atualizado 1x/dia).
 *
 * Gestão e direção veem as 3 unidades; coordenação de unidade (Brasil Novo e
 * Vitória do Xingu) só a dela; coordenação de time não vê unidade.
 */
export default async function CrescimentoPage() {
  const usuario = await exigirPerfil(["gestor", "supervisor", "direcao"]);
  const admin = criarClienteAdmin();
  const hoje = hojeIso();

  const [{ data: pops }, { data: base }] = await Promise.all([
    admin.from("pops").select("id, nome"),
    admin
      .from("crescimento_base")
      .select("mes, unidade, ativos, novos, cancelados_mes, cancelados_acum, suspensos, atualizado_em")
      .order("mes"),
  ]);

  const popDaCoordenacao =
    usuario.perfil === "supervisor" ? ((pops ?? []).find((p) => p.id === usuario.pop_id)?.nome ?? null) : null;
  const unidades = UNIDADES.filter((u) =>
    usuario.perfil !== "supervisor"
      ? true
      : ["Vitória do Xingu", "Brasil Novo"].includes(popDaCoordenacao ?? "") && u === popDaCoordenacao
  );

  const linhasDe = (u: string) => (base ?? []).filter((b) => b.unidade === u);

  // crescimento líquido: último mês fechado, por unidade e total
  const paraLiquido = unidades
    .map((unidade) => ({
      unidade,
      linhas: linhasDe(unidade).map((b) => ({
        mes: String(b.mes),
        ativos: Number(b.ativos ?? 0),
        novos: Number(b.novos ?? 0),
      })),
    }))
    .filter((u) => u.linhas.length > 1);
  const liquido = paraLiquido.map((u) => ({ unidade: u.unidade, serie: serieLiquida(u.linhas, hoje.slice(0, 7)) }));
  const liquidoTotal = serieLiquida(somarUnidades(paraLiquido.map((u) => u.linhas)), hoje.slice(0, 7));

  // base das unidades: só meses encerrados; o mês em andamento vai à parte
  const unidadesBase = unidades
    .map((unidade) => ({ unidade, linhas: linhasDe(unidade) }))
    .filter((u) => u.linhas.length > 0)
    .map(({ unidade, linhas }) => ({ unidade, base: montarBaseDaUnidade(linhas, hoje.slice(0, 7)) }));

  const lidoEm =
    (base ?? [])
      .map((b) => (b as { atualizado_em?: string }).atualizado_em ?? "")
      .sort()
      .at(-1) ?? null;

  return (
    <>
      <CabecalhoPagina
        titulo="Crescimento"
        descricao={
          popDaCoordenacao && unidades.length
            ? `${popDaCoordenacao} · base, adição líquida, churn e ITC`
            : "Base das unidades, adição líquida, churn e ITC"
        }
      />
      {unidades.length === 0 ? (
        <p className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          O crescimento é acompanhado por unidade. Seu acesso é por time, então não há unidade para mostrar aqui.
        </p>
      ) : (
        <div className="grid gap-4">
          {liquido.length > 0 && <CrescimentoLiquido total={liquidoTotal} unidades={liquido} lidoEm={lidoEm} />}
          {unidadesBase.length > 0 && <BaseUnidades unidades={unidadesBase} />}
        </div>
      )}
    </>
  );
}
