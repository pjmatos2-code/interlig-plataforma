import type { DadosRelatorio, ItemPlacar, PrazoAssinatura, Status, StatusPlacar } from "./tipos";
import { PARAMETROS_PADRAO, type Parametros } from "./parametros";
import { dataBr, diaMes, diasEntre } from "./periodo";
import { dec1, lista, num, pct, plural, sinal, variacao } from "./formato";

/**
 * Placar da semana, com o status calculado pela plataforma (não pelo Claude).
 *
 * Revisão de 22/12/2026 (reunião Paulo e Estevam): sete indicadores.
 *  - Saíram "Receita nova e ticket médio" (não muda decisão), "Time: zerados
 *    e concentração" (contava coordenador como zerado) e "Fila de débito"
 *    (a cobrança é de Santarém, não da retenção local).
 *  - Cada status diz contra o quê foi medido: vendas contra o ritmo para
 *    fechar a meta do mês; assinatura e esteira em percentual; crescimento
 *    líquido = ativações menos cancelamentos da semana.
 *  - Origem da venda fica "Em implantação" até o campo do CRM existir.
 * Os limites vêm dos Parâmetros do relatório (tela /relatorios).
 */

export const DONOS = {
  comercial: "Paulo, diretor comercial",
  origem: "Paulo, diretor comercial, e Marketing",
  base: "CEO, Comercial e Financeiro",
  esteira: "Operações (instalação)",
};

/**
 * Limites que o GRR usa (lib/grr/regras.ts). O placar do relatório usa os
 * Parâmetros do relatório; mudar aqui não muda o relatório.
 */
export const LIMITES = {
  mesAtencao: PARAMETROS_PADRAO.mesAtencao,
  ritmoAtencao: PARAMETROS_PADRAO.ritmoAtencao,
  /** GRR: assinaturas da semana paradas há 48h ou mais — ok com 0, atenção até 3 */
  assinaturaAtencao: 3,
  /** GRR: instalações paradas há mais de 7 dias — atenção até 5 */
  esteiraCritico: 5,
};

type Dados = Omit<DadosRelatorio, "placar">;

const faixa = (v: number, ok: number, atencao: number): Status => (v >= ok ? "ok" : v >= atencao ? "atencao" : "critico");

/** dias de expediente na semana (os que entram na meta diária) */
const expedienteSemana = (d: Dados) => d.vendas.porDia.filter((x) => x.expediente).length;

const regua = (ok: number, atencao: number) => `Ok a partir de ${pct(ok)}; atenção de ${pct(atencao)} a ${pct(ok)}; crítico abaixo de ${pct(atencao)}.`;

