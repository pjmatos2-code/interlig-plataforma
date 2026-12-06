"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarPlus, Check, MessageCircle, MoreVertical, Phone } from "lucide-react";
import { agendarFollowup } from "@/app/(app)/crm/acoes";
import { ExcluirTicketMini } from "@/components/crm/excluir-ticket-mini";

/**
 * Ações rápidas do cartão do CRM (05/12/2026), todas reaproveitando o que já
 * existe: contato pelo SZ Chat (abre o SZ e copia o telefone, regra de
 * 14/10/2026 — sem WhatsApp Web), ligação pelo telefone do ticket, retorno
 * pela mesma ação do detalhe (agendarFollowup) e o menu com o ticket, o
 * contrato no SGP e a exclusão de duplicado (gestor). Cores fixas: o CRM não
 * muda com o modo escuro.
 */
const ICONE =
  "relative z-10 flex h-7 w-7 items-center justify-center rounded-md border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:border-[#0052FF] hover:text-[#0052FF]";
const ICONE_OFF =
  "relative z-10 flex h-7 w-7 cursor-not-allowed items-center justify-center rounded-md border border-[#F1F5F9] text-[#CBD5E1]";

function useFecharFora(aberto: boolean, fechar: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const clique = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) fechar();
    };
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && fechar();
    document.addEventListener("mousedown", clique);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("mousedown", clique);
      document.removeEventListener("keydown", tecla);
    };
  }, [aberto, fechar]);
  return ref;
}

export function AcoesCartao({
  ticketId,
  cliente,
  telefone,
  linkSz,
  linkSgp,
  fechado,
  podeExcluir,
}: {
  ticketId: string;
  cliente: string;
  telefone: string | null;
  linkSz: string;
  linkSgp: string | null;
  fechado: boolean;
  podeExcluir: boolean;
}) {
  const router = useRouter();
  const digitos = (telefone ?? "").replace(/\D/g, "");
  const temFone = digitos.length >= 10;
  const [copiado, setCopiado] = useState(false);
  const [agenda, setAgenda] = useState(false);
  const [menu, setMenu] = useState(false);
  const [dia, setDia] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const refAgenda = useFecharFora(agenda, () => setAgenda(false));
  const refMenu = useFecharFora(menu, () => setMenu(false));

  async function salvarRetorno() {
    setSalvando(true);
    const fd = new FormData();
    fd.set("ticket_id", ticketId);
    fd.set("followup_em", dia);
    const r = await agendarFollowup({}, fd);
    setSalvando(false);
    setErro(r.erro ?? null);
    if (!r.erro) {
      setAgenda(false);
      router.refresh();
    }
  }

  return (
    <div className="flex items-center gap-1.5">
      {temFone ? (
        <a
          href={linkSz}
          target="_blank"
          rel="noopener noreferrer"
          title={copiado ? "Telefone copiado — cole no SZ Chat" : "Abrir o SZ Chat (copia o telefone)"}
          aria-label="Contato pelo SZ Chat"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(digitos);
              setCopiado(true);
              setTimeout(() => setCopiado(false), 2000);
            } catch {
              /* sem permissão de área de transferência: abre o SZ assim mesmo */
            }
          }}
          className={ICONE}
        >
          {copiado ? <Check className="h-3.5 w-3.5 text-[#059669]" /> : <MessageCircle className="h-3.5 w-3.5 text-[#059669]" />}
        </a>
      ) : (
        <span className={ICONE_OFF} title="Ticket sem telefone" aria-label="Sem telefone">
          <MessageCircle className="h-3.5 w-3.5" />
        </span>
      )}
      {temFone ? (
        <a href={`tel:${digitos}`} title={`Ligar para ${telefone}`} aria-label="Ligar" className={ICONE}>
          <Phone className="h-3.5 w-3.5" />
        </a>
      ) : (
        <span className={ICONE_OFF} title="Ticket sem telefone" aria-label="Sem telefone">
          <Phone className="h-3.5 w-3.5" />
        </span>
      )}
      {!fechado && (
        <div ref={refAgenda} className="relative">
          <button
            type="button"
            title="Agendar retorno"
            aria-label="Agendar retorno"
            aria-expanded={agenda}
            onClick={() => {
              setAgenda((v) => !v);
              setMenu(false);
            }}
            className={ICONE}
          >
            <CalendarPlus className="h-3.5 w-3.5" />
          </button>
          {agenda && (
            <div className="absolute left-0 top-full z-30 mt-1.5 w-52 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-2.5 shadow-lg">
              <p className="mb-1.5 text-[11px] font-semibold text-[#334155]">Retorno com {cliente.split(/\s+/)[0]}</p>
              <input
                type="date"
                value={dia}
                min={new Date().toISOString().slice(0, 10)}
                onChange={(e) => setDia(e.target.value)}
                className="h-8 w-full rounded-md border border-[#CBD5E1] bg-[#FFFFFF] px-2 text-xs text-[#334155]"
              />
              {erro && <p className="mt-1 text-[11px] text-[#DC2626]">{erro}</p>}
              <button
                type="button"
                disabled={!dia || salvando}
                onClick={salvarRetorno}
                className="mt-2 w-full rounded-md bg-[#0052FF] py-1.5 text-xs font-bold text-[#FFFFFF] disabled:opacity-50"
              >
                {salvando ? "Salvando…" : "Agendar"}
              </button>
            </div>
          )}
        </div>
      )}
      <div ref={refMenu} className="relative ml-auto">
        <button
          type="button"
          title="Mais opções"
          aria-label="Mais opções"
          aria-expanded={menu}
          onClick={() => {
            setMenu((v) => !v);
            setAgenda(false);
          }}
          className={ICONE}
        >
          <MoreVertical className="h-3.5 w-3.5" />
        </button>
        {menu && (
          <div className="absolute right-0 top-full z-30 mt-1.5 w-44 overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] py-1 text-xs text-[#334155] shadow-lg">
            <Link href={`/crm/${ticketId}`} className="block px-3 py-1.5 hover:bg-[#F1F5F9]">
              Abrir ticket
            </Link>
            {linkSgp && (
              <a href={linkSgp} target="_blank" rel="noopener noreferrer" className="block px-3 py-1.5 hover:bg-[#F1F5F9]">
                Contrato no SGP ↗
              </a>
            )}
            {podeExcluir && (
              <span className="flex items-center justify-between px-3 py-1 text-[#DC2626]">
                Excluir duplicado <ExcluirTicketMini ticketId={ticketId} cliente={cliente} />
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
