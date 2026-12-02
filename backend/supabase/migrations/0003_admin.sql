-- RAREMEDIA E-COMMERCE: admin dashboard support.
-- Run AFTER 0002_customer_checkout.sql.
--
-- The admin screens use the tables directly; access is decided by the admin
-- RLS policies and column grants created in 0001 and 0002 (a signed-in user
-- whose profile role is 'admin'). This migration adds an audit trail and a
-- few guards for the changes admins make.

-- ---------------------------------------------------------------------------
-- Audit trail: who changed an order's status or a payment's status, and when.
-- Written by triggers, so it cannot be skipped or forged from the browser.
-- ---------------------------------------------------------------------------
create or replace function public.orders_audit_status()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status is distinct from old.status then
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
    values (auth.uid(), 'order_status_changed', 'order', new.order_number,
            jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  return null;
end;
$$;

create trigger orders_audit_status
  after update on public.orders
  for each row execute function public.orders_audit_status();

create or replace function public.payments_before_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
begin
  new.updated_at := now();
  if new.status is distinct from old.status then
    select * into v_order from public.orders where id = new.order_id;
    -- Money cannot be recorded against an order that was cancelled.
    if new.status = 'paid' and v_order.status = 'cancelled' then
      raise exception using errcode = 'P0001', message = 'order_is_cancelled';
    end if;
    if new.status = 'paid' then
      new.paid_at := coalesce(new.paid_at, now());
    elsif old.status = 'paid' then
      new.paid_at := null;
    end if;
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
    values (auth.uid(), 'payment_status_changed', 'order', v_order.order_number,
            jsonb_build_object('from', old.status, 'to', new.status, 'method', new.method, 'amount', new.amount));
  end if;
  return new;
end;
$$;

create trigger payments_before_update
  before update on public.payments
  for each row execute function public.payments_before_update();

-- ---------------------------------------------------------------------------
-- Keep updated_at current on the tables admins edit.
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger products_touch before update on public.products
  for each row execute function public.touch_updated_at();
create trigger categories_touch before update on public.categories
  for each row execute function public.touch_updated_at();
create trigger promotions_touch before update on public.promotions
  for each row execute function public.touch_updated_at();
create trigger delivery_methods_touch before update on public.delivery_methods
  for each row execute function public.touch_updated_at();
create trigger store_settings_touch before update on public.store_settings
  for each row execute function public.touch_updated_at();

-- Admin order list: newest first, and lookups by phone number.
create index if not exists orders_created_idx on public.orders(created_at desc);
create index if not exists orders_phone_digits_idx on public.orders(customer_phone_digits);
