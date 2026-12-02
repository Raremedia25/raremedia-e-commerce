// Database tests for the checkout migration.
//
// Runs the real migration files against an in-process PostgreSQL (PGlite) with
// minimal stand-ins for the parts Supabase provides (auth schema, API roles,
// storage tables and Supabase's permissive default privileges). Every call is
// made the way PostgREST makes it: inside a transaction, as the `anon` or
// `authenticated` role, with the caller's JWT claims set.
//
//   cd backend && npm run test:db
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'

const root = fileURLToPath(new URL('../../', import.meta.url))
const sql = (file) => readFileSync(root + file, 'utf8')

export const SUPABASE_STANDINS = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text unique,
    encrypted_password text,
    raw_user_meta_data jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
  $$;
  grant usage on schema auth to anon, authenticated;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  grant usage on schema storage to anon, authenticated;
  grant select, insert, delete on storage.objects to anon, authenticated;
  alter table storage.objects enable row level security;
  -- Supabase grants everything on new public objects to the API roles and
  -- relies on RLS / explicit revokes. Reproduce that so the revokes are tested.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  -- Functions: reproduce the STRICT defaults of newer Supabase projects, where the API roles
  -- get no EXECUTE unless a migration grants it. (Older projects grant it by default; code
  -- that works under the strict rules works under both.)
  alter default privileges in schema public revoke execute on functions from public;
  alter default privileges in schema public grant all on functions to service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`

export async function createDatabase() {
  const db = new PGlite({ extensions: { pgcrypto } })
  await db.exec(SUPABASE_STANDINS)
  await db.exec(sql('supabase/migrations/0001_initial_schema.sql'))
  await db.exec(sql('supabase/seed.sql'))
  await db.exec(sql('supabase/migrations/0002_customer_checkout.sql'))
  await db.exec(sql('supabase/migrations/0003_admin.sql'))
  await db.exec(sql('supabase/migrations/0004_storefront.sql'))
  await db.exec(sql('supabase/migrations/0005_categories.sql'))
  await db.exec(sql('supabase/migrations/0006_visitor_catalogue_access.sql'))
  await db.exec(sql('supabase/migrations/0007_momo_proofs_and_chat.sql'))
  await db.exec(sql('supabase/migrations/0008_category_images.sql'))
  await db.exec(sql('supabase/migrations/0009_product_options.sql'))
  await db.exec(sql('supabase/migrations/0010_product_options_data.sql'))
  await db.exec(sql('supabase/migrations/0011_receipt.sql'))
  await db.exec(sql('supabase/migrations/0012_reports_and_ratings.sql'))
  return db
}

// ---------------------------------------------------------------------------
// Tiny test harness
// ---------------------------------------------------------------------------
const results = []
let db

/** Run `fn` as PostgREST would for this caller. `userId` null = anonymous visitor. */
function as(userId, fn) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${userId ? 'authenticated' : 'anon'}`)
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify(userId ? { sub: userId, role: 'authenticated' } : { role: 'anon' }),
    ])
    return fn(tx)
  })
}
const rpc = (userId, fn, ...args) =>
  as(userId, async (tx) => {
    const placeholders = args.map((a, i) => (typeof a === 'object' && a !== null ? `$${i + 1}::jsonb` : `$${i + 1}`))
    const params = args.map((a) => (typeof a === 'object' && a !== null ? JSON.stringify(a) : a))
    const { rows } = await tx.query(`select public.${fn}(${placeholders.join(', ')}) as result`, params)
    return rows[0].result
  })
const admin = async (query, params) => (await db.query(query, params)).rows

