-- RAREMEDIA E-COMMERCE: admin report, visit counting and customer ratings.
--
--   * product_costs   what the store paid for each product (admins only). Used for profit.
--   * site_visits     one row per visitor per day. Written through record_visit().
--   * site_ratings    stars (1-5) and a comment from customers and visitors.
--   * admin_report()  sales, profit, customers, visits and ratings for a period (admins only).
--
-- Run AFTER 0011_receipt.sql. Safe to run more than once.

-- ---------------------------------------------------------------------------
-- Cost prices. Kept out of the products table because everyone can read products.
-- ---------------------------------------------------------------------------
create table if not exists public.product_costs (
  product_id uuid primary key references public.products(id) on delete cascade,
  cost_price numeric(14,2) not null check (cost_price >= 0),
  updated_at timestamptz not null default now()
);
alter table public.product_costs enable row level security;
revoke all on public.product_costs from anon, authenticated;
grant select, insert, update, delete on public.product_costs to authenticated;
drop policy if exists "Admins manage product costs" on public.product_costs;
create policy "Admins manage product costs" on public.product_costs
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- Visits. No personal data: a random id kept in the visitor's browser.
-- ---------------------------------------------------------------------------
create table if not exists public.site_visits (
  visitor_id uuid not null,
  visited_on date not null default (now() at time zone 'Africa/Kigali')::date,
  user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (visitor_id, visited_on)
);
create index if not exists site_visits_day_idx on public.site_visits (visited_on);
alter table public.site_visits enable row level security;
revoke all on public.site_visits from anon, authenticated;   -- read only through admin_report()