function vendasDoMes(d: Dados, p: Parametros): ItemPlacar {
  const v = d.vendas;
  const m = d.leitura.mes;
  const fechado = m.fechado;
  const semVend =
    (v.semVendedorMes > 0 ? ` Os vendedores somam ${num(v.mes - v.semVendedorMes)}: ${plural(v.semVendedorMes, "venda está", "vendas estão")} sem vendedor.` : "") +
    (v.fora.mes > 0
      ? ` O Dashboard mostra ${num(v.mes + v.fora.mes)}, com ${lista(Object.entries(v.fora.mesPorTipo).map(([tipo, n]) => `${num(n)} ${tipo === "Prefeitura" ? "da Prefeitura" : "de rede neutra"}`))}, ${v.fora.mes === 1 ? "que fica fora" : "que ficam fora"} das vendas do comercial.`
      : "");
  let status: Status = "sem_meta";
  let meta = "Sem meta cadastrada";
  let metaDetalhe = `Cadastre a meta de ${m.nome} na plataforma para ter ritmo e cobrança.${semVend}`;
  if (v.metaMes) {
    if (fechado) {
      const at = v.mes / v.metaMes;
      status = at >= 1 ? "ok" : at >= p.mesAtencao ? "atencao" : "critico";
      meta = `${num(v.metaMes)} (${pct(at)} atingido)`;
      metaDetalhe =
        (v.mes >= v.metaMes ? `Meta batida com ${num(v.mes - v.metaMes)} acima.` : `Faltaram ${num(v.metaMes - v.mes)} vendas.`) +
        ` Ok com a meta batida; atenção a partir de ${pct(p.mesAtencao)}.${semVend}`;
    } else {
      // projeção: o ritmo do mês até agora levado ao mês inteiro (dias de expediente)
      const projecao = v.diasExpedienteDecorridos ? (v.mes / v.diasExpedienteDecorridos) * v.diasExpedienteMes : 0;
      const esperado = (v.metaMes * v.diasExpedienteDecorridos) / Math.max(1, v.diasExpedienteMes);
      const ritmo = projecao / v.metaMes;
      status = faixa(ritmo, 1, p.ritmoAtencao);
      meta = `${num(v.metaMes)} no mês`;
      metaDetalhe =
        `Projeção: no ritmo atual o mês fecha em ≈ ${num(Math.round(projecao))}, ${pct(ritmo)} da meta. ` +
        `Até ${diaMes(d.leitura.semana.fim)} o esperado era ${num(Math.round(esperado))} (${v.diasExpedienteDecorridos} de ${v.diasExpedienteMes} dias de expediente). ` +
        `Ok com a projeção na meta; atenção a partir de ${pct(p.ritmoAtencao)}; crítico abaixo.${semVend}`;
    }
  }
  const comparacao = fechado
    ? `${variacao(v.mes, v.mesAnterior)} de ${d.leitura.mesAnterior.nome} (${num(v.mesAnterior)})`
    : `${d.leitura.mesAnterior.nome} fechou com ${num(v.mesAnterior)}`;
  return {
    chave: "vendas_mes",
    grupo: "comercial",
    status,
    indicador: "Vendas do mês",
    subtitulo: fechado ? `${m.nome} fechado contra a meta` : `projeção de ${m.nome} contra a meta`,
    realizado: `${plural(v.mes, "venda", "vendas")}${fechado ? "" : ` até ${diaMes(d.leitura.semana.fim)}`}`,
    realizadoDetalhe: `${comparacao[0].toUpperCase()}${comparacao.slice(1)}.`,
    meta,
    metaDetalhe,
    dono: DONOS.comercial,
  };
}

function vendasDaSemana(d: Dados, p: Parametros): ItemPlacar {
  const v = d.vendas;
  const dias = expedienteSemana(d);
  const porDia = dias ? v.semana / dias : 0;
  const comExp = v.porDia.filter((x) => x.expediente);
  const melhor = [...comExp].sort((a, b) => b.vendas - a.vendas)[0];
  let status: Status = "sem_meta";
  let meta = "Sem meta cadastrada";
  let metaDetalhe = "Sem meta do mês não há ritmo da semana.";
  if (v.metaMes && v.mesAntesDaSemana != null && v.diasExpedienteDesdeASemana) {
    // o que a semana precisava fazer para o mês fechar na meta
    const faltavam = Math.max(0, v.metaMes - v.mesAntesDaSemana);
    const porDiaNecessario = faltavam / v.diasExpedienteDesdeASemana;
    const alvo = Math.max(1, Math.round(porDiaNecessario * Math.max(1, dias)));
    const feito = v.semana / alvo;
    status = faltavam === 0 ? "ok" : faixa(feito, 1, p.ritmoAtencao);
    meta = faltavam === 0 ? "Meta do mês já batida" : `${num(alvo)} na semana`;
    metaDetalhe =
      faltavam === 0
        ? `O mês já tinha batido a meta de ${num(v.metaMes)} antes desta semana.`
        : `Para fechar ${num(v.metaMes)} no mês, faltavam ${num(faltavam)} vendas em ${plural(v.diasExpedienteDesdeASemana, "dia", "dias")} de expediente (${dec1(porDiaNecessario)} por dia). A semana fez ${pct(feito)} disso. Atenção a partir de ${pct(p.ritmoAtencao)}.`;
  } else if (v.metaDiaria) {
    status = faixa(v.semana / (v.metaDiaria * Math.max(1, dias)), 1, p.ritmoAtencao);
    meta = `${dec1(v.metaDiaria)} por dia`;
    metaDetalhe = "Meta diária do mês.";
  }
  return {
    chave: "vendas_semana",
    grupo: "comercial",
    status,
    indicador: "Vendas da semana",
    subtitulo: "contra o ritmo para fechar o mês",
    realizado: `${plural(v.semana, "venda", "vendas")} (${variacao(v.semana, v.semanaAnterior)} da semana anterior, ${num(v.semanaAnterior)})`,
    realizadoDetalhe: `${dec1(porDia)} por dia em ${dias} dias de expediente.${melhor ? ` Melhor dia: ${melhor.rotulo}, com ${num(melhor.vendas)}.` : ""}`,
    meta,
    metaDetalhe,
    dono: DONOS.comercial,
  };
}

