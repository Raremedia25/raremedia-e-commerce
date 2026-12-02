-- RAREMEDIA E-COMMERCE: product options (size, storage, weight, colour...).
-- Run AFTER 0008_category_images.sql. Run once.
--
-- A product can define option groups, each with values and an optional price
-- difference, for example:
--   [{"name": "Storage", "values": [{"label": "128GB"}, {"label": "256GB", "price_delta": 60000}]},
--    {"name": "Colour",  "values": [{"label": "Black"}, {"label": "Blue"}]}]
-- The customer must choose one value in every group. The price is the product
-- price plus the differences of the chosen values, calculated here in the
-- database; a promotion then applies to that price. Stock is counted per
-- product, shared by all of its options.

-- ---------------------------------------------------------------------------
-- Definition on the product, choice on the cart line and on the order line
-- ---------------------------------------------------------------------------
create or replace function public._options_definition_valid(p_definition jsonb)
returns boolean
language sql
immutable
as $$
  select jsonb_typeof(p_definition) = 'array' and jsonb_array_length(p_definition) <= 6 and not exists (
    select 1 from jsonb_array_elements(p_definition) g
    where case
      when jsonb_typeof(g) <> 'object' then true
      when coalesce(btrim(g ->> 'name'), '') = '' or char_length(g ->> 'name') > 40 then true
      when jsonb_typeof(g -> 'values') <> 'array' or jsonb_array_length(g -> 'values') not between 1 and 30 then true
      else exists (
        select 1 from jsonb_array_elements(g -> 'values') v
        where case
          when jsonb_typeof(v) <> 'object' then true
          when coalesce(btrim(v ->> 'label'), '') = '' or char_length(v ->> 'label') > 40 then true
          else v ? 'price_delta' and jsonb_typeof(v -> 'price_delta') <> 'number'
        end)
    end);
$$;

alter table public.products add column options jsonb not null default '[]'::jsonb
  constraint products_options_valid check (public._options_definition_valid(options));

alter table public.order_items add column selected_options jsonb not null default '{}'::jsonb;

-- The same product can be in a cart several times with different options.
alter table public.cart_items add column options jsonb not null default '{}'::jsonb;
alter table public.cart_items add column options_key text not null default '';
alter table public.cart_items drop constraint cart_items_pkey;
alter table public.cart_items add primary key (cart_id, product_id, options_key);

-- Checks a customer's choice against a product's option groups.
--   is_valid     every group has a chosen value that exists
--   price_delta  sum of the price differences of the chosen values
--   selection    the choice, reduced to the product's own groups
create or replace function public._resolve_options(p_definition jsonb, p_selected jsonb)
returns table (is_valid boolean, price_delta numeric, selection jsonb)
language plpgsql
immutable
as $$
declare
  v_group jsonb;
  v_choice text;
  v_delta numeric;
  v_exists boolean;
begin
  is_valid := true; price_delta := 0; selection := '{}'::jsonb;
  if p_definition is not null and jsonb_typeof(p_definition) = 'array' then
    for v_group in select value from jsonb_array_elements(p_definition) loop
      v_choice := case when jsonb_typeof(p_selected) = 'object' then p_selected ->> (v_group ->> 'name') end;
      v_exists := null; v_delta := 0;
      select true, coalesce((x ->> 'price_delta')::numeric, 0) into v_exists, v_delta
      from jsonb_array_elements(coalesce(v_group -> 'values', '[]'::jsonb)) x
      where x ->> 'label' = v_choice limit 1;
      if v_choice is null or v_exists is not true then
        is_valid := false;
      else
        price_delta := price_delta + v_delta;
        selection := selection || jsonb_build_object(v_group ->> 'name', v_choice);
      end if;
    end loop;
  end if;
  return next;
end;
$$;

