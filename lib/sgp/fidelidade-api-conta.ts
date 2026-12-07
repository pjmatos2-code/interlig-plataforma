import type { FaixaFidelidade } from "@/lib/sgp/fidelidade";

/**
 * Contas puras da Fidelidade pela API (07/12/2026), sem acesso a banco, para
 * os testes. Mesma régua do relatório do painel: vencida = sem fidelidade;
 * faixas por dias restantes 1–30, 31–60, 61–90.
 */

export type ContratoClienteApi = {
  id: number | string;
  pop_id: number | string;
  status: string;
  fidelidade?: { data_inicio?: string | null; data_fim?: string | null; descricao?: string | null } | null;
  servicos?: { tipo?: string | null; status?: string | null; plano?: { descricao?: string | null } | null }[];
};

/** "dd/mm/aaaa" → "aaaa-mm-dd" (null se não for data) */
export function dataBrParaIso(br: string | null | undefined): string | null {
  const m = String(br ?? "").match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/**
 * Faixa do contrato pela data de fim da fidelidade, contada a partir de
 * `hoje` (aaaa-mm-dd, fuso de Santarém). null = vence depois de 90 dias.
 */
export function faixaPorFim(
  fimBr: string | null,
  hoje: string
): { faixa: FaixaFidelidade; fim: string | null; dias: number | null } | null {
  const fim = dataBrParaIso(fimBr);
  if (!fim) return { faixa: "sem", fim: null, dias: null };
  const dias = Math.round((Date.parse(`${fim}T00:00:00Z`) - Date.parse(`${hoje}T00:00:00Z`)) / 86_400_000);
  if (dias <= 0) return { faixa: "sem", fim: null, dias: null };
  if (dias <= 30) return { faixa: "ate30", fim, dias };
  if (dias <= 60) return { faixa: "ate60", fim, dias };
  if (dias <= 90) return { faixa: "ate90", fim, dias };
  return null;
}

/** plano de INTERNET do contrato (o SVA "Interlig Play" e o chip não contam) */
export function planoInternet(servicos: NonNullable<ContratoClienteApi["servicos"]>): string | null {
  const internet = servicos.filter((s) => (s.tipo ?? "").toLowerCase() === "internet" && s.plano?.descricao);
  const escolhido =
    internet.find((s) => (s.status ?? "") === "Ativo" && !/PLAY|CURSOS|LIGCHIP/i.test(s.plano!.descricao!)) ??
    internet.find((s) => !/PLAY|CURSOS|LIGCHIP/i.test(s.plano!.descricao!)) ??
    internet[0];
  return escolhido?.plano?.descricao ?? null;
}
