import "server-only";
import { criarClienteAdmin } from "@/lib/supabase/admin";

/**
 * OS do SGP — base do módulo da Equipe Técnica, da Operação e do Recolhimento.
 * Desde 04/12/2026 lidas pela API com token (lib/sgp/api-leitura.ts): o login
 * do painel passou a exigir verificação anti-robô. O leitor do relatório do
 * painel (PainelOs, abaixo) fica guardado para quando o acesso voltar — é o
 * único que traz o check-in do técnico.
 *
 * Sincroniza TODAS as OS criadas ou encerradas na janela (qualquer status):
 * a régua só paga encerrada, mas a detecção de retorno <24h precisa enxergar
 * a OS nova mesmo ainda aberta.
 */

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";

type LinhaOs = {
  sgp_os_id: string;
  sgp_contrato_id: string | null;
  cliente_nome: string | null;
  pop: string | null;
  bairro: string | null;
  tipo: string | null;
  motivo: string | null;
  status: string | null;
  criada_em: string | null;
  agendamento: string | null;
  checkin: string | null;
  encerrada_em: string | null;
  responsavel: string | null;
  auxiliares: string | null;
  finalizado_por: string | null;
  servico_prestado: string | null;
};

/** "31/08/2026 15:34:33" → ISO (fuso local do SGP: America/Santarem, UTC-3) */
function dataBrIso(t: string | null): string | null {
  const m = (t ?? "").match(/(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}):(\d{2}))?/);
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}T${m[4] ?? "00"}:${m[5] ?? "00"}:${m[6] ?? "00"}-03:00`;
}

const limparHtml = (s: string) =>
  s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

class PainelOs {
  private cookies = new Map<string, string>();
  private logado = false;
  constructor(private base: string, private usuario: string, private senha: string) {}

  private guardar(res: Response) {
    for (const linha of res.headers.getSetCookie?.() ?? []) {
      const [par] = linha.split(";");
      const i = par.indexOf("=");
      if (i > 0) this.cookies.set(par.slice(0, i).trim(), par.slice(i + 1).trim());
    }
  }
  private get cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  private async pegar(caminho: string, extra: RequestInit = {}): Promise<Response> {
    const res = await fetch(`${this.base}${caminho}`, {
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(180_000),
      ...extra,
      headers: { "User-Agent": UA, Cookie: this.cookieHeader, ...(extra.headers ?? {}) },
    });
    this.guardar(res);
    return res;
  }

  async login(): Promise<void> {
    if (this.logado) return;
    const tela = await this.pegar("/accounts/login/");
    const html = await tela.text();
    const csrf =
      html.match(/name="csrfmiddlewaretoken"[^>]*value="([^"]+)"/)?.[1] ??
      this.cookies.get("csrftoken") ??
      "";
    if (!csrf) throw new Error("SGP OS: CSRF do login não encontrado");
    const res = await this.pegar("/accounts/login/", {
      method: "POST",
      body: new URLSearchParams({
        csrfmiddlewaretoken: csrf,
        username: this.usuario,
        password: this.senha,
        next: "/admin/",
      }).toString(),
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Referer: `${this.base}/accounts/login/`,
      },
    });
    if (![...this.cookies.keys()].some((k) => /session/i.test(k)) || res.status === 200) {
      // 302 é o esperado no sucesso
      if (res.status === 200) throw new Error("SGP OS: login recusado — confira a credencial do painel");
    }
    this.logado = true;
  }

  /** Uma página do relatório. Retorna linhas + se existe próxima página. */
  private async pagina(qs: URLSearchParams, pageNum: number): Promise<{ linhas: LinhaOs[]; temMais: boolean }> {
    const q = new URLSearchParams(qs);
    if (pageNum > 1) q.set("page", String(pageNum));
    const res = await this.pegar(`/admin/atendimento/relatorios/ocorrencia/os/?${q.toString()}`);
    if (res.status !== 200) throw new Error(`SGP OS: relatório retornou ${res.status}`);
    const html = await res.text();

    // mapa de colunas pelo cabeçalho (a ordem pode mudar entre versões do SGP)
    const ths = [...html.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => limparHtml(m[1]).toLowerCase());
    const idx = (rotulo: string) => ths.findIndex((t) => t.includes(rotulo));
    const col = {
      id: idx("id"),
      cliente: idx("cliente"),
      pop: idx("pop"),
      bairro: idx("bairro"),
      tipo: idx("tipo"),
      motivo: idx("motivo"),
      status: idx("status"),
      criada: idx("criada"),
      agendamento: idx("agendamento"),
      checkin: idx("check-in"),
      encerrada: idx("encerrada"),
      responsavel: idx("responsável"),
      auxiliares: idx("auxiliar"),
      finalizado: idx("finalizado por"),
      servico: idx("serviço prestado"),
    };
    if (col.id < 0 || col.motivo < 0) return { linhas: [], temMais: false };

    const linhas: LinhaOs[] = [];
    for (const tr of html.matchAll(/<tr[\s\S]*?<\/tr>/g)) {
      const tds = [...tr[0].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => limparHtml(m[1]));
      if (tds.length < ths.length - 1) continue;
      const v = (i: number) => (i >= 0 && tds[i] ? tds[i] : null);
      const osId = (v(col.id) ?? "").match(/\d+/)?.[0];
      if (!osId) continue;
      const clienteBruto = v(col.cliente) ?? "";
      const mCli = clienteBruto.match(/^(\d+)\s*-\s*(.+)$/);
      linhas.push({
        sgp_os_id: osId,
        sgp_contrato_id: mCli?.[1] ?? null,
        cliente_nome: mCli?.[2]?.trim() ?? (clienteBruto || null),
        pop: v(col.pop),
        bairro: v(col.bairro),
        tipo: v(col.tipo),
        motivo: v(col.motivo),
        status: v(col.status),
        criada_em: dataBrIso(v(col.criada)),
        agendamento: dataBrIso(v(col.agendamento)),
        checkin: dataBrIso(v(col.checkin)),
        encerrada_em: dataBrIso(v(col.encerrada)),
        responsavel: v(col.responsavel),
        auxiliares: v(col.auxiliares),
        finalizado_por: v(col.finalizado),
        servico_prestado: v(col.servico),
      });
    }
    const temMais = new RegExp(`[?&]page=${pageNum + 1}\\b`).test(html);
    return { linhas, temMais };
  }

  /** Todas as OS da janela (por data de cadastro), qualquer status.
   * O relatório não pagina por link: pede-se o teto de 5000 numa página só. */
  async listar(deBr: string, ateBr: string): Promise<LinhaOs[]> {
    await this.login();
    const qs = new URLSearchParams({
      paginate_by: "5000",
      data_cadastro_inicial: `${deBr} 00:00:00`,
      data_cadastro_final: `${ateBr} 23:59:59`,
    });
    const { linhas } = await this.pagina(qs, 1);
    return linhas;
  }

  /** consulta livre ao relatório (mesmos filtros da tela do SGP), uma página de até 5000 */
  async listarCom(filtros: Record<string, string>): Promise<LinhaOs[]> {
    await this.login();
    const { linhas } = await this.pagina(new URLSearchParams({ paginate_by: "5000", ...filtros }), 1);
    return linhas;
  }
}

/** motivo "Recolher equipamento do cliente" no SGP */
const MOTIVO_RECOLHIMENTO = "2";

/**
 * Recolhimento (01/12/2026): a fila tem OS abertas há meses, que a leitura
 * por data de cadastro (últimos 31 dias) não relê quando o agente encerra.
 * Aqui se lê, só do motivo de recolhimento, TODAS as não encerradas (aberta,
 * em execução, pendente) e as encerradas nos últimos 45 dias — e espelha em
 * os_tecnicas como as demais. Desde 04/12/2026 pela API com token.
 */
export async function sincronizarRecolhimento(): Promise<ResultadoSyncOs> {
  try {
    const { conectarApiSgp, listarOs, diaSantarem, completarOsEncerradas } = await import("@/lib/sgp/api-leitura");
    const api = await conectarApiSgp();
    const motivo = [Number(MOTIVO_RECOLHIMENTO)];
    const listas = [];
    // status da OS no SGP: 0 aberta, 2 em execução, 3 pendente
    for (const status of [0, 2, 3]) listas.push(await listarOs(api, { motivo, status }));
    listas.push(await listarOs(api, { motivo, data_finalizacao_inicio: diaSantarem(-45), data_finalizacao_fim: diaSantarem(0) }));
    const r = await gravarOsApi(listas.flat());
    if (r.ok) await completarOsEncerradas(api, [diaSantarem(-1), diaSantarem(0)]).catch((e) => console.error("recolhimento: bairro/serviço", e));
    return r;
  } catch (e) {
    return { ok: false, lidas: 0, gravadas: 0, erro: e instanceof Error ? e.message : "falha na leitura da API" };
  }
}

export type ResultadoSyncOs = { ok: boolean; lidas: number; gravadas: number; erro?: string };

/**
 * Grava em os_tecnicas (upsert por sgp_os_id) as OS lidas da API, com duas
 * proteções para a comissão técnica (04/12/2026):
 *
 * 1. "Finalizado por": quando a Qualidade mexe na OS depois da baixa, a API
 *    passa a mostrar a Qualidade como quem encerrou, enquanto o painel
 *    mostrava o técnico (6 de 33 OS em 03/12). Vale quem a API mostra na
 *    primeira leitura depois da baixa — o acompanhamento de 5 em 5 min
 *    (lib/sgp/acompanhamento.ts) lê as OS encerradas no dia — e não muda
 *    enquanto a data da baixa for a mesma.
 * 2. Auxiliares: a API traz o LOGIN (tecnico.fulano); o painel trazia o NOME,
 *    que é como a comissão reconhece o técnico (tecnicos.nome_sgp). O login é
 *    traduzido pelo nome que o painel gravou para ele em OS anteriores
 *    (aprendido aqui mesmo, guardado em integracoes_config.sgp →
 *    auxiliares_login_nome; out–dez/2026: 18 logins, 837 OS, todas iguais).
 *    Nome já gravado pelo painel não é trocado.
 */
export async function gravarOsApi(lidas: import("@/lib/sgp/api-leitura").OsApi[]): Promise<ResultadoSyncOs> {
  const { linhaOs, loginsAuxiliares } = await import("@/lib/sgp/api-leitura");
  const admin = criarClienteAdmin();
  const agora = new Date().toISOString();
  const porId = new Map(lidas.map((o) => [String(o.id), o]));
  const ids = [...porId.keys()];

  const antes = new Map<string, { finalizado_por: string | null; auxiliares: string | null; encerrada_em: string | null }>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await admin.from("os_tecnicas").select("sgp_os_id, finalizado_por, auxiliares, encerrada_em").in("sgp_os_id", ids.slice(i, i + 300));
    for (const r of data ?? []) antes.set(String(r.sgp_os_id), r as { finalizado_por: string | null; auxiliares: string | null; encerrada_em: string | null });
  }

  // tradução login → nome dos auxiliares (aprende com o que o painel gravou)
  const { data: cfgRow } = await admin.from("integracoes_config").select("config").eq("sistema", "sgp").maybeSingle();
  const salvo = ((cfgRow?.config ?? {}) as Record<string, unknown>).auxiliares_login_nome as Record<string, string> | undefined;
  const nomeDoLogin: Record<string, string> = { ...(salvo ?? {}) };
  let aprendeu = false;
  for (const [id, o] of porId) {
    const logins = loginsAuxiliares(o.tecnicos_auxiliares);
    const nomePainel = antes.get(id)?.auxiliares?.trim();
    if (logins.length === 1 && nomePainel && !nomePainel.includes(".")) {
      const k = logins[0].toLowerCase();
      if (nomeDoLogin[k] !== nomePainel) {
        nomeDoLogin[k] = nomePainel;
        aprendeu = true;
      }
    }
  }
  if (aprendeu) await admin.rpc("mesclar_config", { p_sistema: "sgp", p_patch: { auxiliares_login_nome: nomeDoLogin } });

  const linhas = [...porId.entries()].map(([id, o]) => {
    const l = linhaOs(o, agora);
    const ja = antes.get(id);
    // "finalizado por" é de quem deu a baixa: vale o que foi visto na hora do
    // encerramento. Enquanto a data da baixa for a mesma, não troca (a
    // Qualidade mexe depois e a API passa a mostrá-la); baixa nova, relê.
    const jaFinal = (ja?.finalizado_por ?? "").trim();
    if (jaFinal && jaFinal !== "-" && l.encerrada_em && ja?.encerrada_em && Date.parse(ja.encerrada_em) === Date.parse(l.encerrada_em)) {
      l.finalizado_por = jaFinal;
    }
    const logins = loginsAuxiliares(o.tecnicos_auxiliares);
    const nomes = logins.map((x) => nomeDoLogin[x.toLowerCase()]);
    if (ja?.auxiliares?.trim() && (logins.length === 0 || nomes.some((n) => !n))) l.auxiliares = ja.auxiliares;
    else l.auxiliares = logins.length ? logins.map((x, i) => nomes[i] ?? x).join(" ") : null;
    return l;
  });

  let gravadas = 0;
  for (let i = 0; i < linhas.length; i += 200) {
    const lote = linhas.slice(i, i + 200);
    const { error, count } = await admin.from("os_tecnicas").upsert(lote, { onConflict: "sgp_os_id", count: "exact" });
    if (error) return { ok: false, lidas: linhas.length, gravadas, erro: error.message };
    gravadas += count ?? lote.length;
  }
  return { ok: true, lidas: linhas.length, gravadas };
}

/** Busca as OS do mês e espelha em os_tecnicas (upsert por sgp_os_id). */
export async function sincronizarOs(mesIso: string): Promise<ResultadoSyncOs> {
  const [ano, mes] = mesIso.slice(0, 7).split("-");
  const ultimo = new Date(Date.UTC(Number(ano), Number(mes), 0)).getUTCDate();
  return sincronizarOsJanela(`${ano}-${mes}-01`, `${ano}-${mes}-${String(ultimo).padStart(2, "0")}`);
}

/**
 * OS cadastradas entre dois dias (aaaa-mm-dd, os dois inclusos), qualquer
 * status. A Operação Técnica (21/11/2026) relê assim os últimos 31 dias para o
 * quadro acompanhar agendamento, execução e encerramento.
 *
 * Desde 04/12/2026 pela API com token: o painel passou a exigir verificação
 * anti-robô no login. A API não traz o check-in do técnico; bairro e serviço
 * prestado vêm das OS encerradas ontem e hoje (completarOsEncerradas).
 */
export async function sincronizarOsJanela(deIso: string, ateIso: string): Promise<ResultadoSyncOs> {
  try {
    const { conectarApiSgp, listarOs, diaSantarem, completarOsEncerradas } = await import("@/lib/sgp/api-leitura");
    const api = await conectarApiSgp();
    const r = await gravarOsApi(await listarOs(api, { data_cadastro_inicio: deIso, data_cadastro_fim: ateIso }));
    if (r.ok) await completarOsEncerradas(api, [diaSantarem(-1), diaSantarem(0)]).catch((e) => console.error("OS: bairro/serviço", e));
    return r;
  } catch (e) {
    return { ok: false, lidas: 0, gravadas: 0, erro: e instanceof Error ? e.message : "falha na leitura da API" };
  }
}
