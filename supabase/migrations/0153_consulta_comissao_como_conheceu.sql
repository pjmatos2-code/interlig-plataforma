-- 0153: ajustes que valem a partir de 01/01/2027 (pedido do Paulo, 29/12/2026).
--
-- 1. "Como conheceu a Interlig": texto livre na venda, preenchido pela agente
--    depois da assinatura. Campo próprio — origem_cadastro guarda o canal do
--    SGP e o sync sobrescreve; estes três o sync não lista, então não toca.
-- 2. Consulta de crédito obrigatória para comissão (data_venda >= 2027-01-01):
--    função só de leitura que diz, por contrato, se a consulta é exigida, se
--    existe (consultas_credito atual, ligada ao ticket do contrato) e, quando
--    não existe, se há dispensa automática e por quê.

alter table public.contratos
  add column if not exists como_conheceu text,
  add column if not exists como_conheceu_em timestamptz,
  add column if not exists como_conheceu_por uuid references public.usuarios(id) on delete set null;

alter table public.contratos
  drop constraint if exists contratos_como_conheceu_tamanho;
alter table public.contratos
  add constraint contratos_como_conheceu_tamanho check (como_conheceu is null or char_length(como_conheceu) between 2 and 300);

comment on column public.contratos.como_conheceu is
  'Como o cliente conheceu a Interlig (texto livre da agente, depois da assinatura). Não é origem_cadastro; o sync do SGP não grava aqui.';

-- CPF/CNPJ só com dígitos: a base guarda com máscara
create index if not exists clientes_doc_digitos_idx
  on public.clientes ((regexp_replace(coalesce(cpf, ''), '\D', '', 'g')));

create or replace function public.comissao_situacao_consulta(p_ids uuid[])
returns table (contrato_id uuid, exigida boolean, tem_consulta boolean, dispensa text)
language sql
stable
set search_path = public
as $$
  with alvo as (
    select c.id, c.data_venda,
           regexp_replace(coalesce(cl.cpf, ''), '\D', '', 'g') as doc,
           coalesce(p.setor_corporativo, false) as corp
    from contratos c
    join clientes cl on cl.id = c.cliente_id
    left join planos p on p.id = c.plano_id
    where c.id = any(p_ids)
  ),
  outros as (
    -- outros contratos da mesma pessoa (mesmo CPF, só dígitos)
    select a.id as alvo_id, o.id, o.status
    from alvo a
    join clientes oc on regexp_replace(coalesce(oc.cpf, ''), '\D', '', 'g') = a.doc
    join contratos o on o.cliente_id = oc.id and o.id <> a.id
    where length(a.doc) = 11
  )
  select
    a.id,
    a.data_venda >= date '2027-01-01',
    exists (
      select 1 from tickets t
      join consultas_credito k on k.ticket_id = t.id and k.atual
      where t.contrato_id = a.id
    ),
    case
      when a.data_venda < date '2027-01-01' then null
      when length(a.doc) = 14 then 'Cliente com CNPJ'
      when a.corp then 'Plano corporativo'
      when exists (select 1 from outros x where x.alvo_id = a.id and x.status = 'ativo')
       and not exists (
         select 1 from outros x
         join titulos ti on ti.contrato_id = x.id
         where x.alvo_id = a.id and ti.status = 'aberto' and ti.vencimento < current_date
       )
        then 'Já é cliente ativo, sem título vencido'
    end
  from alvo a;
$$;

comment on function public.comissao_situacao_consulta(uuid[]) is
  'Consulta de crédito para comissão (vendas a partir de 01/01/2027): exigida, tem consulta e motivo da dispensa automática (CNPJ, plano corporativo ou já cliente ativo sem título vencido).';
