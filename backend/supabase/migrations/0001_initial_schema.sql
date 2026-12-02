-- RAREMEDIA E-COMMERCE: Phase 1 catalogue foundation
-- Run in Supabase SQL Editor. Uses RLS and deliberately keeps payment/order writes
-- out of the public browser until secure checkout Edge Functions are implemented.

create extension if not exists pgcrypto;

create type public.app_role as enum ('customer', 'admin');
create type public.currency_code as enum ('RWF', 'USD');
create type public.discount_kind as enum ('percentage', 'fixed');

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  role public.app_role not null default 'customer',
  preferred_language text not null default 'en' check (preferred_language in ('en','rw')),
  preferred_currency public.currency_code not null default 'RWF',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text,
  image_url text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.categories(id) on delete set null,
  name text not null,
  slug text not null unique,
  sku text unique,
  description text not null default '',
  price numeric(14,2) not null check (price >= 0),
  currency public.currency_code not null default 'RWF',
  stock_quantity integer not null default 0 check (stock_quantity >= 0),
  image_url text,
  is_featured boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  image_url text not null,
  alt_text text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.promotions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  discount_type public.discount_kind not null,
  discount_value numeric(14,2) not null check (discount_value > 0),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint promotion_dates_valid check (ends_at > starts_at),
  constraint percentage_discount_valid check (discount_type <> 'percentage' or discount_value <= 100)
);

create table if not exists public.promotion_products (
  promotion_id uuid not null references public.promotions(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (promotion_id, product_id)
);

create table if not exists public.store_settings (
  setting_key text primary key,
  setting_value jsonb not null,
  description text,
  updated_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists products_category_idx on public.products(category_id);
create index if not exists products_active_featured_idx on public.products(is_active, is_featured);
create index if not exists promotion_products_product_idx on public.promotion_products(product_id);
create index if not exists promotions_active_dates_idx on public.promotions(is_active, starts_at, ends_at);

-- Helper: admin role is read from the authenticated user's own profile.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- Create a profile whenever a user signs up. The role is always customer here;
-- promote a trusted account to admin manually from the Supabase SQL editor.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_images enable row level security;
alter table public.promotions enable row level security;
alter table public.promotion_products enable row level security;
alter table public.store_settings enable row level security;
alter table public.audit_logs enable row level security;

-- Public storefront reads only active catalogue content.
create policy "Public can read active categories" on public.categories
  for select to anon, authenticated using (is_active or public.is_admin());
create policy "Admins manage categories" on public.categories
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "Public can read active products" on public.products
  for select to anon, authenticated using (is_active or public.is_admin());
create policy "Admins manage products" on public.products
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "Public can read images for active products" on public.product_images
  for select to anon, authenticated using (
    exists (select 1 from public.products p where p.id = product_id and p.is_active)
    or public.is_admin()
  );
create policy "Admins manage product images" on public.product_images
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "Public can read active promotions" on public.promotions
  for select to anon, authenticated using (is_active or public.is_admin());
create policy "Admins manage promotions" on public.promotions
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "Public can read promotion product links" on public.promotion_products
  for select to anon, authenticated using (
    exists (select 1 from public.promotions pr where pr.id = promotion_id and pr.is_active)
    or public.is_admin()
  );
create policy "Admins manage promotion product links" on public.promotion_products
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "Public can read public store settings" on public.store_settings
  for select to anon, authenticated using (setting_key in ('store_name','store_logo','support_email','support_phone','rwf_per_usd'));
create policy "Admins manage store settings" on public.store_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "Admins read audit logs" on public.audit_logs
  for select to authenticated using (public.is_admin());
create policy "Admins insert audit logs" on public.audit_logs
  for insert to authenticated with check (public.is_admin());

create policy "Users read own profile" on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_admin());
create policy "Users update own profile" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy "Admins update profiles" on public.profiles
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

grant usage on schema public to anon, authenticated;
grant select on public.categories, public.products, public.product_images,
  public.promotions, public.promotion_products, public.store_settings to anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, phone, preferred_language, preferred_currency, updated_at) on public.profiles to authenticated;
grant insert, update, delete on public.categories, public.products, public.product_images,
  public.promotions, public.promotion_products, public.store_settings to authenticated;
grant select, insert on public.audit_logs to authenticated;

insert into public.store_settings (setting_key, setting_value, description) values
  ('store_name', '"RAREMEDIA"'::jsonb, 'Public store name'),
  ('rwf_per_usd', '1400'::jsonb, 'Configurable RWF value for one USD; update to a verified current rate'),
  ('support_email', '"hello@raremedia.rw"'::jsonb, 'Customer support email'),
  ('default_currency', '"RWF"'::jsonb, 'Default storefront currency'),
  ('default_language', '"en"'::jsonb, 'Default storefront language')
on conflict (setting_key) do nothing;

-- Storage bucket for product imagery. Uploads/management should be restricted to admins.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy "Public can view product images" on storage.objects
  for select to anon, authenticated using (bucket_id = 'product-images');
create policy "Admins upload product images" on storage.objects
  for insert to authenticated with check (bucket_id = 'product-images' and public.is_admin());
create policy "Admins update product images" on storage.objects
  for update to authenticated using (bucket_id = 'product-images' and public.is_admin())
  with check (bucket_id = 'product-images' and public.is_admin());
create policy "Admins delete product images" on storage.objects
  for delete to authenticated using (bucket_id = 'product-images' and public.is_admin());
