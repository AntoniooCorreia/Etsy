-- KPIs ao vivo: mais uma fonte em shop.kpi_cache, "ledger" (saldo do livro de movimentos do Etsy Payments).
-- Só acrescenta uma linha. Guarda saldo, moeda e hora do último movimento; nada de dados bancários nem de compradores.
-- O código funciona sem ela (mostra "à espera da primeira leitura"), por isso aplica-se logo DEPOIS do deploy.
--
-- Desfazer (depois de reverter o código):
--   delete from shop.kpi_cache where key = 'ledger';
--   alter table shop.kpi_cache drop constraint kpi_cache_key_check;
--   alter table shop.kpi_cache add constraint kpi_cache_key_check check (key in ('lock', 'orders', 'shop', 'tracked', 'listings'));

alter table shop.kpi_cache drop constraint if exists kpi_cache_key_check;
alter table shop.kpi_cache add constraint kpi_cache_key_check check (key in ('lock', 'orders', 'shop', 'tracked', 'ledger', 'listings'));
insert into shop.kpi_cache (key) values ('ledger') on conflict do nothing;
