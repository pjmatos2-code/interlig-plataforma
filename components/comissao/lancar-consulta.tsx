"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * "Lançar consulta" direto da venda pendente (29/12/2026): envia o PDF da
 * Consult Center pelo mesmo leitor do CRM, informando o contrato. Sem ticket
 * ligado, a plataforma cria o ticket da venda. Lançada a consulta, a
 * pendência "Consulta não lançada" some na próxima leitura da tela.
 */
export function LancarConsulta({ contratoId }: { contratoId: string }) {
  const router = useRouter();
  const entrada = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);

  const enviar = async (arquivo: File) => {
    setEnviando(true);
    setMsg(null);
    const form = new FormData();
    form.set("contrato_id", contratoId);
    form.set("arquivo", arquivo);
    try {
      const r = await fetch("/api/crm/consulta-credito", { method: "POST", body: form });
      const j = (await r.json().catch(() => ({}))) as { erro?: string; consulta?: { score: number | null; cpfConfere: boolean | null } };
      if (!r.ok || j.erro) setMsg({ ok: false, texto: j.erro ?? "Não consegui lançar a consulta." });
      else {
        const aviso = j.consulta?.cpfConfere === false ? " CPF da consulta diferente do cliente: confira." : "";
        setMsg({ ok: true, texto: `Consulta lançada${j.consulta?.score != null ? ` (score ${j.consulta.score})` : ""}.${aviso}` });
        router.refresh();
      }
    } catch {
      setMsg({ ok: false, texto: "Falha de conexão. Tente de novo." });
    } finally {
      setEnviando(false);
      if (entrada.current) entrada.current.value = "";
    }
  };

  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      <input
        ref={entrada}
        type="file"
        accept="application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void enviar(f);
        }}
      />
      <button
        type="button"
        disabled={enviando}
        onClick={() => entrada.current?.click()}
        className="rounded-md border border-interlig-ceu/40 px-2 py-0.5 text-[11px] font-semibold text-interlig-ceu hover:bg-interlig-ceu/10 disabled:opacity-50"
      >
        {enviando ? "Lendo o PDF…" : "Lançar consulta (PDF)"}
      </button>
      {msg && <span className={`text-[11px] ${msg.ok ? "text-farol-verde" : "text-farol-vermelho"}`}>{msg.texto}</span>}
    </span>
  );
}
