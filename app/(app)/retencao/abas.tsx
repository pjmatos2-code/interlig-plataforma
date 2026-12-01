import Link from "next/link";
import { HeartHandshake, Package } from "lucide-react";
import { cn } from "@/lib/utils";

/** abas da Retenção: casos da coordenadora e o quadro do recolhimento */
export function AbasRetencao({ ativa, mostrarRecolhimento = true }: { ativa: "casos" | "recolhimento"; mostrarRecolhimento?: boolean }) {
  if (!mostrarRecolhimento) return null;
  const abas = [
    { href: "/retencao", chave: "casos" as const, titulo: "Retenção", sub: "Casos e recuperação", Icone: HeartHandshake },
    { href: "/retencao/recolhimento", chave: "recolhimento" as const, titulo: "Recolhimento", sub: "Gestão de equipamentos", Icone: Package },
  ];
  return (
    <nav className="mb-5 grid grid-cols-2 gap-2 sm:flex sm:gap-3" aria-label="Seções da Retenção">
      {abas.map(({ href, chave, titulo, sub, Icone }) => {
        const atual = ativa === chave;
        return (
          <Link
            key={chave}
            href={href}
            aria-current={atual ? "page" : undefined}
            className={cn(
              "flex min-w-0 items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors sm:w-64 sm:px-4 sm:py-3",
              atual
                ? "border-interlig-azul bg-interlig-azul text-white shadow-sm"
                : "border-interlig-azul/40 bg-card text-foreground hover:border-interlig-azul"
            )}
          >
            <Icone className={cn("h-7 w-7 shrink-0", atual ? "text-white" : "text-interlig-azul")} aria-hidden strokeWidth={1.75} />
            <span className="min-w-0">
              <span className="block truncate text-base font-semibold leading-tight">{titulo}</span>
              <span className={cn("block truncate text-xs", atual ? "text-white/80" : "text-muted-foreground")}>{sub}</span>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
