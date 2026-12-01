import { redirect } from "next/navigation";
import { exigirUsuario } from "@/lib/auth";
import { CabecalhoPagina } from "@/components/layout/cabecalho-pagina";
import { quadroRecolhimento } from "@/lib/recolhimento/dados";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { AbasRetencao } from "../abas";
import { QuadroRecolhimento } from "./quadro";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function RecolhimentoPage({ searchParams }: { searchParams: { mes?: string } }) {
  const usuario = await exigirUsuario();
  // só o gestor e a coordenadora de retenção (decisão do Paulo, 01/12/2026)
  if (!["gestor", "agente_retencao"].includes(usuario.perfil)) redirect("/sem-acesso");

  const mes = /^\d{4}-\d{2}$/.test(searchParams.mes ?? "") ? `${searchParams.mes}-01` : undefined;
  const quadro = await quadroRecolhimento(mes);
  const { data: cfg } = await criarClienteAdmin().from("integracoes_config").select("config").eq("sistema", "sgp").maybeSingle();
  const baseSgp = `${String((cfg?.config as Record<string, unknown> | null)?.base_url ?? "").replace(/\/+$/, "").replace(/\/admin$/, "")}/admin`;

  return (
    <>
      <CabecalhoPagina
        titulo="Retenção"
        descricao="Recolhimento de equipamentos: acompanhe as OS direcionadas ao agente e confirme o desfecho de cada uma."
      />
      <AbasRetencao ativa="recolhimento" />
      <QuadroRecolhimento quadro={quadro} baseSgp={baseSgp} />
    </>
  );
}
