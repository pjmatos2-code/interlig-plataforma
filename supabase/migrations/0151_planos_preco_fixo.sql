-- =====================================================================
-- 0151: plano com PREÇO FIXO — a venda vale sempre o preço da tabela.
-- A regra da 0043 preserva valor MAIOR que a tabela (condomínio,
-- multiponto). Em alguns planos a gestão quer que toda venda pontue
-- exatamente o preço da tabela, mesmo com boleto maior (ex.: FIBRA 600MB
-- | PÓS PAGO de Brasil Novo, decisão de 08/12/2026).
-- Precedência nova:
--   0) plano com preco_fixo e preço > 0 → valor = preço da tabela
--   1) Vl. Base do Detalhe Comissão do SGP
--   2) tabela sobe o valor pró-rata (menor) para o preço
alter table planos add column if not exists preco_fixo boolean not null default false;

create or replace function app.contrato_valor_oficial() returns trigger
language plpgsql as $$
declare
  oficial record;
  ref numeric;
  fixo boolean;
  tem_oficial boolean;
begin
  if new.plano_id is not null then
    select valor_referencia, preco_fixo into ref, fixo from planos where id = new.plano_id;
  end if;

  -- 1) valor oficial do Detalhe Comissao (Vl. Base), quando houver
  select vl_base, vendedor_id into oficial
  from comissao_sgp_itens
  where sgp_contrato_id = new.sgp_contrato_id and coalesce(vl_base, 0) > 0
  order by competencia desc
  limit 1;
  tem_oficial := found;
  if tem_oficial then
    new.valor_mensalidade := oficial.vl_base;
    if new.vendedor_id is null then
      new.vendedor_id := oficial.vendedor_id;
    end if;
  end if;

  -- 0) preço fixo do plano vence tudo
  if coalesce(fixo, false) and coalesce(ref, 0) > 0 then
    new.valor_mensalidade := ref;
    return new;
  end if;
  if tem_oficial then
    return new;
  end if;

  -- 2) tabela oficial: pro-rata (menor que o preco do plano) sobe para o preco
  if coalesce(ref, 0) > 0 and coalesce(new.valor_mensalidade, 0) < ref then
    new.valor_mensalidade := ref;
  end if;

  return new;
end $$;

-- FIBRA 600MB | PÓS PAGO (SGP 235): preço fixo
update planos set preco_fixo = true where sgp_plano_id = '235';