function equal(actual, expected, label) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected)
  if (a !== e) throw new Error(`${label}: expected ${e}, got ${a}`)
}
function ok(value, label) { if (!value) throw new Error(`${label}: expected a truthy value, got ${JSON.stringify(value)}`) }
async function rejects(promiseFactory, pattern, label) {
  try { await promiseFactory() } catch (error) {
    if (!pattern.test(String(error.message))) throw new Error(`${label}: wrong error "${error.message}"`)
    return error
  }
  throw new Error(`${label}: expected an error matching ${pattern}, but the call succeeded`)
}
async function test(name, fn) {
  try { await fn(); results.push({ name, pass: true }); console.log(`  ok    ${name}`) }
  catch (error) { results.push({ name, pass: false, error }); console.log(`  FAIL  ${name}\n        ${error.message}`) }
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------
const key = () => crypto.randomUUID()
let product, methods, alice, bob, adminUser

const kigaliAddress = {
  full_name: 'Aline Uwase', phone: '+250 788 123 456', country: 'RW', province: 'Kigali City',
  district: 'Gasabo', sector: 'Kimironko', cell: 'Bibare', village: 'Inshuti',
  delivery_instructions: 'Blue gate next to the pharmacy',
}
const order = (overrides = {}) => ({
  idempotency_key: key(),
  items: [{ product_id: product.headphones.id, quantity: 1 }],
  currency: 'RWF',
  locale: 'en',
  customer: { full_name: 'Aline Uwase', phone: '+250 788 123 456', email: 'aline@example.com' },
  address: kigaliAddress,
  delivery_method_id: methods.kigali,
  payment_method: 'cash_on_delivery',
  ...overrides,
})
const stockOf = async (id) => (await admin('select stock_quantity from public.products where id = $1', [id]))[0].stock_quantity

async function main() {
  console.log('Applying 0001_initial_schema.sql, seed.sql and 0002_customer_checkout.sql ...')
  db = await createDatabase()
  console.log('Migrations applied.\n')

  const products = await admin('select id, slug, price, stock_quantity from public.products')
  const bySlug = Object.fromEntries(products.map((p) => [p.slug, p]))
  product = {
    headphones: bySlug['studio-wireless-headphones'],   // 65,000 RWF, 20% promotion, stock 18
    watch: bySlug['minimal-smart-watch'],               // 82,000 RWF, no promotion, stock 12
    backpack: bySlug['everyday-leather-backpack'],      // 54,000 RWF, stock 9
    lamp: bySlug['modern-desk-lamp'],                   // 38,000 RWF, stock 22
    sunglasses: bySlug['everyday-sunglasses'],          // 22,000 RWF, stock 25
  }
  methods = Object.fromEntries((await admin('select id, code from public.delivery_methods')).map((m) => [m.code, m.id]))

  const mkUser = async (email, meta) =>
    (await admin('insert into auth.users (email, raw_user_meta_data) values ($1, $2::jsonb) returning id', [email, JSON.stringify(meta)]))[0].id
  alice = await mkUser('alice@example.com', { full_name: 'Alice Mukamana', phone: '0788000111', preferred_language: 'rw' })
  bob = await mkUser('bob@example.com', { full_name: 'Bob Habimana' })
  adminUser = await mkUser('admin@example.com', { full_name: 'Store Admin' })
  await admin(`update public.profiles set role = 'admin' where id = $1`, [adminUser])

  console.log('Registration')
  await test('sign-up trigger creates a customer profile with name, phone and language', async () => {
    const [profile] = await admin('select full_name, phone, role, preferred_language from public.profiles where id = $1', [alice])
    equal(profile, { full_name: 'Alice Mukamana', phone: '0788000111', role: 'customer', preferred_language: 'rw' }, 'profile')
  })
  await test('a customer can update their own profile but cannot make themselves admin', async () => {
    await as(alice, (tx) => tx.query(`update public.profiles set full_name = 'Alice M.' where id = $1`, [alice]))
    equal((await admin('select full_name from public.profiles where id = $1', [alice]))[0].full_name, 'Alice M.', 'name')
    await rejects(() => as(alice, (tx) => tx.query(`update public.profiles set role = 'admin' where id = $1`, [alice])), /permission denied/, 'role change')
    const updated = await as(bob, (tx) => tx.query(`update public.profiles set full_name = 'hacked' where id = $1`, [alice]))
    equal(updated.affectedRows, 0, 'rows another customer could change')
  })

  console.log('\nGuest checkout and pricing')
  let guestOrder
  await test('guest places a Cash on Delivery order; totals come from the database', async () => {
    const before = await stockOf(product.headphones.id)
    guestOrder = await rpc(null, 'create_order', order({
      items: [{ product_id: product.headphones.id, quantity: 2 }, { product_id: product.watch.id, quantity: 1 }],
    }))
    ok(/^RM-\d{6}-[0-9A-F]{10}$/.test(guestOrder.order_number), 'order number format')
    equal(guestOrder.status, 'pending', 'status')
    equal(guestOrder.subtotal_original, 212000, 'subtotal before discounts (2 x 65,000 + 82,000)')
    equal(guestOrder.discount_total, 26000, 'promotion savings (20% of 2 x 65,000)')
    equal(guestOrder.subtotal, 186000, 'subtotal')
    equal(guestOrder.delivery_fee, 2000, 'Kigali delivery fee')
    equal(guestOrder.total, 188000, 'total')
    equal(guestOrder.payment_method, 'cash_on_delivery', 'payment method')
    equal(guestOrder.payment_status, 'pending', 'payment is pending, never auto-paid')
    equal(guestOrder.duplicate, false, 'duplicate flag')
    equal(await stockOf(product.headphones.id), before - 2, 'stock after order')
    const line = guestOrder.items.find((i) => i.product_id === product.headphones.id)
    equal([line.unit_original_price, line.unit_price, line.unit_discount, line.line_total, line.promotion_name],
      [65000, 52000, 13000, 104000, 'Welcome deals'], 'headphones line snapshot')
  })
  await test('prices and totals sent by the browser are ignored', async () => {
    const result = await rpc(null, 'create_order', order({
      items: [{ product_id: product.watch.id, quantity: 1, unit_price: 1, price: 1, line_total: 1 }],
      total: 1, subtotal: 1, delivery_fee: 0, discount_total: 81999, exchange_rate: 1,
    }))
    equal([result.subtotal, result.delivery_fee, result.total], [82000, 2000, 84000], 'server totals')
  })
  await test('checkout_quote returns the same server prices without changing anything', async () => {
    const before = await stockOf(product.headphones.id)
    const quote = await rpc(null, 'checkout_quote', [{ product_id: product.headphones.id, quantity: 2 }], methods.upcountry)
    equal([quote.subtotal_original, quote.discount_total, quote.subtotal, quote.delivery_fee, quote.total, quote.all_available],
      [130000, 26000, 104000, 5000, 109000, true], 'quote')
    equal(await stockOf(product.headphones.id), before, 'stock untouched by a quote')
  })

  console.log('\nPromotions')
  await test('expired and switched-off promotions are not applied', async () => {
    await admin(`with p as (insert into public.promotions (name, discount_type, discount_value, starts_at, ends_at, is_active)
        values ('Expired', 'percentage', 50, now() - interval '10 days', now() - interval '1 day', true),
               ('Switched off', 'percentage', 50, now() - interval '1 day', now() + interval '1 day', false),
               ('Not started', 'percentage', 50, now() + interval '1 day', now() + interval '2 days', true) returning id)
      insert into public.promotion_products (promotion_id, product_id) select id, $1 from p`, [product.lamp.id])
    const quote = await rpc(null, 'checkout_quote', [{ product_id: product.lamp.id, quantity: 1 }], null)
    equal([quote.lines[0].unit_price, quote.discount_total, quote.lines[0].promotion_name], [38000, 0, null], 'lamp price')
  })
  await test('when several promotions are valid the best one is applied; a fixed discount never goes below zero', async () => {
    await admin(`with p as (insert into public.promotions (name, discount_type, discount_value, starts_at, ends_at)
        values ('Small', 'percentage', 5, now() - interval '1 day', now() + interval '1 day'),
               ('Fixed 5000', 'fixed', 5000, now() - interval '1 day', now() + interval '1 day') returning id)
      insert into public.promotion_products (promotion_id, product_id) select id, $1 from p`, [product.sunglasses.id])
    let quote = await rpc(null, 'checkout_quote', [{ product_id: product.sunglasses.id, quantity: 1 }], null)
    equal([quote.lines[0].unit_price, quote.lines[0].promotion_name], [17000, 'Fixed 5000'], 'best promotion')
    await admin(`update public.promotions set discount_value = 999999 where name = 'Fixed 5000'`)
    quote = await rpc(null, 'checkout_quote', [{ product_id: product.sunglasses.id, quantity: 1 }], null)
    equal(quote.lines[0].unit_price, 0, 'price floor')
    await admin(`update public.promotions set is_active = false where name in ('Small', 'Fixed 5000')`)
  })
  await test('order lines are immutable snapshots: later price changes do not alter past orders', async () => {
    await admin('update public.products set price = 99000 where id = $1', [product.watch.id])
    const [line] = await admin(`select i.unit_price from public.order_items i join public.orders o on o.id = i.order_id
      where o.order_number = $1 and i.product_id = $2`, [guestOrder.order_number, product.watch.id])
    equal(Number(line.unit_price), 82000, 'stored unit price')
    await rejects(() => admin('update public.order_items set unit_price = 1'), /order_items_are_immutable/, 'even a privileged update')
    await admin('update public.products set price = 82000 where id = $1', [product.watch.id])
  })

  console.log('\nCurrency')
  await test('a USD order records the exchange rate used and the converted total', async () => {
    const usd = await rpc(null, 'create_order', order({ currency: 'USD', items: [{ product_id: product.backpack.id, quantity: 1 }] }))
    equal([usd.currency, usd.exchange_rate, usd.total, usd.total_in_currency], ['USD', 1400, 56000, 40], 'USD order')
    await admin(`update public.store_settings set setting_value = '1450'::jsonb where setting_key = 'rwf_per_usd'`)
    const later = await rpc(null, 'create_order', order({ currency: 'USD', items: [{ product_id: product.backpack.id, quantity: 1 }] }))
    equal([later.exchange_rate, later.total_in_currency], [1450, 38.62], 'order after the rate changed')
    const [old] = await admin('select exchange_rate, total_in_currency from public.orders where order_number = $1', [usd.order_number])
    equal([Number(old.exchange_rate), Number(old.total_in_currency)], [1400, 40], 'earlier order keeps its own rate')
    await admin(`update public.store_settings set setting_value = '1400'::jsonb where setting_key = 'rwf_per_usd'`)
  })
  await test('a product priced in USD is converted to RWF with the stored rate', async () => {
    const [usdProduct] = await admin(`insert into public.products (name, slug, price, currency, stock_quantity)
      values ('Imported gadget', 'imported-gadget', 10, 'USD', 5) returning id`)
    const quote = await rpc(null, 'checkout_quote', [{ product_id: usdProduct.id, quantity: 2 }], null)
    equal([quote.lines[0].unit_price, quote.subtotal], [14000, 28000], 'converted price')
    await admin('delete from public.products where id = $1', [usdProduct.id])
  })

  console.log('\nStock validation')
  await test('ordering more than the available stock is refused and stock is unchanged', async () => {
    const before = await stockOf(product.backpack.id)
    const error = await rejects(() => rpc(null, 'create_order', order({ items: [{ product_id: product.backpack.id, quantity: before + 1 }] })),
      /stock_unavailable/, 'over-order')
    ok(String(error.detail).includes(product.backpack.id), 'error names the product')
    equal(await stockOf(product.backpack.id), before, 'stock')
  })
  await test('the last units can be bought once; the next customer is refused', async () => {
    const left = await stockOf(product.backpack.id)
    await rpc(null, 'create_order', order({ items: [{ product_id: product.backpack.id, quantity: left }] }))
    equal(await stockOf(product.backpack.id), 0, 'stock after selling out')
    await rejects(() => rpc(null, 'create_order', order({ items: [{ product_id: product.backpack.id, quantity: 1 }] })), /stock_unavailable/, 'sold out')
    const quote = await rpc(null, 'checkout_quote', [{ product_id: product.backpack.id, quantity: 1 }], null)
    equal([quote.all_available, quote.lines[0].is_available], [false, false], 'quote flags the sold-out line')
  })
  await test('a failed order changes nothing: no partial order, no partial stock deduction', async () => {
    const ordersBefore = (await admin('select count(*)::int as n from public.orders'))[0].n
    const watchBefore = await stockOf(product.watch.id)
    await rejects(() => rpc(null, 'create_order', order({
      items: [{ product_id: product.watch.id, quantity: 1 }, { product_id: product.backpack.id, quantity: 1 }],
    })), /stock_unavailable/, 'mixed cart with a sold-out product')
    equal((await admin('select count(*)::int as n from public.orders'))[0].n, ordersBefore, 'order count')
    equal(await stockOf(product.watch.id), watchBefore, 'stock of the in-stock product')
  })
  await test('inactive and unknown products are refused', async () => {
    await admin('update public.products set is_active = false where id = $1', [product.lamp.id])
    await rejects(() => rpc(null, 'create_order', order({ items: [{ product_id: product.lamp.id, quantity: 1 }] })), /stock_unavailable/, 'inactive product')
    await admin('update public.products set is_active = true where id = $1', [product.lamp.id])
    await rejects(() => rpc(null, 'create_order', order({ items: [{ product_id: key(), quantity: 1 }] })), /product_unavailable/, 'unknown id')
    await rejects(() => rpc(null, 'create_order', order({ items: [{ product_id: 'p1', quantity: 1 }] })), /product_unavailable/, 'demo id')
  })

  console.log('\nRequest validation')
  await test('malformed carts and customer details are refused', async () => {
    const bad = [
      [{ items: [] }, /cart_empty/],
      [{ items: [{ product_id: product.watch.id, quantity: 0 }] }, /invalid_quantity/],
      [{ items: [{ product_id: product.watch.id, quantity: -3 }] }, /invalid_quantity/],
      [{ items: [{ product_id: product.watch.id, quantity: 1.5 }] }, /invalid_quantity/],
      [{ items: [{ product_id: product.watch.id, quantity: 100 }] }, /invalid_quantity/],
      [{ items: [{ product_id: product.watch.id, quantity: 60 }, { product_id: product.watch.id, quantity: 60 }] }, /stock_unavailable/],
      [{ idempotency_key: 'not-a-uuid' }, /invalid_request/],
      [{ currency: 'EUR' }, /invalid_request/],
      [{ customer: { full_name: '', phone: '+250788123456' } }, /customer_name_required/],
      [{ customer: { full_name: 'Aline', phone: 'call me' } }, /customer_phone_invalid/],
      [{ customer: { full_name: 'Aline', phone: '+250788123456', email: 'not-an-email' } }, /customer_email_invalid/],
      [{ address: { ...kigaliAddress, sector: '' } }, /address_incomplete/],
      [{ address: { ...kigaliAddress, province: 'Atlantis' } }, /address_incomplete/],
      [{ address: { country: 'KE', city: 'Nairobi' }, delivery_method_id: methods.international }, /address_incomplete/],
      [{ payment_method: 'free' }, /payment_method_unavailable/],
      [{ delivery_method_id: 'nope' }, /delivery_method_invalid/],
    ]
    for (const [overrides, pattern] of bad) {
      await rejects(() => rpc(null, 'create_order', order(overrides)), pattern, JSON.stringify(overrides).slice(0, 70))
    }
  })

  console.log('\nDelivery and payment rules')
  await test('the delivery method must match the destination', async () => {
    await rejects(() => rpc(null, 'create_order', order({ address: { ...kigaliAddress, province: 'Northern Province', district: 'Musanze' } })),
      /delivery_method_invalid/, 'Kigali fee for an upcountry address')
    await rejects(() => rpc(null, 'create_order', order({ delivery_method_id: methods.upcountry })), /delivery_method_invalid/, 'upcountry method for Kigali')
    await rejects(() => rpc(null, 'create_order', order({ delivery_method_id: methods.international })), /delivery_method_invalid/, 'international method for Rwanda')
    const upcountry = await rpc(null, 'create_order', order({
      address: { ...kigaliAddress, province: 'Northern Province', district: 'Musanze', sector: 'Muhoza' }, delivery_method_id: methods.upcountry,
    }))
    equal(upcountry.delivery_fee, 5000, 'upcountry fee')
    await admin(`update public.delivery_methods set is_active = false where code = 'kigali'`)
    await rejects(() => rpc(null, 'create_order', order()), /delivery_method_invalid/, 'inactive delivery method')
    await admin(`update public.delivery_methods set is_active = true where code = 'kigali'`)
  })
  await test('payment methods that are not switched on cannot be used, and no order is created', async () => {
    await admin(`update public.store_settings set setting_value = 'false'::jsonb where setting_key = 'mtn_momo_enabled'`)
    const before = (await admin('select count(*)::int as n from public.orders'))[0].n
    await rejects(() => rpc(null, 'create_order', order({ payment_method: 'mtn_momo' })), /payment_method_unavailable/, 'MTN MoMo while disabled')
    await rejects(() => rpc(null, 'create_order', order({ payment_method: 'online_gateway' })), /payment_method_unavailable/, 'gateway while disabled')
    const abroad = { full_name: 'John Doe', phone: '+254 700 000000', country: 'KE', address_line: '12 Riverside Drive', city: 'Nairobi', postal_code: '00100' }
    await rejects(() => rpc(null, 'create_order', order({ address: abroad, delivery_method_id: methods.international })),
      /payment_method_unavailable/, 'Cash on Delivery for an international address')
    await admin(`update public.store_settings set setting_value = 'false'::jsonb where setting_key = 'cod_enabled'`)
    await rejects(() => rpc(null, 'create_order', order()), /payment_method_unavailable/, 'Cash on Delivery while disabled')
    await admin(`update public.store_settings set setting_value = 'true'::jsonb where setting_key = 'cod_enabled'`)
    equal((await admin('select count(*)::int as n from public.orders'))[0].n, before, 'order count')
  })
  await test('MoMo creates an unpaid order; a proof of payment never marks it paid, an admin does', async () => {
    await admin(`update public.store_settings set setting_value = 'true'::jsonb where setting_key = 'mtn_momo_enabled'`)
    const abroad = { full_name: 'John Doe', phone: '+254 700 000000', country: 'KE', address_line: '12 Riverside Drive', city: 'Nairobi' }
    const result = await rpc(null, 'create_order', order({
      customer: { full_name: 'John Doe', phone: '+254 700 000000' }, address: abroad,
      delivery_method_id: methods.international, payment_method: 'mtn_momo',
    }))
    equal([result.status, result.payment_method, result.payment_status, result.delivery_fee], ['pending', 'mtn_momo', 'pending', 60000], 'order')
    equal(result.address.country, 'KE', 'international address stored')

    // Proof of payment: only for the order's owner, only a file that was really uploaded to this order's folder.
    const file = `${result.order_number}/${key()}.jpg`
    const upload = (who, name) => as(who, (tx) => tx.query(`insert into storage.objects (bucket_id, name) values ('payment-proofs', $1)`, [name]))
    await rejects(() => rpc(null, 'submit_payment_proof', result.order_number, '+254 700 000000', file, 'TX123'), /invalid_request/, 'proof that was never uploaded')
    await upload(null, file)
    await rejects(() => rpc(null, 'submit_payment_proof', result.order_number, '0788999999', file, null), /order_not_found/, 'proof from someone who does not know the phone number')
    await rejects(() => rpc(bob, 'submit_payment_proof', result.order_number, '', file, null), /order_not_found/, 'proof from another customer')
    const other = `${guestOrder.order_number}/${key()}.jpg`
    await upload(null, other)
    await rejects(() => rpc(null, 'submit_payment_proof', result.order_number, '+254 700 000000', other, null), /invalid_request/, 'file from another order\'s folder')
    const after = await rpc(null, 'submit_payment_proof', result.order_number, '+254 700 000000', file, '  TX123  ')
    equal([after.payment_status, after.status, after.customer], ['processing', 'pending', null], 'after the proof: awaiting verification, not paid, no personal details returned to a guest')
    await rejects(() => rpc(null, 'submit_payment_proof', result.order_number, '+254 700 000000', file, null), /duplicate key/, 'same file twice')
    equal((await admin(`select count(*)::int as n from public.payments p join public.orders o on o.id = p.order_id where o.order_number = $1 and p.status = 'paid'`, [result.order_number]))[0].n, 0, 'payments marked paid by the proof')
    equal((await as(null, async (tx) => (await tx.query(`select count(*)::int as n from storage.objects where bucket_id = 'payment-proofs'`)).rows[0].n)), 0, 'visitors cannot list or open uploaded proofs')
    equal((await as(alice, async (tx) => (await tx.query(`select count(*)::int as n from storage.objects where bucket_id = 'payment-proofs'`)).rows[0].n)), 0, 'customers cannot list or open uploaded proofs')
    const seen = await as(adminUser, async (tx) => (await tx.query(`select pp.note, (select count(*)::int from storage.objects so where so.bucket_id = 'payment-proofs' and so.name = pp.file_path) as file from public.payment_proofs pp join public.orders o on o.id = pp.order_id where o.order_number = $1`, [result.order_number])).rows)
    equal(seen, [{ note: 'TX123', file: 1 }], 'admin sees the proof and its file')
    await as(adminUser, (tx) => tx.query(`update public.payments set status = 'paid' where order_id = (select id from public.orders where order_number = $1)`, [result.order_number]))
    await rejects(() => rpc(null, 'submit_payment_proof', result.order_number, '+254 700 000000', file, null), /already_paid/, 'proof after the order is paid')
  })

  console.log('\nDuplicate order protection')
  await test('re-submitting the same checkout returns the same order and deducts stock once', async () => {
    const payload = order({ items: [{ product_id: product.watch.id, quantity: 1 }] })
    const before = await stockOf(product.watch.id)
    const first = await rpc(null, 'create_order', payload)
    const second = await rpc(null, 'create_order', payload)
    const third = await rpc(null, 'create_order', { ...payload, items: [{ product_id: product.watch.id, quantity: 5 }] })
    equal([second.order_number, third.order_number], [first.order_number, first.order_number], 'order numbers')
    equal([first.duplicate, second.duplicate, third.duplicate], [false, true, true], 'duplicate flags')
    equal(await stockOf(product.watch.id), before - 1, 'stock deducted once')
    equal((await admin('select count(*)::int as n from public.orders where idempotency_key = $1', [payload.idempotency_key]))[0].n, 1, 'orders stored')
    equal((await admin(`select count(*)::int as n from public.payments p join public.orders o on o.id = p.order_id
      where o.idempotency_key = $1`, [payload.idempotency_key]))[0].n, 1, 'payments stored')
  })
  await test('someone else cannot use a known checkout key to read an order', async () => {
    const payload = order({ items: [{ product_id: product.watch.id, quantity: 1 }] })
    await rpc(alice, 'create_order', payload)
    await rejects(() => rpc(bob, 'create_order', payload), /invalid_request/, 'replay by another customer')
    await rejects(() => rpc(null, 'create_order', payload), /invalid_request/, 'replay by a guest')
  })

  console.log('\nCustomer accounts, order history and RLS')
  let aliceOrder
  await test('a signed-in customer order is linked to the account and uses the account email', async () => {
    aliceOrder = await rpc(alice, 'create_order', order({
      customer: { full_name: 'Alice Mukamana', phone: '0788000111', email: 'someone-else@example.com' },
      items: [{ product_id: product.lamp.id, quantity: 1 }],
    }))
    const [row] = await admin('select user_id, customer_email from public.orders where order_number = $1', [aliceOrder.order_number])
    equal([row.user_id, row.customer_email], [alice, 'alice@example.com'], 'owner and email')
  })
  await test('customers see only their own orders, items and payments', async () => {
    const count = (who, table) => as(who, async (tx) => (await tx.query(`select count(*)::int as n from public.${table}`)).rows[0].n)
    const total = async (table) => (await admin(`select count(*)::int as n from public.${table}`))[0].n
    ok((await total('orders')) > 2, 'several orders exist')
    equal([await count(alice, 'orders'), await count(alice, 'order_items'), await count(alice, 'payments')], [2, 2, 2], 'what Alice sees')
    equal([await count(bob, 'orders'), await count(bob, 'order_items'), await count(bob, 'payments')], [0, 0, 0], 'what Bob sees')
    equal(await count(adminUser, 'orders'), await total('orders'), 'what an admin sees')
    for (const table of ['orders', 'order_items', 'payments', 'carts', 'cart_items', 'customer_addresses']) {
      await rejects(() => count(null, table), /permission denied/, `anonymous read of ${table}`)
    }
  })
  await test('get_my_order returns full detail to the owner and nothing to anyone else', async () => {
    const mine = await rpc(alice, 'get_my_order', aliceOrder.order_number)
    equal([mine.order_number, mine.customer.email, mine.address.sector], [aliceOrder.order_number, 'alice@example.com', 'Kimironko'], 'owner view')
    equal(await rpc(bob, 'get_my_order', aliceOrder.order_number), null, 'other customer')
    await rejects(() => rpc(null, 'get_my_order', aliceOrder.order_number), /permission denied/, 'anonymous caller')
  })
  await test('customers cannot write orders, items, payments or stock directly', async () => {
    const [{ id: orderId }] = await admin('select id from public.orders where order_number = $1', [aliceOrder.order_number])
    await rejects(() => as(alice, (tx) => tx.query(`insert into public.orders (order_number) values ('X')`)), /permission denied/, 'insert order')
    await rejects(() => as(alice, (tx) => tx.query(`insert into public.order_items (order_id, product_name, quantity, unit_original_price, unit_price, unit_discount, line_total)
      values ($1, 'x', 1, 0, 0, 0, 0)`, [orderId])), /permission denied/, 'insert order item')
    await rejects(() => as(alice, (tx) => tx.query(`insert into public.payments (order_id, method, status, amount) values ($1, 'cash_on_delivery', 'paid', 0)`, [orderId])), /permission denied/, 'insert payment')
    await rejects(() => as(alice, (tx) => tx.query(`update public.orders set total = 1 where id = $1`, [orderId])), /permission denied/, 'change order total')
    await rejects(() => as(alice, (tx) => tx.query(`delete from public.orders where id = $1`, [orderId])), /permission denied/, 'delete order')
    equal((await as(alice, (tx) => tx.query(`update public.orders set status = 'delivered' where id = $1`, [orderId]))).affectedRows, 0, 'own status change')
    equal((await as(alice, (tx) => tx.query(`update public.payments set status = 'paid', paid_at = now() where order_id = $1`, [orderId]))).affectedRows, 0, 'mark own payment paid')
    equal((await as(alice, (tx) => tx.query(`update public.products set stock_quantity = 1000, price = 1 where id = $1`, [product.lamp.id]))).affectedRows, 0, 'change stock or price')
    const [row] = await admin(`select o.status, p.status as payment_status from public.orders o join public.payments p on p.order_id = o.id where o.id = $1`, [orderId])
    equal([row.status, row.payment_status], ['pending', 'pending'], 'order and payment unchanged')
  })
  await test('internal pricing and order helpers are not callable through the API', async () => {
    const [{ id: orderId }] = await admin('select id from public.orders where order_number = $1', [guestOrder.order_number])
    for (const who of [null, bob]) {
      await rejects(() => as(who, (tx) => tx.query('select public._order_view($1, true)', [orderId])), /permission denied/, '_order_view')
      await rejects(() => as(who, (tx) => tx.query(`select * from public._priced_items('[]'::jsonb)`)), /permission denied/, '_priced_items')
      await rejects(() => as(who, (tx) => tx.query(`select public._setting_enabled('cod_enabled')`)), /permission denied/, '_setting_enabled')
    }
    await rejects(() => rpc(null, 'sync_cart', []), /permission denied/, 'sync_cart as anonymous')
  })

  console.log('\nGuest order tracking')
  await test('order number + checkout phone or email returns a reduced view', async () => {
    for (const contact of ['+250 788 123 456', '0788123456', '788123456', '250788123456', 'aline@example.com', ' ALINE@example.com ']) {
      const view = await rpc(null, 'get_order_for_guest', guestOrder.order_number, contact)
      ok(view, `match for "${contact}"`)
      equal([view.order_number, view.status, view.total, view.items.length], [guestOrder.order_number, 'pending', 188000, 2], `view for "${contact}"`)
      equal([view.customer, view.address], [null, { city: null, country: 'RW', district: 'Gasabo' }], 'no contact details or street-level address')
    }
    const lower = await rpc(null, 'get_order_for_guest', ` ${guestOrder.order_number.toLowerCase()} `, '0788123456')
    equal(lower.order_number, guestOrder.order_number, 'order number is case- and space-insensitive')
  })
  await test('a wrong phone, wrong email or wrong order number reveals nothing', async () => {
    for (const [number, contact] of [
      [guestOrder.order_number, '0788123457'], [guestOrder.order_number, '123456'], [guestOrder.order_number, ''],
      [guestOrder.order_number, 'other@example.com'], [guestOrder.order_number, '@'], [guestOrder.order_number, null],
      ['RM-000000-0000000000', '0788123456'], ['', '0788123456'], [null, '0788123456'],
    ]) {
      equal(await rpc(null, 'get_order_for_guest', number, contact), null, `lookup ${number} / ${contact}`)
    }
  })

  console.log('\nSaved carts')
  await test('a signed-in cart is saved, capped by stock and private', async () => {
    const saved = await rpc(alice, 'sync_cart', [
      { product_id: product.sunglasses.id, quantity: 2 },
      { product_id: product.lamp.id, quantity: 9999 },          // capped to stock
      { product_id: key(), quantity: 1 },                        // unknown product dropped
      { product_id: 'p1', quantity: 1 },                         // demo id dropped
      { product_id: product.watch.id, quantity: 'abc' },         // invalid quantity dropped
    ])
    const lampStock = await stockOf(product.lamp.id)
    equal(saved.map((l) => l.quantity).sort((a, b) => a - b), [2, lampStock].sort((a, b) => a - b), 'saved quantities')
    equal(saved.map((l) => l.product_id).sort(), [product.sunglasses.id, product.lamp.id].sort(), 'saved products')
    const read = (who) => as(who, async (tx) => (await tx.query('select product_id, quantity from public.cart_items order by quantity')).rows)
    equal((await read(alice)).length, 2, 'Alice reads her cart')
    equal((await read(bob)).length, 0, 'Bob cannot read it')
    await rejects(() => as(alice, (tx) => tx.query(`update public.cart_items set quantity = 50`)), /permission denied/, 'direct cart write')
  })
  await test('ordered products leave the saved cart; other products stay', async () => {
    await rpc(alice, 'create_order', order({ customer: { full_name: 'Alice', phone: '0788000111' }, items: [{ product_id: product.sunglasses.id, quantity: 2 }] }))
    const rows = await as(alice, async (tx) => (await tx.query('select product_id from public.cart_items')).rows)
    equal(rows.map((r) => r.product_id), [product.lamp.id], 'remaining cart')
    equal(await rpc(alice, 'sync_cart', []), [], 'cart can be emptied')
  })

  console.log('\nCustomer addresses')
  await test('customers manage their own addresses; only one default; others cannot see them', async () => {
    const insert = (who, a) => as(who, async (tx) => (await tx.query(
      `insert into public.customer_addresses (full_name, phone, country, province, district, sector, cell, village, address_line, city, is_default)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id, user_id`,
      [a.full_name, a.phone, a.country, a.province ?? null, a.district ?? null, a.sector ?? null, a.cell ?? null, a.village ?? null, a.address_line ?? null, a.city ?? null, a.is_default ?? false])).rows[0])
    const home = await insert(alice, { ...kigaliAddress, is_default: true })
    equal(home.user_id, alice, 'owner is taken from the session')
    const work = await insert(alice, { ...kigaliAddress, district: 'Nyarugenge', sector: 'Nyamirambo', is_default: true })
    const abroad = await insert(alice, { full_name: 'Alice', phone: '+1 202 555 0100', country: 'US', address_line: '1 Main St', city: 'Boston' })
    ok(abroad.id, 'international address accepted')
    const defaults = await admin('select id from public.customer_addresses where user_id = $1 and is_default', [alice])
    equal(defaults.map((d) => d.id), [work.id], 'single default address')
    equal((await as(bob, async (tx) => (await tx.query('select id from public.customer_addresses')).rows)).length, 0, 'Bob sees none')
    equal((await as(bob, (tx) => tx.query(`update public.customer_addresses set full_name = 'x' where id = $1`, [home.id]))).affectedRows, 0, 'Bob cannot edit')
    equal((await as(bob, (tx) => tx.query(`delete from public.customer_addresses where id = $1`, [home.id]))).affectedRows, 0, 'Bob cannot delete')
    await rejects(() => as(bob, (tx) => tx.query(
      `insert into public.customer_addresses (user_id, full_name, phone, country, province, district, sector) values ($1,'Bob','0788000222','RW','Kigali City','Gasabo','Remera')`, [alice])),
      /row-level security/, 'insert for another customer')
    await rejects(() => insert(alice, { ...kigaliAddress, sector: null }), /rwanda_address_complete/, 'Rwanda address without sector')
    await rejects(() => insert(alice, { full_name: 'Alice', phone: '+1 202 555 0100', country: 'US', city: 'Boston' }), /international_address_complete/, 'international address without street')
    equal((await as(alice, (tx) => tx.query(`delete from public.customer_addresses where id = $1`, [abroad.id]))).affectedRows, 1, 'owner can delete')
  })

  console.log('\nOrder status (admin)')
  await test('admin moves an order through the statuses; cancelling restores stock and closes the payment', async () => {
    const before = await stockOf(product.lamp.id)
    const placed = await rpc(null, 'create_order', order({ items: [{ product_id: product.lamp.id, quantity: 3 }] }))
    equal(await stockOf(product.lamp.id), before - 3, 'stock after order')
    const setStatus = (who, status) => as(who, (tx) => tx.query(`update public.orders set status = $1 where order_number = $2`, [status, placed.order_number]))
    for (const status of ['confirmed', 'processing', 'shipped']) equal((await setStatus(adminUser, status)).affectedRows, 1, `admin sets ${status}`)
    equal(await stockOf(product.lamp.id), before - 3, 'stock unchanged by normal status changes')
    await setStatus(adminUser, 'cancelled')
    equal(await stockOf(product.lamp.id), before, 'stock restored on cancellation')
    const [row] = await admin(`select o.status, p.status as payment_status from public.orders o join public.payments p on p.order_id = o.id where o.order_number = $1`, [placed.order_number])
    equal([row.status, row.payment_status], ['cancelled', 'cancelled'], 'cancelled order and payment')
    await rejects(() => setStatus(adminUser, 'pending'), /cancelled_order_cannot_be_reopened/, 'reopen cancelled order')
    await setStatus(adminUser, 'cancelled')
    equal(await stockOf(product.lamp.id), before, 'cancelling twice does not add stock twice')
    await rejects(() => as(adminUser, (tx) => tx.query(`update public.orders set total = 1 where order_number = $1`, [placed.order_number])), /permission denied/, 'admin cannot rewrite totals through the API')
  })

  console.log('\nAdmin dashboard permissions')
  await test('admin reads every order with customer details; status and payment changes are audited', async () => {
    const placed = await rpc(null, 'create_order', order({ items: [{ product_id: product.lamp.id, quantity: 1 }] }))
    const seen = await as(adminUser, async (tx) => (await tx.query(
      `select o.customer_phone, (select count(*)::int from public.order_items i where i.order_id = o.id) as lines,
              (select p.status from public.payments p where p.order_id = o.id) as payment_status
       from public.orders o where o.order_number = $1`, [placed.order_number])).rows[0])
    equal(seen, { customer_phone: '+250 788 123 456', lines: 1, payment_status: 'pending' }, 'admin view of a guest order')
    await as(adminUser, (tx) => tx.query(`update public.orders set status = 'delivered', admin_notes = 'Left with the guard' where order_number = $1`, [placed.order_number]))
    const paid = await as(adminUser, (tx) => tx.query(
      `update public.payments set status = 'paid' where order_id = (select id from public.orders where order_number = $1)`, [placed.order_number]))
    equal(paid.affectedRows, 1, 'admin records the cash payment')
    const [payment] = await admin(`select p.status, p.paid_at is not null as has_paid_at from public.payments p join public.orders o on o.id = p.order_id where o.order_number = $1`, [placed.order_number])
    equal(payment, { status: 'paid', has_paid_at: true }, 'payment row')
    const receipt = await rpc(null, 'get_order_for_guest', placed.order_number, '+250 788 123 456')
    ok(receipt.payment_status === 'paid' && !Number.isNaN(Date.parse(receipt.paid_at)), 'the customer\'s view of the order carries the payment date for the receipt')
    const log = await admin(`select action, actor_id, details ->> 'to' as to_status from public.audit_logs where entity_id = $1 order by created_at, action`, [placed.order_number])
    equal(log, [{ action: 'order_status_changed', actor_id: adminUser, to_status: 'delivered' }, { action: 'payment_status_changed', actor_id: adminUser, to_status: 'paid' }], 'audit trail')
    equal((await as(alice, async (tx) => (await tx.query('select count(*)::int as n from public.audit_logs')).rows[0].n)), 0, 'customers cannot read the audit trail')
  })
  await test('a payment cannot be recorded against a cancelled order', async () => {
    const placed = await rpc(null, 'create_order', order({ items: [{ product_id: product.lamp.id, quantity: 1 }] }))
    await as(adminUser, (tx) => tx.query(`update public.orders set status = 'cancelled' where order_number = $1`, [placed.order_number]))
    await rejects(() => as(adminUser, (tx) => tx.query(
      `update public.payments set status = 'paid' where order_id = (select id from public.orders where order_number = $1)`, [placed.order_number])),
      /order_is_cancelled/, 'pay a cancelled order')
  })
  await test('admin manages products, promotions, delivery fees and settings; customers and visitors cannot', async () => {
    const write = (who) => as(who, async (tx) => {
      const created = await tx.query(`insert into public.products (name, slug, price, stock_quantity) values ('Test item', 'test-item-' || gen_random_uuid(), 1000, 3) returning id`)
      await tx.query(`update public.products set price = 1200, stock_quantity = 5, is_active = false where id = $1`, [created.rows[0].id])
      const promo = await tx.query(`insert into public.promotions (name, discount_type, discount_value, starts_at, ends_at) values ('Admin test', 'percentage', 10, now(), now() + interval '1 day') returning id`)
      await tx.query(`insert into public.promotion_products (promotion_id, product_id) values ($1, $2)`, [promo.rows[0].id, created.rows[0].id])
      await tx.query(`update public.delivery_methods set fee = fee where code = 'kigali'`)
      await tx.query(`update public.store_settings set setting_value = '1400'::jsonb where setting_key = 'rwf_per_usd'`)
      await tx.query(`delete from public.promotions where id = $1`, [promo.rows[0].id])
      await tx.query(`delete from public.products where id = $1`, [created.rows[0].id])
      return true
    })
    equal(await write(adminUser), true, 'admin writes')
    await rejects(() => write(alice), /row-level security/, 'customer writes')
    await rejects(() => write(null), /permission denied/, 'visitor writes')
    const hidden = await as(alice, async (tx) => (await tx.query(`select count(*)::int as n from public.store_settings where setting_key = 'default_currency'`)).rows[0].n)
    equal(hidden, 0, 'customers cannot read non-public settings')
  })

  console.log('\nChat and automatic assistant')
  const guestToken = key() + key()
  const thread = async (who, token) => (await rpc(who, 'chat_fetch', token, 0)).messages.map((m) => [m.sender, m.body])
  await test('a guest starts a chat, the assistant answers from live store data', async () => {
    await rejects(() => rpc(null, 'chat_send', guestToken, 'hello'), /chat_not_started/, 'message before starting')
    await rejects(() => rpc(null, 'chat_open', 'short', 'Aline', null, 'en'), /invalid_request/, 'weak guest secret')
    await rejects(() => rpc(null, 'chat_open', guestToken, '', null, 'en'), /customer_name_required/, 'no name')
    const opened = await rpc(null, 'chat_open', guestToken, 'Aline', '0788123456', 'en')
    equal([opened.messages.length, opened.messages[0].sender], [1, 'assistant'], 'welcome message')
    ok(opened.messages[0].body.includes('Hello Aline'), 'welcome uses the name')
    await rpc(null, 'chat_send', guestToken, 'How can I pay?')
    await rpc(null, 'chat_send', guestToken, 'What are your delivery fees?')
    await rpc(null, 'chat_send', guestToken, `Where is my order ${guestOrder.order_number.toLowerCase()}?`)
    await rpc(null, 'chat_send', guestToken, 'Where is order RM-000000-0000000000')
    await rpc(null, 'chat_send', guestToken, 'Do you sell coffee machines in red?')
    await rpc(null, 'chat_send', guestToken, 'And in green?')
    const replies = (await thread(null, guestToken)).filter(([sender]) => sender === 'assistant').map(([, body]) => body)
    ok(replies[1].includes('0781425110') && replies[1].includes('488852') && replies[1].includes('Isaie Uwiragiye'), 'payment answer has the MoMo number, name and code')
    ok(replies[2].includes('Kigali delivery: 2,000 RWF') && replies[2].includes('5,000 RWF'), 'delivery answer lists the real fees')
    ok(replies[3].includes(guestOrder.order_number) && /pending confirmation/.test(replies[3]), 'order status for the customer\'s own order')
    ok(replies[4].includes('could not match'), 'unknown order number is not revealed')
    ok(replies[5].includes('passed your message to our team'), 'hands over to a person when it has no answer')
    equal(replies.length, 6, 'the hand-over message is not repeated after every message')
  })
  await test('the assistant only reveals an order to its owner', async () => {
    const stranger = key() + key()
    await rpc(null, 'chat_open', stranger, 'Someone', '0788999999', 'en')
    await rpc(null, 'chat_send', stranger, `status of ${guestOrder.order_number}`)
    const reply = (await thread(null, stranger)).at(-1)[1]
    ok(reply.includes('could not match') && !reply.includes('pending'), 'no status for a stranger')
    equal(await rpc(null, 'chat_fetch', key() + key(), 0), null, 'another secret sees no conversation')
  })
  await test('admin sees conversations and replies; the assistant steps back while an admin is answering', async () => {
    const list = await as(adminUser, async (tx) => (await tx.query('select id, customer_name, unread_for_admin from public.chat_conversations order by created_at')).rows)
    equal([list.length, list[0].customer_name, list[0].unread_for_admin], [2, 'Aline', 6], 'conversations with unread counts')
    equal((await as(bob, async (tx) => (await tx.query('select count(*)::int as n from public.chat_conversations')).rows[0].n)), 0, 'customers cannot read other conversations')
    await rejects(() => as(null, (tx) => tx.query('select 1 from public.chat_messages')), /permission denied/, 'visitors cannot read messages directly')
    await rejects(() => rpc(bob, 'chat_admin_reply', list[0].id, 'hi'), /not_authorized/, 'reply as a customer')
    await rejects(() => as(bob, (tx) => tx.query(`insert into public.chat_messages (conversation_id, sender, body) values ($1, 'admin', 'fake')`, [list[0].id])), /permission denied/, 'forged admin message')
    await rpc(adminUser, 'chat_admin_reply', list[0].id, 'Hello Aline, we have red ones in stock.')
    equal((await admin('select unread_for_admin from public.chat_conversations where id = $1', [list[0].id]))[0].unread_for_admin, 0, 'unread count cleared by the reply')
    await rpc(null, 'chat_send', guestToken, 'How can I pay?')
    const tail = (await thread(null, guestToken)).slice(-2)
    equal(tail.map(([sender]) => sender), ['admin', 'customer'], 'no automatic reply while the admin is in the conversation')
    await admin(`update public.chat_conversations set last_admin_reply_at = now() - interval '10 minutes' where id = $1`, [list[0].id])
    await rpc(null, 'chat_send', guestToken, 'How can I pay?')
    equal((await thread(null, guestToken)).at(-1)[0], 'assistant', 'the assistant answers again once the admin has been away')
    await admin(`update public.store_settings set setting_value = 'false'::jsonb where setting_key = 'chat_assistant_enabled'`)
    await rpc(null, 'chat_send', guestToken, 'How can I pay?')
    equal((await thread(null, guestToken)).at(-1)[0], 'customer', 'no automatic replies when the assistant is switched off')
    await admin(`update public.store_settings set setting_value = 'true'::jsonb where setting_key = 'chat_assistant_enabled'`)
  })
  await test('signed-in customers get one conversation tied to their account, in their language', async () => {
    const opened = await rpc(alice, 'chat_open', null, null, null, 'rw')
    ok(opened.messages[0].body.startsWith('Muraho'), 'Kinyarwanda welcome')
    await rpc(alice, 'chat_send', null, 'Nishyura nte?')
    ok((await thread(alice, null)).at(-1)[1].includes('MTN MoMo'), 'Kinyarwanda payment answer')
    await rpc(alice, 'chat_open', null, null, null, 'en')
    equal((await admin('select count(*)::int as n from public.chat_conversations where user_id = $1', [alice]))[0].n, 1, 'conversations for the account')
    equal(await rpc(bob, 'chat_fetch', null, 0), null, 'another customer has no access to it')
  })

  console.log('\nProduct options (size, storage, weight...)')
  let phone
  await test('an option changes the price on the server; a promotion applies to the price with the option', async () => {
    ;[phone] = await admin(`insert into public.products (name, slug, price, stock_quantity, options) values ('Test Phone', 'test-phone', 200000, 5, $1::jsonb) returning id`, [JSON.stringify([
      { name: 'Storage', values: [{ label: '128GB' }, { label: '256GB', price_delta: 60000 }] },
      { name: 'Colour', values: [{ label: 'Black' }, { label: 'Blue' }] },
    ])])
    await admin(`with p as (insert into public.promotions (name, discount_type, discount_value, starts_at, ends_at) values ('Phone week', 'percentage', 10, now() - interval '1 day', now() + interval '1 day') returning id)
      insert into public.promotion_products (promotion_id, product_id) select id, $1 from p`, [phone.id])
    const quote = await rpc(null, 'checkout_quote', [
      { product_id: phone.id, quantity: 1, options: { Storage: '256GB', Colour: 'Blue' } },
      { product_id: phone.id, quantity: 2, options: { Storage: '128GB', Colour: 'Black' } },
    ], null)
    const big = quote.lines.find((line) => line.options.Storage === '256GB'), small = quote.lines.find((line) => line.options.Storage === '128GB')
    equal([big.unit_original_price, big.unit_price, big.quantity, small.unit_original_price, small.unit_price, small.quantity], [260000, 234000, 1, 200000, 180000, 2], 'prices per option')
    equal([quote.subtotal_original, quote.subtotal, quote.all_available, quote.missing_products], [660000, 594000, true, 0], 'quote totals')
  })
  await test('every option must be chosen with a value that exists; a browser cannot invent an option or its price', async () => {
    for (const [options, label] of [[undefined, 'no options'], [{ Storage: '256GB' }, 'one group missing'], [{ Storage: '1TB', Colour: 'Blue' }, 'value that does not exist'], [{ Storage: { label: '256GB' }, Colour: 'Blue' }, 'wrong shape']]) {
      const quote = await rpc(null, 'checkout_quote', [{ product_id: phone.id, quantity: 1, options }], null)
      equal([quote.all_available, quote.lines[0].options_valid], [false, false], `quote with ${label}`)
      await rejects(() => rpc(null, 'create_order', order({ items: [{ product_id: phone.id, quantity: 1, options }] })), /option_required/, `order with ${label}`)
    }
    const cheat = await rpc(null, 'checkout_quote', [{ product_id: phone.id, quantity: 1, options: { Storage: '256GB', Colour: 'Blue', price_delta: -999999, Free: 'yes' }, price_delta: -999999 }], null)
    equal([cheat.lines[0].unit_original_price, cheat.lines[0].options], [260000, { Colour: 'Blue', Storage: '256GB' }], 'extra keys are ignored')
    const plain = await rpc(null, 'checkout_quote', [{ product_id: product.watch.id, quantity: 1, options: { Size: 'XL' } }], null)
    equal([plain.lines[0].options_valid, plain.lines[0].options, plain.all_available], [true, {}, true], 'a product without options ignores any choice sent')
  })
  await test('the order stores the chosen options; stock is shared by all options of the product', async () => {
    await rejects(() => rpc(null, 'create_order', order({ items: [
      { product_id: phone.id, quantity: 3, options: { Storage: '256GB', Colour: 'Blue' } },
      { product_id: phone.id, quantity: 3, options: { Storage: '128GB', Colour: 'Black' } },
    ] })), /stock_unavailable/, '3 + 3 of a product with 5 in stock')
    const placed = await rpc(null, 'create_order', order({ items: [
      { product_id: phone.id, quantity: 1, options: { Colour: 'Blue', Storage: '256GB' } },
      { product_id: phone.id, quantity: 1, options: { Storage: '256GB', Colour: 'Blue' } },   // same choice, written in another order
      { product_id: phone.id, quantity: 2, options: { Storage: '128GB', Colour: 'Black' } },
    ] }))
    equal(placed.items.map((item) => [item.selected_options, item.quantity, item.unit_price, item.line_total]).sort((a, b) => a[2] - b[2]),
      [[{ Colour: 'Black', Storage: '128GB' }, 2, 180000, 360000], [{ Colour: 'Blue', Storage: '256GB' }, 2, 234000, 468000]], 'order lines with their options')
    equal([placed.subtotal, placed.total], [828000, 830000], 'order totals')
    equal(await stockOf(phone.id), 1, 'stock deducted once per unit across both options')
    await as(adminUser, (tx) => tx.query(`update public.orders set status = 'cancelled' where order_number = $1`, [placed.order_number]))
    equal(await stockOf(phone.id), 5, 'cancelling returns all units')
  })
  await test('saved carts keep the chosen options', async () => {
    const saved = await rpc(alice, 'sync_cart', [
      { product_id: phone.id, quantity: 1, options: { Storage: '256GB', Colour: 'Blue' } },
      { product_id: phone.id, quantity: 2, options: { Storage: '128GB', Colour: 'Black' } },
      { product_id: product.watch.id, quantity: 1 },
    ])
    equal(saved.map((line) => [line.options.Storage ?? null, line.quantity]).sort((a, b) => a[1] - b[1] || String(a[0]).localeCompare(String(b[0]))), [['256GB', 1], [null, 1], ['128GB', 2]], 'saved lines')
    await rpc(alice, 'create_order', order({ customer: { full_name: 'Alice', phone: '0788000111' }, items: [{ product_id: phone.id, quantity: 1, options: { Storage: '256GB', Colour: 'Blue' } }] }))
    equal((await as(alice, async (tx) => (await tx.query('select product_id from public.cart_items')).rows)).map((row) => row.product_id), [product.watch.id], 'ordered product leaves the saved cart')
    await rpc(alice, 'sync_cart', [])
  })
  await test('only well-formed option definitions can be saved on a product', async () => {
    const save = (who, options) => as(who, (tx) => tx.query(`update public.products set options = $1::jsonb where id = $2`, [JSON.stringify(options), phone.id]))
    for (const bad of [{ name: 'Size' }, [{ name: '', values: [{ label: 'M' }] }], [{ name: 'Size', values: [] }], [{ name: 'Size', values: [{ label: 'M', price_delta: 'free' }] }], [{ name: 'Size', values: ['M'] }]]) {
      await rejects(() => save(adminUser, bad), /products_options_valid/, `definition ${JSON.stringify(bad).slice(0, 50)}`)
    }
    equal((await save(adminUser, [{ name: 'Size', values: [{ label: 'M' }, { label: 'L', price_delta: 2000 }] }])).affectedRows, 1, 'admin saves a valid definition')
    equal((await save(alice, [])).affectedRows, 0, 'customers cannot change options')
    await admin(`update public.products set is_active = false where id = $1`, [phone.id])
    await admin(`update public.promotions set is_active = false where name = 'Phone week'`)
  })

  console.log('\nPublic catalogue')
  await test('visitors and customers can read the catalogue (categories, products, images, promotions)', async () => {
    for (const who of [null, alice]) {
      const counts = await as(who, async (tx) => {
        const n = async (table) => (await tx.query(`select count(*)::int as n from public.${table}`)).rows[0].n
        return { categories: await n('categories'), products: await n('products'), images: await n('product_images'), promotions: await n('promotions'), links: await n('promotion_products') }
      })
      ok(counts.categories >= 18 && counts.products >= 8 && counts.images > 0 && counts.promotions > 0 && counts.links > 0, `catalogue visible to ${who ? 'a customer' : 'a visitor'}: ${JSON.stringify(counts)}`)
    }
    await admin(`update public.products set is_active = false where id = $1`, [product.sunglasses.id])
    const hidden = await as(null, async (tx) => (await tx.query(`select count(*)::int as n from public.products where id = $1`, [product.sunglasses.id])).rows[0].n)
    equal(hidden, 0, 'inactive products stay hidden from visitors')
    equal(await as(adminUser, async (tx) => (await tx.query(`select count(*)::int as n from public.products where id = $1`, [product.sunglasses.id])).rows[0].n), 1, 'admins still see inactive products')
    await admin(`update public.products set is_active = true where id = $1`, [product.sunglasses.id])
  })

  console.log('\nPublic checkout configuration')
  await test('visitors can read delivery methods and payment switches, but not inactive methods', async () => {
    const visible = await as(null, async (tx) => (await tx.query('select code from public.delivery_methods order by sort_order')).rows.map((r) => r.code))
    equal(visible, ['kigali', 'upcountry', 'international'], 'delivery methods')
    await admin(`update public.delivery_methods set is_active = false where code = 'international'`)
    equal((await as(null, async (tx) => (await tx.query('select code from public.delivery_methods')).rows)).length, 2, 'inactive method hidden')
    await admin(`update public.delivery_methods set is_active = true where code = 'international'`)
    const settings = await as(null, async (tx) => (await tx.query(`select setting_key, setting_value from public.store_settings where setting_key like '%_enabled' order by 1`)).rows)
    equal(settings.map((s) => [s.setting_key, s.setting_value]), [['cod_enabled', true], ['mtn_momo_enabled', true], ['online_gateway_enabled', false]], 'payment switches')
    await rejects(() => as(null, (tx) => tx.query(`update public.delivery_methods set fee = 0`)), /permission denied/, 'visitor changes a fee')
    equal((await as(alice, (tx) => tx.query(`update public.delivery_methods set fee = 0`))).affectedRows, 0, 'customer changes a fee')
  })

  console.log('\nReport, visits and ratings')
  await test('visits are counted once per visitor per day and cannot be read directly', async () => {
    const before = (await admin('select count(*)::int as n from public.site_visits'))[0].n
    const visitor = key(), other = key()
    await rpc(null, 'record_visit', visitor)
    await rpc(null, 'record_visit', visitor)
    await rpc(alice, 'record_visit', visitor)
    await rpc(null, 'record_visit', other)
    equal((await admin('select count(*)::int as n from public.site_visits'))[0].n, before + 2, 'two visitors, one row each')
    equal((await admin('select user_id from public.site_visits where visitor_id = $1', [visitor]))[0].user_id, alice, 'the visit is linked to the account once the visitor signs in')
    await rejects(() => as(null, (tx) => tx.query('select * from public.site_visits')), /permission denied/, 'visitor reads visits')
    await rejects(() => as(alice, (tx) => tx.query('select * from public.site_visits')), /permission denied/, 'customer reads visits')
  })
  await test('anyone can rate the store; ratings are validated, limited and only admins read them', async () => {
    const visitor = key()
    await rpc(null, 'submit_rating', 5, '  Fast delivery!  ', 'order', visitor)
    await rpc(alice, 'submit_rating', 3, '', 'something-else', visitor)
    const stored = await admin('select rating, comment, context, user_id from public.site_ratings where visitor_id = $1 order by rating desc', [visitor])
    equal(stored, [{ rating: 5, comment: 'Fast delivery!', context: 'order', user_id: null }, { rating: 3, comment: null, context: 'visit', user_id: alice }], 'stored ratings')
    await rejects(() => rpc(null, 'submit_rating', 6, null, 'visit', visitor), /rating_invalid/, 'six stars')
    await rejects(() => rpc(null, 'submit_rating', 0, null, 'visit', visitor), /rating_invalid/, 'zero stars')
    for (let n = 0; n < 3; n += 1) await rpc(null, 'submit_rating', 4, null, 'visit', visitor)
    await rejects(() => rpc(null, 'submit_rating', 4, null, 'visit', visitor), /rating_limit/, 'sixth rating in a day')
    await rejects(() => as(null, (tx) => tx.query('select * from public.site_ratings')), /permission denied/, 'visitor reads ratings')
    equal((await as(alice, (tx) => tx.query('select * from public.site_ratings'))).rows.length, 0, 'customer reads ratings')
    ok((await as(adminUser, (tx) => tx.query('select * from public.site_ratings'))).rows.length >= 5, 'admin reads ratings')
    await rejects(() => as(alice, (tx) => tx.query('insert into public.site_ratings (rating) values (5)')), /permission denied/, 'direct insert')
  })
  await test('cost prices are private to admins', async () => {
    await rejects(() => as(null, (tx) => tx.query('select * from public.product_costs')), /permission denied/, 'visitor reads costs')
    equal((await as(alice, (tx) => tx.query('select * from public.product_costs'))).rows.length, 0, 'customer reads costs')
    await rejects(() => as(alice, (tx) => tx.query('insert into public.product_costs (product_id, cost_price) values ($1, 1)', [product.lamp.id])), /row-level security/, 'customer sets a cost')
    await as(adminUser, (tx) => tx.query('insert into public.product_costs (product_id, cost_price) values ($1, 30000) on conflict (product_id) do update set cost_price = excluded.cost_price', [product.lamp.id]))
    equal((await as(adminUser, (tx) => tx.query('select cost_price::float as c from public.product_costs where product_id = $1', [product.lamp.id]))).rows[0].c, 30000, 'admin saved the cost')
  })
  await test('the report is for admins only and its numbers match the orders', async () => {
    await rejects(() => rpc(null, 'admin_report', null, null), /permission denied|not_authorized/, 'visitor asks for the report')
    await rejects(() => rpc(alice, 'admin_report', null, null), /not_authorized/, 'customer asks for the report')
    const report = await rpc(adminUser, 'admin_report', null, null)
    const [truth] = await admin(`select
        (select count(*)::int from public.orders where status <> 'cancelled') as orders,
        (select coalesce(sum(i.quantity), 0)::int from public.order_items i join public.orders o on o.id = i.order_id where o.status <> 'cancelled') as items,
        (select coalesce(sum(total), 0)::float from public.orders where status <> 'cancelled') as total,
        (select coalesce(sum(p.amount), 0)::float from public.payments p join public.orders o on o.id = p.order_id where p.status = 'paid' and o.status <> 'cancelled') as paid,
        (select coalesce(sum(i.line_total - 30000 * i.quantity), 0)::float from public.order_items i join public.orders o on o.id = i.order_id where o.status <> 'cancelled' and i.product_id = $1) as lamp_profit,
        (select coalesce(sum(i.quantity), 0)::int from public.order_items i join public.orders o on o.id = i.order_id where o.status <> 'cancelled' and i.product_id is distinct from $1) as without_cost,
        (select count(*)::int from public.profiles where role = 'customer') as customers,
        (select count(*)::int from public.site_visits) as visits,
        (select count(*)::int from public.site_ratings) as ratings`, [product.lamp.id])
    ok(truth.orders > 0 && truth.items > 0 && truth.lamp_profit !== 0, 'the test data has orders to report on')
    equal([report.orders, Number(report.items_sold), Number(report.total_amount), Number(report.amount_paid), Number(report.profit), Number(report.items_without_cost), report.customers_total, report.visits, report.ratings_count],
      [truth.orders, truth.items, truth.total, truth.paid, truth.lamp_profit, truth.without_cost, truth.customers, truth.visits, truth.ratings], 'report totals')
    equal(report.products.reduce((sum, row) => sum + row.quantity, 0), truth.items, 'the product list adds up to the items sold')
    const lamp = report.products.find((row) => row.name === 'Modern Desk Lamp')
    ok(lamp && Number(lamp.profit) === truth.lamp_profit, 'profit is shown per product when its cost is known')
    ok(report.products.some((row) => row.profit === null), 'products without a cost price show no profit instead of a guess')
    ok(report.ratings.length >= 5 && report.ratings[0].rating >= 1 && Number(report.ratings_average) >= 1, 'ratings are listed with their average')
    const future = await rpc(adminUser, 'admin_report', '2999-01-01', '2999-12-31')
    equal([future.orders, Number(future.items_sold), Number(future.total_amount), future.visits, future.ratings_count, future.products.length], [0, 0, 0, 0, 0, 0], 'a period with no activity is all zeros')
    const today = (await admin(`select (now() at time zone 'Africa/Kigali')::date::text as d`))[0].d
    equal((await rpc(adminUser, 'admin_report', today, today)).orders, truth.orders, 'today includes the orders placed today')
  })

  const failed = results.filter((r) => !r.pass)
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`)
  await db.close()
  process.exit(failed.length ? 1 : 0)
}

// Only run when executed directly (the file is also imported for createDatabase()).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => { console.error(error); process.exit(1) })
}
