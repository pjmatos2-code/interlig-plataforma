import Link from "next/link";
import { exigirUsuario } from "@/lib/auth";
import { resolverPeriodo } from "@/lib/datas";
import { detalheVendedora } from "@/lib/vendedoras/dados";
import { CabecalhoPagina } from "@/components/layout/cabecalho-pagina";
import { FiltrosDashboard } from "@/components/dashboard/filtros";
import { PainelDetalheVendedora } from "@/components/vendedoras/painel-detalhe";
import { Card, CardContent } from "@/components/ui/card";
import { templateLinkSgp } from "@/lib/sgp/links-server";
import { CartaoAgenteComercial } from "@/components/agentes/cartao-agente-comercial";
import { formatarData } from "@/lib/format";
import { CartaoComoConheceu } from "@/components/vendas/cartao-como-conheceu";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // ação "Atualizar com SGP" (lote)

export default async function MinhasVendasPage({
  searchParams,
}: {
  searchParams: { periodo?: string; de?: string; ate?: string };
}) {
  const usuario = await exigirUsuario();
  const periodo = resolverPeriodo(searchParams);

  // A vendedora vê apenas os próprios números (PRD seção 2). Gestor e
  // supervisor sem vínculo de vendedora caem no aviso abaixo.
  if (!usuario.vendedor_id) {
    return (
      <>
        <CabecalhoPagina
          titulo="Minhas vendas"
          descricao="Seu resultado do mês, sua meta e seu pace."
        />
        <Card>
          <CardContent className="p-8 text-center text-sm text-muted-foreground">
            Seu usuário não está vinculado a uma vendedora do SGP. Para acompanhar o time,
            use o Painel por Vendedora; o vínculo é feito pelo gestor na Administração.
          </CardContent>
        </Card>
      </>
    );
  }

  const detalhe = await detalheVendedora(usuario.vendedor_id, periodo);

  return (
    <>
      <CabecalhoPagina
        titulo="Minhas vendas"
        descricao={`${detalhe?.pop ?? ""} · ${formatarData(periodo.de)} a ${formatarData(periodo.ate)} · meta e pace do mês corrente`}
      />
      <CartaoAgenteComercial vendedorId={usuario.vendedor_id} />
      <FiltrosDashboard pops={[]} mostrarPop={false} de={periodo.de} ate={periodo.ate} />
      {detalhe && (
        <PainelDetalheVendedora
          detalhe={detalhe}
          linkTemplate={await templateLinkSgp()}
          vendedorId={usuario.vendedor_id}
        />
      )}
      <CartaoComoConheceu vendedorId={usuario.vendedor_id} de={periodo.de} ate={periodo.ate} />
      {usuario.vendedor_id && (
        <p className="mt-6 rounded-md border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          Sua comissão, pendências e simulador ficam em{" "}
          <Link href="/minha-comissao" className="font-medium text-primary hover:underline">
            Minha comissão
          </Link>
          .
        </p>
      )}

    </>
  );
}
