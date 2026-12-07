import "server-only";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { conectarApiSgp, type ApiSgp } from "@/lib/sgp/api-leitura";
import { hojeIso } from "@/lib/datas";
import {
  FAIXAS_FIDELIDADE,
  UNIDADES_FIDELIDADE,
  familiaPlano,
  motivoExclusao,
  type FaixaFidelidade,
} from "@/lib/sgp/fidelidade";
import { faixaPorFim, planoInternet, type ContratoClienteApi } from "@/lib/sgp/fidelidade-api-conta";

/**
 * Fidelidade da base pela API do SGP (07/12/2026).
 *
 * Desde 04/12 o login do painel pede verificação anti-robô e o relatório
 * Financeiro → Fidelidades parou. A rota /api/ura/clientes/ traz, em cada
 * contrato, o status, a unidade (pop_id) e a fidelidade com data de fim —
 * conferido em 07/12 contra a última leitura do painel (04/12): 83% a 100%
 * por faixa caem na mesma faixa, e as diferenças são mudanças desses 3 dias
 * (refidelizados, suspensos, fidelidades vencidas em 05/12).
 *
 * A rota não filtra por status nem por unidade e só devolve 100 clientes por
 * página (~16 mil clientes, ~160 páginas, ~5 s cada mesmo em paralelo). Por
 * isso a leitura anda em etapas: cada chamada lê o que couber no orçamento e
 * guarda onde parou em integracoes_config.sgp.fidelidade_api. A lista
 * nominal é gravada a cada etapa; o resumo e a limpeza de quem saiu das
 * faixas só no fim da base. SÓ LEITURA no SGP.
 */

const POR_PAGINA = 100;
const EM_PARALELO = 4;
/** uma leitura que não termina em 20 h recomeça do zero */
const VALIDADE_LEITURA_MS = 20 * 3_600_000;
/** outra chamada mexeu na leitura há menos que isso: esta não entra junto */
const TRAVA_MS = 3 * 60_000;

type Contagem = { quantidade: number; excluidos: number; planos: Record<string, number> };

export type EstadoFidelidadeApi = {
  inicio: string;
  /** próximo offset a ler */
  offset: number;
  total: number;
  concluida: boolean;
  /** última vez que uma chamada mexeu na leitura (trava contra duas ao mesmo tempo) */
  mexidaEm: string;
  /** por `${pop}:${faixa}` */
  contagem: Record<string, Contagem>;
};

type ClienteApi = { id: number | string; nome?: string | null; contratos?: ContratoClienteApi[] };
type PaginaClientes = { clientes?: ClienteApi[]; paginacao?: { total?: number } };

export type PassoFidelidade = {
  ok: boolean;
  /** nada a fazer (sem leitura em andamento e ainda não é hora de começar) */
  parado?: boolean;
  concluida?: boolean;
  /** clientes lidos nesta chamada */
  lidas: number;
  /** quanto da base já foi lido (0–100) */
  progresso?: number;
  erro?: string;
};

async function lerEstado(admin: ReturnType<typeof criarClienteAdmin>): Promise<EstadoFidelidadeApi | null> {
  const { data } = await admin.from("integracoes_config").select("config").eq("sistema", "sgp").maybeSingle();
  const e = (data?.config as Record<string, unknown> | null)?.fidelidade_api as EstadoFidelidadeApi | undefined;
  return e && typeof e.offset === "number" ? e : null;
}

async function gravarEstado(admin: ReturnType<typeof criarClienteAdmin>, estado: EstadoFidelidadeApi) {
  const { error } = await admin.rpc("mesclar_config", { p_sistema: "sgp", p_patch: { fidelidade_api: estado } });
  if (error) throw new Error(`estado da leitura: ${error.message}`);
}

/**
 * Um passo da leitura. `podeComecar`: se não houver leitura em andamento,
 * começa uma nova (a rotina da madrugada passa true uma vez por dia; o botão
 * "Atualizar" sempre passa true).
 */
