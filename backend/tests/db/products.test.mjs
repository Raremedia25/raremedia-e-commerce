// Checks supabase/seed_products.sql against the real schema (in-process PostgreSQL).
//
//   cd backend && npm run test:products
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createDatabase } from './checkout.test.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const seed = readFileSync(root + 'supabase/seed_products.sql', 'utf8')
const db = await createDatabase()
const rows = async (text, params) => (await db.query(text, params)).rows
let failed = 0
const check = (label, ok, detail = '') => { console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`); if (!ok) failed++ }

const before = (await rows('select count(*)::int as n from public.products'))[0].n
const sample = (await rows(`select price::float, stock_quantity, image_url from public.products where slug = 'modern-desk-lamp'`))[0]
await db.exec(`insert into auth.users (id, email) values ('11111111-1111-1111-1111-111111111111', 'customer@example.com')`)
const categoriesBefore = (await rows('select count(*)::int as n from public.categories'))[0].n

await db.exec(seed)
const afterFirst = (await rows('select count(*)::int as n from public.products'))[0].n
await db.exec(seed)   // running it again must change nothing
const afterSecond = (await rows('select count(*)::int as n from public.products'))[0].n

check('products added', afterFirst - before === 180, `${afterFirst - before} added to the ${before} already there`)
check('running the seed again adds nothing', afterSecond === afterFirst)
check('no categories created', (await rows('select count(*)::int as n from public.categories'))[0].n === categoriesBefore, `${categoriesBefore} categories`)

const perCategory = await rows(`select c.name, count(p.id)::int as n from public.categories c left join public.products p on p.category_id = c.id and p.is_active group by c.name, c.sort_order order by c.sort_order`)
check('all 18 categories have at least 10 active products', perCategory.length === 18 && perCategory.every((row) => row.n >= 10))
for (const row of perCategory) console.log(`          ${String(row.n).padStart(3)}  ${row.name}`)

check('slugs and SKUs are unique', (await rows(`select count(*)::int as n from (select slug from public.products group by slug having count(*) > 1 union all select sku from public.products where sku is not null group by sku having count(*) > 1) d`))[0].n === 0)
check('every new product has SKU, description, price, stock and image', (await rows(`select count(*)::int as n from public.products where sku like 'RM-___-1__' and (description = '' or price <= 0 or stock_quantity < 1 or image_url is null or image_url !~ '^https://')`))[0].n === 0)
check('every new product has alt text for its main image', (await rows(`select count(*)::int as n from public.products p where p.sku like 'RM-___-1__' and not exists (select 1 from public.product_images i where i.product_id = p.id and i.image_url = p.image_url and i.alt_text <> '')`))[0].n === 0)
check('no image is shared by two products', (await rows(`select count(*)::int as n from (select image_url from public.product_images group by image_url having count(distinct product_id) > 1) d`))[0].n === 0)
check('existing products were not changed', JSON.stringify((await rows(`select price::float, stock_quantity, image_url from public.products where slug = 'modern-desk-lamp'`))[0]) === JSON.stringify(sample))
check('customer data untouched', (await rows(`select count(*)::int as n from auth.users`))[0].n === 1)

const promoted = (await rows(`select count(distinct pp.product_id)::int as n from public.promotion_products pp join public.promotions pr on pr.id = pp.promotion_id where pr.name in ('Category Picks', 'Tech Week')`))[0].n
check('promotions apply to selected products only', promoted > 0 && promoted < 40, `${promoted} of 180 new products`)
const [phone] = await rows(`select id, price::float from public.products where slug = 'android-smartphone-128gb'`)
const quote = (await rows(`select public.checkout_quote($1::jsonb, null) as q`, [JSON.stringify([{ product_id: phone.id, quantity: 1 }])]))[0].q
check('the existing checkout pricing applies the new promotion', quote.lines[0].unit_price === phone.price * 0.9 && quote.lines[0].promotion_name === 'Tech Week', `${phone.price} -> ${quote.lines[0].unit_price}`)
const [old] = await rows(`select id from public.products where slug = 'studio-wireless-headphones'`)
const oldQuote = (await rows(`select public.checkout_quote($1::jsonb, null) as q`, [JSON.stringify([{ product_id: old.id, quantity: 1 }])]))[0].q
check('the existing "Welcome deals" promotion still works', oldQuote.lines[0].unit_price === 52000)

console.log(`\n${failed ? `${failed} check(s) failed` : 'all checks passed'} — ${afterSecond} products in total`)
await db.close()
process.exit(failed ? 1 : 0)
