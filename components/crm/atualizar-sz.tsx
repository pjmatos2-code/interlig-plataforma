"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { atualizarDoSzAgora } from "@/app/(app)/crm/acoes";

/** Botão de atualização forçada do SZ Chat (01/10/2026). */
export function AtualizarSz() {
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-2">
      <button
        type="button"
        disabled={ocupado}
        onClick={async () => {
          setOcupado(true);
          setMsg("Buscando no SZ Chat… (até 1 min)");
          try {
            const r = await atualizarDoSzAgora();
            const resumo = `SZ: ${r.criados ?? 0} novo(s) · ${r.enriquecidos ?? 0} atualizado(s)`;
            if (r.erro) setMsg(r.erro);
            else if (r.detalhe) setMsg(`${resumo} — ${r.detalhe}`);
            else setMsg(resumo);
            router.refresh();
          } finally {
            setOcupado(false);
          }
        }}
        className="rounded-lg border border-[#263C60] bg-[#112448] px-3 py-1.5 text-xs font-semibold text-[#F8FAFC] hover:bg-[#1A3260] disabled:opacity-60"
        title="Puxa agora as conversas encerradas do SZ e enriquece os tickets abertos"
      >
        {ocupado ? "⏳ Atualizando…" : "⟳ Atualizar do SZ"}
      </button>
      {msg && <span className="text-xs text-[#94A3B8]">{msg}</span>}
    </span>
  );
}
