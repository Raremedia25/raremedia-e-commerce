-- RAREMEDIA E-COMMERCE: storefront support for the redesigned home page.
-- Run AFTER 0003_admin.sql.

-- Best sellers, from real orders of the last 90 days (cancelled orders do not
-- count). Returns only the ranking: visitors never see order data or how many
-- units were sold.
create or replace function public.best_selling_products(p_limit integer default 8)
returns table (product_id uuid, sales_rank integer)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select ranked.product_id, (row_number() over (order by ranked.units desc, ranked.product_id))::integer
  from (
    select i.product_id, sum(i.quantity) as units
    from public.order_items i
    join public.orders o on o.id = i.order_id
    join public.products p on p.id = i.product_id
    where o.status <> 'cancelled' and p.is_active and o.created_at > now() - interval '90 days'
    group by i.product_id
  ) ranked
  order by ranked.units desc, ranked.product_id
  limit least(greatest(coalesce(p_limit, 8), 1), 24);
$$;

revoke all on function public.best_selling_products(integer) from public, anon, authenticated;
grant execute on function public.best_selling_products(integer) to anon, authenticated;

-- Product galleries are read in display order.
create index if not exists product_images_product_sort_idx on public.product_images(product_id, sort_order);

-- 0001 gave admins a policy on product_images but 0002 reset the grants of that
-- table to what 0001 listed, which already includes insert/update/delete for
-- signed-in users (restricted to admins by RLS). Nothing to change there.

-- The sample "Home & Living" category image in seed.sql pointed to a photo
-- that does not exist. Fix it where the sample data was installed.
update public.categories
set image_url = 'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?auto=format&fit=crop&w=700&q=80'
where image_url like '%photo-1600210-4d1b6b6f6f9b%';