create or replace function public.record_visit(p_visitor uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_visitor is null then return; end if;
  insert into public.site_visits (visitor_id, user_id) values (p_visitor, auth.uid())
  on conflict (visitor_id, visited_on) do update
    set user_id = coalesce(public.site_visits.user_id, excluded.user_id);
end;
$$;
revoke all on function public.record_visit(uuid) from public;
grant execute on function public.record_visit(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Ratings.
-- ---------------------------------------------------------------------------
create table if not exists public.site_ratings (
  id uuid primary key default gen_random_uuid(),
  rating smallint not null check (rating between 1 and 5),
  comment text check (comment is null or char_length(comment) <= 1000),
  -- What the person had just done: order, payment, chat, tracking or visit.
  context text not null default 'visit' check (context in ('order', 'payment', 'chat', 'tracking', 'visit')),
  visitor_id uuid,
  user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists site_ratings_created_idx on public.site_ratings (created_at desc);
create index if not exists site_ratings_visitor_idx on public.site_ratings (visitor_id, created_at);
alter table public.site_ratings enable row level security;
revoke all on public.site_ratings from anon, authenticated;
grant select, delete on public.site_ratings to authenticated;
drop policy if exists "Admins read ratings" on public.site_ratings;
create policy "Admins read ratings" on public.site_ratings for select to authenticated using (public.is_admin());
drop policy if exists "Admins delete ratings" on public.site_ratings;
create policy "Admins delete ratings" on public.site_ratings for delete to authenticated using (public.is_admin());

create or replace function public.submit_rating(p_rating integer, p_comment text, p_context text, p_visitor uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_comment text := nullif(btrim(left(coalesce(p_comment, ''), 1000)), '');
  v_context text := case when p_context in ('order', 'payment', 'chat', 'tracking', 'visit') then p_context else 'visit' end;
begin
  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception using errcode = 'P0001', message = 'rating_invalid';
  end if;
  if p_visitor is null then
    raise exception using errcode = 'P0001', message = 'rating_invalid';
  end if;
  -- A browser can send a few ratings a day, not hundreds.
  if (select count(*) from public.site_ratings r
      where r.visitor_id = p_visitor and r.created_at > now() - interval '1 day') >= 5 then
    raise exception using errcode = 'P0001', message = 'rating_limit';
  end if;
  insert into public.site_ratings (rating, comment, context, visitor_id, user_id)
  values (p_rating, v_comment, v_context, p_visitor, auth.uid());
end;
$$;
revoke all on function public.submit_rating(integer, text, text, uuid) from public;
grant execute on function public.submit_rating(integer, text, text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- The report. Dates are days in Rwanda time, both included. Null = no limit.
-- Sales count every order that is not cancelled. Profit = product sales minus
-- the cost price of the products sold (using the cost saved now); products
-- without a cost price are left out of the profit and counted separately.
-- ---------------------------------------------------------------------------
create or replace function public.admin_report(p_from date default null, p_to date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_from timestamptz := case when p_from is null then '-infinity'::timestamptz else (p_from::timestamp at time zone 'Africa/Kigali') end;
  v_to timestamptz := case when p_to is null then 'infinity'::timestamptz else ((p_to + 1)::timestamp at time zone 'Africa/Kigali') end;
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception using errcode = '42501', message = 'not_authorized';
  end if;

  with sold_orders as (
    select o.* from public.orders o
    where o.status <> 'cancelled' and o.created_at >= v_from and o.created_at < v_to
  ),
  lines as (
    select i.product_id, i.product_name, i.quantity, i.line_total, c.cost_price
    from public.order_items i
    join sold_orders o on o.id = i.order_id
    left join public.product_costs c on c.product_id = i.product_id
  ),
  by_product as (
    select product_name,
           sum(quantity)::int as quantity,
           sum(line_total) as sales,
           case when bool_and(cost_price is not null) then sum(line_total) - sum(cost_price * quantity) end as profit
    from lines group by product_id, product_name
  )
  select jsonb_build_object(
    'orders', (select count(*) from sold_orders),
    'cancelled_orders', (select count(*) from public.orders o where o.status = 'cancelled' and o.created_at >= v_from and o.created_at < v_to),
    'items_sold', coalesce((select sum(quantity) from lines), 0),
    'product_sales', coalesce((select sum(subtotal) from sold_orders), 0),
    'delivery_fees', coalesce((select sum(delivery_fee) from sold_orders), 0),
    'total_amount', coalesce((select sum(total) from sold_orders), 0),
    'amount_paid', coalesce((select sum(p.amount) from public.payments p join sold_orders o on o.id = p.order_id where p.status = 'paid'), 0),
    'profit', coalesce((select sum(line_total - cost_price * quantity) from lines where cost_price is not null), 0),
    'sales_with_cost', coalesce((select sum(line_total) from lines where cost_price is not null), 0),
    'items_without_cost', coalesce((select sum(quantity) from lines where cost_price is null), 0),
    'customers_total', (select count(*) from public.profiles pr where pr.role = 'customer'),
    'customers_new', (select count(*) from public.profiles pr where pr.role = 'customer' and pr.created_at >= v_from and pr.created_at < v_to),
    'visits', (select count(*) from public.site_visits v
               where (p_from is null or v.visited_on >= p_from) and (p_to is null or v.visited_on <= p_to)),
    'visitors', (select count(distinct v.visitor_id) from public.site_visits v
                 where (p_from is null or v.visited_on >= p_from) and (p_to is null or v.visited_on <= p_to)),
    'ratings_count', (select count(*) from public.site_ratings r where r.created_at >= v_from and r.created_at < v_to),
    'ratings_average', (select round(avg(r.rating), 1) from public.site_ratings r where r.created_at >= v_from and r.created_at < v_to),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
        'name', b.product_name, 'quantity', b.quantity, 'sales', b.sales, 'profit', b.profit) order by b.quantity desc, b.sales desc, b.product_name)
      from by_product b), '[]'::jsonb),
    'ratings', coalesce((select jsonb_agg(x.item order by x.created_at desc) from (
        select jsonb_build_object('id', r.id, 'rating', r.rating, 'comment', r.comment, 'context', r.context,
                 'created_at', r.created_at, 'customer', pr.full_name) as item, r.created_at
        from public.site_ratings r left join public.profiles pr on pr.id = r.user_id
        where r.created_at >= v_from and r.created_at < v_to
        order by r.created_at desc limit 50) x), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;
revoke all on function public.admin_report(date, date) from public;
grant execute on function public.admin_report(date, date) to authenticated;
