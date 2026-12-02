-- RAREMEDIA E-COMMERCE: Phase 3 — customers, carts, addresses, checkout and orders.
-- Run AFTER 0001_initial_schema.sql (Supabase SQL Editor, or `supabase db push`).
--
-- Security model
--   * The browser never writes orders, order items, payments or stock directly.
--     Orders are created only by public.create_order(), which re-reads every
--     price, promotion, delivery fee and stock level from the database.
--   * Row Level Security is enabled on every new table. Customers can read only
--     their own addresses, carts, orders, order items and payments.
--   * Guests track an order with the order number plus the phone number or
--     email used at checkout (public.get_order_for_guest()), which returns a
--     reduced view without contact details or the street-level address.

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.order_status as enum ('pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled');
create type public.payment_method as enum ('cash_on_delivery', 'mtn_momo', 'online_gateway');
create type public.payment_status as enum ('pending', 'processing', 'paid', 'failed', 'cancelled', 'refunded');
create type public.delivery_zone as enum ('rwanda', 'international');

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  phone text not null check (phone ~ '^\+?[0-9][0-9 ()-]{6,19}$'),
  country text not null default 'RW' check (country ~ '^[A-Z]{2}$'),
  province text check (char_length(province) <= 120),
  district text check (char_length(district) <= 120),
  sector text check (char_length(sector) <= 120),
  cell text check (char_length(cell) <= 120),
  village text check (char_length(village) <= 120),
  address_line text check (char_length(address_line) <= 200),
  city text check (char_length(city) <= 120),
  postal_code text check (char_length(postal_code) <= 20),
  delivery_instructions text check (char_length(delivery_instructions) <= 500),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rwanda_address_complete check (
    country <> 'RW' or (
      province in ('Kigali City', 'Northern Province', 'Southern Province', 'Eastern Province', 'Western Province')
      and nullif(btrim(district), '') is not null
      and nullif(btrim(sector), '') is not null
    )
  ),
  constraint international_address_complete check (
    country = 'RW' or (nullif(btrim(address_line), '') is not null and nullif(btrim(city), '') is not null)
  )
);