function consultaCredito(d: Dados, p: Parametros): ItemPlacar {
  const c = d.consulta;
  const com = c.vendasSemana ? 1 - c.semConsultaSemana / c.vendasSemana : 1;
  const porVend = d.vendas.porVendedor
    .filter((x) => x.semConsultaSemana > 0)
    .sort((a, b) => b.semConsultaSemana - a.semConsultaSemana)
    .map((x) => `${x.nome} ${num(x.semConsultaSemana)} (em ${num(x.vendasSemana)})`);
  return {
    chave: "consulta",
    grupo: "comercial",
    status: c.vendasSemana ? faixa(com, p.consultaOk, p.consultaAtencao) : "ok",
    indicador: "Consulta de crédito feita",
    subtitulo: "registrada no CRM antes do contrato",
    realizado: c.vendasSemana
      ? `${pct(com)} das vendas da semana com consulta (${num(c.semConsultaSemana)} de ${num(c.vendasSemana)} sem)`
      : "Sem vendas na semana",
    realizadoDetalhe: porVend.length ? `Sem consulta por vendedor: ${lista(porVend)}.` : "Nenhuma venda da semana sem consulta.",
    meta: `${pct(p.consultaOk)} das vendas`,
    metaDetalhe: `${regua(p.consultaOk, p.consultaAtencao)} No mês, ${plural(c.semConsultaMes, "venda sem consulta", "vendas sem consulta")}.`,
    dono: DONOS.comercial,
  };
}

/** assinadas em até 48h sobre as que já venceram o prazo (as ainda dentro dele ficam fora) */
export const fracaoNoPrazo = (x: PrazoAssinatura) => (x.noPrazo + x.foraDoPrazo ? x.noPrazo / (x.noPrazo + x.foraDoPrazo) : 1);

function assinatura(d: Dados, p: Parametros): ItemPlacar {
  const a = d.assinatura;
  const s = a.semana ?? { vendas: 0, noPrazo: 0, foraDoPrazo: 0, aguardando: 0 };
  const vencidas = s.noPrazo + s.foraDoPrazo;
  const fr = fracaoNoPrazo(s);
  const atrasadas = a.pendentesSemana.filter((x) => x.idadeDias > 2);
  const porVend = new Map<string, number>();
  for (const x of atrasadas) porVend.set(x.vendedor ?? "sem vendedor", (porVend.get(x.vendedor ?? "sem vendedor") ?? 0) + 1);
  return {
    chave: "assinatura",
    grupo: "comercial",
    status: vencidas ? faixa(fr, p.assinaturaOk, p.assinaturaAtencao) : "ok",
    indicador: "Assinatura em até 48h",
    subtitulo: "da venda à assinatura do contrato",
    realizado: vencidas
      ? `${pct(fr)} das vendas da semana assinadas em até 48h (${num(s.foraDoPrazo)} de ${num(vencidas)} passaram do prazo)`
      : "Nenhuma venda da semana com o prazo de 48h vencido",
    realizadoDetalhe:
      (atrasadas.length ? `Ainda sem assinar e fora do prazo: ${lista([...porVend].sort((x, y) => y[1] - x[1]).map(([n, q]) => `${n} ${num(q)}`))}. ` : "") +
      (a.mes && a.mes.noPrazo + a.mes.foraDoPrazo ? `No mês: ${pct(fracaoNoPrazo(a.mes))} (${num(a.mes.noPrazo)} de ${num(a.mes.noPrazo + a.mes.foraDoPrazo)}).` : ""),
    meta: `${pct(p.assinaturaOk)} em até 48h`,
    metaDetalhe: `${regua(p.assinaturaOk, p.assinaturaAtencao)}${s.aguardando ? ` ${plural(s.aguardando, "venda da semana ainda está", "vendas da semana ainda estão")} dentro das 48h.` : ""}`,
    dono: DONOS.comercial,
  };
}

