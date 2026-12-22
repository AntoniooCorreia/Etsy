-- Repor a password do painel: pedidos de uso único, com prazo e limite de tentativas, e registo de auditoria.
-- Só acrescenta: duas tabelas e quatro funções novas. Não toca em auth.users nem em nada do que existe.
-- Aplica-se ANTES do deploy do código.
--
-- Sem um pedido aberto, o formulário do painel não faz nada, mesmo com o código certo. O site não consegue abrir
-- pedidos: só quem tem acesso à base de dados, com
--   select shop.password_reset_open('email@exemplo.com', interval '48 hours', 'quem pediu e quando');
--
-- Desfazer (depois de reverter o código):
--   drop function shop.password_reset_open(text, interval, text), shop.password_reset_attempt(text),
--     shop.password_reset_claim(uuid, text), shop.password_reset_finish(uuid, text, text);
--   drop table shop.password_reset_events, shop.password_resets;

create table if not exists shop.password_resets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  opened_at timestamptz not null default now(),
  expires_at timestamptz not null,
  attempts int not null default 0,
  used_at timestamptz,
  note text not null check (char_length(btrim(note)) between 3 and 300),
  constraint password_resets_window check (expires_at > opened_at and expires_at <= opened_at + interval '72 hours')
);

-- Nunca guarda emails, passwords, códigos nem IPs em claro (ip_hash é um HMAC cortado).
create table if not exists shop.password_reset_events (
  id bigint generated always as identity primary key,
  reset_id uuid references shop.password_resets (id),
  event text not null check (event in ('aberto', 'tentativa', 'bloqueado', 'sem_pedido', 'codigo_aceite', 'concluido', 'recusado', 'incerto')),
  ip_hash text check (ip_hash is null or ip_hash ~ '^[0-9a-f]{16}$'),
  created_at timestamptz not null default now()
);
create index if not exists password_reset_events_ip on shop.password_reset_events (ip_hash, created_at);

-- Abre um pedido e fecha os anteriores da mesma conta.
create or replace function shop.password_reset_open(p_email text, p_ttl interval, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_id uuid;
begin
  select id into strict v_user from auth.users where lower(email) = lower(btrim(p_email)) and deleted_at is null;
  update shop.password_resets set expires_at = greatest(now(), opened_at + interval '1 microsecond')
    where user_id = v_user and used_at is null and expires_at > now();
  insert into shop.password_resets (user_id, expires_at, note) values (v_user, now() + p_ttl, p_note) returning id into v_id;
  insert into shop.password_reset_events (reset_id, event) values (v_id, 'aberto');
  return v_id;
end $$;

-- Conta a tentativa ANTES de o servidor comparar o código. Devolve o pedido aberto, ou nada.
-- Limites: 5 tentativas por IP em 15 minutos e 20 no total de cada pedido.
create or replace function shop.password_reset_attempt(p_ip_hash text) returns table (reset_id uuid, user_id uuid)
language plpgsql security definer set search_path = '' as $$
declare r shop.password_resets;
begin
  select * into r from shop.password_resets p where p.used_at is null and p.expires_at > now()
    order by p.opened_at desc limit 1 for update;
  if not found then
    -- sem pedido aberto não há nada a proteger: no máximo um registo por IP e por minuto, para não encher a tabela
    if not exists (select 1 from shop.password_reset_events e where e.ip_hash = p_ip_hash and e.event = 'sem_pedido' and e.created_at > now() - interval '1 minute') then
      insert into shop.password_reset_events (event, ip_hash) values ('sem_pedido', p_ip_hash);
    end if;
    return;
  end if;
  if r.attempts >= 20 or (select count(*) from shop.password_reset_events e
      where e.ip_hash = p_ip_hash and e.event = 'tentativa' and e.reset_id = r.id and e.created_at > now() - interval '15 minutes') >= 5 then
    if not exists (select 1 from shop.password_reset_events e where e.ip_hash = p_ip_hash and e.event = 'bloqueado' and e.created_at > now() - interval '1 minute') then
      insert into shop.password_reset_events (reset_id, event, ip_hash) values (r.id, 'bloqueado', p_ip_hash);
    end if;
    return;
  end if;
  update shop.password_resets p set attempts = p.attempts + 1 where p.id = r.id;
  insert into shop.password_reset_events (reset_id, event, ip_hash) values (r.id, 'tentativa', p_ip_hash);
  return query select r.id, r.user_id;
end $$;

-- Gasta o pedido. Só um chamador recebe true, mesmo com dois envios ao mesmo tempo.
create or replace function shop.password_reset_claim(p_reset uuid, p_ip_hash text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update shop.password_resets set used_at = now() where id = p_reset and used_at is null and expires_at > now();
  if not found then return false; end if;
  insert into shop.password_reset_events (reset_id, event, ip_hash) values (p_reset, 'codigo_aceite', p_ip_hash);
  return true;
end $$;

-- Fecha o registo. 'recusado' = o Auth recusou a password nova e nada mudou: só nesse caso o pedido volta a ficar aberto.
create or replace function shop.password_reset_finish(p_reset uuid, p_event text, p_ip_hash text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_event not in ('concluido', 'recusado', 'incerto') then raise exception 'evento inválido'; end if;
  perform 1 from shop.password_resets where id = p_reset and used_at is not null for update;
  if not found or exists (select 1 from shop.password_reset_events where reset_id = p_reset and event in ('concluido', 'incerto')) then
    raise exception 'pedido já fechado';
  end if;
  if p_event = 'recusado' then update shop.password_resets set used_at = null where id = p_reset; end if;
  insert into shop.password_reset_events (reset_id, event, ip_hash) values (p_reset, p_event, p_ip_hash);
end $$;

alter table shop.password_resets enable row level security;
alter table shop.password_reset_events enable row level security;
revoke all on shop.password_resets, shop.password_reset_events from public, anon, authenticated, service_role;
revoke all on function shop.password_reset_open(text, interval, text), shop.password_reset_attempt(text),
  shop.password_reset_claim(uuid, text), shop.password_reset_finish(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function shop.password_reset_attempt(text), shop.password_reset_claim(uuid, text), shop.password_reset_finish(uuid, text, text) to service_role;
