import { criarClienteServidor } from "@/lib/supabase/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { INICIO_INDICADOR_COMO_CONHECEU as INICIO_COMO_CONHECEU, preenchimentoPor, type LinhaPreenchimento } from "@/lib/vendas/como-conheceu";

/**
 * Resultado: % das vendas assinadas com "Como conheceu a Interlig"
 * preenchido, por agente e por unidade (desde 01/01/2027). Lido com a sessão
 * de quem abre, então o supervisor vê só o escopo dele.
 */
export async function IndicadorComoConheceu({ de, ate, popId }: { de: string; ate: string; popId: string | null }) {
  if (ate < INICIO_COMO_CONHECEU) return null;
  const inicio = de > INICIO_COMO_CONHECEU ? de : INICIO_COMO_CONHECEU;
  let q = criarClienteServidor()
    .from("contratos")
    .select("vendedor_id, pop_id, como_conheceu, vendedores(nome), pops(nome)")
    .not("data_assinatura", "is", null)
    .gte("data_venda", inicio)
    .lte("data_venda", ate)
    .limit(5000);
  if (popId) q = q.eq("pop_id", popId);
  const { data } = await q;
  const vendas = (data ?? []) as unknown as {
    vendedor_id: string | null;
    pop_id: string | null;
    como_conheceu: string | null;
    vendedores: { nome: string } | null;
    pops: { nome: string } | null;
  }[];
  if (!vendas.length) return null;
  const porAgente = preenchimentoPor(vendas.map((v) => ({ chave: v.vendedor_id, nome: v.vendedores?.nome ?? null, preenchido: !!v.como_conheceu })));
  const porUnidade = preenchimentoPor(vendas.map((v) => ({ chave: v.pop_id, nome: v.pops?.nome ?? null, preenchido: !!v.como_conheceu })));
  const total = vendas.filter((v) => v.como_conheceu).length;

  const pct = (l: { preenchidas: number; assinadas: number }) => Math.round((l.preenchidas / l.assinadas) * 100);
  const cor = (p: number) => (p >= 90 ? "text-farol-verde" : p >= 70 ? "text-yellow-700" : "text-farol-vermelho");
  const Tabela = ({ titulo, linhas }: { titulo: string; linhas: LinhaPreenchimento[] }) => (
    <div className="min-w-0 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs uppercase text-muted-foreground">
            <th className="py-1.5 pr-2 font-medium">{titulo}</th>
            <th className="px-2 py-1.5 text-right font-medium">Assinadas</th>
            <th className="py-1.5 pl-2 text-right font-medium">Preenchido</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => (
            <tr key={l.chave} className="border-b last:border-0">
              <td className="max-w-[12rem] truncate py-1.5 pr-2">{l.nome}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{l.assinadas}</td>
              <td className={`py-1.5 pl-2 text-right font-semibold tabular-nums ${cor(pct(l))}`}>
                {pct(l)}% <span className="font-normal text-muted-foreground">({l.preenchidas})</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <Card className="mt-6">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">“Como conheceu a Interlig” preenchido</CardTitle>
        <p className="text-xs text-muted-foreground">
          {Math.round((total / vendas.length) * 100)}% das {vendas.length} vendas assinadas no período ({total}). A agente responde depois da
          assinatura; não trava venda nem comissão.
        </p>
      </CardHeader>
      <CardContent className="grid gap-6 p-4 pt-0 md:grid-cols-2">
        <Tabela titulo="Agente" linhas={porAgente} />
        <Tabela titulo="Unidade" linhas={porUnidade} />
      </CardContent>
    </Card>
  );
}
