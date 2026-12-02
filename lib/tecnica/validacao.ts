/**
 * Validação da OS para a comissão técnica — regra de 01/12/2026 (Paulo):
 * a OS só comissiona quando
 *   1. foi encerrada no SGP PELO TÉCNICO (login de técnico, "tecnico.*"), com
 *      fotos, assinatura e roteiro preenchidos em campo; e
 *   2. a ocorrência ligada a ela foi encerrada pela Qualidade (Rayssa), depois
 *      de conferir tudo e falar com o cliente.
 *
 * O mês que paga continua sendo o do ENCERRAMENTO DA OS (decisão de 02/12):
 * se a ocorrência ainda estiver aberta no fechamento, a OS fica de fora.
 *
 * Transição (decisão de 02/12): OS com check-in até 30/11 segue a regra
 * antiga — basta estar encerrada (a força-tarefa de 01/12 deu baixa nelas
 * pela Qualidade). Meses anteriores a dezembro não mudam.
 *
 * Sem dependência de servidor, para o teste e as telas usarem o mesmo código.
 */

/** primeira competência da regra OS + ocorrência */
export const INICIO_VALIDACAO_OCORRENCIA = "2026-12-01";
/** check-in antes deste instante segue a regra antiga (transição) */
const CORTE_CHECKIN = Date.parse("2026-12-01T00:00:00-03:00");

export type PendenciaValidacao =
  /** a baixa no SGP não foi dada por um login de técnico */
  | "nao_encerrada_pelo_tecnico"
  /** ocorrência ainda aberta — aguardando a Qualidade */
  | "ocorrencia_aberta"
  /** a OS não tem ocorrência ligada na leitura do SGP */
  | "sem_ocorrencia";

export const ROTULO_PENDENCIA: Record<PendenciaValidacao, string> = {
  nao_encerrada_pelo_tecnico: "Baixa não foi do técnico",
  ocorrencia_aberta: "Aguardando validação",
  sem_ocorrencia: "Sem ocorrência no SGP",
};

export function encerradaPorTecnico(finalizadoPor: string | null | undefined): boolean {
  return (finalizadoPor ?? "").trim().toLowerCase().startsWith("tecnico.");
}

/**
 * Pendência que impede a OS (já encerrada no mês) de comissionar, ou null se
 * ela vale. `ocorrenciaStatus` = status da ocorrência ligada (undefined se não
 * há ocorrência ligada).
 */
export function pendenciaValidacao(
  competencia: string,
  os: { finalizadoPor: string | null; checkin: string | null },
  ocorrenciaStatus: string | null | undefined
): PendenciaValidacao | null {
  if (competencia.slice(0, 7) < INICIO_VALIDACAO_OCORRENCIA.slice(0, 7)) return null;
  if (os.checkin && Date.parse(os.checkin) < CORTE_CHECKIN) return null; // transição
  if (!encerradaPorTecnico(os.finalizadoPor)) return "nao_encerrada_pelo_tecnico";
  if (ocorrenciaStatus === undefined) return "sem_ocorrencia";
  if ((ocorrenciaStatus ?? "").trim().toLowerCase() !== "encerrada") return "ocorrencia_aberta";
  return null;
}
