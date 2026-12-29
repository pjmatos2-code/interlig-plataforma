"use client";

import { useState, useTransition } from "react";
import { salvarComoConheceu } from "@/app/(app)/minhas-vendas/como-conheceu-acoes";

/** Campo "Como conheceu a Interlig" de uma venda assinada (texto livre). */
export function CampoComoConheceu({ contratoId, valor }: { contratoId: string; valor: string | null }) {
  const [texto, setTexto] = useState(valor ?? "");
  const [salvo, setSalvo] = useState(valor ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [pendente, iniciar] = useTransition();
  const mudou = texto.trim() !== salvo.trim();

  const salvar = () =>
    iniciar(async () => {
      const r = await salvarComoConheceu(contratoId, texto);
      if (r.erro) setMsg({ ok: false, t: r.erro });
      else {
        setSalvo(texto.trim());
        setMsg({ ok: true, t: "Salvo" });
      }
    });

  return (
    <div className="flex w-full flex-col gap-1">
      <div className="flex w-full gap-2">
        <input
          value={texto}
          maxLength={300}
          onChange={(e) => {
            setTexto(e.target.value);
            setMsg(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && mudou && !pendente) salvar();
          }}
          placeholder="Ex.: indicação de vizinho, Instagram, carro de som…"
          aria-label="Como conheceu a Interlig"
          className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm"
        />
        <button
          type="button"
          onClick={salvar}
          disabled={!mudou || pendente || texto.trim().length < 2}
          className="h-8 shrink-0 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-40"
        >
          {pendente ? "Salvando…" : "Salvar"}
        </button>
      </div>
      {msg && <span className={`text-[11px] ${msg.ok ? "text-farol-verde" : "text-farol-vermelho"}`}>{msg.t}</span>}
    </div>
  );
}
