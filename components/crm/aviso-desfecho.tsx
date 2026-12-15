"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { AlarmClock } from "lucide-react";
import { marcarEmNegociacao, pendenciasDesfecho } from "@/app/(app)/crm/acoes";
import type { TicketSemDesfecho } from "@/lib/crm/prazo-dados";

const FUSO_MS = 3 * 3_600_000;
const quando = (iso: string) => {
  const d = new Date(Date.parse(iso) - FUSO_MS).toISOString();
  return `${d.slice(8, 10)}/${d.slice(5, 7)} às ${d.slice(11, 16)}`;
};
const ddmm = (iso: string) => {
  const d = new Date(Date.parse(iso) - FUSO_MS).toISOString();
  return `${d.slice(8, 10)}/${d.slice(5, 7)}`;
};
const hojeLocal = () => new Date(Date.now() - FUSO_MS).toISOString().slice(0, 10);

/**
 * Aviso obrigatório de desfecho (15/12/2026): ticket aberto há mais de 48
 * horas úteis trava a tela da agente até ela dar o desfecho ou, uma vez só,
 * marcar "Em negociação" com a data do retorno. Não fecha clicando fora nem
 * com Esc. Na tela do próprio ticket vira uma faixa, para ela poder fechar.
 */
export function AvisoDesfecho({ iniciais }: { iniciais: TicketSemDesfecho[] }) {
  const caminho = usePathname();
  const [lista, setLista] = useState(iniciais);
  const [montado, setMontado] = useState(false);
  useEffect(() => setMontado(true), []);

  // a lista mora no banco: relê a cada troca de tela e a cada 5 minutos
  useEffect(() => {
    let vivo = true;
    const reler = () => pendenciasDesfecho().then((l) => vivo && setLista(l)).catch(() => {});
    reler();
    const t = setInterval(reler, 5 * 60_000);
    return () => {
      vivo = false;
      clearInterval(t);
    };
  }, [caminho]);

  if (!montado || lista.length === 0) return null;
  const naTela = lista.find((t) => caminho === `/crm/${t.id}`);
  if (naTela) return <Faixa t={naTela} restantes={lista.length - 1} />;
  return <Janela t={lista[0]} total={lista.length} aoResolver={(id) => setLista((l) => l.filter((x) => x.id !== id))} />;
}

function Faixa({ t, restantes }: { t: TicketSemDesfecho; restantes: number }) {
  return createPortal(
    <div className="fixed inset-x-0 bottom-0 z-[90] border-t-4 border-[#DC2626] bg-[#FFFFFF] px-4 py-3 text-[#0F172A] shadow-2xl">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-3">
        <AlarmClock className="h-5 w-5 shrink-0 text-[#DC2626]" aria-hidden />
        <p className="min-w-0 flex-1 text-sm">
          <strong>Dê o desfecho deste ticket</strong> ({t.cliente}): passou do prazo de 48 horas.
          {restantes > 0 && ` Depois dele, mais ${restantes}.`}
        </p>
        <a href="#desfecho" className="rounded-lg bg-[#DC2626] px-3 py-1.5 text-sm font-semibold text-[#FFFFFF] hover:opacity-90">
          Ir para o desfecho
        </a>
      </div>
    </div>,
    document.body
  );
}

function Janela({ t, total, aoResolver }: { t: TicketSemDesfecho; total: number; aoResolver: (id: string) => void }) {
  const router = useRouter();
  const [negociar, setNegociar] = useState(false);
  const [dia, setDia] = useState("");
  const [obs, setObs] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setNegociar(false);
    setDia("");
    setObs("");
    setErro("");
    botao.current?.focus();
  }, [t.id]);

  const vencida = t.situacao.tipo === "negociacao_vencida";

  async function salvar() {
    setEnviando(true);
    setErro("");
    const r = await marcarEmNegociacao(t.id, dia, obs);
    setEnviando(false);
    if (r.erro) return setErro(r.erro);
    aoResolver(t.id);
    router.refresh();
  }

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#0F172A]/60 p-4" role="presentation">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="aviso-desfecho-titulo"
        className="w-full max-w-md rounded-2xl bg-[#FFFFFF] p-5 text-[#0F172A] shadow-2xl"
      >
        <div className="flex items-center gap-2 text-[#DC2626]">
          <AlarmClock className="h-5 w-5" aria-hidden />
          <p className="text-xs font-bold uppercase tracking-wide">
            {vencida ? "Negociação vencida" : "Prazo de 48 horas vencido"}
            {total > 1 ? ` · 1 de ${total}` : ""}
          </p>
        </div>
        <h2 id="aviso-desfecho-titulo" className="mt-2 text-lg font-bold">
          {t.cliente}
        </h2>
        <p className="mt-1 text-sm text-[#475569]">
          {vencida && t.situacao.tipo === "negociacao_vencida"
            ? `A negociação estava marcada até ${ddmm(t.situacao.ate)}. Agora é preciso dar o desfecho: vendido ou não convertido.`
            : `Ticket criado em ${quando(t.criadoEm)} e ainda sem desfecho. Diga como terminou o atendimento.`}
        </p>

        {!negociar ? (
          <div className="mt-4 flex flex-col gap-2">
            <button
              ref={botao}
              onClick={() => router.push(`/crm/${t.id}#desfecho`)}
              className="h-11 rounded-lg bg-[#0052FF] px-4 text-sm font-semibold text-[#FFFFFF] hover:bg-[#0047DB] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0052FF]"
            >
              Dar o desfecho agora
            </button>
            {t.podeProrrogar && (
              <button
                onClick={() => setNegociar(true)}
                className="h-11 rounded-lg border border-[#CBD5E1] px-4 text-sm font-medium text-[#334155] hover:bg-[#F8FAFC]"
              >
                Ainda estou negociando
              </button>
            )}
            <p className="text-center text-xs text-[#64748B]">
              {t.podeProrrogar
                ? "Negociação dá para marcar uma vez só por ticket."
                : "Este ticket já foi prorrogado uma vez."}
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <label className="block text-sm font-medium">
              Data do próximo contato
              <input
                type="date"
                min={hojeLocal()}
                value={dia}
                onChange={(e) => setDia(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-[#CBD5E1] px-3 text-sm"
              />
            </label>
            <label className="block text-sm font-medium">
              O que falta para fechar?
              <textarea
                value={obs}
                onChange={(e) => setObs(e.target.value)}
                rows={3}
                placeholder="Ex.: cliente vai mandar o comprovante de endereço amanhã"
                className="mt-1 w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm"
              />
            </label>
            <p className="text-xs text-[#64748B]">
              Na data marcada o aviso volta. Aí só será possível dar o desfecho.
            </p>
            {erro && <p className="rounded-md bg-[#FEE2E2] px-3 py-2 text-sm text-[#B91C1C]">{erro}</p>}
            <div className="flex flex-col gap-2 sm:flex-row-reverse">
              <button
                onClick={salvar}
                disabled={enviando}
                className="h-11 rounded-lg bg-[#0052FF] px-4 text-sm font-semibold text-[#FFFFFF] hover:bg-[#0047DB] disabled:opacity-60 sm:flex-1"
              >
                {enviando ? "Salvando…" : "Salvar negociação"}
              </button>
              <button
                onClick={() => setNegociar(false)}
                disabled={enviando}
                className="h-11 rounded-lg border border-[#CBD5E1] px-4 text-sm font-medium text-[#334155] hover:bg-[#F8FAFC] sm:flex-1"
              >
                Voltar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
