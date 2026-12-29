import { criarClienteAdmin } from "@/lib/supabase/admin";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatarData } from "@/lib/format";
import { INICIO_COMO_CONHECEU } from "@/lib/vendas/como-conheceu";
import { CampoComoConheceu } from "@/components/vendas/campo-como-conheceu";

/**
 * Minhas vendas: vendas assinadas do período pedindo "Como conheceu a
 * Interlig" (desde 01/01/2027). As sem resposta aparecem primeiro. Inclui as
 * vendas lançadas direto no SGP, que não têm ticket no CRM.
 */
export async function CartaoComoConheceu({ vendedorId, de, ate }: { vendedorId: string; de: string; ate: string }) {
  const inicio = de > INICIO_COMO_CONHECEU ? de : INICIO_COMO_CONHECEU;
  if (ate < INICIO_COMO_CONHECEU) return null;
  const { data } = await criarClienteAdmin()
    .from("contratos")
    .select("id, sgp_contrato_id, data_venda, como_conheceu, clientes(nome)")
    .eq("vendedor_id", vendedorId)
    .not("data_assinatura", "is", null)
    .gte("data_venda", inicio)
    .lte("data_venda", ate)
    .order("data_venda", { ascending: false })
    .limit(300);
  const vendas = (data ?? []) as unknown as { id: string; sgp_contrato_id: string | null; data_venda: string; como_conheceu: string | null; clientes: { nome: string } | null }[];
  if (!vendas.length) return null;
  vendas.sort((a, b) => Number(a.como_conheceu !== null) - Number(b.como_conheceu !== null));
  const faltam = vendas.filter((v) => !v.como_conheceu).length;

  return (
    <Card className="mt-4">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Como o cliente conheceu a Interlig</CardTitle>
        <p className="text-xs text-muted-foreground">
          {faltam ? `${faltam} de ${vendas.length} vendas assinadas sem resposta.` : `Todas as ${vendas.length} vendas assinadas respondidas.`} Não trava a
          venda nem a comissão: serve para saber de onde vêm os clientes.
        </p>
      </CardHeader>
      <CardContent className="space-y-3 p-4 pt-0">
        {vendas.map((v) => (
          <div key={v.id} className="flex flex-col gap-1.5 border-b pb-3 last:border-0 last:pb-0 sm:flex-row sm:items-start sm:gap-3">
            <div className="min-w-0 sm:w-56 sm:shrink-0">
              <p className="truncate text-sm font-medium">{v.clientes?.nome ?? "—"}</p>
              <p className="text-xs text-muted-foreground">
                #{v.sgp_contrato_id ?? "—"} · venda em {formatarData(v.data_venda)}
              </p>
            </div>
            <CampoComoConheceu contratoId={v.id} valor={v.como_conheceu} />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