create table public.carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.cart_items (
  cart_id uuid not null references public.carts(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  quantity integer not null check (quantity between 1 and 99),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (cart_id, product_id)
);

create table public.delivery_methods (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name_en text not null,
  name_rw text not null,
  description_en text,
  description_rw text,
  zone public.delivery_zone not null,
  -- Optional restriction for Rwanda: 'kigali' = Kigali City only,
  -- 'outside_kigali' = the four other provinces, null = anywhere in the zone.
  province_scope text check (province_scope in ('kigali', 'outside_kigali')),
  fee numeric(14,2) not null check (fee >= 0),          -- always in RWF
  allows_cash_on_delivery boolean not null default false,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  idempotency_key uuid not null unique,
  user_id uuid references auth.users(id) on delete set null,
  status public.order_status not null default 'pending',
  locale text not null default 'en' check (locale in ('en', 'rw')),

  customer_full_name text not null,
  customer_phone text not null,
  customer_phone_digits text not null,
  customer_email text,

  ship_full_name text not null,
  ship_phone text not null,
  ship_country text not null check (ship_country ~ '^[A-Z]{2}$'),
  ship_province text,
  ship_district text,
  ship_sector text,
  ship_cell text,
  ship_village text,
  ship_address_line text,
  ship_city text,
  ship_postal_code text,
  delivery_instructions text,

  delivery_method_id uuid references public.delivery_methods(id) on delete set null,
  delivery_method_code text not null,
  delivery_method_name text not null,

  payment_method public.payment_method not null,

  -- Money. All amounts are stored in RWF (the store's base currency).
  -- `currency` is what the customer chose to see, `exchange_rate` is the
  -- RWF-per-USD rate in force when the order was placed and
  -- `total_in_currency` is the total converted with that rate.
  currency public.currency_code not null default 'RWF',
  exchange_rate numeric(14,4) not null check (exchange_rate > 0),
  subtotal_original numeric(14,2) not null check (subtotal_original >= 0),
  discount_total numeric(14,2) not null check (discount_total >= 0),
  subtotal numeric(14,2) not null check (subtotal >= 0),
  delivery_fee numeric(14,2) not null check (delivery_fee >= 0),
  total numeric(14,2) not null check (total >= 0),
  total_in_currency numeric(14,2) not null check (total_in_currency >= 0),

  admin_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_totals_consistent check (
    subtotal = subtotal_original - discount_total and total = subtotal + delivery_fee
  )
);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  -- Immutable snapshot of the product and its price when the order was placed.
  product_name text not null,
  product_slug text,
  product_sku text,
  product_image_url text,
  quantity integer not null check (quantity between 1 and 99),
  unit_original_price numeric(14,2) not null check (unit_original_price >= 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  unit_discount numeric(14,2) not null check (unit_discount >= 0),
  promotion_id uuid references public.promotions(id) on delete set null,
  promotion_name text,
  line_total numeric(14,2) not null check (line_total >= 0),
  created_at timestamptz not null default now(),
  constraint order_item_price_consistent check (
    unit_price = unit_original_price - unit_discount and line_total = unit_price * quantity
  )
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  method public.payment_method not null,
  status public.payment_status not null default 'pending',
  amount numeric(14,2) not null check (amount >= 0),   -- RWF
  currency public.currency_code not null default 'RWF',
  -- Filled in only by trusted server code (Edge Function / webhook using the
  -- service role) once a real provider is integrated. Never by the browser.
  provider text,
  provider_reference text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------
create index customer_addresses_user_idx on public.customer_addresses(user_id);
create unique index customer_addresses_one_default_idx on public.customer_addresses(user_id) where is_default;
create index cart_items_product_idx on public.cart_items(product_id);
create index delivery_methods_active_idx on public.delivery_methods(is_active, zone, sort_order);
create index orders_user_created_idx on public.orders(user_id, created_at desc);
create index orders_status_created_idx on public.orders(status, created_at desc);
create index order_items_order_idx on public.order_items(order_id);
create index order_items_product_idx on public.order_items(product_id);
create index payments_order_idx on public.payments(order_id);
create unique index payments_provider_reference_idx on public.payments(provider, provider_reference)
  where provider_reference is not null;

-- ---------------------------------------------------------------------------
-- Settings and delivery methods
-- ---------------------------------------------------------------------------
insert into public.store_settings (setting_key, setting_value, description) values
  ('cod_enabled', 'true'::jsonb, 'Cash on Delivery available at checkout'),
  ('mtn_momo_enabled', 'false'::jsonb, 'MTN Mobile Money available at checkout. Enable only after the provider integration is deployed'),
  ('online_gateway_enabled', 'false'::jsonb, 'Online card gateway available at checkout. Enable only after the provider integration is deployed')
on conflict (setting_key) do nothing;

-- Delivery fees below are starting values. Review them before going live
-- (Table editor > delivery_methods, or the admin dashboard in a later phase).
insert into public.delivery_methods (code, name_en, name_rw, description_en, description_rw, zone, province_scope, fee, allows_cash_on_delivery, sort_order) values
  ('kigali', 'Kigali delivery', 'Kugezwaho muri Kigali', 'Delivery within Kigali City.', 'Kugezwaho ibicuruzwa mu Mujyi wa Kigali.', 'rwanda', 'kigali', 2000, true, 1),
  ('upcountry', 'Delivery to other provinces', 'Kugezwaho mu zindi ntara', 'Delivery to the Northern, Southern, Eastern and Western provinces.', 'Kugezwaho ibicuruzwa mu Ntara y''Amajyaruguru, Amajyepfo, Iburasirazuba n''Iburengerazuba.', 'rwanda', 'outside_kigali', 5000, true, 2),
  ('international', 'International shipping', 'Kohereza mu mahanga', 'Shipping outside Rwanda. Online payment is required.', 'Kohereza hanze y''u Rwanda. Bisaba kwishyura kuri interineti.', 'international', null, 60000, false, 3)
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- Internal helpers (not callable by API roles; Supabase grants EXECUTE on new
-- functions to anon/authenticated by default, so it is revoked explicitly)
-- ---------------------------------------------------------------------------
create or replace function public._rwf_per_usd()
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select case when jsonb_typeof(setting_value) = 'number' and (setting_value #>> '{}')::numeric > 0
                 then (setting_value #>> '{}')::numeric end
     from public.store_settings where setting_key = 'rwf_per_usd'),
    1400);
$$;

create or replace function public._setting_enabled(p_key text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((select setting_value = 'true'::jsonb from public.store_settings where setting_key = p_key), false);
$$;

create or replace function public._text(p_source jsonb, p_key text, p_max integer)
returns text
language sql
immutable
as $$
  select nullif(btrim(left(p_source ->> p_key, p_max)), '');
$$;

-- Rejects malformed carts before any pricing work is done.
create or replace function public._assert_valid_items(p_items jsonb)
returns void
language plpgsql
immutable
as $$
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception using errcode = 'P0001', message = 'cart_empty';
  end if;
  if jsonb_array_length(p_items) > 50 then
    raise exception using errcode = 'P0001', message = 'cart_too_large';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) e
    where case
      when jsonb_typeof(e) <> 'object' then true
      when coalesce(e ->> 'quantity', '') !~ '^[0-9]{1,2}$' then true
      else (e ->> 'quantity')::integer < 1
    end
  ) then
    raise exception using errcode = 'P0001', message = 'invalid_quantity';
  end if;
end;
$$;

-- Authoritative pricing: current price, best currently valid promotion and
-- stock for each requested product. Amounts are returned in RWF.
create or replace function public._priced_items(p_items jsonb)
returns table (
  product_id uuid, name text, slug text, sku text, image_url text,
  quantity integer, stock_quantity integer, is_available boolean,
  unit_original numeric, unit_price numeric, promotion_id uuid, promotion_name text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with requested as (
    select (e ->> 'product_id')::uuid as product_id, sum((e ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) e
    where (e ->> 'product_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    group by 1
  ),
  base as (
    select p.id, p.name, p.slug, p.sku, p.image_url, r.quantity, p.stock_quantity, p.is_active, p.price,
           case when p.currency = 'USD' then public._rwf_per_usd() else 1 end as to_rwf
    from requested r join public.products p on p.id = r.product_id
  )
  select b.id, b.name, b.slug, b.sku, b.image_url, b.quantity, b.stock_quantity,
         (b.is_active and b.quantity <= 99 and b.stock_quantity >= b.quantity),
         round(b.price * b.to_rwf, 2),
         round((b.price - coalesce(best.discount, 0)) * b.to_rwf, 2),
         best.id, best.name
  from base b
  left join lateral (
    select pr.id, pr.name,
           least(b.price, case when pr.discount_type = 'percentage'
                               then b.price * pr.discount_value / 100
                               else pr.discount_value end) as discount
    from public.promotion_products pp
    join public.promotions pr on pr.id = pp.promotion_id
    where pp.product_id = b.id and pr.is_active and pr.starts_at <= now() and pr.ends_at >= now()
    order by 3 desc, pr.id
    limit 1
  ) best on true;
$$;

-- JSON representation of an order. p_full = false is the reduced view used
-- for guest tracking (no contact details, no street-level address).
create or replace function public._order_view(p_order_id uuid, p_full boolean)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'order_number', o.order_number,
    'status', o.status,
    'created_at', o.created_at,
    'updated_at', o.updated_at,
    'currency', o.currency,
    'exchange_rate', o.exchange_rate,
    'subtotal_original', o.subtotal_original,
    'discount_total', o.discount_total,
    'subtotal', o.subtotal,
    'delivery_fee', o.delivery_fee,
    'total', o.total,
    'total_in_currency', o.total_in_currency,
    'delivery_method_code', o.delivery_method_code,
    'delivery_method_name', o.delivery_method_name,
    'payment_method', o.payment_method,
    'payment_status', (select p.status from public.payments p where p.order_id = o.id order by p.created_at desc limit 1),
    'customer', case when p_full then jsonb_build_object(
        'full_name', o.customer_full_name, 'phone', o.customer_phone, 'email', o.customer_email) end,
    'address', case when p_full then jsonb_build_object(
        'full_name', o.ship_full_name, 'phone', o.ship_phone, 'country', o.ship_country,
        'province', o.ship_province, 'district', o.ship_district, 'sector', o.ship_sector,
        'cell', o.ship_cell, 'village', o.ship_village, 'address_line', o.ship_address_line,
        'city', o.ship_city, 'postal_code', o.ship_postal_code,
        'delivery_instructions', o.delivery_instructions)
      else jsonb_build_object('country', o.ship_country, 'district', o.ship_district, 'city', o.ship_city) end,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'product_id', i.product_id, 'product_name', i.product_name, 'product_slug', i.product_slug,
        'product_image_url', i.product_image_url, 'quantity', i.quantity,
        'unit_original_price', i.unit_original_price, 'unit_price', i.unit_price,
        'unit_discount', i.unit_discount, 'promotion_name', i.promotion_name,
        'line_total', i.line_total) order by i.created_at, i.product_name)
      from public.order_items i where i.order_id = o.id), '[]'::jsonb)
  )
  from public.orders o where o.id = p_order_id;
