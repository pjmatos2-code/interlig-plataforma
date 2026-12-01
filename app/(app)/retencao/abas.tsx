import Link from "next/link";
import { cn } from "@/lib/utils";

/** abas da Retenção: casos da coordenadora e o quadro do recolhimento */
export function AbasRetencao({ ativa, mostrarRecolhimento = true }: { ativa: "casos" | "recolhimento"; mostrarRecolhimento?: boolean }) {
  if (!mostrarRecolhimento) return null;
  const aba = (href: string, chave: typeof ativa, rotulo: string) => (
    <Link
      href={href}
      aria-current={ativa === chave ? "page" : undefined}
      className={cn(
        "-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors",
        ativa === chave ? "border-interlig-ceu text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
      )}
    >
      {rotulo}
    </Link>
  );
  return (
    <nav className="mb-4 flex gap-1 border-b" aria-label="Seções da Retenção">
      {aba("/retencao", "casos", "Casos de retenção")}
      {aba("/retencao/recolhimento", "recolhimento", "Recolhimento")}
    </nav>
  );
}
