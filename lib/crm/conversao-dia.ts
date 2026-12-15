import { motivoForaDaConversao } from "@/lib/indicadores/crm";

/**
 * Conversão real e ranking do dia no CRM (decisões do Paulo, 15/12/2026).
 *
 * Conversão REAL: só os leads que chegaram por conversa (origem sz_auto).
 * Vendas lançadas no SGP sem ticket (sgp_auto) e fichas manuais quase sempre
 * nascem já vendidas e inflavam a taxa; elas aparecem à parte, como "vendas
 * sem lead". Os motivos fora da conversão (já é cliente, transferido,
 * tráfego sem interação) continuam fora.
 *
 * - recebidos: leads criados no dia;
 * - atendidos: leads com o primeiro contato registrado no dia;
 * - convertidos / perdidos: desfechos registrados no dia;
 * - conversão do dia: convertidos ÷ (convertidos + perdidos) do dia.
 *
 * Funções puras, testadas em conversao-dia.test.ts.
 */

/** mínimo de desfechos no dia para entrar no ranking (mediana real: 3 a 6) */
export const RANKING_MINIMO_DESFECHOS = 3;

export type TicketDia = {
  vendedor_id: string | null;
  origem_criacao: string;
  criado_em: string;
  primeira_tratativa_em: string | null;
  fechado_em: string | null;
  desfecho: "convertido" | "nao_convertido" | null;
  motivo: string | null;
};

export type Contagem = {
  recebidos: number;
  atendidos: number;
  convertidos: number;
  perdidos: number;
  /** convertidos ÷ desfechos; null sem desfecho */
  taxa: number | null;
};

export type LinhaDia = {
  vendedorId: string;
  dia: Contagem;
  mes: Contagem;
  /** vendas do dia que não vieram de lead (SGP/manual) */
  vendasSemLead: number;
  /** posição no ranking do dia (1 = primeiro); null fora do ranking */
  posicao: number | null;
};

const FUSO_MS = 3 * 3_600_000;
/** dia civil de Santarém de um instante ISO */
export const diaSantarem = (iso: string) => new Date(Date.parse(iso) - FUSO_MS).toISOString().slice(0, 10);

const vazia = (): Contagem => ({ recebidos: 0, atendidos: 0, convertidos: 0, perdidos: 0, taxa: null });
const taxa = (c: Contagem) => {
  const n = c.convertidos + c.perdidos;
  c.taxa = n > 0 ? c.convertidos / n : null;
};

/**
 * Agrega por vendedora o dia `dia` e o mês até ele (de `inicioMes` a `dia`).
 * `tickets` deve trazer tudo o que foi criado, atendido ou fechado no período.
 */
export function conversaoPorVendedora(tickets: TicketDia[], dia: string, inicioMes: string): LinhaDia[] {
  const linhas = new Map<string, LinhaDia>();
  const linha = (id: string) => {
    let l = linhas.get(id);
    if (!l) {
      l = { vendedorId: id, dia: vazia(), mes: vazia(), vendasSemLead: 0, posicao: null };
      linhas.set(id, l);
    }
    return l;
  };
  const noMes = (d: string) => d >= inicioMes && d <= dia;

  for (const t of tickets) {
    if (!t.vendedor_id) continue;
    const diaFech = t.fechado_em ? diaSantarem(t.fechado_em) : null;
    if (t.origem_criacao !== "sz_auto") {
      if (t.desfecho === "convertido" && diaFech === dia) linha(t.vendedor_id).vendasSemLead++;
      continue;
    }
    const l = linha(t.vendedor_id);
    const diaCriado = diaSantarem(t.criado_em);
    if (diaCriado === dia) l.dia.recebidos++;
    if (noMes(diaCriado)) l.mes.recebidos++;
    if (t.primeira_tratativa_em) {
      const d = diaSantarem(t.primeira_tratativa_em);
      if (d === dia) l.dia.atendidos++;
      if (noMes(d)) l.mes.atendidos++;
    }
    if (diaFech && t.desfecho) {
      const chave = t.desfecho === "convertido" ? "convertidos" : "perdidos";
      if (t.desfecho === "nao_convertido" && motivoForaDaConversao(t.motivo)) continue;
      if (diaFech === dia) l.dia[chave]++;
      if (noMes(diaFech)) l.mes[chave]++;
    }
  }

  const todas = [...linhas.values()];
  for (const l of todas) {
    taxa(l.dia);
    taxa(l.mes);
  }
  const ranking = todas
    .filter((l) => l.dia.convertidos + l.dia.perdidos >= RANKING_MINIMO_DESFECHOS)
    .sort((a, b) => (b.dia.taxa ?? 0) - (a.dia.taxa ?? 0) || b.dia.convertidos - a.dia.convertidos);
  ranking.forEach((l, i) => {
    // empate total (mesma taxa e mesmas vendas) divide a posição
    const anterior = ranking[i - 1];
    l.posicao =
      anterior && anterior.dia.taxa === l.dia.taxa && anterior.dia.convertidos === l.dia.convertidos
        ? anterior.posicao
        : i + 1;
  });
  return todas.sort((a, b) => (a.posicao ?? 99) - (b.posicao ?? 99) || b.dia.recebidos - a.dia.recebidos);
}

/**
 * Quantas vendas a mais (sem novos perdidos) a vendedora precisa para passar
 * à frente de quem está na posição acima.
 */
export function vendasParaPassar(eu: Contagem, acima: Contagem): number | null {
  if (eu.taxa === null || acima.taxa === null) return null;
  const n = eu.convertidos + eu.perdidos;
  for (let k = 1; k <= 50; k++) {
    const t = (eu.convertidos + k) / (n + k);
    if (t > acima.taxa || (t === acima.taxa && eu.convertidos + k > acima.convertidos)) return k;
  }
  return null;
}

export type MensagemRanking = { titulo: string; detalhe: string | null };

/** frase do ranking para a agente (ela vê só a própria posição) */
export function mensagemRanking(linhas: LinhaDia[], vendedorId: string): MensagemRanking {
  const eu = linhas.find((l) => l.vendedorId === vendedorId);
  const participantes = linhas.filter((l) => l.posicao !== null).length;
  const desfechos = eu ? eu.dia.convertidos + eu.dia.perdidos : 0;
  if (!eu || eu.posicao === null) {
    const faltam = RANKING_MINIMO_DESFECHOS - desfechos;
    return {
      titulo: "Você ainda não entrou no ranking de hoje",
      detalhe: `Faltam ${faltam} ${faltam === 1 ? "desfecho" : "desfechos"} para entrar (mínimo de ${RANKING_MINIMO_DESFECHOS} no dia).`,
    };
  }
  const titulo = `Você está em ${eu.posicao}º lugar na conversão de hoje`;
  if (eu.posicao === 1) {
    return { titulo, detalhe: participantes > 1 ? `À frente de ${participantes - 1} ${participantes - 1 === 1 ? "colega" : "colegas"}. Continue assim!` : null };
  }
  // quem está logo acima (num empate, a posição de cima pode ter saltado)
  const acima = linhas.filter((l) => l.posicao !== null && l.posicao < (eu.posicao as number)).pop();
  const k = acima ? vendasParaPassar(eu.dia, acima.dia) : null;
  return {
    titulo,
    detalhe: k && acima ? `Falta${k === 1 ? "" : "m"} ${k} ${k === 1 ? "venda" : "vendas"} para passar o ${acima.posicao}º lugar.` : null,
  };
}
