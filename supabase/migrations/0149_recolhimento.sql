-- 0149: Recolhimento de equipamentos dentro da Retenção (01/12/2026).
--
-- A coordenadora de retenção direciona as OS de recolhimento ("Recolher
-- equipamento do cliente") ao agente de recolhimento (Rafael Oliveira
-- Fernandes). O quadro acompanha cada OS direcionada e a coordenadora
-- confirma o desfecho: equipamento recolhido, serviço reativado ou não
-- recolhido. A plataforma SUGERE a coluna pelo SGP (texto do encerramento,
-- contrato ativo com fatura paga), mas só o que ela confirma conta na comissão
-- do agente (modelo de 30/11/2026, opção B — vigência dezembro/2026).
--
-- Uma linha por OS. Os dados da OS continuam em os_tecnicas; aqui fica só o
-- que é da plataforma: quando a OS chegou ao agente (competência) e a decisão.
create table if not exists recolhimento_os (
  sgp_os_id      text primary key,
  -- quando a OS chegou ao agente: a criação, se já nasceu com ele; senão o dia
  -- em que a leitura do SGP o viu como responsável pela primeira vez
  direcionada_em timestamptz not null,
  competencia    date not null,                -- 1º dia do mês de direcionada_em (fuso local)
  coluna         text not null default 'direcionada'
                 check (coluna in ('direcionada', 'recolhido', 'reativado', 'nao_recolhido')),
  decidido_por   uuid references usuarios(id) on delete set null,
  decidido_em    timestamptz,
  observacao     text,
  criado_em      timestamptz not null default now()
);

create index if not exists idx_recolhimento_os_comp on recolhimento_os (competencia);

alter table recolhimento_os enable row level security;

-- só o gestor e a coordenadora de retenção (decisão do Paulo, 01/12/2026)
drop policy if exists recolhimento_os_rw on recolhimento_os;
create policy recolhimento_os_rw on recolhimento_os for all to authenticated
  using ((select app.eh_gestor()) or (select app.eh_agente_retencao()))
  with check ((select app.eh_gestor()) or (select app.eh_agente_retencao()));

comment on table recolhimento_os is
  'OS de recolhimento direcionadas ao agente de recolhimento (01/12/2026). Os dados da OS ficam em os_tecnicas; aqui a competência e a decisão confirmada pela retenção, que é o que conta na comissão.';
