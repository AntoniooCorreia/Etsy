-- Gemini na Sala (nível grátis): contador persistente das chamadas à API do Gemini.
-- O teto vive aqui, na base de dados, para valer com vários servidores ao mesmo tempo:
--   * no máximo 4 chamadas por dia (data de Lisboa), contando as falhadas;
--   * no máximo 1 chamada por reunião, para sempre (uma falha não se repete);
--   * a reserva é gravada ANTES da chamada; sem reserva o servidor não chama a API.
-- Não guarda a chave, nem o que foi enviado, nem a resposta: só reunião, resultado e código de erro.
-- A service role não escreve na tabela: só através das duas funções abaixo.
--
-- Desfazer: drop function shop.gemini_reserve(text); drop function shop.gemini_finish(uuid, text);
--           drop table shop.gemini_calls;
-- (sem a tabela a reserva falha e o servidor deixa simplesmente de chamar o Gemini)

create table if not exists shop.gemini_calls (
  id uuid primary key default gen_random_uuid(),
  day date not null,                                   -- data em Europe/Lisbon
  meeting text not null unique check (meeting ~ '^\d{4}-\d{2}-\d{2} (06:30|20:30)$'),
  status text not null default 'reservada' check (status in ('reservada', 'publicada', 'erro')),
  error_code text check (error_code is null or error_code ~ '^[a-z0-9_]{1,40}$'),
  reserved_at timestamptz not null default now(),
  finished_at timestamptz,
  constraint gemini_error_has_code check ((status = 'erro') = (error_code is not null))
);
create index if not exists gemini_calls_day on shop.gemini_calls (day);

alter table shop.gemini_calls enable row level security;
revoke all on shop.gemini_calls from public, anon, authenticated, service_role;
grant select on shop.gemini_calls to service_role;

-- Reserva uma chamada. Devolve {"ok":true,"id":…} ou {"ok":false,"motivo":"teto"|"duplicada"|"outro_dia"}.
create or replace function shop.gemini_reserve(p_meeting text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_day date := (now() at time zone 'Europe/Lisbon')::date;
  v_id uuid;
begin
  -- um pedido de cada vez: contar e gravar é uma operação só
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('shop.gemini_calls'));
  if pg_catalog.left(p_meeting, 10) is distinct from v_day::text then
    return '{"ok":false,"motivo":"outro_dia"}'::jsonb;
  end if;
  if exists (select 1 from shop.gemini_calls where meeting = p_meeting) then
    return '{"ok":false,"motivo":"duplicada"}'::jsonb;
  end if;
  if (select count(*) from shop.gemini_calls where day = v_day) >= 4 then
    return '{"ok":false,"motivo":"teto"}'::jsonb;
  end if;
  insert into shop.gemini_calls (day, meeting) values (v_day, p_meeting) returning id into v_id;
  return pg_catalog.jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Fecha uma reserva: sem código = publicada; com código = erro. Uma reserva fechada não reabre.
create or replace function shop.gemini_finish(p_id uuid, p_error text default null) returns void
language sql security definer set search_path = '' as $$
  update shop.gemini_calls
  set status = case when p_error is null then 'publicada' else 'erro' end, error_code = p_error, finished_at = now()
  where id = p_id and status = 'reservada';
$$;

revoke all on function shop.gemini_reserve(text) from public, anon, authenticated;
revoke all on function shop.gemini_finish(uuid, text) from public, anon, authenticated;
grant execute on function shop.gemini_reserve(text) to service_role;
grant execute on function shop.gemini_finish(uuid, text) to service_role;
