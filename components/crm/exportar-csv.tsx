"use client";

import { useEffect, useState } from "react";

/**
 * Exportação do CRM com filtros (pedido do gestor, 26/09/2026): situação,
 * etapa do funil, vendedora e intervalo de datas → baixa a planilha CSV.
 * Motivo de não conversão (30/11/2026): filtra os tickets fechados com ele.
 * Cores fixas do CRM (05/12/2026): não mudam com o modo escuro.
 *
 * Remarketing (29/12/2026): motivos em seleção múltipla com Incluir/Exceto,
 * vendedora "Receptivo (comercial interno)", unidade e o atalho
 * "Remarketing", que preenche os filtros e deixa ajustar antes de baixar.
 */

type Motivo = { id: string; nome: string; ativo?: boolean };

/** motivos que o atalho Remarketing deixa de fora (Exceto) */
const MOTIVOS_FORA_DO_REMARKETING = [
  "Recusou o adiantamento",
  "Crédito reprovado",
  "Já é cliente da base",
  "Outra cidade",
  "Inviabilidade técnica",
  "Transferido",
];

export function ExportarCsv({
  vendedoras,
  motivos,
  pops,
  de,
  ate,
  mostrarVendedora,
}: {
  vendedoras: { id: string; nome: string }[];
  motivos: Motivo[];
  pops: { id: string; nome: string }[];
  de: string;
  ate: string;
  mostrarVendedora: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [situacao, setSituacao] = useState("todos");
  const [etapa, setEtapa] = useState("");
  const [vendedor, setVendedor] = useState("");
  const [pop, setPop] = useState("");
  const [modo, setModo] = useState<"incluir" | "exceto">("incluir");
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [dataDe, setDataDe] = useState(de);
  const [dataAte, setDataAte] = useState(ate);
  const [lista, setLista] = useState<Motivo[]>(motivos.filter((m) => m.ativo !== false));

  // inativos só entram na lista quando têm ticket no período escolhido
  useEffect(() => {
    if (!aberto) return;
    let vivo = true;
    fetch(`/api/crm/exportar/motivos?de=${dataDe}&ate=${dataAte}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { motivos?: Motivo[] } | null) => {
        if (vivo && j?.motivos) setLista(j.motivos);
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [aberto, dataDe, dataAte]);

  const alternar = (id: string) => {
    setSelecionados((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
    // motivo só existe em ticket perdido: ajusta a situação junto
    setSituacao("nao_convertido");
  };

  const remarketing = () => {
    setSituacao("nao_convertido");
    setEtapa("");
    if (mostrarVendedora) setVendedor("receptivo");
    setModo("exceto");
    const fora = new Set(MOTIVOS_FORA_DO_REMARKETING.map((n) => n.toLowerCase()));
    const ids = [...motivos, ...lista].filter((m) => fora.has(m.nome.toLowerCase())).map((m) => m.id);
    setSelecionados([...new Set(ids)]);
  };

  const baixar = () => {
    const p = new URLSearchParams({ de: dataDe, ate: dataAte, situacao });
    if (etapa) p.set("etapa", etapa);
    if (vendedor) p.set("vendedor", vendedor);
    if (pop) p.set("pop", pop);
    if (selecionados.length) {
      p.set("motivos", selecionados.join(","));
      p.set("motivo_modo", modo);
    }
    window.location.href = `/api/crm/exportar?${p.toString()}`;
  };

  const selectCls =
    "h-9 rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] px-2 text-xs font-medium text-[#334155]";
  const chave = (ativo: boolean) =>
    `flex-1 rounded-md px-2 py-1 text-[11px] font-semibold ${ativo ? "bg-[#112448] text-[#F8FAFC]" : "text-[#475569] hover:bg-[#E2E8F0]"}`;
  // motivo marcado que saiu da lista (inativo sem ticket no período) continua valendo e visível
  const visiveis = [...lista, ...motivos.filter((m) => selecionados.includes(m.id) && !lista.some((l) => l.id === m.id))];

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        className="rounded-lg border border-[#263C60] bg-[#112448] px-3 py-1.5 text-xs font-semibold text-[#F8FAFC] hover:bg-[#1A3260]"
      >
        ⬇ Exportar
      </button>
      {aberto && (
        <div className="fixed inset-x-3 top-16 z-30 max-h-[calc(100vh-5rem)] space-y-2.5 overflow-y-auto rounded-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:max-h-[80vh] sm:w-80 border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 shadow-lg">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-[#334155]">Exportar planilha (CSV)</p>
            <button
              type="button"
              onClick={remarketing}
              title="Perdidos do receptivo, sem os motivos que não cabem em nova abordagem"
              className="rounded-md border border-[#0052FF] px-2 py-1 text-[11px] font-bold text-[#0052FF] hover:bg-[#EFF6FF]"
            >
              Remarketing
            </button>
          </div>

          <label className="block text-[11px] font-semibold text-[#64748B]">
            Situação
            <select value={situacao} onChange={(e) => setSituacao(e.target.value)} className={`${selectCls} mt-1 w-full`}>
              <option value="todos">Todos os tickets</option>
              <option value="abertos">Em aberto</option>
              <option value="convertido">Convertidos (vendidas)</option>
              <option value="nao_convertido">Não convertidos (perdidas)</option>
            </select>
          </label>

          <label className="block text-[11px] font-semibold text-[#64748B]">
            Etapa do funil
            <select value={etapa} onChange={(e) => setEtapa(e.target.value)} className={`${selectCls} mt-1 w-full`}>
              <option value="">Todas</option>
              <option value="pre_cadastro">Pré-Cadastro</option>
              <option value="novo">Sem contato</option>
              <option value="em_atendimento">Contato inicial</option>
              <option value="aguardando">Criação do contrato</option>
            </select>
          </label>

          {mostrarVendedora && (
            <label className="block text-[11px] font-semibold text-[#64748B]">
              Vendedora
              <select value={vendedor} onChange={(e) => setVendedor(e.target.value)} className={`${selectCls} mt-1 w-full`}>
                <option value="">Todas</option>
                <option value="receptivo">Receptivo (comercial interno)</option>
                {vendedoras.map((v) => (
                  <option key={v.id} value={v.id}>{v.nome}</option>
                ))}
              </select>
            </label>
          )}

          <label className="block text-[11px] font-semibold text-[#64748B]">
            Unidade
            <select value={pop} onChange={(e) => setPop(e.target.value)} className={`${selectCls} mt-1 w-full`}>
              <option value="">Todas</option>
              {pops.map((p) => (
                <option key={p.id} value={p.id}>{p.nome}</option>
              ))}
            </select>
          </label>

          <fieldset className="space-y-1.5">
            <legend className="text-[11px] font-semibold text-[#64748B]">
              Motivo de não conversão{selecionados.length ? ` (${selecionados.length})` : ""}
            </legend>
            <div className="flex gap-1 rounded-lg bg-[#F1F5F9] p-0.5" role="radiogroup" aria-label="Incluir ou exceto">
              <button type="button" role="radio" aria-checked={modo === "incluir"} onClick={() => setModo("incluir")} className={chave(modo === "incluir")}>
                Incluir
              </button>
              <button type="button" role="radio" aria-checked={modo === "exceto"} onClick={() => setModo("exceto")} className={chave(modo === "exceto")}>
                Exceto
              </button>
            </div>
            <div className="max-h-40 space-y-0.5 overflow-y-auto rounded-lg border border-[#E2E8F0] p-1.5">
              {visiveis.map((m) => (
                <label key={m.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-xs text-[#334155] hover:bg-[#F8FAFC]">
                  <input type="checkbox" checked={selecionados.includes(m.id)} onChange={() => alternar(m.id)} className="h-3.5 w-3.5 accent-[#0052FF]" />
                  <span className="flex-1">{m.nome}</span>
                  {m.ativo === false && <span className="text-[10px] text-[#94A3B8]">inativo</span>}
                </label>
              ))}
            </div>
            <p className="text-[10px] leading-snug text-[#94A3B8]">
              {selecionados.length === 0
                ? "Nenhum marcado: todos os motivos."
                : modo === "incluir"
                  ? "Só os tickets com os motivos marcados."
                  : "Todos os tickets, menos os dos motivos marcados."}
              {selecionados.length > 0 && (
                <button type="button" onClick={() => setSelecionados([])} className="ml-1 font-semibold text-[#0052FF] hover:underline">
                  Limpar
                </button>
              )}
            </p>
          </fieldset>

          <div className="flex gap-2">
            <label className="block flex-1 text-[11px] font-semibold text-[#64748B]">
              De
              <input type="date" value={dataDe} onChange={(e) => setDataDe(e.target.value)} className={`${selectCls} mt-1 w-full`} />
            </label>
            <label className="block flex-1 text-[11px] font-semibold text-[#64748B]">
              Até
              <input type="date" value={dataAte} onChange={(e) => setDataAte(e.target.value)} className={`${selectCls} mt-1 w-full`} />
            </label>
          </div>

          <p className="text-[10px] leading-snug text-[#94A3B8]">
            Em aberto/todos: período pela criação do ticket. Vendidas e perdidas: pela data de
            fechamento.
          </p>

          <button
            type="button"
            onClick={baixar}
            className="w-full rounded-lg bg-[#0052FF] px-3 py-2 text-xs font-bold text-[#FFFFFF] hover:opacity-90"
          >
            Baixar planilha
          </button>
        </div>
      )}
    </div>
  );
}
