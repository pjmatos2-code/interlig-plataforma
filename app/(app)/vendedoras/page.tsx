import Link from "next/link";
import { CalendarDays, Plus } from "lucide-react";
import { exigirPerfil } from "@/lib/auth";
import { resolverPeriodo } from "@/lib/datas";
import { IndicadorComoConheceu } from "@/components/vendas/indicador-como-conheceu";
import { listaVendedoras } from "@/lib/vendedoras/dados";
import type { SetorAgente } from "@/lib/tipos";
import { FiltroSetor } from "@/components/vendedoras/filtro-setor";
import { criarClienteServidor } from "@/lib/supabase/server";
import { FiltrosDashboard } from "@/components/dashboard/filtros";
import { PainelResultado } from "@/components/vendedoras/painel-resultado";

export const dynamic = "force-dynamic";

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** "01 a 16 de dezembro de 2026" (ou com os dois meses quando o período vira o mês) */
function periodoPorExtenso(de: string, ate: string) {
  const [ad, md, dd] = de.split("-").map(Number);
  const [aa, ma, da] = ate.split("-").map(Number);
  const fim = `${String(da).padStart(2, "0")} de ${MESES[ma! - 1]} de ${aa}`;
  if (de === ate) return fim;
  if (ad === aa && md === ma) return `${String(dd).padStart(2, "0")} a ${fim}`;
  return `${String(dd).padStart(2, "0")} de ${MESES[md! - 1]}${ad !== aa ? ` de ${ad}` : ""} a ${fim}`;
}

export default async function ResultadoPage({
  searchParams,
}: {
  searchParams: { periodo?: string; de?: string; ate?: string; pop?: string; setor?: string };
}) {
  const usuario = await exigirPerfil(["gestor", "supervisor", "direcao"]);
  const periodo = resolverPeriodo(searchParams);

  const supabase = criarClienteServidor();
  const { data: pops } = await supabase.from("pops").select("id, nome").order("nome");

  const setor = (["comercial_interno", "comercial_externo", "atendimento", "retencao", "corporativo"].includes(
    searchParams.setor ?? ""
  )
    ? searchParams.setor
    : null) as SetorAgente | null;
  const [linhas, { data: fotos }] = await Promise.all([
    listaVendedoras(periodo, usuario, searchParams.pop || null, setor),
    supabase.from("vendedores").select("id, foto_url"),
  ]);
  const fotoPor = Object.fromEntries((fotos ?? []).map((f) => [f.id as string, (f.foto_url as string | null) ?? null]));

  return (
    <>
      <div className="mb-4 flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight lg:text-2xl">Resultado</h1>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
            <CalendarDays className="h-4 w-4" />
            {periodoPorExtenso(periodo.de, periodo.ate)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FiltrosDashboard
            pops={pops ?? []}
            mostrarPop={usuario.perfil === "gestor"}
            de={periodo.de}
            ate={periodo.ate}
            className=""
          />
          <FiltroSetor atual={setor} className="h-9" />
          <Link
            href="/vendedoras/atribuir"
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" />
            Atribuir vendas
          </Link>
        </div>
      </div>

      <PainelResultado linhas={linhas} fotos={fotoPor} podeEditarFoto />
      <IndicadorComoConheceu de={periodo.de} ate={periodo.ate} popId={searchParams.pop || null} />
    </>
  );
}
