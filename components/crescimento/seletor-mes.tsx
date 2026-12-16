"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import { CalendarDays } from "lucide-react";
import { cn } from "@/lib/utils";

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const rotulo = (mes: string) => { const n = MESES[Number(mes.slice(5, 7)) - 1] ?? mes; return `${n[0]!.toUpperCase()}${n.slice(1)}/${mes.slice(2, 4)}`; };

/** Escolha do mês do módulo Crescimento (vive na query string: ?mes=aaaa-mm). */
export function SeletorMes({ meses, atual, emAndamento }: { meses: string[]; atual: string; emAndamento: string }) {
  const router = useRouter();
  const caminho = usePathname();
  const [pendente, iniciar] = useTransition();
  return (
    <label className={cn("inline-flex items-center gap-2 text-sm", pendente && "opacity-60")}>
      <CalendarDays className="h-4 w-4 text-muted-foreground" />
      <span className="text-muted-foreground">Mês</span>
      <select
        value={atual}
        onChange={(e) => iniciar(() => router.replace(`${caminho}?mes=${e.target.value}`, { scroll: false }))}
        className="h-9 rounded-md border bg-background px-2 text-sm font-medium"
        aria-label="Escolher o mês"
      >
        {meses.map((m) => (
          <option key={m} value={m}>
            {rotulo(m)}
            {m === emAndamento ? " (em andamento)" : ""}
          </option>
        ))}
      </select>
    </label>
  );
}
