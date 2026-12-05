-- Direcionamento visto pelo acompanhamento da API (04/12/2026, lib/operacao/direcionamento.ts):
-- o responsável virou gestor técnico entre duas leituras próximas. A regra da 0138
-- só aceitava 'registro' e 'abertura', e a gravação das ocorrências de instalação
-- falhava inteira no primeiro caso real (05/12 07:50).
alter table public.ocorrencias_sgp drop constraint if exists ocorrencias_sgp_direcionamento_origem_check;
alter table public.ocorrencias_sgp
  add constraint ocorrencias_sgp_direcionamento_origem_check
  check (direcionamento_origem in ('registro', 'abertura', 'acompanhamento'));

comment on column public.ocorrencias_sgp.direcionamento_origem is 'registro: hora tirada do registro de alterações; abertura: o responsável já veio na abertura (vale a hora de criação); acompanhamento: troca vista entre duas leituras da API (meio do intervalo).';
