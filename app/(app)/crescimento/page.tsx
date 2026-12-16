import { exigirPerfil } from "@/lib/auth";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { hojeIso } from "@/lib/datas";
import { BaseUnidades } from "@/components/dashboard/base-unidades";
import { CrescimentoLiquido } from "@/components/dashboard/crescimento-liquido";
import { serieLiquida, somarUnidades } from "@/lib/dashboard/crescimento-liquido";
import { montarBaseDaUnidade } from "@/lib/dashboard/base-unidades";
import { SeletorMes } from "@/components/crescimento/seletor-mes";

export const dynamic = "force-dynamic";

const UNIDADES = ["Altamira", "Vitória do Xingu", "Brasil Novo"];

/** "aaaa-mm" do mês seguinte */
function mesSeguinte(mes: string) {
  const [a, m] = mes.split("-").map(Number);
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
}

/**
 * Crescimento (16/12/2026): saiu do Dashboard para um módulo próprio.
 * Crescimento líquido (adição, churn e ITC com metas ISP4) e a base das
 * unidades nos últimos 6 meses, lidos do relatório Crescimento do SGP
 * (crescimento_base, atualizado 1x/dia).
 *
 * Gestão e direção veem as 3 unidades; coordenação de unidade (Brasil Novo e
 * Vitória do Xingu) só a dela; coordenação de time não vê unidade.
 */
export default async function CrescimentoPage({ searchParams }: { searchParams: { mes?: string } }) {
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

  // mês escolhido (16/12/2026): tudo na tela é desse mês, fechado ou não.
  // Os cálculos tratam o mês escolhido como o último da série; o mês em
  // andamento aparece inteiro, marcado como parcial e sem cor de meta.
  const mesHoje = hoje.slice(0, 7);
  const mesesComDados = [...new Set((base ?? []).map((b) => String(b.mes).slice(0, 7)))].sort();
  // o primeiro mês não tem o anterior para comparar: fica fora da escolha
  const escolhiveis = mesesComDados.slice(1).reverse();
  const mes =
    searchParams.mes && escolhiveis.includes(searchParams.mes)
      ? searchParams.mes
      : (escolhiveis.find((m) => m === mesHoje) ?? escolhiveis[0] ?? mesHoje);
  const fimDaSerie = mesSeguinte(mes);
  const emAndamento = mes === mesHoje;

  const linhasDe = (u: string) =>
    (base ?? []).filter((b) => b.unidade === u && String(b.mes).slice(0, 7) <= mes);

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
  const liquido = paraLiquido.map((u) => ({ unidade: u.unidade, serie: serieLiquida(u.linhas, fimDaSerie) }));
  const liquidoTotal = serieLiquida(somarUnidades(paraLiquido.map((u) => u.linhas)), fimDaSerie);

  // base das unidades: só meses encerrados; o mês em andamento vai à parte
  const unidadesBase = unidades
    .map((unidade) => ({ unidade, linhas: linhasDe(unidade) }))
    .filter((u) => u.linhas.length > 0)
    .map(({ unidade, linhas }) => ({ unidade, base: montarBaseDaUnidade(linhas, fimDaSerie) }));

  const lidoEm =
    (base ?? [])
      .map((b) => (b as { atualizado_em?: string }).atualizado_em ?? "")
      .sort()
      .at(-1) ?? null;
  const parcialAte =
    emAndamento && lidoEm
      ? new Date(lidoEm).toLocaleDateString("pt-BR", { timeZone: "America/Santarem", day: "2-digit", month: "2-digit" })
      : emAndamento
        ? "hoje"
        : null;

  return (
    <>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight lg:text-2xl">Crescimento</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {popDaCoordenacao && unidades.length
              ? `${popDaCoordenacao} · base, adição líquida, churn e ITC`
              : "Base das unidades, adição líquida, churn e ITC"}
          </p>
        </div>
        {unidades.length > 0 && escolhiveis.length > 0 && (
          <SeletorMes meses={escolhiveis} atual={mes} emAndamento={mesHoje} />
        )}
      </div>
      {unidades.length === 0 ? (
        <p className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          O crescimento é acompanhado por unidade. Seu acesso é por time, então não há unidade para mostrar aqui.
        </p>
      ) : (
        <div className="grid gap-4">
          {liquido.length > 0 && <CrescimentoLiquido total={liquidoTotal} unidades={liquido} lidoEm={lidoEm} parcialAte={parcialAte} />}
          {unidadesBase.length > 0 && <BaseUnidades unidades={unidadesBase} parcialAte={parcialAte} />}
        </div>
      )}
    </>
  );
}
