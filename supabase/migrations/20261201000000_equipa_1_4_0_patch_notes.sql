-- Equipa 1.4.0 — "Patch Notes 1.4.0" (parte do banco).
--
-- Executar no Supabase → SQL Editor, como dono do banco, DEPOIS das migrations
-- anteriores (inclusive 20261116030000_equipa_1_4_purge_equipment.sql).
-- Tudo roda numa transação: se algo falhar, nada muda.
--
--  1. Sem e-mail de confirmação: confirma as contas que ficaram presas esperando
--     o link (a aprovação continua sendo da administração, pela tela Usuários).
--     A troca no próprio Supabase (desligar "Confirm email") está em supabase/README.md.
--  2. Excluir de verdade: equipa_purge_equipment passa a APAGAR o equipamento e
--     todo o histórico ligado a ele (retiradas, manutenções encerradas, uso,
--     reservas…). Emprestado ou em manutenção aberta continua bloqueado.
--  3. Armazenamento (igual ao Presença+): uso do banco, o que ocupa espaço,
--     prévia, limpeza automática/manual com regras e histórico.
--  4. Índices para as consultas mais usadas (criados só se ainda não existirem).
begin;
set local lock_timeout = '10s';
set local statement_timeout = '300s';

/* ===================== 1. Contas sem confirmação por e-mail ===================== */
-- Contas criadas antes da mudança e que nunca abriram o link: passam a poder entrar.
-- Continuam "aguardando aprovação" (profiles.is_active) até a administração aprovar.
update auth.users set email_confirmed_at = now()
 where email_confirmed_at is null;

/* ===================== 2. Excluir de verdade ===================== */
-- Apaga linhas de p_table cujo p_col está em p_values, apagando ANTES quem aponta
-- para elas (chaves estrangeiras sem cascata), em até 5 níveis. Cascata, SET NULL
-- e SET DEFAULT ficam por conta do próprio PostgreSQL.
create or replace function private.equipa_purge_rows(p_table regclass, p_col text, p_values text[], p_depth integer default 0)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  fk record; v_keys text[]; v_total integer := 0; v_n integer;
begin
  if p_values is null or cardinality(p_values) = 0 then return 0; end if;
  if p_depth > 5 then raise exception 'EQUIPA_PURGE_TOO_DEEP'; end if;
  for fk in
    select c.conrelid::regclass as child, ca.attname as child_col, pa.attname as parent_col
      from pg_catalog.pg_constraint c
      join pg_catalog.pg_attribute ca on ca.attrelid = c.conrelid and ca.attnum = c.conkey[1]
      join pg_catalog.pg_attribute pa on pa.attrelid = c.confrelid and pa.attnum = c.confkey[1]
     where c.contype = 'f' and c.confrelid = p_table and cardinality(c.conkey) = 1
       and c.confdeltype not in ('c', 'n', 'd') and c.conrelid <> p_table
  loop
    execute format('select array_agg(distinct %I::text) from %s where %I::text = any($1)', fk.parent_col, p_table, p_col)
      into v_keys using p_values;
    v_total := v_total + private.equipa_purge_rows(fk.child, fk.child_col, v_keys, p_depth + 1);
  end loop;
  execute format('delete from %s where %I::text = any($1)', p_table, p_col) using p_values;
  get diagnostics v_n = row_count;
  return v_total + v_n;
end;
$$;
revoke all on function private.equipa_purge_rows(regclass, text, text[], integer) from public, anon, authenticated;

