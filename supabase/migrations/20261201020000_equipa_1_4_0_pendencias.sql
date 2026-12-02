-- Equipa 1.4.0 — pendências e "N/A" (não se aplica).
-- Só aditivo: uma coluna `na` (lista de campos marcados como "não se aplica") nas
-- tabelas de documentos. Campo vazio e fora dessa lista = pendência (aviso laranja
-- no site, sem impedir de salvar). Executar depois de 20261201010000_equipa_1_4_0_notas_fiscais.sql.
alter table public.equipa_equipment_docs add column if not exists na text[] not null default '{}';
alter table public.equipa_cart_docs add column if not exists na text[] not null default '{}';
alter table public.equipa_invoices add column if not exists na text[] not null default '{}';

-- Só nomes de campo conhecidos (evita lixo na lista).
alter table public.equipa_equipment_docs drop constraint if exists equipa_equipment_docs_na_check;
alter table public.equipa_equipment_docs add constraint equipa_equipment_docs_na_check
  check (na <@ array['operating_system', 'serial_number', 'asset_tag', 'invoice', 'warranty']::text[]);
alter table public.equipa_cart_docs drop constraint if exists equipa_cart_docs_na_check;
alter table public.equipa_cart_docs add constraint equipa_cart_docs_na_check
  check (na <@ array['capacity', 'serial_number', 'invoice', 'warranty']::text[]);
alter table public.equipa_invoices drop constraint if exists equipa_invoices_na_check;
alter table public.equipa_invoices add constraint equipa_invoices_na_check
  check (na <@ array['issuer_cnpj', 'total_value', 'warranty', 'access_key']::text[]);

notify pgrst, 'reload schema';