-- ---------------------------------------------------------------------------
-- Pricing: one row per product + chosen options
-- ---------------------------------------------------------------------------
drop function public._priced_items(jsonb);
create function public._priced_items(p_items jsonb)
returns table (
  product_id uuid, name text, slug text, sku text, image_url text,
  quantity integer, stock_quantity integer, is_available boolean,
  unit_original numeric, unit_price numeric, promotion_id uuid, promotion_name text,
  options jsonb, options_valid boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with elements as (
    select (e ->> 'product_id')::uuid as product_id, coalesce(e -> 'options', '{}'::jsonb) as chosen, (e ->> 'quantity')::integer as quantity
    from jsonb_array_elements(p_items) e
    where (e ->> 'product_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ),
  resolved as (
    select p.id, p.name, p.slug, p.sku, p.image_url, p.stock_quantity, p.is_active, p.currency, el.quantity,
           r.is_valid, r.selection, greatest(0, p.price + r.price_delta) as price
    from elements el
    join public.products p on p.id = el.product_id
    cross join lateral public._resolve_options(p.options, el.chosen) r
  ),
  lines as (
    select id, name, slug, sku, image_url, stock_quantity, is_active, currency, is_valid, selection, price, sum(quantity)::integer as quantity
    from resolved
    group by id, name, slug, sku, image_url, stock_quantity, is_active, currency, is_valid, selection, price
  ),
  base as (
    select l.*, sum(l.quantity) over (partition by l.id) as product_quantity,
           case when l.currency = 'USD' then public._rwf_per_usd() else 1 end as to_rwf
    from lines l
  )
  select b.id, b.name, b.slug, b.sku, b.image_url, b.quantity, b.stock_quantity,
         -- Stock is shared by all options of a product, so compare it with the product's total quantity.
         (b.is_active and b.is_valid and b.quantity <= 99 and b.stock_quantity >= b.product_quantity),
         round(b.price * b.to_rwf, 2),
         round((b.price - coalesce(best.discount, 0)) * b.to_rwf, 2),
         best.id, best.name, b.selection, b.is_valid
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

revoke all on function public._options_definition_valid(jsonb) from public, anon, authenticated;
revoke all on function public._resolve_options(jsonb, jsonb) from public, anon, authenticated;
revoke all on function public._priced_items(jsonb) from public, anon, authenticated;
-- The products table checks its "options" column with this function whenever an admin saves a product.
grant execute on function public._options_definition_valid(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- The checkout functions, updated for options (otherwise unchanged from 0002)
-- ---------------------------------------------------------------------------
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
        'selected_options', i.selected_options,
        'line_total', i.line_total) order by i.created_at, i.product_name)
      from public.order_items i where i.order_id = o.id), '[]'::jsonb)
  )
  from public.orders o where o.id = p_order_id;
$$;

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
           'promotion_name', i.promotion_name, 'options', i.options, 'options_valid', i.options_valid,
           'line_total', i.unit_price * i.quantity) order by i.name, i.options::text), '[]'::jsonb),
         coalesce(sum(i.unit_original * i.quantity), 0),
         coalesce(sum(i.unit_price * i.quantity), 0),
         coalesce(bool_and(i.is_available), false),
         count(distinct i.product_id)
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

  select count(distinct product_id),
         coalesce(sum(unit_original * quantity), 0),
         coalesce(sum(unit_price * quantity), 0),
         jsonb_agg(jsonb_build_object('product_id', product_id, 'name', name, 'available', stock_quantity))
           filter (where not is_available)
  into v_found, v_subtotal_original, v_subtotal, v_unavailable
  from _order_lines;

  if v_found <> v_requested then
    raise exception using errcode = 'P0001', message = 'product_unavailable';
  end if;
  -- Every option the product offers (size, storage, weight...) must be chosen, with a value that exists.
  if exists (select 1 from _order_lines where not options_valid) then
    raise exception using errcode = 'P0001', message = 'option_required',
      detail = (select jsonb_agg(jsonb_build_object('product_id', product_id, 'name', name)) from _order_lines where not options_valid)::text;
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
    unit_original_price, unit_price, unit_discount, promotion_id, promotion_name, line_total, selected_options)
  select v_order_id, product_id, name, slug, sku, image_url, quantity,
         unit_original, unit_price, unit_original - unit_price, promotion_id, promotion_name, unit_price * quantity, options
  from _order_lines;

  update public.products p
  set stock_quantity = p.stock_quantity - l.quantity, updated_at = now()
  from (select product_id, sum(quantity)::integer as quantity from _order_lines group by product_id) l
  where p.id = l.product_id;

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

-- Cancelling an order returns its stock (updated for several lines of the same product).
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
    -- An order can hold the same product on several lines (different options): return the total.
    update public.products p
    set stock_quantity = p.stock_quantity + i.quantity, updated_at = now()
    from (select product_id, sum(quantity)::integer as quantity from public.order_items where order_id = new.id and product_id is not null group by product_id) i
    where i.product_id = p.id;
    update public.payments set status = 'cancelled', updated_at = now()
    where order_id = new.id and status in ('pending', 'processing');
  end if;
  return new;
end;
$$;

-- Replaces the signed-in customer's saved cart (now one row per product + options).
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

  insert into public.cart_items (cart_id, product_id, options, options_key, quantity)
  select v_cart_id, p.id, r.options, r.options::text, least(99, greatest(1, least(r.quantity, p.stock_quantity)))
  from (
    select (e ->> 'product_id')::uuid as product_id,
           case when jsonb_typeof(e -> 'options') = 'object' and char_length((e -> 'options')::text) <= 600 then e -> 'options' else '{}'::jsonb end as options,
           sum((e ->> 'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) e
    where jsonb_typeof(e) = 'object'
      and (e ->> 'product_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      and coalesce(e ->> 'quantity', '') ~ '^[0-9]{1,4}$'
    group by 1, 2
  ) r
  join public.products p on p.id = r.product_id and p.is_active
  where r.quantity >= 1;

  return coalesce((
    select jsonb_agg(jsonb_build_object('product_id', product_id, 'quantity', quantity, 'options', options))
    from public.cart_items where cart_id = v_cart_id), '[]'::jsonb);
end;
$$;