export async function passoFidelidadeApi(orcamentoMs: number, podeComecar: boolean): Promise<PassoFidelidade> {
  const t0 = Date.now();
  const admin = criarClienteAdmin();
  let estado = await lerEstado(admin);
  const agora = Date.now();
  const emAndamento =
    estado && !estado.concluida && agora - Date.parse(estado.inicio) < VALIDADE_LEITURA_MS;
  if (emAndamento && agora - Date.parse(estado!.mexidaEm) < TRAVA_MS) {
    return { ok: true, parado: true, lidas: 0, progresso: progresso(estado!) };
  }
  if (!emAndamento) {
    if (!podeComecar) return { ok: true, parado: true, lidas: 0 };
    estado = { inicio: new Date().toISOString(), offset: 0, total: 0, concluida: false, mexidaEm: new Date().toISOString(), contagem: {} };
  }
  const e = estado!;
  e.mexidaEm = new Date().toISOString();
  await gravarEstado(admin, e);

  let api: ApiSgp;
  try {
    api = await conectarApiSgp({ timeoutMs: 45_000, tentativas: 2 });
  } catch (err) {
    return { ok: false, lidas: 0, erro: err instanceof Error ? err.message : String(err) };
  }

  const hoje = hojeIso();
  const pops = new Set<number>(UNIDADES_FIDELIDADE.map((u) => u.pop));
  let lidas = 0;
  try {
    // cada rodada: 4 páginas em paralelo (~20 s); para com folga no orçamento
    while (Date.now() - t0 < orcamentoMs - 30_000) {
      const offsets = Array.from({ length: EM_PARALELO }, (_, i) => e.offset + i * POR_PAGINA);
      const paginas = await Promise.all(
        offsets.map((offset) => api.chamar<PaginaClientes>("/api/ura/clientes/", { offset, limit: POR_PAGINA }))
      );
      let fim = false;
      const linhas: {
        pop: number;
        faixa: FaixaFidelidade;
        contrato: string;
        clienteId: string;
        cliente: string | null;
        texto: string;
        plano: string | null;
        fim: string | null;
        dias: number | null;
      }[] = [];
      for (const p of paginas) {
        const clientes = p.clientes ?? [];
        if (p.paginacao?.total) e.total = p.paginacao.total;
        if (clientes.length < POR_PAGINA) fim = true;
        for (const c of clientes) {
          for (const k of c.contratos ?? []) {
            if (k.status !== "Ativo" || !pops.has(Number(k.pop_id))) continue;
            const f = faixaPorFim(k.fidelidade?.data_fim ?? null, hoje);
            if (!f) continue;
            const planos = (k.servicos ?? []).map((s) => s.plano?.descricao).filter(Boolean).join(", ");
            linhas.push({
              pop: Number(k.pop_id),
              faixa: f.faixa,
              contrato: String(k.id),
              clienteId: String(c.id),
              cliente: c.nome ?? null,
              texto: [c.nome ?? "", planos].filter(Boolean).join(", "),
              plano: planoInternet(k.servicos ?? []),
              fim: f.fim,
              dias: f.dias,
            });
          }
        }
      }
      lidas += paginas.reduce((t, p) => t + (p.clientes?.length ?? 0), 0);

      // cadastro da plataforma: mensalidade zero = isento; plano de reserva
      const zerados = new Set<string>();
      const planoDe = new Map<string, string>();
      const ids = [...new Set(linhas.map((l) => l.contrato))];
      for (let i = 0; i < ids.length; i += 300) {
        const { data: cts } = await admin
          .from("contratos")
          .select("sgp_contrato_id, valor_mensalidade, planos(nome)")
          .in("sgp_contrato_id", ids.slice(i, i + 300));
        for (const c of cts ?? []) {
          if (c.valor_mensalidade != null && Number(c.valor_mensalidade) === 0) zerados.add(c.sgp_contrato_id as string);
          const nome = (c.planos as unknown as { nome: string } | null)?.nome;
          if (nome) planoDe.set(c.sgp_contrato_id as string, nome);
        }
      }

      const vistos = new Set<string>();
      const lista = [];
      const contagem = structuredClone(e.contagem);
      for (const l of linhas) {
        const chave = `${l.pop}:${l.faixa}`;
        if (vistos.has(`${chave}:${l.contrato}`)) continue;
        vistos.add(`${chave}:${l.contrato}`);
        const ct = (contagem[chave] ??= { quantidade: 0, excluidos: 0, planos: {} });
        if (motivoExclusao(l.texto, zerados.has(l.contrato))) {
          ct.excluidos++;
          continue;
        }
        const plano = l.plano ?? planoDe.get(l.contrato) ?? null;
        const familia = familiaPlano(plano);
        ct.quantidade++;
        ct.planos[familia] = (ct.planos[familia] ?? 0) + 1;
        lista.push({
          pop_sgp_id: l.pop,
          faixa: l.faixa,
          sgp_contrato_id: l.contrato,
          sgp_cliente_id: l.clienteId,
          cliente: l.cliente,
          plano,
          familia,
          fim_fidelidade: l.fim,
          dias_restantes: l.dias,
          atualizado_em: e.inicio,
        });
      }
      for (let i = 0; i < lista.length; i += 500) {
        const { error } = await admin
          .from("fidelidade_contratos")
          .upsert(lista.slice(i, i + 500), { onConflict: "pop_sgp_id,faixa,sgp_contrato_id" });
        if (error) return { ok: false, lidas, progresso: progresso(e), erro: `lista: ${error.message}` };
      }
      // só avança depois de gravar: se algo falhar, a próxima chamada relê
      // as mesmas páginas sem contar duas vezes
      e.contagem = contagem;
      e.offset += EM_PARALELO * POR_PAGINA;
      e.mexidaEm = new Date().toISOString();
      if (fim || (e.total > 0 && e.offset >= e.total)) {
        await concluir(admin, e);
        return { ok: true, concluida: true, lidas, progresso: 100 };
      }
      await gravarEstado(admin, e);
    }
    return { ok: true, lidas, progresso: progresso(e) };
  } catch (err) {
    return { ok: false, lidas, progresso: progresso(e), erro: err instanceof Error ? err.message : String(err) };
  }
}