$$;

revoke all on function public._rwf_per_usd() from public, anon, authenticated;
revoke all on function public._setting_enabled(text) from public, anon, authenticated;
revoke all on function public._text(jsonb, text, integer) from public, anon, authenticated;
revoke all on function public._assert_valid_items(jsonb) from public, anon, authenticated;
revoke all on function public._priced_items(jsonb) from public, anon, authenticated;
revoke all on function public._order_view(uuid, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Public API (RPC)
-- ---------------------------------------------------------------------------

-- Server-side price check for the checkout page. Read-only.
create or replace function public.checkout_quote(
  p_items jsonb,
  p_delivery_method_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_lines jsonb;
  v_subtotal_original numeric;
  v_subtotal numeric;
  v_all_available boolean;
  v_found integer;
  v_requested integer;
  v_fee numeric := 0;
begin
  perform public._assert_valid_items(p_items);

  select coalesce(jsonb_agg(jsonb_build_object(
           'product_id', i.product_id, 'name', i.name, 'slug', i.slug, 'image_url', i.image_url,
           'quantity', i.quantity, 'stock_quantity', i.stock_quantity, 'is_available', i.is_available,
           'unit_original_price', i.unit_original, 'unit_price', i.unit_price,
           'promotion_name', i.promotion_name,
           'line_total', i.unit_price * i.quantity) order by i.name), '[]'::jsonb),
         coalesce(sum(i.unit_original * i.quantity), 0),
         coalesce(sum(i.unit_price * i.quantity), 0),
         coalesce(bool_and(i.is_available), false),
         count(*)
  into v_lines, v_subtotal_original, v_subtotal, v_all_available, v_found
  from public._priced_items(p_items) i;

  select count(distinct e ->> 'product_id') into v_requested from jsonb_array_elements(p_items) e;

  if p_delivery_method_id is not null then
    select d.fee into v_fee from public.delivery_methods d where d.id = p_delivery_method_id and d.is_active;
    v_fee := coalesce(v_fee, 0);
  end if;

  return jsonb_build_object(
    'lines', v_lines,
    'all_available', v_all_available and v_found = v_requested,
    'missing_products', v_requested - v_found,
    'subtotal_original', v_subtotal_original,
    'discount_total', v_subtotal_original - v_subtotal,
    'subtotal', v_subtotal,
    'delivery_fee', v_fee,
    'total', v_subtotal + v_fee,
    'exchange_rate', public._rwf_per_usd()
  );
end;
$$;

-- Creates an order. Everything that affects money or stock is read from the
-- database inside this transaction; the browser only says WHAT it wants.
--
-- p_order = {
--   "idempotency_key": uuid,            -- one per checkout attempt
--   "items": [{"product_id": uuid, "quantity": int}],
--   "currency": "RWF" | "USD",
--   "locale": "en" | "rw",
--   "customer": {"full_name", "phone", "email"},
--   "address": {"full_name","phone","country","province","district","sector",
--               "cell","village","address_line","city","postal_code",
--               "delivery_instructions"},
--   "delivery_method_id": uuid,
--   "payment_method": "cash_on_delivery" | "mtn_momo" | "online_gateway"
-- }
create or replace function public.create_order(p_order jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_key uuid;
  v_existing public.orders%rowtype;
  v_items jsonb := p_order -> 'items';
  v_customer jsonb := coalesce(p_order -> 'customer', '{}'::jsonb);
  v_address jsonb := coalesce(p_order -> 'address', '{}'::jsonb);
  v_full_name text; v_phone text; v_email text;
  v_ship_name text; v_ship_phone text; v_country text; v_province text; v_district text;
  v_sector text; v_address_line text; v_city text;
  v_currency public.currency_code;
  v_locale text;
  v_payment_method public.payment_method;
  v_method public.delivery_methods%rowtype;
  v_rate numeric := public._rwf_per_usd();
  v_requested integer; v_found integer;
  v_unavailable jsonb;
  v_subtotal_original numeric; v_subtotal numeric; v_total numeric;
  v_order_id uuid; v_number text;
begin
  -- 1. Idempotency: the same key always resolves to the same order.
  begin
    v_key := (p_order ->> 'idempotency_key')::uuid;
  exception when others then
    v_key := null;
  end;
  if v_key is null then
    raise exception using errcode = 'P0001', message = 'invalid_request';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_key::text, 0));
  select * into v_existing from public.orders where idempotency_key = v_key;
  if found then
    if v_existing.user_id is distinct from v_uid then
      raise exception using errcode = 'P0001', message = 'invalid_request';
    end if;
    return public._order_view(v_existing.id, true) || jsonb_build_object('duplicate', true);
  end if;

  -- 2. Customer.
  v_full_name := public._text(v_customer, 'full_name', 120);
  v_phone := public._text(v_customer, 'phone', 30);
  v_email := lower(public._text(v_customer, 'email', 254));
  if v_uid is not null then
    v_email := coalesce((select lower(u.email) from auth.users u where u.id = v_uid), v_email);
  end if;
  if v_full_name is null or char_length(v_full_name) < 2 then
    raise exception using errcode = 'P0001', message = 'customer_name_required';
  end if;
  if v_phone is null or v_phone !~ '^\+?[0-9][0-9 ()-]{6,19}$' then
    raise exception using errcode = 'P0001', message = 'customer_phone_invalid';
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception using errcode = 'P0001', message = 'customer_email_invalid';
  end if;

  -- 3. Delivery address.
  v_ship_name := coalesce(public._text(v_address, 'full_name', 120), v_full_name);
  v_ship_phone := coalesce(public._text(v_address, 'phone', 30), v_phone);
  v_country := upper(coalesce(public._text(v_address, 'country', 2), ''));
  v_province := public._text(v_address, 'province', 120);
  v_district := public._text(v_address, 'district', 120);
  v_sector := public._text(v_address, 'sector', 120);
  v_address_line := public._text(v_address, 'address_line', 200);
  v_city := public._text(v_address, 'city', 120);
  if v_ship_phone !~ '^\+?[0-9][0-9 ()-]{6,19}$' then
    raise exception using errcode = 'P0001', message = 'customer_phone_invalid';
  end if;
  if v_country !~ '^[A-Z]{2}$' then
    raise exception using errcode = 'P0001', message = 'address_incomplete';
  end if;
  if v_country = 'RW' then
    if v_province is null or v_province not in ('Kigali City', 'Northern Province', 'Southern Province', 'Eastern Province', 'Western Province')
       or v_district is null or v_sector is null then
      raise exception using errcode = 'P0001', message = 'address_incomplete';
    end if;
  elsif v_address_line is null or v_city is null then
    raise exception using errcode = 'P0001', message = 'address_incomplete';
  end if;

  -- 4. Display currency and language.
  if p_order ->> 'currency' in ('RWF', 'USD') then
    v_currency := (p_order ->> 'currency')::public.currency_code;
  else
    raise exception using errcode = 'P0001', message = 'invalid_request';
  end if;
  v_locale := case when p_order ->> 'locale' = 'rw' then 'rw' else 'en' end;

  -- 5. Delivery method must be active and valid for the destination.
  begin
    select * into v_method from public.delivery_methods d
    where d.id = (p_order ->> 'delivery_method_id')::uuid and d.is_active;
  exception when invalid_text_representation then
    raise exception using errcode = 'P0001', message = 'delivery_method_invalid';
  end;
  if v_method.id is null
     or v_method.zone <> (case when v_country = 'RW' then 'rwanda' else 'international' end)::public.delivery_zone
     or (v_method.province_scope = 'kigali' and v_province <> 'Kigali City')
     or (v_method.province_scope = 'outside_kigali' and v_province = 'Kigali City') then
    raise exception using errcode = 'P0001', message = 'delivery_method_invalid';
  end if;

  -- 6. Payment method must be switched on in store_settings.
  if p_order ->> 'payment_method' in ('cash_on_delivery', 'mtn_momo', 'online_gateway') then
    v_payment_method := (p_order ->> 'payment_method')::public.payment_method;
  else
    raise exception using errcode = 'P0001', message = 'payment_method_unavailable';
  end if;
  if not (case v_payment_method
       when 'cash_on_delivery' then public._setting_enabled('cod_enabled') and v_method.allows_cash_on_delivery
       when 'mtn_momo' then public._setting_enabled('mtn_momo_enabled')
       when 'online_gateway' then public._setting_enabled('online_gateway_enabled')
     end) then
    raise exception using errcode = 'P0001', message = 'payment_method_unavailable';
  end if;

  -- 7. Items: lock the product rows, then price and check stock.
  perform public._assert_valid_items(v_items);
  select count(distinct e ->> 'product_id') into v_requested from jsonb_array_elements(v_items) e;

  perform 1 from public.products p
  where p.id in (
    select (e ->> 'product_id')::uuid from jsonb_array_elements(v_items) e
    where (e ->> 'product_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  order by p.id
  for update;

  create temporary table _order_lines on commit drop as
    select * from public._priced_items(v_items);

  select count(*),
         coalesce(sum(unit_original * quantity), 0),
         coalesce(sum(unit_price * quantity), 0),
         jsonb_agg(jsonb_build_object('product_id', product_id, 'name', name, 'available', stock_quantity))
           filter (where not is_available)
  into v_found, v_subtotal_original, v_subtotal, v_unavailable
  from _order_lines;

  if v_found <> v_requested then
    raise exception using errcode = 'P0001', message = 'product_unavailable';
  end if;
  if v_unavailable is not null then
    raise exception using errcode = 'P0001', message = 'stock_unavailable', detail = v_unavailable::text;
  end if;

  v_total := v_subtotal + v_method.fee;

  -- 8. Write the order.
  loop
    v_number := 'RM-' || to_char(now() at time zone 'Africa/Kigali', 'YYMMDD') || '-'
                || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    exit when not exists (select 1 from public.orders where order_number = v_number);
  end loop;

  insert into public.orders (
    order_number, idempotency_key, user_id, locale,
    customer_full_name, customer_phone, customer_phone_digits, customer_email,
    ship_full_name, ship_phone, ship_country, ship_province, ship_district, ship_sector,
    ship_cell, ship_village, ship_address_line, ship_city, ship_postal_code, delivery_instructions,
    delivery_method_id, delivery_method_code, delivery_method_name, payment_method,
    currency, exchange_rate, subtotal_original, discount_total, subtotal, delivery_fee, total, total_in_currency
  ) values (
    v_number, v_key, v_uid, v_locale,
    v_full_name, v_phone, regexp_replace(v_phone, '[^0-9]', '', 'g'), v_email,
    v_ship_name, v_ship_phone, v_country, v_province, v_district, v_sector,
    public._text(v_address, 'cell', 120), public._text(v_address, 'village', 120), v_address_line, v_city,
    public._text(v_address, 'postal_code', 20), public._text(v_address, 'delivery_instructions', 500),
    v_method.id, v_method.code, case when v_locale = 'rw' then v_method.name_rw else v_method.name_en end, v_payment_method,
    v_currency, v_rate, v_subtotal_original, v_subtotal_original - v_subtotal, v_subtotal, v_method.fee, v_total,
    case when v_currency = 'USD' then round(v_total / v_rate, 2) else v_total end
  ) returning id into v_order_id;

  insert into public.order_items (
    order_id, product_id, product_name, product_slug, product_sku, product_image_url, quantity,
    unit_original_price, unit_price, unit_discount, promotion_id, promotion_name, line_total)
  select v_order_id, product_id, name, slug, sku, image_url, quantity,
         unit_original, unit_price, unit_original - unit_price, promotion_id, promotion_name, unit_price * quantity
  from _order_lines;

  update public.products p
  set stock_quantity = p.stock_quantity - l.quantity, updated_at = now()
  from _order_lines l where p.id = l.product_id;

  -- The payment starts as 'pending'. Nothing in this function, and nothing the
  -- browser can call, ever marks a payment as paid.
  insert into public.payments (order_id, method, status, amount, currency)
  values (v_order_id, v_payment_method, 'pending', v_total, 'RWF');

  -- The signed-in customer's saved cart has now been ordered.
  if v_uid is not null then
    delete from public.cart_items ci using public.carts c
    where c.id = ci.cart_id and c.user_id = v_uid
      and ci.product_id in (select product_id from _order_lines);
  end if;

  drop table _order_lines;
  return public._order_view(v_order_id, true) || jsonb_build_object('duplicate', false);
end;
$$;

-- A signed-in customer's own order, full detail.
create or replace function public.get_my_order(p_order_number text)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public._order_view(o.id, true)
  from public.orders o
  where o.order_number = upper(btrim(p_order_number)) and o.user_id = auth.uid() and auth.uid() is not null;
$$;

-- Guest tracking: order number + the phone number or email used at checkout.
-- Returns null for any mismatch so the response never reveals which part was wrong.
create or replace function public.get_order_for_guest(p_order_number text, p_contact text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_contact text := lower(btrim(coalesce(p_contact, '')));
  v_digits text := regexp_replace(coalesce(p_contact, ''), '[^0-9]', '', 'g');
  v_order public.orders%rowtype;
begin
  if char_length(coalesce(p_order_number, '')) > 40 or char_length(v_contact) > 254 then
    return null;
  end if;
  select * into v_order from public.orders where order_number = upper(btrim(p_order_number));
  if not found then
    return null;
  end if;
  if position('@' in v_contact) > 0 then
    if v_order.customer_email is null or v_order.customer_email <> v_contact then
      return null;
    end if;
  elsif char_length(v_digits) < 9 or right(v_order.customer_phone_digits, 9) <> right(v_digits, 9) then
    return null;
  end if;
  return public._order_view(v_order.id, false);
end;
$$;

-- Replaces the signed-in customer's saved cart. Unknown or inactive products
-- are dropped and quantities are capped by stock.
create or replace function public.sync_cart(p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_cart_id uuid;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'not_authenticated';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 50 then
    raise exception using errcode = 'P0001', message = 'invalid_request';
  end if;

  insert into public.carts (user_id) values (v_uid)
  on conflict (user_id) do update set updated_at = now()
  returning id into v_cart_id;

  delete from public.cart_items where cart_id = v_cart_id;

  insert into public.cart_items (cart_id, product_id, quantity)
  select v_cart_id, p.id, least(99, greatest(1, least(r.quantity, p.stock_quantity)))
  from (
    select (e ->> 'product_id')::uuid as product_id, sum((e ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) e
    where jsonb_typeof(e) = 'object'
      and (e ->> 'product_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      and coalesce(e ->> 'quantity', '') ~ '^[0-9]{1,4}$'
    group by 1
  ) r
  join public.products p on p.id = r.product_id and p.is_active
  where r.quantity >= 1;

  return coalesce((
    select jsonb_agg(jsonb_build_object('product_id', product_id, 'quantity', quantity))
    from public.cart_items where cart_id = v_cart_id), '[]'::jsonb);
end;
$$;

revoke all on function public.checkout_quote(jsonb, uuid) from public, anon, authenticated;
revoke all on function public.create_order(jsonb) from public, anon, authenticated;
revoke all on function public.get_my_order(text) from public, anon, authenticated;
revoke all on function public.get_order_for_guest(text, text) from public, anon, authenticated;
revoke all on function public.sync_cart(jsonb) from public, anon, authenticated;
grant execute on function public.checkout_quote(jsonb, uuid) to anon, authenticated;
grant execute on function public.create_order(jsonb) to anon, authenticated;
grant execute on function public.get_order_for_guest(text, text) to anon, authenticated;
grant execute on function public.get_my_order(text) to authenticated;
grant execute on function public.sync_cart(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- New sign-ups also carry the phone number and language chosen at registration.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, phone, preferred_language)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    nullif(btrim(left(new.raw_user_meta_data ->> 'phone', 30)), ''),
    case when new.raw_user_meta_data ->> 'preferred_language' = 'rw' then 'rw' else 'en' end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Only one default address per customer.
create or replace function public.customer_addresses_before_write()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  if new.is_default then
    update public.customer_addresses set is_default = false
    where user_id = new.user_id and id <> new.id and is_default;
  end if;
  return new;
end;
$$;

create trigger customer_addresses_before_write
  before insert or update on public.customer_addresses
  for each row execute function public.customer_addresses_before_write();

-- Order snapshots never change after the order is placed.
create or replace function public.order_items_immutable()
returns trigger
language plpgsql
as $$
begin
  raise exception using errcode = 'P0001', message = 'order_items_are_immutable';
end;
$$;

create trigger order_items_immutable
  before update on public.order_items
  for each row execute function public.order_items_immutable();

-- Status changes: cancelling returns the stock and closes an unpaid payment.
-- A cancelled order cannot be reopened.
create or replace function public.orders_before_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  if old.status = 'cancelled' and new.status <> 'cancelled' then
    raise exception using errcode = 'P0001', message = 'cancelled_order_cannot_be_reopened';
  end if;
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    update public.products p
    set stock_quantity = p.stock_quantity + i.quantity, updated_at = now()
    from public.order_items i
    where i.order_id = new.id and i.product_id = p.id;
    update public.payments set status = 'cancelled', updated_at = now()
    where order_id = new.id and status in ('pending', 'processing');
  end if;
  return new;
end;
$$;

create trigger orders_before_update
  before update on public.orders
  for each row execute function public.orders_before_update();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.customer_addresses enable row level security;
alter table public.carts enable row level security;
alter table public.cart_items enable row level security;
alter table public.delivery_methods enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;

create policy "Customers manage own addresses" on public.customer_addresses
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "Customers read own cart" on public.carts
  for select to authenticated using (user_id = auth.uid());
create policy "Customers read own cart items" on public.cart_items
  for select to authenticated using (
    exists (select 1 from public.carts c where c.id = cart_id and c.user_id = auth.uid()));

create policy "Public can read active delivery methods" on public.delivery_methods
  for select to anon, authenticated using (is_active);
create policy "Admins manage delivery methods" on public.delivery_methods
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "Customers read own orders" on public.orders
  for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy "Admins update orders" on public.orders
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "Customers read own order items" on public.order_items
  for select to authenticated using (
    exists (select 1 from public.orders o where o.id = order_id and (o.user_id = auth.uid() or public.is_admin())));

create policy "Customers read own payments" on public.payments
  for select to authenticated using (
    exists (select 1 from public.orders o where o.id = order_id and (o.user_id = auth.uid() or public.is_admin())));
create policy "Admins update payments" on public.payments
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Checkout needs to know which payment methods are switched on.
create policy "Public can read checkout settings" on public.store_settings
  for select to anon, authenticated using (setting_key in ('cod_enabled', 'mtn_momo_enabled', 'online_gateway_enabled'));

-- ---------------------------------------------------------------------------
-- Privileges. Start from nothing, then grant only what each role needs.
-- Orders, order items, payments and carts have no insert/delete grants for API
-- roles: they are written only by the security-definer functions above.
-- ---------------------------------------------------------------------------
revoke all on public.customer_addresses, public.carts, public.cart_items, public.delivery_methods,
  public.orders, public.order_items, public.payments from anon, authenticated;

grant select, insert, update, delete on public.customer_addresses to authenticated;
grant select on public.carts, public.cart_items to authenticated;
grant select on public.delivery_methods to anon, authenticated;
grant insert, update, delete on public.delivery_methods to authenticated;
grant select on public.orders, public.order_items, public.payments to authenticated;
grant update (status, admin_notes) on public.orders to authenticated;
grant update (status, provider, provider_reference, paid_at, updated_at) on public.payments to authenticated;

-- ---------------------------------------------------------------------------
-- Hardening of the Phase 1 tables
-- ---------------------------------------------------------------------------
-- Supabase grants ALL on new public tables to anon/authenticated by default.
-- 0001 added column-level grants on top of that but never removed the default,
-- so the table-level UPDATE on profiles was still in force and a signed-in
-- customer could set their own role to 'admin'. Reset the privileges to what
-- 0001 intended, and guard the role column with a trigger as a second barrier.
revoke all on public.profiles, public.categories, public.products, public.product_images,
  public.promotions, public.promotion_products, public.store_settings, public.audit_logs
  from anon, authenticated;

grant select on public.categories, public.products, public.product_images,
  public.promotions, public.promotion_products, public.store_settings to anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, phone, preferred_language, preferred_currency, updated_at) on public.profiles to authenticated;
grant insert, update, delete on public.categories, public.products, public.product_images,
  public.promotions, public.promotion_products, public.store_settings to authenticated;
grant select, insert on public.audit_logs to authenticated;

create or replace function public.profiles_protect_role()
returns trigger
language plpgsql
as $$
begin
  if new.role is distinct from old.role and current_user in ('anon', 'authenticated') then
    raise exception using errcode = '42501', message = 'permission denied: role can only be changed by a database administrator';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_protect_role
  before update on public.profiles
  for each row execute function public.profiles_protect_role();
