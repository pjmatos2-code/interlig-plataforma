"use client";

import { useState } from "react";

/**
 * Exportação do CRM com filtros (pedido do gestor, 26/09/2026): situação,
 * etapa do funil, vendedora e intervalo de datas → baixa a planilha CSV.
 * Motivo de não conversão (30/11/2026): filtra os tickets fechados com ele.
 * Cores fixas do CRM (05/12/2026): não mudam com o modo escuro.
 */
export function ExportarCsv({
  vendedoras,
  motivos,
  de,
  ate,
  mostrarVendedora,
}: {
  vendedoras: { id: string; nome: string }[];
  motivos: { id: string; nome: string }[];
  de: string;
  ate: string;
  mostrarVendedora: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [situacao, setSituacao] = useState("todos");
  const [etapa, setEtapa] = useState("");
  const [vendedor, setVendedor] = useState("");
  const [motivo, setMotivo] = useState("");
  const [dataDe, setDataDe] = useState(de);
  const [dataAte, setDataAte] = useState(ate);

  const baixar = () => {
    const p = new URLSearchParams({ de: dataDe, ate: dataAte, situacao });
    if (etapa) p.set("etapa", etapa);
    if (vendedor) p.set("vendedor", vendedor);
    if (motivo) p.set("motivo", motivo);
    window.location.href = `/api/crm/exportar?${p.toString()}`;
  };

  const selectCls =
    "h-9 rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] px-2 text-xs font-medium text-[#334155]";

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
        <div className="absolute right-0 z-30 mt-2 w-72 space-y-2.5 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-3.5 shadow-lg">
          <p className="text-xs font-bold text-[#334155]">Exportar planilha (CSV)</p>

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
                {vendedoras.map((v) => (
                  <option key={v.id} value={v.id}>{v.nome}</option>
                ))}
              </select>
            </label>
          )}

          <label className="block text-[11px] font-semibold text-[#64748B]">
            Motivo de não conversão
            <select
              value={motivo}
              onChange={(e) => {
                setMotivo(e.target.value);
                // motivo só existe em ticket perdido: ajusta a situação junto
                if (e.target.value) setSituacao("nao_convertido");
              }}
              className={`${selectCls} mt-1 w-full`}
            >
              <option value="">Todos</option>
              {motivos.map((m) => (
                <option key={m.id} value={m.id}>{m.nome}</option>
              ))}
            </select>
          </label>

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
