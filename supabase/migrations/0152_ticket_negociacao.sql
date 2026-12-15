-- CRM: prazo de desfecho de 48 horas úteis (15/12/2026).
-- "Em negociação" é a única prorrogação: a agente marca a data do retorno e
-- uma observação; vencida a data, o aviso volta e só resta fechar.
alter table public.tickets
  add column if not exists negociacao_ate timestamptz,
  add column if not exists negociacao_obs text,
  add column if not exists negociacao_em timestamptz;

comment on column public.tickets.negociacao_ate is 'Prazo de desfecho prorrogado (Em negociação) até este instante; uma vez só.';

-- aviso de 48h: tickets abertos de cada vendedora
create index if not exists tickets_abertos_vendedor_idx
  on public.tickets (vendedor_id, criado_em) where fechado_em is null;
