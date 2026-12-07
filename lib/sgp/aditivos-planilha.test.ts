import { describe, expect, it } from "vitest";
import { assinado, dataHoraDe, lerAditivos, lerAssinaturas, tabelaDeCsv, tabelaDeHtml } from "./aditivos-planilha";

const CAB = ["Cliente", "Contrato", "Tipo", "Status", "Usuário", "Data de Cadastro", "Antigo", "Novo", "Aprovado por"];

describe("lerAditivos", () => {
  it("lê as colunas do Relatório de Aditivos sem ID", () => {
    const r = lerAditivos([
      ["Relatório de Aditivos"],
      CAB,
      ["FULANO", "12422", "Fidelidade", "Aprovado", "Myllena.Araujo", "07/12/2026 10:44:31", "", "400MB - RENOVAÇÃO FIDELIDADE - DESC. MENSALIDADE R$ 30,00", "myllena.araujo"],
      ["", "", "", "", "", "", "", "", ""],
    ]);
    expect(r.erro).toBeUndefined();
    expect(r.aditivos).toHaveLength(1);
    expect(r.aditivos[0]).toMatchObject({
      sgpAditivoId: "pl-12422-20261207104431",
      idReal: false,
      sgpContratoId: "12422",
      agenteLogin: "myllena.araujo",
      dataAditivo: "2026-12-07",
      planoRotulo: "400MB",
      desconto: 30,
    });
    expect(r.ignoradas).toBe(1);
  });

  it("usa o ID do aditivo quando a planilha traz", () => {
    const r = lerAditivos([["ID", ...CAB], ["9876", "X", "1", "Fidelidade", "Aprovado", "talia.marques", "05/12/2026", "", "1GB - RENOVAÇÃO", ""]]);
    expect(r.aditivos[0]).toMatchObject({ sgpAditivoId: "9876", idReal: true, planoRotulo: "1GB" });
  });

  it("avisa quando não é a planilha certa", () => {
    expect(lerAditivos([["a", "b"]]).erro).toMatch(/Contrato/);
  });
});

describe("formatos", () => {
  it("HTML com extensão .xls", () => {
    const t = tabelaDeHtml("<table><tr><th>Contrato</th><th>Usu&aacute;rio</th></tr><tr><td>12</td><td><a>ana</a></td></tr></table>");
    expect(t).toEqual([["Contrato", "Usuário"], ["12", "ana"]]);
  });
  it("CSV com ; e aspas", () => {
    expect(tabelaDeCsv('Contrato;Novo\n12;"400MB; X"\n')).toEqual([["Contrato", "Novo"], ["12", "400MB; X"]]);
  });
  it("datas", () => {
    expect(dataHoraDe("07/12/2026 10:44")).toEqual({ data: "2026-12-07", hora: "104400" });
    expect(dataHoraDe("2026-12-07 10:44:31")).toEqual({ data: "2026-12-07", hora: "104431" });
  });
});

describe("assinaturas", () => {
  const ad = lerAditivos([CAB, ["F", "12422", "Fidelidade", "Aprovado", "a", "07/12/2026 10:44:31", "", "400MB", ""]]).aditivos[0];
  it("planilha filtrada (sem colunas de assinatura) vale pelo contrato", () => {
    const s = lerAssinaturas([["Cliente", "Contrato", "Documento"], ["F", "12422", "Aditivo de Fidelidade ID: 55"]]);
    expect(assinado(ad, s)).toBe(true);
  });
  it("com colunas de assinatura, exige as duas", () => {
    const s = lerAssinaturas([
      ["Contrato", "Assinatura Cliente", "Assinatura Provedor"],
      ["12422", "Sim", "Não"],
    ]);
    expect(assinado(ad, s)).toBe(false);
  });
  it("layout real do SGPsign (Cliente Contrato + Status Finalizado)", () => {
    const s = lerAssinaturas([
      ["Relatório de Contrato - Assinatura Eletrônica"],
      ["ID", "Cliente Contrato", "POP", "Gateway", "Tipo Documento", "Status Atual", "Status Atual", "Status Atual"],
      ["", "", "", "", "", "Status", "Data Alteração", "Usuário"],
      ["41446", "12422 - FULANO", "Altamira-PA", "SGPSign", "Aditivo", "Finalizado", "07/12/2026 11:23:01", "system"],
      ["41447", "999 - OUTRO", "Altamira-PA", "SGPSign", "Aditivo", "Pendente", "07/12/2026 11:23:01", "system"],
    ]);
    expect(s.linhas).toBe(1);
    expect(assinado(ad, s)).toBe(true);
    expect(s.contratos.has("999")).toBe(false);
  });
  it("assinatura antes do aditivo não vale", () => {
    const s = lerAssinaturas([["Contrato", "Data"], ["12422", "01/12/2026"]]);
    expect(assinado(ad, s)).toBe(false);
  });
});
