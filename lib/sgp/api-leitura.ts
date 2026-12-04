import "server-only";
import { criarClienteAdmin } from "@/lib/supabase/admin";

/**
 * Leituras do SGP pela API com token (04/12/2026).
 *
 * Desde 04/12 15:15 o login do painel do SGP pede uma verificação anti-robô
 * (ALTCHA), e os leitores que entravam pelo painel pararam. A API URA, que usa
 * o token da integração, traz o mesmo conteúdo: ocorrências, OS, recolhimento,
 * cadastros novos e o vendedor do contrato.
 *
 * SÓ LEITURA: as rotas abaixo são todas de listagem. Nenhuma cria ou altera
 * nada no SGP (a lista fechada em ROTAS_LEITURA impede chamar outra).
 */

const ROTAS_LEITURA = new Set([
  "/api/ura/ocorrencia/list/",
  "/api/ura/ordemservico/list/",
  "/api/ura/listacontrato/",
  "/api/ura/clientes/",
  "/api/os/list/",
]);

export type ApiSgp = { chamar: <T>(rota: string, corpo?: Record<string, unknown>) => Promise<T> };

/**
 * `timeoutMs`/`tentativas`: a lista de contratos ativos (~9 mil, sem paginação
 * nem filtro de POP na API) leva ~90 s — só a base das unidades usa mais folga.
 */
