-- Equipa 1.4.0 — notas fiscais, garantia e travas de administração.
--
-- Executar no Supabase → SQL Editor, como dono do banco, DEPOIS de
-- 20261201000000_equipa_1_4_0_patch_notes.sql. Tudo numa transação.
--
--  1. Tabela de notas fiscais (aba "Notas fiscais"), com a chave de acesso de
--     44 dígitos lida pelo scanner.
--  2. Nota fiscal e vencimento da garantia de cada equipamento (o nº de série do
--     equipamento continua em equipments.serial_number) e de cada carrinho
--     (com nº de série do carrinho/plataforma).
--  3. Cadastrar, editar dados e apagar equipamentos e carrinhos: só administração,
--     conferido no próprio banco. Professores e alunos continuam retirando e
--     devolvendo normalmente (a mudança de situação não é bloqueada).
begin;
set local lock_timeout = '10s';

/* ===================== 1. Notas fiscais ===================== */
create table if not exists public.equipa_invoices (
  id bigint generated always as identity primary key,
  access_key text unique check (access_key is null or access_key ~ '^[0-9]{44}$'),
  number text not null check (length(btrim(number)) between 1 and 20),
  series text check (series is null or length(series) <= 5),
  issuer_name text check (issuer_name is null or length(issuer_name) <= 160),
  issuer_cnpj text check (issuer_cnpj is null or issuer_cnpj ~ '^[0-9]{14}$'),
  issue_date date,
  total_value numeric(14,2) check (total_value is null or total_value >= 0),
  warranty_until date,
  notes text check (notes is null or length(notes) <= 1200),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists equipa_invoices_number_idx on public.equipa_invoices (number);

/* ===================== 2. NF e garantia de equipamentos e carrinhos ===================== */
create table if not exists public.equipa_equipment_docs (
  equipment_id uuid primary key references public.equipment_units(id) on delete cascade,
  invoice_id bigint references public.equipa_invoices(id) on delete set null,
  invoice_number text check (invoice_number is null or length(invoice_number) <= 20),
  warranty_until date,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references public.profiles(id) on delete set null
);
create index if not exists equipa_equipment_docs_invoice_idx on public.equipa_equipment_docs (invoice_id);

create table if not exists public.equipa_cart_docs (
  cart_id bigint primary key references public.equipment_carts(id) on delete cascade,
  invoice_id bigint references public.equipa_invoices(id) on delete set null,
  invoice_number text check (invoice_number is null or length(invoice_number) <= 20),
  serial_number text check (serial_number is null or length(serial_number) <= 120),
  warranty_until date,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references public.profiles(id) on delete set null
);
create index if not exists equipa_cart_docs_invoice_idx on public.equipa_cart_docs (invoice_id);

-- Só a administração lê e escreve (documento fiscal não é dado de uso diário).
alter table public.equipa_invoices enable row level security;
alter table public.equipa_equipment_docs enable row level security;
alter table public.equipa_cart_docs enable row level security;
revoke all on public.equipa_invoices, public.equipa_equipment_docs, public.equipa_cart_docs from public, anon;
grant select, insert, update, delete on public.equipa_invoices, public.equipa_equipment_docs, public.equipa_cart_docs to authenticated;
drop policy if exists equipa_invoices_admin on public.equipa_invoices;
create policy equipa_invoices_admin on public.equipa_invoices for all to authenticated
  using (private.current_role() = 'admin'::public.app_role) with check (private.current_role() = 'admin'::public.app_role);
drop policy if exists equipa_equipment_docs_admin on public.equipa_equipment_docs;
create policy equipa_equipment_docs_admin on public.equipa_equipment_docs for all to authenticated
  using (private.current_role() = 'admin'::public.app_role) with check (private.current_role() = 'admin'::public.app_role);
drop policy if exists equipa_cart_docs_admin on public.equipa_cart_docs;
create policy equipa_cart_docs_admin on public.equipa_cart_docs for all to authenticated
  using (private.current_role() = 'admin'::public.app_role) with check (private.current_role() = 'admin'::public.app_role);

create or replace function private.equipa_touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end; $$;
drop trigger if exists equipa_invoices_touch on public.equipa_invoices;
create trigger equipa_invoices_touch before update on public.equipa_invoices for each row execute function private.equipa_touch_updated_at();
drop trigger if exists equipa_equipment_docs_touch on public.equipa_equipment_docs;
create trigger equipa_equipment_docs_touch before update on public.equipa_equipment_docs for each row execute function private.equipa_touch_updated_at();
drop trigger if exists equipa_cart_docs_touch on public.equipa_cart_docs;
create trigger equipa_cart_docs_touch before update on public.equipa_cart_docs for each row execute function private.equipa_touch_updated_at();

/* ===================== 3. Travas de administração ===================== */
-- Vale para qualquer caminho (tela, API, função): se quem está logado não é
-- administrador, não cadastra, não apaga e não muda os dados de cadastro.
-- Sem usuário logado (SQL Editor, agendador) a trava não se aplica.
create or replace function private.equipa_admin_only_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_old jsonb; v_new jsonb; k text;
begin
  if auth.uid() is null or private.current_role() = 'admin'::public.app_role then
    return coalesce(new, old);
  end if;
  if TG_OP in ('INSERT', 'DELETE') then
    raise exception 'EQUIPA_ADMIN_REQUIRED' using detail = format('%s em %s exige administrador', TG_OP, TG_TABLE_NAME);
  end if;
  -- UPDATE: retirada e devolução mudam só a situação; os dados de cadastro, não.
  v_old := to_jsonb(old); v_new := to_jsonb(new);
  foreach k in array TG_ARGV loop
    if (v_old -> k) is distinct from (v_new -> k) then
      raise exception 'EQUIPA_ADMIN_REQUIRED' using detail = format('alterar %s.%s exige administrador', TG_TABLE_NAME, k);
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function private.equipa_admin_only_guard() from public, anon;
grant execute on function private.equipa_admin_only_guard() to authenticated;

drop trigger if exists equipa_units_admin_guard on public.equipment_units;
create trigger equipa_units_admin_guard before insert or update or delete on public.equipment_units
  -- is_active fica de fora: retirada e devolução regravam is_active = true (sem mudar o valor);
  -- desativar já é só da administração dentro da própria função.
  for each row execute function private.equipa_admin_only_guard('code', 'variant_id', 'serial_number', 'asset_tag', 'label');

drop trigger if exists equipa_carts_admin_guard on public.equipment_carts;
create trigger equipa_carts_admin_guard before insert or update or delete on public.equipment_carts
  for each row execute function private.equipa_admin_only_guard('number', 'name', 'capacity', 'is_active', 'location_text');

drop trigger if exists equipa_cart_items_admin_guard on public.equipment_cart_items;
create trigger equipa_cart_items_admin_guard before insert or update or delete on public.equipment_cart_items
  for each row execute function private.equipa_admin_only_guard('cart_id', 'equipment_id', 'position');

notify pgrst, 'reload schema';
commit;
