-- RAREMEDIA E-COMMERCE: payment receipt.
--
-- Adds the date a payment was confirmed (paid_at) to what a customer sees of
-- their order, so the site can show a receipt once the store has confirmed the
-- payment. Nothing else changes. Run AFTER 0009_product_options.sql.
-- Safe to run more than once.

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
    'paid_at', (select p.paid_at from public.payments p where p.order_id = o.id and p.status = 'paid' order by p.created_at desc limit 1),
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