create or replace function private.purge_equipment_internal(p_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_name text;
  v_id uuid;
  v_unit record;
  v_wids text[];
  v_rows integer;
  v_deleted jsonb := '[]'::jsonb;
  v_archived jsonb := '[]'::jsonb;
  v_blocked jsonb := '[]'::jsonb;
begin
  if v_actor is null or private.current_role() is distinct from 'admin'::public.app_role then
    raise exception 'EQUIPA_ADMIN_REQUIRED';
  end if;
  if p_ids is null or cardinality(p_ids) = 0 or cardinality(p_ids) > 500 then
    raise exception 'EQUIPA_PURGE_SIZE_INVALID';
  end if;
  select full_name into v_name from public.profiles where id = v_actor;

  foreach v_id in array (select array_agg(distinct x) from unnest(p_ids) x) loop
    select u.id, u.code, u.status, u.is_active into v_unit
      from public.equipment_units u where u.id = v_id for update;
    if not found then continue; end if;

    -- Emprestado ou em manutenção aberta: não mexe (a retirada em aberto perderia o item).
    if v_unit.status = 'in_use'::public.equipment_status
       or exists (select 1 from public.withdrawal_items wi where wi.equipment_id = v_id and wi.returned_at is null) then
      v_blocked := v_blocked || jsonb_build_object('code', v_unit.code, 'reason', 'emprestado');
      continue;
    end if;
    if exists (select 1 from public.maintenance_events m where m.equipment_id = v_id and m.status = 'open'::public.maintenance_event_status) then
      v_blocked := v_blocked || jsonb_build_object('code', v_unit.code, 'reason', 'manutenção aberta');
      continue;
    end if;

    -- Apaga tudo numa subtransação: se alguma trava do banco recusar, nada daquele
    -- equipamento é apagado e ele só sai do catálogo (o motivo volta para a tela).
    begin
      perform set_config('equipa.allow_purge', 'on', true);
      select coalesce(array_agg(distinct wi.withdrawal_id::text), '{}') into v_wids
        from public.withdrawal_items wi where wi.equipment_id = v_id;
      if to_regclass('public.equipment_history') is not null then
        delete from public.equipment_history h where h.equipment_id = v_id;
      end if;
      v_rows := private.equipa_purge_rows('public.equipment_units'::regclass, 'id', array[v_id::text]);
      -- Retiradas que ficaram sem nenhum equipamento também somem.
      v_rows := v_rows + private.equipa_purge_rows('public.withdrawals'::regclass, 'id',
        array(select w from unnest(v_wids) w
               where not exists (select 1 from public.withdrawal_items wi where wi.withdrawal_id::text = w)));
      perform set_config('equipa.allow_purge', 'off', true);
      v_deleted := v_deleted || jsonb_build_object('code', v_unit.code, 'rows', v_rows);
    exception when others then
      perform set_config('equipa.allow_purge', 'off', true);
      if v_unit.is_active then
        update public.equipment_units
           set is_active = false, status = 'unavailable'::public.equipment_status
         where id = v_id;
      end if;
      v_archived := v_archived || jsonb_build_object('code', v_unit.code, 'reason', left(sqlerrm, 160));
    end;
  end loop;

  if jsonb_array_length(v_deleted) + jsonb_array_length(v_archived) > 0 then
    insert into public.audit_events(actor_id, actor_name, action, entity_type, entity_id, summary, details)
    values (v_actor, v_name, 'delete', 'equipments', null,
      format('%s equipamento(s) apagado(s) com o histórico, %s só fora do catálogo', jsonb_array_length(v_deleted), jsonb_array_length(v_archived)),
      jsonb_build_object('deleted', v_deleted, 'archived', v_archived, 'blocked', v_blocked));
  end if;

  return jsonb_build_object(
    'deleted', jsonb_array_length(v_deleted), 'archived', jsonb_array_length(v_archived),
    'blocked', v_blocked, 'deleted_codes', v_deleted, 'archived_codes', v_archived);
end;
$$;
revoke all on function private.purge_equipment_internal(uuid[]) from public, anon;
grant execute on function private.purge_equipment_internal(uuid[]) to authenticated;

/* ===================== 3. Armazenamento ===================== */
create table if not exists public.equipa_storage_policy (
  id boolean primary key default true check (id),
  limit_mb integer not null default 500 check (limit_mb between 50 and 100000),
  trigger_percent integer not null default 80 check (trigger_percent between 50 and 95),
  audit_days integer not null default 180 check (audit_days between 30 and 3650),
  history_days integer not null default 0 check (history_days = 0 or history_days between 365 and 7300),
  auto_enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
insert into public.equipa_storage_policy(id) values (true) on conflict (id) do nothing;

create table if not exists public.equipa_storage_cleanups (
  id bigint generated always as identity primary key,
  ran_at timestamptz not null default now(),
  trigger text not null check (trigger in ('auto', 'manual')),
  actor_id uuid references public.profiles(id) on delete set null,
  size_before bigint not null,
  percent_before numeric(5,1) not null,
  audit_removed integer not null default 0,
  history_removed integer not null default 0,
  other_removed integer not null default 0
);
alter table public.equipa_storage_policy enable row level security;
alter table public.equipa_storage_cleanups enable row level security;
revoke all on public.equipa_storage_policy, public.equipa_storage_cleanups from public, anon, authenticated;

-- Tamanho do banco, de cada tabela e o ritmo dos últimos 30 dias (para a estimativa).
create or replace function private.equipa_storage_usage()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  p public.equipa_storage_policy; v_bytes bigint; v_tables jsonb; v_rate jsonb;
  v_w bigint; v_wi bigint; v_a bigint; v_w30 bigint; v_wi30 bigint; v_a30 bigint;
begin
  select * into p from public.equipa_storage_policy where id;
  v_bytes := pg_catalog.pg_database_size(pg_catalog.current_database());
  select coalesce(jsonb_agg(jsonb_build_object('name', t.relname, 'bytes', t.bytes, 'rows', t.rows) order by t.bytes desc), '[]'::jsonb)
    into v_tables
    from (select c.relname, pg_catalog.pg_total_relation_size(c.oid) bytes, greatest(c.reltuples, 0)::bigint rows
            from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r') t;
  select count(*), count(*) filter (where withdrawn_at > now() - interval '30 days') into v_w, v_w30 from public.withdrawals;
  select count(*), count(*) filter (where w.withdrawn_at > now() - interval '30 days') into v_wi, v_wi30
    from public.withdrawal_items wi join public.withdrawals w on w.id = wi.withdrawal_id;
  select count(*), count(*) filter (where occurred_at > now() - interval '30 days') into v_a, v_a30 from public.audit_events;
  v_rate := jsonb_build_object(
    'withdrawals_30d', v_w30, 'items_30d', v_wi30, 'audit_30d', v_a30,
    'withdrawals_total', v_w, 'items_total', v_wi, 'audit_total', v_a,
    -- Média observada por linha (tabela + índices); valores mínimos quando ainda não há dados.
    'withdrawal_bytes', greatest(1024, pg_catalog.pg_total_relation_size('public.withdrawals'::regclass) / greatest(v_w, 1)),
    'item_bytes', greatest(512, pg_catalog.pg_total_relation_size('public.withdrawal_items'::regclass) / greatest(v_wi, 1)),
    'audit_bytes', greatest(512, pg_catalog.pg_total_relation_size('public.audit_events'::regclass) / greatest(v_a, 1)),
    'equipments', (select count(*) from public.equipment_units),
    'users', (select count(*) from public.profiles));
  return jsonb_build_object(
    'bytes', v_bytes,
    'limit_bytes', p.limit_mb::bigint * 1024 * 1024,
    'percent', round(100.0 * v_bytes / (p.limit_mb::numeric * 1024 * 1024), 1),
    'tables', v_tables,
    'rate', v_rate);
end;
$$;

-- Limpeza. p_dry_run = só conta; p_force = ignora o gatilho (limpeza manual).
-- Remove: auditoria mais antiga que audit_days; retiradas DEVOLVIDAS mais antigas que
-- history_days (só se history_days > 0); limpezas registradas há mais de 2 anos.
-- Nunca remove: equipamentos, carrinhos, contas, retiradas em aberto, manutenção aberta.
create or replace function private.equipa_storage_cleanup(p_trigger text, p_actor uuid, p_dry_run boolean, p_force boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p public.equipa_storage_policy; v_use jsonb; v_pct numeric; v_hist text[];
  n_audit integer := 0; n_hist integer := 0; n_other integer := 0; v_name text;
begin
  if p_trigger not in ('auto', 'manual') then raise exception 'EQUIPA_STORAGE_TRIGGER_INVALID'; end if;
  select * into p from public.equipa_storage_policy where id;
  v_use := private.equipa_storage_usage(); v_pct := (v_use->>'percent')::numeric;
  select coalesce(array_agg(w.id::text), '{}') into v_hist
    from public.withdrawals w
   where p.history_days > 0 and w.status = 'returned'::public.withdrawal_status
     and coalesce(w.returned_at, w.withdrawn_at) < now() - make_interval(days => p.history_days);

  if p_dry_run then
    return jsonb_build_object('dry_run', true,
      'audit', (select count(*) from public.audit_events where occurred_at < now() - make_interval(days => p.audit_days)),
      'history', cardinality(v_hist),
      'other', (select count(*) from public.equipa_storage_cleanups where ran_at < now() - interval '2 years'));
  end if;
  if not p_force and (not p.auto_enabled or v_pct < p.trigger_percent) then
    return jsonb_build_object('skipped', true, 'percent', v_pct);
  end if;
  if not pg_catalog.pg_try_advisory_xact_lock(20261201, 14) then
    return jsonb_build_object('skipped', true, 'busy', true);
  end if;

  delete from public.audit_events where occurred_at < now() - make_interval(days => p.audit_days);
  get diagnostics n_audit = row_count;
  if cardinality(v_hist) > 0 then
    begin
      n_hist := private.equipa_purge_rows('public.withdrawals'::regclass, 'id', v_hist);
    exception when others then
      n_hist := 0; -- alguma trava protege o histórico: mantém tudo e segue com o resto
    end;
  end if;
  delete from public.equipa_storage_cleanups where ran_at < now() - interval '2 years';
  get diagnostics n_other = row_count;

  insert into public.equipa_storage_cleanups(trigger, actor_id, size_before, percent_before, audit_removed, history_removed, other_removed)
  values (p_trigger, p_actor, (v_use->>'bytes')::bigint, v_pct, n_audit, n_hist, n_other);
  select full_name into v_name from public.profiles where id = p_actor;
  insert into public.audit_events(actor_id, actor_name, action, entity_type, entity_id, summary, details)
  values (p_actor, v_name, 'delete', 'storage', null,
    format('Limpeza do banco (%s): %s auditorias, %s registros de retiradas antigas', p_trigger, n_audit, n_hist),
    jsonb_build_object('percent_before', v_pct, 'audit', n_audit, 'history', n_hist, 'other', n_other));
  return jsonb_build_object('dry_run', false, 'percent_before', v_pct, 'audit', n_audit, 'history', n_hist, 'other', n_other);
end;
$$;

create or replace function private.equipa_storage_guard()
returns jsonb language sql security definer set search_path = '' as $$
  select private.equipa_storage_cleanup('auto', null, false, false);
$$;

create or replace function private.equipa_storage_manage(p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb := coalesce(p_args, '{}'::jsonb); v_actor uuid := auth.uid(); v_name text;
begin
  if v_actor is null or private.current_role() is distinct from 'admin'::public.app_role then
    raise exception 'EQUIPA_ADMIN_REQUIRED';
  end if;
  if p_action = 'status' then
    return jsonb_build_object(
      'usage', private.equipa_storage_usage(),
      'policy', (select to_jsonb(p) - 'id' - 'updated_by' from public.equipa_storage_policy p where p.id),
      'preview', private.equipa_storage_cleanup('manual', v_actor, true, false),
      'cron', case when exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then true else false end,
      'history', (select coalesce(jsonb_agg(to_jsonb(c) - 'id' - 'actor_id' order by c.ran_at desc), '[]'::jsonb)
                    from (select * from public.equipa_storage_cleanups order by ran_at desc limit 10) c));
  elsif p_action = 'run' then
    if coalesce(v->>'confirm', '') <> 'LIBERAR' then raise exception 'EQUIPA_STORAGE_CONFIRM_REQUIRED'; end if;
    return private.equipa_storage_cleanup('manual', v_actor, false, true);
  elsif p_action = 'policy' then
    update public.equipa_storage_policy set
      limit_mb = coalesce(nullif(v->>'limit_mb', '')::integer, limit_mb),
      trigger_percent = coalesce(nullif(v->>'trigger_percent', '')::integer, trigger_percent),
      audit_days = coalesce(nullif(v->>'audit_days', '')::integer, audit_days),
      history_days = coalesce(nullif(v->>'history_days', '')::integer, history_days),
      auto_enabled = coalesce(nullif(v->>'auto_enabled', '')::boolean, auto_enabled),
      updated_at = now(), updated_by = v_actor
    where id;
    select full_name into v_name from public.profiles where id = v_actor;
    insert into public.audit_events(actor_id, actor_name, action, entity_type, entity_id, summary, details)
    values (v_actor, v_name, 'update', 'storage', null, 'Regras de armazenamento alteradas', v);
    return (select to_jsonb(p) - 'id' - 'updated_by' from public.equipa_storage_policy p where p.id);
  end if;
  raise exception 'EQUIPA_STORAGE_ACTION_INVALID';
end;
$$;

create or replace function public.equipa_storage_manage(p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.equipa_storage_manage(p_action, p_args);
$$;

revoke all on function private.equipa_storage_usage(), private.equipa_storage_cleanup(text, uuid, boolean, boolean),
  private.equipa_storage_guard(), private.equipa_storage_manage(text, jsonb), public.equipa_storage_manage(text, jsonb)
  from public, anon, authenticated;
grant execute on function private.equipa_storage_manage(text, jsonb), public.equipa_storage_manage(text, jsonb) to authenticated;

-- Agendamento (UTC): verificação diária às 06:20 (03:20 em Brasília) e VACUUM semanal.
-- Substitui o antigo "equipa-audit-pressure" (que só olhava a auditoria).
do $cron$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('equipa-audit-pressure', 'equipa-storage-guard', 'equipa-storage-vacuum');
    perform cron.schedule('equipa-storage-guard', '20 6 * * *', 'select private.equipa_storage_guard()');
    perform cron.schedule('equipa-storage-vacuum', '40 6 * * 0', 'vacuum (analyze) public.audit_events, public.withdrawals, public.withdrawal_items');
  else
    raise notice 'EQUIPA_CRON_NOT_ENABLED: ative Database → Extensions → pg_cron e rode esta migration de novo para agendar a limpeza.';
  end if;
end;
$cron$;

/* ===================== 4. Índices das consultas mais usadas ===================== */
-- Cria só quando a tabela ainda não tem um índice começando pela mesma coluna
-- (o banco real tem índices criados fora destes arquivos; evita duplicar espaço).
do $idx$
declare
  r record;
begin
  for r in select * from (values
    ('public.withdrawal_items', 'equipment_id', 'create index equipa_wi_equipment_open_idx on public.withdrawal_items(equipment_id) where returned_at is null'),
    ('public.withdrawal_items', 'withdrawal_id', 'create index equipa_wi_withdrawal_idx on public.withdrawal_items(withdrawal_id)'),
    ('public.withdrawals', 'status', 'create index equipa_withdrawals_open_idx on public.withdrawals(status, withdrawn_at desc)'),
    ('public.withdrawals', 'returned_at', 'create index equipa_withdrawals_returned_idx on public.withdrawals(returned_at desc) where returned_at is not null'),
    ('public.maintenance_events', 'equipment_id', 'create index equipa_maintenance_equipment_idx on public.maintenance_events(equipment_id, status)')
  ) v(tbl, col, ddl)
  loop
    if to_regclass(r.tbl) is null then continue; end if;
    if exists (
      select 1 from pg_catalog.pg_index i
        join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
       where i.indrelid = r.tbl::regclass and a.attname = r.col
    ) then continue; end if;
    execute r.ddl;
  end loop;
end;
$idx$;

analyze public.withdrawals;
analyze public.withdrawal_items;
analyze public.audit_events;

notify pgrst, 'reload schema';
commit;
