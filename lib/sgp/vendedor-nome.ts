/**
 * Casa o nome do vendedor do SGP com a vendedora da plataforma (04/12/2026).
 * A API traz só {id, nome} do vendedor; o leitor do painel tinha também o
 * login. Sem dependência de servidor, para o teste usar o mesmo código.
 *
 * Ordem, sempre exigindo um único candidato:
 *  1. nome completo igual (sem acento, sem caixa);
 *  2. todas as palavras do nome da plataforma aparecem no nome do SGP
 *     ("Karoline Xavier" ↔ "Karoline Xavier da Silva");
 *  3. só o primeiro nome — e apenas quando o cadastro da plataforma tem uma
 *     palavra só (não arrisca "Aline Ruas" ↔ "Aline Moraes").
 */
export type VendedorPlataforma = { id: string; nome: string; sgp_login?: string | null };

const palavras = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((p) => p.length > 1 && !["da", "de", "do", "das", "dos", "e"].includes(p));

export function casarVendedor<T extends VendedorPlataforma>(nomeSgp: string, vendedores: T[]): T | null {
  const sgp = palavras(nomeSgp);
  if (sgp.length === 0) return null;
  const unico = (lista: T[]) => (lista.length === 1 ? lista[0] : null);

  const igual = vendedores.filter((v) => palavras(v.nome).join(" ") === sgp.join(" "));
  if (igual.length) return unico(igual);

  const contido = vendedores.filter((v) => {
    const p = palavras(v.nome);
    return p.length > 0 && p[0] === sgp[0] && p.every((x) => sgp.includes(x));
  });
  if (contido.length) return unico(contido);

  return unico(vendedores.filter((v) => {
    const p = palavras(v.nome);
    return p.length === 1 && p[0] === sgp[0];
  }));
}