function origem(d: Dados, p: Parametros): ItemPlacar {
  const k = d.comoConheceu;
  if (k && k.assinadas > 0) {
    const fr = k.preenchidas / k.assinadas;
    return {
      chave: "origem",
      grupo: "comercial",
      status: faixa(fr, p.origemOk, p.origemAtencao),
      indicador: "Origem da venda",
      subtitulo: "“Como conheceu a Interlig”, preenchido pela agente",
      realizado: `${pct(fr)} das vendas assinadas da semana com a origem registrada (${num(k.preenchidas)} de ${num(k.assinadas)})`,
      realizadoDetalhe: k.semRespostaPorVendedor.length
        ? `Sem resposta por vendedor: ${lista(k.semRespostaPorVendedor.map((x) => `${x.vendedor} ${num(x.vendas)}`))}.`
        : "Todas as vendas assinadas da semana com a origem registrada.",
      meta: `${pct(p.origemOk)} das vendas assinadas`,
      metaDetalhe: `${regua(p.origemOk, p.origemAtencao)} Com a origem registrada, sai qual canal traz mais clientes.`,
      dono: DONOS.origem,
    };
  }
  return {
    chave: "origem",
    grupo: "comercial",
    status: "implantacao",
    indicador: "Origem da venda",
    subtitulo: "de onde veio o cliente",
    realizado: "Em implantação",
    realizadoDetalhe:
      "A pergunta sobre a origem entra no atendimento depois da assinatura do contrato, com opções numeradas, e a resposta fica registrada no CRM. A leitura começa quando o campo estiver no ar.",
    meta: "100% das vendas com origem registrada",
    metaDetalhe: "Com a origem registrada, sai qual canal traz mais clientes e o custo por venda de cada um.",
    dono: DONOS.origem,
  };
}

function base(d: Dados): ItemPlacar {
  const b = d.base;
  const e = d.esteira;
  const liquido = e.ativacoesSemana - e.cancelamentosSemana;
  const prazoVencido = b.diasRestantes <= 0;
  const semanas = Math.max(1, b.diasRestantes / 7);
  const porSemana = b.faltam > 0 ? Math.ceil(b.faltam / semanas) : 0;
  const status: Status = prazoVencido ? "sem_meta" : b.faltam <= 0 ? "ok" : liquido >= porSemana ? "ok" : liquido > 0 ? "atencao" : "critico";
  const varAtivos = b.ativosAnterior != null ? b.ativos - b.ativosAnterior : null;
  return {
    chave: "base",
    grupo: "outras",
    status,
    indicador: "Crescimento líquido da base",
    subtitulo: "ativações menos cancelamentos da semana",
    realizado: `${sinal(liquido)} ${Math.abs(liquido) === 1 ? "cliente" : "clientes"} na semana (${plural(e.ativacoesSemana, "ativação", "ativações")} − ${plural(e.cancelamentosSemana, "cancelamento", "cancelamentos")})`,
    realizadoDetalhe:
      `Base hoje: ${num(b.ativos)} ativos (${dec1((b.ativos / b.meta) * 100)}% de ${num(b.meta)}) e ${plural(b.suspensos, "suspenso", "suspensos")} por débito, que ${b.suspensos === 1 ? "volta" : "voltam"} ao pagar.` +
      (varAtivos != null ? ` Ativos desde o relatório anterior: ${sinal(varAtivos)} (inclui reativações e suspensões).` : ""),
    meta: prazoVencido ? "Meta de ativos do novo ano não cadastrada" : `${num(b.meta)} até ${dataBr(b.prazo)}`,
    metaDetalhe: prazoVencido
      ? `A meta de ${num(b.meta)} venceu em ${dataBr(b.prazo)}.`
      : b.faltam > 0
        ? `Faltam ${num(b.faltam)} em ${plural(b.diasRestantes, "dia", "dias")}: cerca de ${num(porSemana)} líquidos por semana. Atenção com saldo positivo abaixo disso; crítico com saldo zero ou negativo.`
        : "Meta do ano alcançada.",
    dono: DONOS.base,
  };
}