export async function conectarApiSgp(opcoes: { timeoutMs?: number; tentativas?: number } = {}): Promise<ApiSgp> {
  const timeoutMs = opcoes.timeoutMs ?? 60_000;
  const tentativas = Math.max(1, opcoes.tentativas ?? 3);
  const admin = criarClienteAdmin();
  const { data } = await admin.from("integracoes_config").select("config").eq("sistema", "sgp").maybeSingle();
  const cfg = (data?.config ?? {}) as Record<string, string>;
  if (!cfg.base_url || !cfg.token || !cfg.app) throw new Error("token da API do SGP não configurado");
  const base = String(cfg.base_url).replace(/\/+$/, "").replace(/\/admin$/, "");
  return {
    async chamar<T>(rota: string, corpo: Record<string, unknown> = {}): Promise<T> {
      if (!ROTAS_LEITURA.has(rota)) throw new Error(`rota do SGP fora da lista de leitura: ${rota}`);
      for (let tentativa = 0; ; tentativa++) {
        try {
          const r = await fetch(`${base}${rota}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token: cfg.token, app: cfg.app, ...corpo }),
            signal: AbortSignal.timeout(timeoutMs),
            cache: "no-store",
          });
          if (!r.ok) throw new Error(`SGP ${rota} respondeu ${r.status}`);
          return (await r.json()) as T;
        } catch (e) {
          if (tentativa >= tentativas - 1) throw e;
          await new Promise((ok) => setTimeout(ok, 1500));
        }
      }
    },
  };
}

type Paginado = { paginacao?: { total?: number } };

/** lê todas as páginas (até 1000 por vez) de uma rota URA paginada */
async function todasAsPaginas<T>(api: ApiSgp, rota: string, chave: string, corpo: Record<string, unknown>): Promise<T[]> {
  const out: T[] = [];
  for (let offset = 0; ; offset += 1000) {
    const r = await api.chamar<Paginado & Record<string, unknown>>(rota, { ...corpo, limit: 1000, offset });
    const parte = (r[chave] as T[] | undefined) ?? [];
    out.push(...parte);
    if (parte.length < 1000 || out.length >= (r.paginacao?.total ?? 0)) return out;
  }
}

// ------------------------------------------------------------------ datas

/** "2026-12-02" + "22:32:45" → ISO no fuso do SGP (America/Santarem, UTC-3) */
export function dataHoraApi(data: string | null | undefined, hora?: string | null): string | null {
  const d = (data ?? "").match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2})?))?/);
  if (!d) return null;
  const h = (hora ?? "").match(/^\d{2}:\d{2}(?::\d{2})?/)?.[0] ?? d[2] ?? "00:00:00";
  return `${d[1]}T${h.length === 5 ? h + ":00" : h}-03:00`;
}

/**
 * A lista de ocorrências da API só traz a DATA. O número da ocorrência é
 * aammddhhmm + sequência ("261202223200" = 02/12/2026 22:32), então a hora de
 * criação sai dele, com precisão de minuto.
 */
export function criadaPeloNumero(numero: string | null | undefined, data: string | null | undefined): string | null {
  const m = (numero ?? "").match(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\d*$/);
  if (m) {
    const iso = `20${m[1]}-${m[2]}-${m[3]}`;
    // confere com a data que a API informa (evita número fora do padrão)
    if (!data || data.slice(0, 10) === iso) return `${iso}T${m[4]}:${m[5]}:00-03:00`;
  }
  return dataHoraApi(data);
}

// ------------------------------------------------------------ ocorrências

export type OcorrenciaApi = {
  id: number;
  contrato: number | null;
  numero: string | null;
  status: string | null;
  data_cadastro: string | null;
  data_finalizacao: string | null;
  tipo: string | null;
  metodo: string | null;
  pop: string | null;
  responsavel: string | null;
  usuario: string | null;
  usuario_finalizacao: string | null;
  ordens_servicos?: { id: number; data_finalizacao?: string | null; status?: string | null }[];
};

/** ocorrências cadastradas entre dois dias (aaaa-mm-dd, os dois inclusos) */
export function listarOcorrencias(api: ApiSgp, de: string, ate: string, filtros: Record<string, unknown> = {}): Promise<OcorrenciaApi[]> {
  return todasAsPaginas<OcorrenciaApi>(api, "/api/ura/ocorrencia/list/", "ocorrencias", {
    ...filtros,
    data_cadastro_inicio: de,
    data_cadastro_fim: ate,
  });
}

// -------------------------------------------------------------------- OS

export type OsApi = {
  id: number;
  cliente: string | null;
  contrato: number | null;
  ocorrencia: string | null;
  status: string | null;
  data_cadastro: string | null;
  hora_cadastro: string | null;
  data_agendamento: string | null;
  hora_agendamento: string | null;
  data_finalizacao: string | null;
  hora_finalizacao: string | null;
  tipo: string | null;
  motivo: string | null;
  pop: string | null;
  responsavel: string | null;
  tecnicos_auxiliares: unknown;
  usuario: string | null;
  usuario_finalizacao: string | null;
};

export function listarOs(api: ApiSgp, filtros: Record<string, unknown>): Promise<OsApi[]> {
  return todasAsPaginas<OsApi>(api, "/api/ura/ordemservico/list/", "ordens_servicos", filtros);
}

const texto = (v: unknown) => {
  const t = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return t || null;
};

/** logins dos técnicos auxiliares, como a API entrega (["tecnico.fulano"]) */
export function loginsAuxiliares(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((t) => (typeof t === "string" ? t : String((t as { username?: string; login?: string })?.username ?? (t as { login?: string })?.login ?? "")))
    .map((t) => t.trim())
    .filter(Boolean);
}

/**
 * Linha de os_tecnicas a partir da API. Sem check-in, bairro e serviço
 * prestado: a lista da API não traz esses campos, e as chaves ficam de fora
 * para o upsert não apagar o que já foi gravado (bairro e serviço prestado
 * vêm em completarOsEncerradas; o check-in só pelo painel). Auxiliares e
 * "finalizado por" são acertados em gravarOsApi (lib/sgp/os.ts).
 */
export function linhaOs(o: OsApi, agora: string) {
  return {
    sgp_os_id: String(o.id),
    sgp_contrato_id: o.contrato != null ? String(o.contrato) : null,
    cliente_nome: texto(o.cliente),
    pop: texto(o.pop),
    tipo: texto(o.tipo),
    motivo: texto(o.motivo),
    status: texto(o.status),
    criada_em: dataHoraApi(o.data_cadastro, o.hora_cadastro),
    agendamento: dataHoraApi(o.data_agendamento, o.hora_agendamento),
    encerrada_em: dataHoraApi(o.data_finalizacao, o.hora_finalizacao),
    responsavel: texto(o.responsavel),
    auxiliares: null as string | null,
    finalizado_por: texto(o.usuario_finalizacao),
    importado_em: agora,
  };
}

type OsDetalhe = { os_id: number; os_servicoprestado?: string | null; endereco_bairro?: string | null; os_setor?: string | null };

/** OS não encerradas, com o setor (rota /api/os/list/; ~4 mil OS, ~30 s) */
export async function listarOsAbertasComSetor(api: ApiSgp): Promise<OsDetalhe[]> {
  const r = await api.chamar<OsDetalhe[]>("/api/os/list/", { status_encerrada: 0 });
  return Array.isArray(r) ? r : [];
}

/**
 * Setor Infraestrutura das ocorrências pelo setor da OS ligada (04/12/2026).
 * Marca as ocorrências cuja OS é do setor Infraestrutura e tira a marca das
 * que estão marcadas mas cuja OS agora é de outro setor.
 */
export async function marcarSetorPelasOs(lista: OsDetalhe[]): Promise<number> {
  const admin = criarClienteAdmin();
  const infra = [...new Set(lista.filter((o) => /infraestrutura/i.test(o.os_setor ?? "")).map((o) => String(o.os_id)))];
  const outras = [...new Set(lista.filter((o) => o.os_setor != null && !/infraestrutura/i.test(o.os_setor)).map((o) => String(o.os_id)))];
  let marcadas = 0;
  for (let i = 0; i < infra.length; i += 300) {
    const { data, error } = await admin
      .from("ocorrencias_sgp")
      .update({ setor_sgp: "Infraestrutura" })
      .in("sgp_os_id", infra.slice(i, i + 300))
      .select("sgp_ocorrencia_id");
    if (error) throw new Error(error.message);
    marcadas += data?.length ?? 0;
  }
  for (let i = 0; i < outras.length; i += 300) {
    const { error } = await admin
      .from("ocorrencias_sgp")
      .update({ setor_sgp: null })
      .in("sgp_os_id", outras.slice(i, i + 300))
      .eq("setor_sgp", "Infraestrutura");
    if (error) throw new Error(error.message);
  }
  return marcadas;
}

const limparHtml = (s: string) =>
  s.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();

/**
 * Bairro e serviço prestado das OS encerradas em cada dia pedido (rota
 * /api/os/list/, uma chamada por dia). Só atualiza OS que já existem em
 * os_tecnicas e só estas duas colunas.
 */
export async function completarOsEncerradas(api: ApiSgp, dias: string[]): Promise<number> {
  const admin = criarClienteAdmin();
  const detalhes: OsDetalhe[] = [];
  for (const dia of dias) {
    const r = await api.chamar<OsDetalhe[]>("/api/os/list/", { status_encerrada: 1, data_finalizacao: dia });
    if (Array.isArray(r)) detalhes.push(...r);
  }
  if (detalhes.length === 0) return 0;
  const ids = [...new Set(detalhes.map((d) => String(d.os_id)))];
  const existem = new Set<string>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await admin.from("os_tecnicas").select("sgp_os_id").in("sgp_os_id", ids.slice(i, i + 300));
    for (const r of data ?? []) existem.add(String(r.sgp_os_id));
  }
  await marcarSetorPelasOs(detalhes);
  const alvo = detalhes.filter((d) => existem.has(String(d.os_id)));
  const bairros = alvo.map((d) => ({ sgp_os_id: String(d.os_id), bairro: texto(d.endereco_bairro) }));
  const servicos = alvo
    .map((d) => ({ sgp_os_id: String(d.os_id), servico_prestado: limparHtml(d.os_servicoprestado ?? "") }))
    .filter((d) => /[A-Za-z0-9]/.test(d.servico_prestado));
  const lotes: Record<string, string | null>[][] = [bairros, servicos];
  for (const lote of lotes) {
    for (let i = 0; i < lote.length; i += 300) {
      const { error } = await admin.from("os_tecnicas").upsert(lote.slice(i, i + 300), { onConflict: "sgp_os_id" });
      if (error) throw new Error(error.message);
    }
  }
  return alvo.length;
}

// -------------------------------------------------------------- contratos

export type ContratoApi = {
  id_cliente: number;
  id_contrato: number;
  pop_id?: number | null;
  nome?: string | null;
  status?: string | null;
  data_status?: string | null;
  motivo_status?: string | null;
  cpfcnpj: string | null;
  data_cadastro: string | null;
  vendedor: { id: number; nome: string } | null;
};

/** contratos cadastrados entre dois dias (aaaa-mm-dd), qualquer status, com o vendedor do SGP */
export async function listarContratos(api: ApiSgp, de: string, ate: string): Promise<ContratoApi[]> {
  const r = await api.chamar<ContratoApi[] | { contratos?: ContratoApi[] }>("/api/ura/listacontrato/", {
    data_cadastro_ini: de,
    data_cadastro_fim: ate,
  });
  return Array.isArray(r) ? r : r.contratos ?? [];
}

/** contratos alterados entre dois dias (até ~31 dias por chamada): status, data do status e motivo */
export async function listarContratosAlterados(api: ApiSgp, de: string, ate: string): Promise<ContratoApi[]> {
  const r = await api.chamar<ContratoApi[] | { contratos?: ContratoApi[] }>("/api/ura/listacontrato/", {
    data_alteracao_ini: de,
    data_alteracao_fim: ate,
  });
  return Array.isArray(r) ? r : r.contratos ?? [];
}

/** contratos num status do SGP (1 Ativo, 4 Suspenso): lista inteira, numa chamada só (~90 s para os ativos) */
export async function listarContratosPorStatus(api: ApiSgp, status: number): Promise<ContratoApi[]> {
  const r = await api.chamar<ContratoApi[] | { contratos?: ContratoApi[] }>("/api/ura/listacontrato/", { status });
  return Array.isArray(r) ? r : r.contratos ?? [];
}

/** um contrato pelo id (vendedor dos contratos antigos) */
export async function contratoPorId(api: ApiSgp, id: string): Promise<ContratoApi | null> {
  const r = await api.chamar<ContratoApi[] | { contratos?: ContratoApi[] }>("/api/ura/listacontrato/", { contrato: Number(id) });
  const lista = Array.isArray(r) ? r : r.contratos ?? [];
  return lista.find((c) => String(c.id_contrato) === String(id)) ?? null;
}

/** dia (aaaa-mm-dd) em Santarém, deslocado em `dias` */
export function diaSantarem(deslocamento = 0, base = Date.now()): string {
  return new Date(base - 3 * 3_600_000 + deslocamento * 86_400_000).toISOString().slice(0, 10);
}
