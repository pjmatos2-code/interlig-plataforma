import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ criarClienteAdmin: () => ({}) }));
import { avaliarLiberacao, PENDENCIA_CONSULTA, type ContratoLiberacao, type SituacaoConsulta } from "./liberacao";
import { normalizarComoConheceu, pedeComoConheceu, preenchimentoPor } from "@/lib/vendas/como-conheceu";

// venda assinada e ativa: só a consulta pode travar
const venda = (consulta?: SituacaoConsulta | null): ContratoLiberacao => ({
  id: "c1",
  status: "ativo",
  termo_adesao_assinado: true,
  fidelidade_assinada: true,
  consulta,
});

describe("consulta de crédito obrigatória (vendas a partir de 01/01/2027)", () => {
  it("1. pessoa física nova sem consulta: pendente com 'Consulta não lançada' e não comissiona", () => {
    const v = avaliarLiberacao(venda({ exigida: true, temConsulta: false, dispensa: null }), null);
    expect(v.liberada).toBe(false);
    expect(v.pendencias).toEqual([PENDENCIA_CONSULTA]);
    expect(v.bloqueioAbsoluto).toBe(false); // o gestor pode liberar com motivo
  });
  it("2. a mesma venda depois de lançar a consulta: sai da fila e comissiona", () => {
    const v = avaliarLiberacao(venda({ exigida: true, temConsulta: true, dispensa: null }), null);
    expect(v).toMatchObject({ liberada: true, pendencias: [], etiquetas: [] });
  });
  it("3. CNPJ ou plano corporativo: comissiona com a etiqueta 'Consulta dispensada'", () => {
    const v = avaliarLiberacao(venda({ exigida: true, temConsulta: false, dispensa: "Cliente com CNPJ" }), null);
    expect(v.liberada).toBe(true);
    expect(v.etiquetas).toEqual(["Consulta dispensada: Cliente com CNPJ"]);
  });
  it("4. já cliente com título vencido (sem dispensa do banco): cai como pendente", () => {
    expect(avaliarLiberacao(venda({ exigida: true, temConsulta: false, dispensa: null }), null).liberada).toBe(false);
  });
  it("5. venda até 31/12/2026: nada muda (sem situação ou não exigida)", () => {
    expect(avaliarLiberacao(venda(undefined), null).liberada).toBe(true);
    expect(avaliarLiberacao(venda({ exigida: false, temConsulta: false, dispensa: null }), null)).toMatchObject({ liberada: true, etiquetas: [] });
  });
  it("liberação manual do gestor dispensa a consulta; assinatura continua inegociável", () => {
    const aprov = { motivo: "consulta feita fora do sistema", aprovadoPor: "Gestor", criadoEm: "2027-01-03T10:00:00Z" };
    const pend = { exigida: true, temConsulta: false, dispensa: null };
    expect(avaliarLiberacao(venda(pend), aprov)).toMatchObject({ liberada: true, pendencias: [PENDENCIA_CONSULTA] });
    const semAssinar = { ...venda(pend), fidelidade_assinada: false };
    expect(avaliarLiberacao(semAssinar, aprov)).toMatchObject({ liberada: false, bloqueioAbsoluto: true });
  });
  it("consulta pendente junto com serviço não ativo: as duas aparecem", () => {
    const v = avaliarLiberacao({ ...venda({ exigida: true, temConsulta: false, dispensa: null }), status: "aguardando_ativacao" }, null);
    expect(v.pendencias).toEqual(["serviço aguardando ativacao", PENDENCIA_CONSULTA]);
  });
});

describe("Como conheceu a Interlig", () => {
  it("abre só depois da assinatura, em vendas de 2027", () => {
    expect(pedeComoConheceu({ data_venda: "2027-01-02", data_assinatura: "2027-01-02" })).toBe(true);
    expect(pedeComoConheceu({ data_venda: "2027-01-02", data_assinatura: null })).toBe(false);
    expect(pedeComoConheceu({ data_venda: "2026-12-30", data_assinatura: "2026-12-30" })).toBe(false);
  });
  it("texto livre de 2 a 300 caracteres, espaços arrumados", () => {
    expect(normalizarComoConheceu("  indicação   da vizinha ")).toBe("indicação da vizinha");
    expect(normalizarComoConheceu("a")).toBeNull();
    expect(normalizarComoConheceu("x".repeat(301))).toBeNull();
  });
  it("7. o sync do SGP não grava o campo (o upsert de contratos não lista as colunas)", () => {
    const worker = readFileSync("lib/sync/worker.ts", "utf8");
    expect(worker).not.toMatch(/como_conheceu/);
  });
  it("% de preenchimento por agente, pior primeiro", () => {
    const l = preenchimentoPor([
      { chave: "a", nome: "Ana", preenchido: true },
      { chave: "a", nome: "Ana", preenchido: true },
      { chave: "b", nome: "Bia", preenchido: false },
      { chave: "b", nome: "Bia", preenchido: true },
    ]);
    expect(l.map((x) => [x.nome, x.preenchidas, x.assinadas])).toEqual([["Bia", 1, 2], ["Ana", 2, 2]]);
  });
});
