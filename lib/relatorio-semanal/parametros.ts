/**
 * Parâmetros do placar do relatório da diretoria (reunião de 22/12/2026:
 * "criar na plataforma um local para configurar os parâmetros do RES").
 *
 * Todos são frações de 0 a 1 e todos são "quanto maior, melhor": o
 * indicador fica ok a partir do valor de ok, em atenção a partir do valor de
 * atenção e crítico abaixo dele. Ficam em integracoes_config (sistema
 * 'relatorio_semanal', chave `parametros`) e são congelados em cada
 * relatório gerado, para o rodapé mostrar a régua usada naquela semana.
 *
 * Arquivo sem dependência de servidor: a tela de configuração usa os mesmos
 * rótulos e a mesma validação.
 */

export type Parametros = {
  /** vendas do mês e da semana: atenção a partir desta fração do ritmo necessário (ok com 100%) */
  ritmoAtencao: number;
  /** mês fechado: atenção a partir desta fração da meta (ok com 100%) */
  mesAtencao: number;
  /** % das vendas da semana com consulta de crédito */
  consultaOk: number;
  consultaAtencao: number;
  /** % das vendas da semana assinadas em até 48h */
  assinaturaOk: number;
  assinaturaAtencao: number;
  /** % das ativações da semana feitas em até 7 dias da venda */
  esteiraOk: number;
  esteiraAtencao: number;
  /** % das vendas assinadas da semana com "Como conheceu a Interlig" preenchido (desde 01/01/2027) */
  origemOk: number;
  origemAtencao: number;
};

/**
 * Valores iniciais. Assinatura: dezembro/2026 teve 89% das vendas assinadas
 * em até 48h (179 de 201) — ok a partir de 90%, atenção de 80%.
 */
export const PARAMETROS_PADRAO: Parametros = {
  ritmoAtencao: 0.85,
  mesAtencao: 0.9,
  consultaOk: 0.98,
  consultaAtencao: 0.9,
  assinaturaOk: 0.9,
  assinaturaAtencao: 0.8,
  esteiraOk: 0.9,
  esteiraAtencao: 0.8,
  origemOk: 0.9,
  origemAtencao: 0.7,
};

export type GrupoParametro = {
  titulo: string;
  ajuda: string;
  ok: keyof Parametros | null;
  atencao: keyof Parametros;
};

/** como a tela mostra os parâmetros (um bloco por indicador) */
export const GRUPOS_PARAMETROS: GrupoParametro[] = [
  {
    titulo: "Vendas do mês e da semana",
    ajuda: "Comparadas com o ritmo para fechar a meta do mês. Ok com 100% do ritmo; abaixo disso, atenção até o limite e crítico abaixo dele.",
    ok: null,
    atencao: "ritmoAtencao",
  },
  {
    titulo: "Mês fechado",
    ajuda: "Ok com a meta batida; atenção a partir deste percentual da meta.",
    ok: null,
    atencao: "mesAtencao",
  },
  { titulo: "Consulta de crédito", ajuda: "Percentual das vendas da semana com a consulta registrada no CRM.", ok: "consultaOk", atencao: "consultaAtencao" },
  { titulo: "Assinatura em até 48h", ajuda: "Percentual das vendas da semana assinadas em até 48h da venda.", ok: "assinaturaOk", atencao: "assinaturaAtencao" },
  { titulo: "Origem da venda", ajuda: "Percentual das vendas assinadas da semana com “Como conheceu a Interlig” preenchido pela agente.", ok: "origemOk", atencao: "origemAtencao" },
  { titulo: "Esteira de ativação", ajuda: "Percentual das ativações da semana feitas em até 7 dias da venda.", ok: "esteiraOk", atencao: "esteiraAtencao" },
];

/** lê o que veio do banco ou da tela; o que faltar ou vier errado fica no padrão */
export function normalizarParametros(entrada: unknown): Parametros {
  const e = (entrada && typeof entrada === "object" ? entrada : {}) as Record<string, unknown>;
  const p = { ...PARAMETROS_PADRAO };
  for (const k of Object.keys(PARAMETROS_PADRAO) as (keyof Parametros)[]) {
    const v = Number(e[k]);
    if (Number.isFinite(v) && v > 0 && v <= 1) p[k] = v;
  }
  // a faixa de atenção nunca fica acima da de ok
  for (const g of GRUPOS_PARAMETROS) if (g.ok && p[g.atencao] > p[g.ok]) p[g.atencao] = p[g.ok];
  return p;
}

/** erros de preenchimento (para a tela), em português */
export function conferirParametros(p: Parametros): string | null {
  for (const g of GRUPOS_PARAMETROS) {
    if (g.ok && p[g.atencao] > p[g.ok]) return `${g.titulo}: o limite de atenção não pode ser maior que o de ok.`;
  }
  return null;
}