function progresso(e: EstadoFidelidadeApi): number {
  if (e.concluida) return 100;
  return e.total > 0 ? Math.min(99, Math.round((100 * e.offset) / e.total)) : 0;
}

/** fim da base: resumo das 12 faixas e saída de quem não apareceu nesta leitura */
async function concluir(admin: ReturnType<typeof criarClienteAdmin>, e: EstadoFidelidadeApi) {
  const agora = new Date().toISOString();
  const resumo = UNIDADES_FIDELIDADE.flatMap((u) =>
    FAIXAS_FIDELIDADE.map((f) => {
      const c = e.contagem[`${u.pop}:${f.chave}`] ?? { quantidade: 0, excluidos: 0, planos: {} };
      return {
        pop_sgp_id: u.pop,
        unidade: u.nome,
        faixa: f.chave,
        quantidade: c.quantidade,
        excluidos: c.excluidos,
        planos: c.planos,
        atualizado_em: agora,
      };
    })
  );
  const { error } = await admin.from("fidelidade_resumo").upsert(resumo, { onConflict: "pop_sgp_id,faixa" });
  if (error) throw new Error(`resumo: ${error.message}`);
  const { error: e2 } = await admin.from("fidelidade_contratos").delete().lt("atualizado_em", e.inicio);
  if (e2) throw new Error(`limpeza da lista: ${e2.message}`);
  e.concluida = true;
  e.mexidaEm = agora;
  await gravarEstado(admin, e);
}