function esteira(d: Dados, p: Parametros): ItemPlacar {
  const e = d.esteira;
  const ate7 = e.ate7Dias ?? 0;
  const fr = e.ativacoesSemana ? ate7 / e.ativacoesSemana : 1;
  const longos = e.casosLongos ?? [];
  return {
    chave: "esteira",
    grupo: "outras",
    status: e.ativacoesSemana ? faixa(fr, p.esteiraOk, p.esteiraAtencao) : "sem_meta",
    indicador: "Esteira de ativação",
    subtitulo: "da venda à instalação",
    realizado: e.ativacoesSemana
      ? `${pct(fr)} das ativações da semana em até 7 dias da venda (${num(ate7)} de ${num(e.ativacoesSemana)})`
      : "Nenhuma ativação na semana",
    realizadoDetalhe:
      (e.medianaDias != null ? `Metade das ativações saiu em até ${plural(e.medianaDias, "dia", "dias")} da venda. ` : "") +
      (longos.length
        ? `${plural(longos.length, "caso passou", "casos passaram")} de 30 dias (${longos.slice(0, 4).map((x) => `#${x.contrato}, ${num(x.dias)} dias`).join("; ")}${longos.length > 4 ? "…" : ""}): cadastro antigo ou obra de empresa, fora do dia a dia.`
        : ""),
    meta: `${pct(p.esteiraOk)} em até 7 dias`,
    metaDetalhe: `${regua(p.esteiraOk, p.esteiraAtencao)} ${e.paradasMais7Dias ? `${plural(e.paradasMais7Dias, "venda dos últimos 60 dias aguarda", "vendas dos últimos 60 dias aguardam")} instalação há mais de 7 dias.` : "Nenhuma venda dos últimos 60 dias parada há mais de 7 dias."}`,
    dono: DONOS.esteira,
  };
}

export function montarPlacar(d: Dados, p: Parametros = PARAMETROS_PADRAO): ItemPlacar[] {
  return [vendasDoMes(d, p), vendasDaSemana(d, p), consultaCredito(d, p), assinatura(d, p), origem(d, p), base(d), esteira(d, p)];
}

export function contagemStatus(placar: ItemPlacar[]): Record<StatusPlacar, number> {
  const c: Record<StatusPlacar, number> = { ok: 0, atencao: 0, critico: 0, sem_meta: 0, implantacao: 0 };
  for (const p of placar) c[p.status] = (c[p.status] ?? 0) + 1;
  return c;
}

export const ROTULO_STATUS: Record<StatusPlacar, string> = { ok: "Ok", atencao: "Atenção", critico: "Crítico", sem_meta: "Sem meta", implantacao: "Em implantação" };

/** dias entre a venda e hoje (idade de um pendente) — reexportado para os testes */
export const idadeEmDias = (venda: string, hoje: string) => diasEntre(venda, hoje);
