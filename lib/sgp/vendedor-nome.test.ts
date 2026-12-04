import { describe, expect, it } from "vitest";
import { casarVendedor } from "./vendedor-nome";

const v = [
  { id: "1", nome: "Karoline Xavier" },
  { id: "2", nome: "Aline Ruas" },
  { id: "3", nome: "Jéssica" },
  { id: "4", nome: "Talia Marques" },
];

describe("casarVendedor", () => {
  it("nome completo igual, sem acento nem caixa", () => expect(casarVendedor("KAROLINE XAVIER", v)?.id).toBe("1"));
  it("nome da plataforma contido no do SGP", () => expect(casarVendedor("Karoline Xavier da Silva", v)?.id).toBe("1"));
  it("não casa outra pessoa com o mesmo primeiro nome", () => expect(casarVendedor("Aline Moraes", v)).toBeNull());
  it("só o primeiro nome quando o cadastro tem uma palavra", () => expect(casarVendedor("Jessica Valentim Souza", v)?.id).toBe("3"));
  it("ambíguo não casa", () =>
    expect(casarVendedor("Talia Marques", [...v, { id: "5", nome: "Talia Marques" }])).toBeNull());
  it("vazio não casa", () => expect(casarVendedor("", v)).toBeNull());
});
