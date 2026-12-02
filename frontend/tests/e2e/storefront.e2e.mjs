// End-to-end browser tests for the customer and checkout flows.
//
// Starts (1) the local Supabase stand-in running the real migrations and
// (2) the Vite dev server pointed at it, then drives Chromium through the
// flows a customer uses. Database state is checked directly after each step.
//
//   cd frontend && npm run test:e2e            (needs Playwright's Chromium: npx playwright install chromium)
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { build, preview } from 'vite'
import { ANON_KEY, startLocalSupabase } from './local-supabase.mjs'

const SITE = 'http://127.0.0.1:5181'
const shots = fileURLToPath(new URL('./screenshots/', import.meta.url))
mkdirSync(shots, { recursive: true })

const results = []
let browser
/** Save what every open page shows when a step fails. */
async function captureFailure(index) {
  let n = 0
  for (const context of browser?.contexts() ?? []) for (const page of context.pages()) {
    await page.screenshot({ path: `${shots}fail-${index}-${n++}.png` }).catch(() => undefined)
    console.log(`        [page ${n - 1}] ${page.url()}`)
  }
}
async function step(name, fn) {
  try { await fn(); results.push({ name, pass: true }); console.log(`  ok    ${name}`) }
  catch (error) { results.push({ name, pass: false }); await captureFailure(results.length)
    console.log(`  FAIL  ${name}\n        ${String(error.message).split('\n').slice(0, 14).join('\n        ')}`) }
}
function equal(actual, expected, label) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
}
const ok = (value, label) => { if (!value) throw new Error(`${label}: got ${JSON.stringify(value)}`) }
const amount = (text) => Number(String(text).replace(/[^\d.]/g, ''))

const local = await startLocalSupabase({ siteUrl: SITE })
process.env.VITE_SUPABASE_URL = local.url
process.env.VITE_SUPABASE_ANON_KEY = ANON_KEY
// Test the production bundle, built against the local stand-in.
const outDir = fileURLToPath(new URL('./.dist/', import.meta.url))
await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } })
const vite = await preview({ logLevel: 'error', build: { outDir }, preview: { host: '127.0.0.1', port: 5181, strictPort: true } })
browser = await chromium.launch()

const sql = local.sql
const one = async (text, params) => (await sql(text, params))[0]
const stock = async (slug) => (await one('select stock_quantity from public.products where slug = $1', [slug])).stock_quantity

/** `askRating: true` lets the "rate us" question appear; other pages keep it away so it cannot cover what a test clicks. */
async function newPage(viewport = { width: 1280, height: 850 }, { askRating = false } = {}) {
  const context = await browser.newContext({ viewport })
  if (!askRating) await context.addInitScript(() => { try { sessionStorage.setItem('rm-rating-dismissed', '1') } catch { /* about:blank */ } })
  const page = await context.newPage()
  page.errors = []
  page.on('pageerror', (error) => page.errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error' && !/Failed to load resource|net::ERR/.test(message.text())) page.errors.push(message.text()) })
  return page
}
const cartBadge = (page) => page.locator('header a[aria-label="Shopping cart"] span').first()
async function addFromShop(page, name) {
  await page.goto(`${SITE}/shop`)
  const button = page.locator('article.product-card', { hasText: name }).getByRole('button', { name: 'Add to cart' })
  await button.evaluate((element) => element.scrollIntoView({ block: 'center' }))
  await button.click()
}
async function fillKigaliAddress(page) {
  await page.selectOption('#checkout-address-province', 'Kigali City')
  await page.selectOption('#checkout-address-district', 'Gasabo')
  await page.fill('#checkout-address-sector', 'Kimironko')
  await page.fill('#checkout-address-cell', 'Bibare')
  await page.fill('#checkout-address-village', 'Inshuti')
}
const placeOrder = (page) => page.getByTestId('place-order').click()
async function orderNumberOnPage(page) {
  await page.waitForURL(/\/order\/RM-/)
  return (await page.getByTestId('order-number').first().textContent()).trim()
}

try {
  // -------------------------------------------------------------------------
  console.log('\nStorefront and cart (guest)')
  const guest = await newPage()
  await step('home page loads the live catalogue and existing features still render', async () => {
    await guest.goto(SITE)
    await guest.locator('article.product-card').first().waitFor()
    ok(!(await guest.locator('h1').first().textContent()).includes('\\n'), 'hero title has no literal \\n')
    await guest.goto(`${SITE}/shop?deals=true`)
    await guest.locator('article.product-card').first().waitFor()
    equal(await guest.locator('article.product-card').count(), 2, 'products on promotion')
    await guest.goto(`${SITE}/shop?q=lamp`)
    await guest.locator('article.product-card').first().waitFor()
    equal(await guest.locator('article.product-card').count(), 1, 'search results for "lamp"')
  })
  await step('products can be added from the shop and the product page', async () => {
    await addFromShop(guest, 'Studio Wireless Headphones')
    await guest.goto(`${SITE}/product/minimal-smart-watch`)
    await guest.getByRole('group', { name: 'Quantity' }).getByRole('button', { name: 'Increase quantity' }).click()
    await guest.getByTestId('add-to-cart').click()
    await guest.getByTestId('toast').filter({ hasText: 'Added to your bag: Minimal Smart Watch' }).waitFor()
    equal(await cartBadge(guest).textContent(), '3', 'cart badge')
  })
  await step('cart shows promotion pricing, updates quantities and totals', async () => {
    await guest.goto(`${SITE}/cart`)
    const line = guest.getByTestId('cart-line').filter({ hasText: 'Studio Wireless Headphones' })
    ok((await line.textContent()).includes('65,000'), 'original price is shown crossed out')
    equal(amount(await guest.getByTestId('cart-total').textContent()), 52000 + 2 * 82000, 'cart total')
    await line.getByRole('button', { name: 'Increase quantity' }).click()
    equal(await line.getByTestId('cart-quantity').textContent(), '2', 'quantity')
    equal(amount(await guest.getByTestId('cart-total').textContent()), 2 * 52000 + 2 * 82000, 'cart total after quantity change')
  })
  await step('cart survives a browser refresh', async () => {
    await guest.reload()
    await guest.getByTestId('cart-line').first().waitFor()
    equal(await guest.getByTestId('cart-line').count(), 2, 'lines after reload')
    equal(amount(await guest.getByTestId('cart-total').textContent()), 268000, 'total after reload')
  })
  await step('currency switch shows USD at the store rate and switches back', async () => {
    await guest.selectOption('select[aria-label="Currency"]', 'USD')
    equal(amount(await guest.getByTestId('cart-total').textContent()), 191.43, 'USD total (268,000 / 1,400)')
    await guest.selectOption('select[aria-label="Currency"]', 'RWF')
    equal(amount(await guest.getByTestId('cart-total').textContent()), 268000, 'RWF total')
  })
  await step('a product can be removed from the cart', async () => {
    await addFromShop(guest, 'Everyday Sunglasses')
    await guest.goto(`${SITE}/cart`)
    await guest.getByTestId('cart-line').filter({ hasText: 'Everyday Sunglasses' }).getByRole('button', { name: 'Remove' }).click()
    equal(await guest.getByTestId('cart-line').count(), 2, 'lines after removal')
  })

  // -------------------------------------------------------------------------
  console.log('\nRedesigned storefront')
  const visitor = await newPage()
  await step('home page: hero advances by itself, sections and navigation render', async () => {
    await visitor.goto(SITE)
    await visitor.locator('article.product-card').first().waitFor()
    const hero = visitor.getByTestId('hero')
    await visitor.mouse.move(2, 400)   // keep the pointer off the banner: hovering pauses it
    await visitor.getByRole('button', { name: 'Show slide 1' }).click()
    equal(await hero.getAttribute('data-index'), '0', 'first slide')
    ok(await hero.locator('[data-slide="product"]').count() >= 3, 'the banner advertises many products, not only the three banners')
    await visitor.mouse.move(2, 400)
    await visitor.waitForFunction(() => document.querySelector('[data-testid="hero"]')?.dataset.index === '1', null, { timeout: 9000 })
    await visitor.getByRole('button', { name: 'Show slide 3' }).click()
    equal(await hero.getAttribute('data-index'), '2', 'slide chosen with the dots')
    const text = await visitor.locator('main').textContent()
    for (const heading of ['Shop by category', 'Trending now', 'Special offers', 'New arrivals', 'Save more with RAREMEDIA deals', 'Delivery across Rwanda']) ok(text.includes(heading), `home shows "${heading}"`)
    equal(await visitor.getByTestId('best-sellers').count(), 0, 'nothing is called a best seller before there are sales')
    equal(await visitor.getByTestId('category-tiles').locator('a').count(), 18, 'category tiles')
    await visitor.getByRole('button', { name: 'All categories' }).click()
    equal(await visitor.locator('#all-categories a').count(), 18, 'categories in the header panel')
    await visitor.locator('#all-categories').getByRole('link', { name: 'Fashion & Clothing' }).click()
    await visitor.waitForURL(/category=fashion-clothing/)
    equal(await visitor.locator('#all-categories').count(), 0, 'panel closes after choosing')
    equal(await visitor.locator('article.product-card').count(), 2, 'products in the Fashion category')
  })
  await step('product gallery moves to the next image by itself, and can be controlled', async () => {
    await visitor.goto(`${SITE}/product/studio-wireless-headphones`)
    const gallery = visitor.getByTestId('image-carousel')
    await gallery.waitFor()
    equal(await gallery.locator('img').count(), 3, 'gallery images')
    equal(await gallery.getAttribute('data-index'), '0', 'starts on the main image')
    await visitor.mouse.move(2, 400)
    await visitor.waitForFunction(() => document.querySelector('[data-testid="image-carousel"]')?.dataset.index === '1', null, { timeout: 7000 })
    await visitor.waitForFunction(() => document.querySelector('[data-testid="image-carousel"]')?.dataset.index === '2', null, { timeout: 7000 })
    await visitor.waitForFunction(() => document.querySelector('[data-testid="image-carousel"]')?.dataset.index === '0', null, { timeout: 7000 })
    await gallery.hover()   // hovering pauses the movement
    await visitor.waitForTimeout(5000)
    equal(await gallery.getAttribute('data-index'), '0', 'paused while hovered')
    await gallery.getByRole('button', { name: 'Next' }).click()
    equal(await gallery.getAttribute('data-index'), '1', 'next arrow')
    await visitor.getByRole('button', { name: 'Show image 3' }).last().click()
    equal(await gallery.getAttribute('data-index'), '2', 'thumbnail')
  })
  await step('product page: pricing, promotion, related products and Buy now', async () => {
    const main = await visitor.locator('main').textContent()
    for (const phrase of ['Welcome deals', '20% off', 'You save', 'In stock', 'You may also like']) ok(main.includes(phrase), `product page shows "${phrase}"`)
    equal(amount(await visitor.getByTestId('product-price').textContent()), 52000, 'sale price')
    equal(await visitor.locator('section').last().locator('article.product-card:visible').count(), 5, 'related products shown at this width')
    await visitor.getByRole('button', { name: 'Buy now' }).click()
    await visitor.waitForURL(/\/cart$/)
    equal(await visitor.getByTestId('cart-line').count(), 1, 'cart after Buy now')
  })
  await step('shop: category counts, in-stock filter, discount sort and empty state', async () => {
    await visitor.goto(`${SITE}/shop`)
    await visitor.locator('article.product-card').first().waitFor()
    equal(await visitor.getByTestId('product-count').textContent(), '8 products', 'product count')
    await visitor.locator('aside').getByRole('button', { name: /Electronics/ }).click()
    equal(await visitor.locator('article.product-card').count(), 3, 'electronics')
    await visitor.locator('aside').getByRole('button', { name: /All products/ }).click()
    await visitor.selectOption('select[aria-label="Sort by"]', 'discount')
    ok((await visitor.locator('article.product-card').first().textContent()).includes('−20%'), 'discounted products first')
    await visitor.selectOption('select[aria-label="Sort by"]', 'low')
    ok((await visitor.locator('article.product-card').first().textContent()).includes('Everyday Sunglasses'), 'cheapest first')
    await visitor.goto(`${SITE}/shop?q=zzzz`)
    await visitor.getByText('No products found').waitFor()
    await visitor.getByRole('button', { name: 'Clear filters' }).first().click()
    await visitor.locator('article.product-card').first().waitFor()
  })
  await step('no sideways scrolling at 320, 375, 768, 1024 and 1440 px on the main pages', async () => {
    const sized = await newPage({ width: 1440, height: 900 })
    await sized.goto(`${SITE}/shop`)
    await sized.locator('article.product-card', { hasText: 'Modern Desk Lamp' }).getByRole('button', { name: 'Add to cart' }).click()
    for (const width of [320, 375, 768, 1024, 1440]) {
      await sized.setViewportSize({ width, height: 800 })
      for (const [name, path, ready] of [['home', '/', 'article.product-card'], ['shop', '/shop', 'article.product-card'], ['product', '/product/minimal-smart-watch', '[data-testid="image-carousel"]'], ['cart', '/cart', '[data-testid="cart-line"]'], ['login', '/login', '#login-email']]) {
        await sized.goto(SITE + path)
        await sized.locator(ready).first().waitFor()
        await sized.waitForTimeout(200)
        const size = await sized.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }))
        if (size.scroll > size.client) throw new Error(`${name} at ${width}px is ${size.scroll}px wide`)
        if ([320, 768, 1440].includes(width) && name !== 'login') await sized.screenshot({ path: `${shots}redesign-${name}-${width}.png`, fullPage: true })
      }
    }
    equal(await sized.getByTestId('mobile-tab-bar').isVisible(), false, 'tab bar hidden on desktop')
    await sized.setViewportSize({ width: 375, height: 800 })
    equal(await sized.getByTestId('mobile-tab-bar').isVisible(), true, 'tab bar shown on phones')
    ok(await sized.locator('header input[type="search"]:visible').count() === 1, 'search is always visible on phones')
    await sized.context().close()
  })
  await visitor.context().close()

  console.log('\nGuest checkout')
  let guestOrderNumber
  await step('checkout validates the form before anything is sent', async () => {
    await guest.getByTestId('go-to-checkout').click()
    await guest.waitForURL(/\/checkout/)
    await guest.getByTestId('checkout-total').waitFor()
    await placeOrder(guest)
    await guest.getByRole('alert').first().waitFor()
    ok((await guest.getByRole('alert').first().textContent()).includes('full name'), 'validation message')
    equal((await one('select count(*)::int as n from public.orders')).n, 0, 'orders created')
  })
  await step('server-priced summary: original prices, promotion savings, delivery fee and total', async () => {
    await guest.fill('#checkout-name', 'Aline Uwase')
    await guest.fill('#checkout-phone', '+250 788 123 456')
    await guest.fill('#checkout-email', 'aline@example.com')
    await fillKigaliAddress(guest)
    await guest.getByText('Kigali delivery').waitFor()
    await guest.getByText('Cash on Delivery').waitFor()
    await guest.waitForFunction(() => document.querySelector('[data-testid="checkout-delivery"]')?.textContent.includes('2,000'))
    equal(amount(await guest.getByTestId('checkout-subtotal').textContent()), 294000, 'subtotal before discounts')
    equal(amount(await guest.getByTestId('checkout-savings').textContent()), 26000, 'promotion savings')
    equal(amount(await guest.getByTestId('checkout-total').textContent()), 270000, 'total')
    equal(await guest.getByText('Card / online payment').count(), 0, 'payment methods that are switched off are not offered')
    equal(await guest.getByText('MTN Mobile Money').count(), 1, 'MTN MoMo is offered')
  })
  await step('currency can be chosen at checkout', async () => {
    await guest.selectOption('aside select', 'USD')
    equal(amount(await guest.getByTestId('checkout-total').textContent()), 192.86, 'USD total (270,000 / 1,400)')
    ok((await guest.locator('aside').textContent()).includes('1 USD = 1,400 RWF'), 'exchange rate note')
    await guest.selectOption('aside select', 'RWF')
  })
  await step('double submit creates exactly one order', async () => {
    const before = { headphones: await stock('studio-wireless-headphones'), watch: await stock('minimal-smart-watch') }
    await guest.evaluate(() => { const form = document.querySelector('main form'); form.requestSubmit(); form.requestSubmit() })
    guestOrderNumber = await orderNumberOnPage(guest)
    ok(/^RM-\d{6}-[0-9A-F]{10}$/.test(guestOrderNumber), 'order number format')
    equal((await one('select count(*)::int as n from public.orders')).n, 1, 'orders created')
    equal([await stock('studio-wireless-headphones'), await stock('minimal-smart-watch')], [before.headphones - 2, before.watch - 2], 'stock after order')
  })
  await step('confirmation page shows the order; database holds the snapshot and a pending payment', async () => {
    equal(amount(await guest.getByTestId('order-total').textContent()), 270000, 'total on confirmation')
    ok((await guest.locator('main').textContent()).includes('Keep this number'), 'guest is told to keep the order number')
    equal(await cartBadge(guest).count(), 0, 'cart emptied')
    const order = await one(`select o.status, o.user_id, o.total::float, o.discount_total::float, o.delivery_fee::float, o.currency, o.exchange_rate::float, p.status as payment_status, p.method
      from public.orders o join public.payments p on p.order_id = o.id where o.order_number = $1`, [guestOrderNumber])
    equal(order, { status: 'pending', user_id: null, total: 270000, discount_total: 26000, delivery_fee: 2000, currency: 'RWF', exchange_rate: 1400, payment_status: 'pending', method: 'cash_on_delivery' }, 'stored order')
    const items = await sql(`select product_name, quantity, unit_original_price::float, unit_price::float from public.order_items i join public.orders o on o.id = i.order_id where o.order_number = $1 order by product_name`, [guestOrderNumber])
    equal(items, [{ product_name: 'Minimal Smart Watch', quantity: 2, unit_original_price: 82000, unit_price: 82000 },
      { product_name: 'Studio Wireless Headphones', quantity: 2, unit_original_price: 65000, unit_price: 52000 }], 'stored order lines')
  })
  await guest.screenshot({ path: `${shots}desktop-confirmation.png`, fullPage: true })
  await step('a retry after a lost response returns the same order instead of creating a second one', async () => {
    await addFromShop(guest, 'Modern Desk Lamp')
    await guest.goto(`${SITE}/checkout`)
    await guest.fill('#checkout-name', 'Aline Uwase'); await guest.fill('#checkout-phone', '0788123456')
    await fillKigaliAddress(guest)
    await guest.waitForFunction(() => document.querySelector('[data-testid="checkout-delivery"]')?.textContent.includes('2,000'))
    let dropped = 0
    await guest.route('**/rest/v1/rpc/create_order', async (route) => {
      if (dropped++ === 0) { await route.fetch(); await route.abort('connectionreset') }   // the server commits, the browser never hears back
      else await route.continue()
    })
    await placeOrder(guest)
    await guest.getByRole('alert').filter({ hasText: 'could not reach the store' }).waitFor()
    equal((await one('select count(*)::int as n from public.orders')).n, 2, 'order committed although the response was lost')
    await placeOrder(guest)
    await orderNumberOnPage(guest)
    equal((await one('select count(*)::int as n from public.orders')).n, 2, 'orders after the retry')
    await guest.unroute('**/rest/v1/rpc/create_order')
  })
  await step('stock is validated by the server at the moment of ordering', async () => {
    await addFromShop(guest, 'Ceramic Coffee Set')
    await guest.goto(`${SITE}/cart`)
    await guest.getByTestId('cart-line').filter({ hasText: 'Ceramic Coffee Set' }).getByRole('button', { name: 'Increase quantity' }).click()
    await guest.getByTestId('go-to-checkout').click()
    await guest.fill('#checkout-name', 'Aline Uwase'); await guest.fill('#checkout-phone', '0788123456')
    await fillKigaliAddress(guest)
    await guest.waitForFunction(() => document.querySelector('[data-testid="checkout-delivery"]')?.textContent.includes('2,000'))
    await sql(`update public.products set stock_quantity = 1 where slug = 'ceramic-coffee-set'`)   // someone else bought the rest
    const before = (await one('select count(*)::int as n from public.orders')).n
    await placeOrder(guest)
    await guest.getByRole('alert').filter({ hasText: 'no longer available' }).waitFor()
    equal((await one('select count(*)::int as n from public.orders')).n, before, 'no order created')
    equal(await stock('ceramic-coffee-set'), 1, 'stock untouched')
    await guest.waitForFunction(() => document.querySelector('[data-testid="checkout-lines"]')?.textContent.includes('Qty 1'))
    await placeOrder(guest)   // the bag was reduced to the 1 available
    await orderNumberOnPage(guest)
    equal(await stock('ceramic-coffee-set'), 0, 'last unit sold')
  })
  await step('a sold-out product cannot be added or ordered', async () => {
    await guest.goto(`${SITE}/shop?q=ceramic`)
    await guest.locator('article.product-card').first().waitFor()
    ok(await guest.locator('article.product-card').getByRole('button', { name: 'Add to cart' }).isDisabled(), 'add button disabled')
  })

  // -------------------------------------------------------------------------
  console.log('\nGuest order tracking')
  await step('order number + checkout phone shows the order without personal details', async () => {
    await guest.goto(`${SITE}/track`)
    await guest.fill('#track-number', guestOrderNumber.toLowerCase())
    await guest.fill('#track-contact', '0788123456')
    await guest.getByRole('button', { name: 'Track order' }).click()
    equal((await guest.getByTestId('order-number').textContent()).trim(), guestOrderNumber, 'order found')
    const text = await guest.locator('main').textContent()
    ok(text.includes('Pending') && amount(await guest.getByTestId('order-total').textContent()) === 270000, 'status and total')
    ok(!text.includes('aline@example.com') && !text.includes('Kimironko') && !text.includes('788 123 456'), 'no email, phone or street-level address')
  })
  await step('order number + checkout email also works; wrong details reveal nothing', async () => {
    await guest.getByRole('button', { name: 'Track another order' }).click()
    await guest.fill('#track-contact', 'aline@example.com')
    await guest.getByRole('button', { name: 'Track order' }).click()
    await guest.getByTestId('order-number').waitFor()
    await guest.getByRole('button', { name: 'Track another order' }).click()
    await guest.fill('#track-contact', '0788999999')
    await guest.getByRole('button', { name: 'Track order' }).click()
    await guest.getByRole('alert').filter({ hasText: 'No order matches' }).waitFor()
    equal(await guest.getByTestId('order-number').count(), 0, 'nothing shown')
  })

  // -------------------------------------------------------------------------
  console.log('\nRegistration, login and saved cart')
  const alice = await newPage()
  await step('account pages require signing in', async () => {
    await alice.goto(`${SITE}/account/orders`)
    await alice.waitForURL(/\/login\?next=%2Faccount%2Forders/)
  })
  await step('registration validates input, creates the account and signs the customer in', async () => {
    await alice.goto(`${SITE}/register`)
    await alice.getByRole('button', { name: 'Create account' }).click()
    ok(await alice.locator('.field-error').count() >= 4, 'field errors for an empty form')
    await alice.fill('#register-name', 'Alice Mukamana'); await alice.fill('#register-phone', '0788000111')
    await alice.fill('#register-email', 'alice@example.com'); await alice.fill('#register-password', 'correct-horse-1')
    await alice.fill('#register-confirm', 'different')
    await alice.getByRole('button', { name: 'Create account' }).click()
    ok((await alice.locator('.field-error').textContent()).includes('do not match'), 'password mismatch message')
    await alice.fill('#register-confirm', 'correct-horse-1')
    await alice.getByRole('button', { name: 'Create account' }).click()
    await alice.waitForURL(/\/account$/)
    await alice.waitForFunction(() => document.querySelector('#profile-name')?.value === 'Alice Mukamana')
    equal(await alice.inputValue('#profile-phone'), '0788000111', 'phone saved to the profile')
    equal(await one(`select role, full_name from public.profiles p join auth.users u on u.id = p.id where u.email = 'alice@example.com'`), { role: 'customer', full_name: 'Alice Mukamana' }, 'profile row')
  })
  await step('profile can be edited', async () => {
    await alice.fill('#profile-phone', '+250 788 000 111')
    await alice.getByRole('button', { name: 'Save changes' }).click()
    await alice.getByText('Saved.').waitFor()
    equal((await one(`select phone from public.profiles p join auth.users u on u.id = p.id where u.email = 'alice@example.com'`)).phone, '+250 788 000 111', 'stored phone')
  })
  await step('signed-in cart is saved to the account, cleared on sign-out and restored on sign-in', async () => {
    await addFromShop(alice, 'Modern Desk Lamp')
    await addFromShop(alice, 'Everyday Sunglasses')
    await alice.waitForTimeout(1500)   // debounce + request
    equal((await one(`select count(*)::int as n from public.cart_items`)).n, 2, 'cart rows in the database')
    await alice.goto(`${SITE}/account`)
    await alice.getByRole('button', { name: 'Sign out' }).click()
    await alice.waitForURL(SITE + '/')
    await alice.waitForFunction(() => !document.querySelector('header a[aria-label="Shopping cart"] span'), null, { timeout: 5000 })   // browser cart cleared after sign-out
    equal(JSON.parse(await alice.evaluate(() => localStorage.getItem('rm-cart'))), [], 'stored browser cart after sign-out')
    await alice.goto(`${SITE}/login`)
    await alice.fill('#login-email', 'alice@example.com'); await alice.fill('#login-password', 'wrong-password')
    await alice.getByRole('button', { name: 'Sign in' }).click()
    await alice.getByRole('alert').filter({ hasText: 'email or password is incorrect' }).waitFor()
    await alice.fill('#login-password', 'correct-horse-1')
    await alice.getByRole('button', { name: 'Sign in' }).click()
    await alice.waitForURL(/\/account$/)
    await alice.waitForFunction(() => document.querySelector('header a[aria-label="Shopping cart"] span')?.textContent === '2')
    await alice.reload()
    await alice.waitForFunction(() => document.querySelector('header a[aria-label="Shopping cart"] span')?.textContent === '2')
  })
  await step('registering an email that already has an account is refused', async () => {
    const other = await newPage()
    await other.goto(`${SITE}/register`)
    await other.fill('#register-name', 'Someone Else'); await other.fill('#register-phone', '0788000999')
    await other.fill('#register-email', 'ALICE@example.com'); await other.fill('#register-password', 'another-pass-1'); await other.fill('#register-confirm', 'another-pass-1')
    await other.getByRole('button', { name: 'Create account' }).click()
    await other.getByRole('alert').filter({ hasText: 'already exists' }).waitFor()
    await other.context().close()
  })

  // -------------------------------------------------------------------------
  console.log('\nSigned-in checkout, order history and addresses')
  let aliceOrderNumber
  await step('checkout is prefilled, saves the address and links the order to the account', async () => {
    await alice.goto(`${SITE}/checkout`)
    await alice.waitForFunction(() => document.querySelector('#checkout-name')?.value === 'Alice Mukamana')
    equal([await alice.inputValue('#checkout-phone'), await alice.inputValue('#checkout-email'), await alice.locator('#checkout-email').isDisabled()],
      ['+250 788 000 111', 'alice@example.com', true], 'prefilled contact')
    await alice.selectOption('#checkout-address-province', 'Northern Province')
    await alice.selectOption('#checkout-address-district', 'Musanze')
    await alice.fill('#checkout-address-sector', 'Muhoza')
    await alice.getByText('Delivery to other provinces').waitFor()
    equal(await alice.getByText('Kigali delivery').count(), 0, 'Kigali delivery is not offered upcountry')
    await alice.waitForFunction(() => document.querySelector('[data-testid="checkout-delivery"]')?.textContent.includes('5,000'))
    equal(amount(await alice.getByTestId('checkout-total').textContent()), 38000 + 22000 + 5000, 'total with upcountry delivery')
    await placeOrder(alice)
    aliceOrderNumber = await orderNumberOnPage(alice)
    const row = await one(`select u.email, o.customer_email, o.ship_district from public.orders o join auth.users u on u.id = o.user_id where o.order_number = $1`, [aliceOrderNumber])
    equal(row, { email: 'alice@example.com', customer_email: 'alice@example.com', ship_district: 'Musanze' }, 'order owner')
    await alice.waitForTimeout(1500)   // the browser saves its (now empty) cart shortly after the order
    equal((await one('select count(*)::int as n from public.cart_items')).n, 0, 'saved cart emptied by the order')
  })
  await step('order history lists the order and opens its detail', async () => {
    await alice.goto(`${SITE}/account/orders`)
    await alice.getByText(aliceOrderNumber).click()
    await alice.waitForURL(new RegExp(`/account/orders/${aliceOrderNumber}`))
    await alice.getByTestId('order-number').waitFor()
    const text = await alice.locator('main').textContent()
    ok(text.includes('Musanze') && text.includes('Modern Desk Lamp') && text.includes('Cash on Delivery'), 'order detail content')
    equal(amount(await alice.getByTestId('order-total').textContent()), 65000, 'order total')
  })
  await step('the address used at checkout was saved and can be edited, added and deleted', async () => {
    await alice.goto(`${SITE}/account/addresses`)
    await alice.getByText('Muhoza, Musanze').waitFor()
    await alice.getByRole('button', { name: 'Add an address' }).click()
    await alice.getByRole('button', { name: 'Save address' }).click()
    ok(await alice.locator('.field-error').count() >= 4, 'validation errors')
    await alice.fill('#address-name', 'Alice (office)'); await alice.fill('#address-phone', '+1 202 555 0100')
    await alice.selectOption('#address-country', 'US')
    await alice.fill('#address-line', '1 Main Street'); await alice.fill('#address-city', 'Boston')
    await alice.getByRole('button', { name: 'Save address' }).click()
    await alice.getByText('1 Main Street, Boston').waitFor()
    equal((await one('select count(*)::int as n from public.customer_addresses')).n, 2, 'addresses stored')
    alice.once('dialog', (dialog) => dialog.accept())
    await alice.locator('article', { hasText: 'Boston' }).getByRole('button', { name: 'Delete' }).click()
    await alice.waitForFunction(() => !document.body.textContent.includes('Boston'))
    equal((await one('select count(*)::int as n from public.customer_addresses')).n, 1, 'addresses after delete')
  })
  await step('the saved address is preselected at the next checkout', async () => {
    await addFromShop(alice, 'Compact Bluetooth Speaker')
    await alice.goto(`${SITE}/checkout`)
    await alice.locator('.choice-card[data-selected="true"]', { hasText: 'Muhoza, Musanze' }).waitFor()
    await alice.waitForFunction(() => document.querySelector('[data-testid="checkout-delivery"]')?.textContent.includes('5,000'))
    await placeOrder(alice)
    await orderNumberOnPage(alice)
    equal((await one(`select count(*)::int as n from public.orders o join auth.users u on u.id = o.user_id where u.email = 'alice@example.com'`)).n, 2, "Alice's orders")
  })

  // -------------------------------------------------------------------------
  console.log('\nPrivacy between customers')
  const bob = await newPage()
  await step('another customer sees none of the first customer’s orders or addresses', async () => {
    await bob.goto(`${SITE}/register`)
    await bob.fill('#register-name', 'Bob Habimana'); await bob.fill('#register-phone', '0788000222')
    await bob.fill('#register-email', 'bob@example.com'); await bob.fill('#register-password', 'bobs-password-1'); await bob.fill('#register-confirm', 'bobs-password-1')
    await bob.getByRole('button', { name: 'Create account' }).click()
    await bob.waitForURL(/\/account$/)
    await bob.goto(`${SITE}/account/orders`)
    await bob.getByText('You have not placed an order yet.').waitFor()
    await bob.goto(`${SITE}/account/orders/${aliceOrderNumber}`)
    await bob.getByRole('alert').filter({ hasText: 'could not find this order' }).waitFor()
    await bob.goto(`${SITE}/account/addresses`)
    await bob.getByText('You have not saved an address yet.').waitFor()
    await bob.goto(`${SITE}/order/${aliceOrderNumber}`)
    await bob.getByText('track it with your order number').waitFor()
  })
  await step('calling the API directly with another customer’s session is blocked by RLS', async () => {
    const result = await bob.evaluate(async ({ url, anon }) => {
      const session = JSON.parse(Object.entries(localStorage).find(([key]) => key.includes('auth-token'))[1])
      const headers = { apikey: anon, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' }
      const get = async (path) => (await fetch(`${url}/rest/v1/${path}`, { headers })).json()
      const patch = async (path, body) => { const r = await fetch(`${url}/rest/v1/${path}`, { method: 'PATCH', headers: { ...headers, Prefer: 'return=representation' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() } }
      return {
        orders: (await get('orders?select=order_number')).length,
        items: (await get('order_items?select=id')).length,
        payments: (await get('payments?select=id')).length,
        addresses: (await get('customer_addresses?select=id')).length,
        profiles: (await get('profiles?select=id')).length,
        makeAdmin: (await patch(`profiles?id=eq.${session.user.id}`, { role: 'admin' })).status,
        markPaid: (await patch('payments?status=eq.pending', { status: 'paid' })).body.length,
        setPrice: (await patch('products?slug=eq.modern-desk-lamp', { price: 1 })).body.length,
      }
    }, { url: local.url, anon: ANON_KEY })
    equal(result, { orders: 0, items: 0, payments: 0, addresses: 0, profiles: 1, makeAdmin: 403, markPaid: 0, setPrice: 0 }, 'direct API access as Bob')
    equal((await one(`select count(*)::int as n from public.payments where status = 'paid'`)).n, 0, 'payments marked paid')
  })

  // -------------------------------------------------------------------------
  console.log('\nPassword recovery and email confirmation')
  await step('forgot password → emailed link → new password works, old one does not', async () => {
    const page = await newPage()
    await page.goto(`${SITE}/forgot-password`)
    await page.fill('#forgot-email', 'bob@example.com')
    await page.getByRole('button', { name: 'Send reset link' }).click()
    await page.getByText('a password reset link is on its way').waitFor()
    const { url } = await (await fetch(`${local.url}/__test/recovery-link`, { method: 'POST', body: JSON.stringify({ email: 'bob@example.com' }) })).json()
    await page.goto(url)
    await page.fill('#reset-password', 'bobs-new-password-2'); await page.fill('#reset-confirm', 'bobs-new-password-2')
    await page.getByRole('button', { name: 'Save new password' }).click()
    await page.getByText('Your password has been updated.').waitFor()
    await page.context().close()
    const fresh = await newPage()
    await fresh.goto(`${SITE}/login`)
    await fresh.fill('#login-email', 'bob@example.com'); await fresh.fill('#login-password', 'bobs-password-1')
    await fresh.getByRole('button', { name: 'Sign in' }).click()
    await fresh.getByRole('alert').filter({ hasText: 'incorrect' }).waitFor()
    await fresh.fill('#login-password', 'bobs-new-password-2')
    await fresh.getByRole('button', { name: 'Sign in' }).click()
    await fresh.waitForURL(/\/account$/)
    await fresh.context().close()
  })
  await step('an invalid reset link is rejected', async () => {
    const page = await newPage()
    await page.goto(`${SITE}/reset-password`)
    await page.getByRole('alert').filter({ hasText: 'invalid or has expired' }).waitFor()
    await page.context().close()
  })
  await step('when the project requires email confirmation, the customer is told to check their inbox', async () => {
    local.setSettings({ confirmEmail: true })
    const page = await newPage()
    await page.goto(`${SITE}/register`)
    await page.fill('#register-name', 'Carine Ingabire'); await page.fill('#register-phone', '0788000333')
    await page.fill('#register-email', 'carine@example.com'); await page.fill('#register-password', 'carines-pass-1'); await page.fill('#register-confirm', 'carines-pass-1')
    await page.getByRole('button', { name: 'Create account' }).click()
    await page.getByText('Check your email').waitFor()
    await page.getByRole('link', { name: 'Back to sign in' }).click()
    await page.fill('#login-email', 'carine@example.com'); await page.fill('#login-password', 'carines-pass-1')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.getByRole('alert').filter({ hasText: 'confirm your email' }).waitFor()
    local.setSettings({ confirmEmail: false })
    await page.context().close()
  })

  // -------------------------------------------------------------------------
  console.log('\nInternational delivery and online payment methods')
  const abroad = await newPage()
  const fillNairobi = async (page) => {
    await page.fill('#checkout-name', 'John Doe'); await page.fill('#checkout-phone', '+254 700 000000')
    await page.selectOption('#checkout-address-country', 'KE')
    await page.fill('#checkout-address-line', '12 Riverside Drive'); await page.fill('#checkout-address-city', 'Nairobi')
  }
  let momoOrderNumber
  await step('MTN MoMo: international order shows where to pay; the customer uploads proof; the order is NOT marked paid', async () => {
    await addFromShop(abroad, 'Classic Everyday Sneakers')
    await abroad.goto(`${SITE}/checkout`)
    await fillNairobi(abroad)
    await abroad.getByText('International shipping').first().waitFor()
    await abroad.getByText('MTN Mobile Money').waitFor()
    equal(await abroad.getByText('Cash on Delivery').count(), 0, 'Cash on Delivery offered for an international address')
    await abroad.waitForFunction(() => document.querySelector('[data-testid="checkout-delivery"]')?.textContent.includes('60,000'))
    await placeOrder(abroad)
    momoOrderNumber = await orderNumberOnPage(abroad)
    const panel = abroad.getByTestId('momo-payment')
    await abroad.getByTestId('momo-number').waitFor()
    equal([(await abroad.getByTestId('momo-number').textContent()).trim(), (await abroad.getByTestId('momo-code').textContent()).trim()], ['0781425110', '488852'], 'MoMo number and MoMo Pay code')
    ok((await panel.textContent()).includes('Isaie Uwiragiye') && (await panel.textContent()).includes(momoOrderNumber), 'account name and order number as the payment reason')
    equal(amount(await abroad.getByTestId('momo-amount').textContent()), 37600 + 60000, 'amount to pay')
    ok(await abroad.getByTestId('send-proof').isDisabled(), 'nothing can be sent before a screenshot is chosen')
    await abroad.getByTestId('proof-file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') })
    await abroad.getByRole('alert').filter({ hasText: 'JPG, PNG or WebP' }).waitFor()
    await abroad.getByTestId('proof-file').setInputFiles({ name: 'momo-payment.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') })
    await abroad.getByLabel('Transaction ID').fill('TX-998877')
    await abroad.getByTestId('send-proof').click()
    await abroad.getByTestId('proof-sent').waitFor()
    equal(await one(`select o.status, o.ship_country, p.method, p.status as payment_status, p.paid_at, (select count(*)::int from public.payment_proofs pp where pp.order_id = o.id) as proofs,
        (select note from public.payment_proofs pp where pp.order_id = o.id) as note
      from public.orders o join public.payments p on p.order_id = o.id where o.order_number = $1`, [momoOrderNumber]),
      { status: 'pending', ship_country: 'KE', method: 'mtn_momo', payment_status: 'processing', paid_at: null, proofs: 1, note: 'TX-998877' }, 'stored order: proof recorded, awaiting verification, not paid')
    ok((await abroad.locator('a[href^="https://wa.me/250781425110"]').first().getAttribute('href')).includes(momoOrderNumber), 'WhatsApp shortcut carries the order number')
  })
  await step('a guest can also send proof later from the tracking page; a wrong phone number cannot', async () => {
    const later = await newPage()
    await later.goto(`${SITE}/track`)
    await later.fill('#track-number', momoOrderNumber); await later.fill('#track-contact', '+254 700 000000')
    await later.getByRole('button', { name: 'Track order' }).click()
    await later.getByTestId('momo-payment').waitFor()
    ok((await later.getByTestId('momo-payment').textContent()).includes('checking the payment'), 'tracking page shows the payment is being checked')
    await later.getByRole('button', { name: 'Track another order' }).click()
    await later.fill('#track-contact', '0788000000')
    await later.getByRole('button', { name: 'Track order' }).click()
    await later.getByRole('alert').filter({ hasText: 'No order matches' }).waitFor()
    equal(await later.getByTestId('momo-payment').count(), 0, 'no payment panel without the right phone number')
    await later.context().close()
  })

  console.log('\nChat with the store')
  const chatter = await newPage()
  await step('a visitor starts a chat and the automatic assistant answers about payment and their order', async () => {
    await chatter.goto(SITE)
    await chatter.getByTestId('chat-open').click()
    await chatter.getByTestId('chat-start').click()
    await chatter.getByRole('alert').filter({ hasText: 'full name' }).waitFor()
    await chatter.fill('#chat-name', 'John Doe'); await chatter.fill('#chat-contact', '+254 700 000000')
    await chatter.getByTestId('chat-start').click()
    const messages = chatter.getByTestId('chat-messages')
    await messages.getByText('Hello John Doe! Welcome to RAREMEDIA').waitFor()
    const say = async (text) => { await chatter.getByTestId('chat-input').fill(text); await chatter.getByTestId('chat-send').click() }
    await say('How can I pay?')
    await messages.locator('[data-sender="assistant"]', { hasText: '0781425110' }).waitFor()
    ok((await messages.textContent()).includes('488852'), 'assistant gives the MoMo Pay code')
    await say(`Where is my order ${momoOrderNumber}?`)
    await messages.locator('[data-sender="assistant"]', { hasText: 'we are checking your payment' }).waitFor()
    await say('Do you have this in blue?')
    await messages.locator('[data-sender="assistant"]', { hasText: 'passed your message to our team' }).waitFor()
    await chatter.reload()
    await chatter.getByTestId('chat-open').click()
    await chatter.getByTestId('chat-messages').getByText('Do you have this in blue?').waitFor()
    equal(await chatter.locator('#chat-name').count(), 0, 'the conversation is still there after a reload')
  })

  // -------------------------------------------------------------------------
  await step('home page shows best sellers once there are real orders', async () => {
    const page = await newPage()
    await page.goto(SITE)
    await page.getByTestId('best-sellers').waitFor()
    ok(await page.getByTestId('best-sellers').locator('article.product-card').count() >= 2, 'best-selling products listed')
    await page.context().close()
  })

  console.log('\nAdmin dashboard')
  await step('customers and visitors cannot open the admin area', async () => {
    await bob.goto(`${SITE}/admin`)
    await bob.getByRole('alert').filter({ hasText: 'administrators only' }).waitFor()
    equal(await bob.getByTestId('admin-orders').count(), 0, 'orders shown to a customer')
    const visitor = await newPage()
    await visitor.goto(`${SITE}/admin/products`)
    await visitor.waitForURL(/\/login\?next=%2Fadmin%2Fproducts/)
    await visitor.context().close()
  })
  await sql(`update public.profiles set role = 'admin' where id = (select id from auth.users where email = 'alice@example.com')`)
  const adminStatus = alice.locator('aside select')
  await step('admin sees every order, and can search and filter them', async () => {
    await alice.goto(`${SITE}/account`)
    await alice.getByTestId('admin-link').click()
    await alice.waitForURL(/\/admin$/)
    await alice.getByTestId('admin-orders').waitFor()
    equal(await alice.getByTestId('admin-orders').locator('a').count(), (await one('select count(*)::int as n from public.orders')).n, 'orders listed')
    ok(amount(await alice.getByTestId('admin-stats').locator('div').last().textContent()) > 0, 'sales total')
    await alice.getByLabel('Search by order number, name or phone').fill('0788 123 456')
    await alice.keyboard.press('Enter')
    await alice.getByText(guestOrderNumber).waitFor()
    await alice.waitForTimeout(300)
    equal(await alice.getByTestId('admin-orders').locator('a').count(), (await one(`select count(*)::int as n from public.orders where customer_phone_digits like '%788123456'`)).n, 'orders matching the phone number')
    await alice.getByLabel('Search by order number, name or phone').fill('')
    await alice.locator('main select').selectOption('cancelled')
    await alice.getByText('No orders found.').waitFor()
    await alice.locator('main select').selectOption('')
  })
  await step('admin confirms an order, records the cash and adds a note; the customer sees the new status', async () => {
    await alice.getByText(guestOrderNumber).click()
    await alice.waitForURL(/\/admin\/orders\/RM-/)
    await alice.getByText('aline@example.com').waitFor()   // admin sees customer contact details
    await adminStatus.selectOption('confirmed')
    await alice.getByRole('button', { name: 'Update status' }).click()
    await alice.getByText('Order updated.').waitFor()
    alice.once('dialog', (dialog) => dialog.accept())
    await alice.getByRole('button', { name: 'Record payment received' }).click()
    await alice.waitForFunction(() => !document.body.textContent.includes('Record payment received'))
    await alice.fill('#admin-notes', 'Call before delivery')
    await alice.getByRole('button', { name: 'Save notes' }).click()
    await alice.waitForFunction(() => document.querySelector('aside form:last-of-type button')?.disabled)
    equal(await one(`select o.status, o.admin_notes, p.status as payment_status, p.paid_at is not null as paid from public.orders o join public.payments p on p.order_id = o.id where o.order_number = $1`, [guestOrderNumber]),
      { status: 'confirmed', admin_notes: 'Call before delivery', payment_status: 'paid', paid: true }, 'stored order')
    equal((await sql(`select action from public.audit_logs where entity_id = $1 order by action`, [guestOrderNumber])).map((row) => row.action), ['order_status_changed', 'payment_status_changed'], 'audit trail')
    await guest.goto(`${SITE}/track`)
    await guest.fill('#track-number', guestOrderNumber); await guest.fill('#track-contact', '0788123456')
    await guest.getByRole('button', { name: 'Track order' }).click()
    await guest.getByTestId('order-number').waitFor()
    const tracked = await guest.locator('main').textContent()
    ok(tracked.includes('Paid') && !tracked.includes('Call before delivery'), 'customer sees the payment status but not the internal note')
    ok(await guest.locator('main span.rounded-full', { hasText: 'Confirmed' }).count() >= 1, 'customer sees the new status')
    ok((await guest.getByTestId('receipt').textContent()).includes(guestOrderNumber), 'a guest sees the receipt once the payment is recorded')
  })
  await step('admin cancels an order: stock is returned and the order is locked', async () => {
    const before = { lamp: await stock('modern-desk-lamp'), sunglasses: await stock('everyday-sunglasses') }
    await alice.goto(`${SITE}/admin/orders/${aliceOrderNumber}`)
    await adminStatus.selectOption('cancelled')
    alice.once('dialog', (dialog) => dialog.accept())
    await alice.getByRole('button', { name: 'Update status' }).click()
    await alice.getByText('Order updated.').waitFor()
    equal([await stock('modern-desk-lamp'), await stock('everyday-sunglasses')], [before.lamp + 1, before.sunglasses + 1], 'stock after cancellation')
    ok(await adminStatus.isDisabled(), 'status can no longer be changed')
    equal(await alice.getByRole('button', { name: 'Record payment received' }).count(), 0, 'payment cannot be recorded on a cancelled order')
    equal((await one(`select p.status from public.payments p join public.orders o on o.id = p.order_id where o.order_number = $1`, [aliceOrderNumber])).status, 'cancelled', 'payment status')
  })
  await step('admin edits a product; the storefront shows the new price', async () => {
    await alice.goto(`${SITE}/admin/products`)
    await alice.getByTestId('admin-products').locator('article', { hasText: 'Modern Desk Lamp' }).getByRole('button', { name: 'Edit' }).click()
    await alice.fill('#product-price', '41,500'); await alice.fill('#product-stock', '7')
    await alice.getByRole('button', { name: 'Save product' }).click()
    await alice.getByText('Saved.').waitFor()
    equal(await one(`select price::float, stock_quantity from public.products where slug = 'modern-desk-lamp'`), { price: 41500, stock_quantity: 7 }, 'stored product')
    await guest.goto(`${SITE}/shop?q=lamp`)
    await guest.locator('article.product-card').first().waitFor()
    ok((await guest.locator('article.product-card').textContent()).includes('41,500'), 'storefront price')
  })
  await step('admin adds a product and a category, then hides the product', async () => {
    await alice.getByRole('button', { name: 'Add product' }).click()
    await alice.getByRole('button', { name: 'Save product' }).click()
    ok(await alice.locator('.field-error').count() >= 3, 'validation errors for an empty product')
    await alice.fill('#product-name', 'Handwoven Basket'); await alice.fill('#product-price', '15000'); await alice.fill('#product-stock', '4')
    await alice.selectOption('#product-category', { label: 'Home & Kitchen' })
    await alice.fill('#product-gallery', 'https://images.unsplash.com/photo-1513506003901-1e6a229e2d15?auto=format&fit=crop&w=900&q=85\nnot a link')
    await alice.fill('#product-description', 'A basket woven by hand.')
    await alice.getByRole('button', { name: 'Save product' }).click()
    await alice.getByText('Saved.').waitFor()
    equal(await one(`select p.slug, p.price::float, p.is_active, c.slug as category from public.products p join public.categories c on c.id = p.category_id where p.name = 'Handwoven Basket'`),
      { slug: 'handwoven-basket', price: 15000, is_active: true, category: 'home-kitchen' }, 'stored product')
    equal((await one(`select count(*)::int as n from public.product_images i join public.products p on p.id = i.product_id where p.slug = 'handwoven-basket'`)).n, 1, 'gallery images stored (invalid lines ignored)')
    await guest.goto(`${SITE}/shop?q=basket`)
    await guest.locator('article.product-card').first().waitFor()
    await alice.getByRole('button', { name: 'Add product' }).click()
    await alice.fill('#product-name', 'Handwoven Basket'); await alice.fill('#product-price', '1'); await alice.fill('#product-stock', '1')
    await alice.getByRole('button', { name: 'Save product' }).click()
    await alice.getByRole('alert').filter({ hasText: 'already in use' }).waitFor()
    await alice.getByRole('button', { name: 'Cancel' }).click()
    await alice.getByTestId('admin-products').locator('article', { hasText: 'Handwoven Basket' }).getByRole('button', { name: 'Edit' }).click()
    await alice.uncheck('#product-active')
    await alice.getByRole('button', { name: 'Save product' }).click()
    await alice.getByTestId('admin-products').locator('article', { hasText: 'Handwoven Basket' }).getByText('Hidden').waitFor()
    await guest.reload()
    await guest.getByText('No products found').waitFor()
    await alice.fill('#category-name', 'Handmade Crafts')
    await alice.getByRole('button', { name: 'Add category' }).click()
    await alice.waitForFunction(() => document.querySelector('#category-name')?.value === '')
    equal((await one(`select count(*)::int as n from public.categories where slug = 'handmade-crafts'`)).n, 1, 'category stored')
  })
  await step('admin gives a product options; a customer chooses them and the order records the choice and its price', async () => {
    await alice.getByTestId('admin-products').locator('article', { hasText: 'Modern Desk Lamp' }).getByRole('button', { name: 'Edit' }).click()
    await alice.fill('#product-options', 'Colour Black White')
    await alice.getByRole('button', { name: 'Save product' }).click()
    ok((await alice.locator('#product-options ~ .field-error').textContent()).includes('Name: choice 1'), 'badly written options are refused')
    await alice.fill('#product-options', 'Colour: Black, White (+2,000)\nSize: Small, Large (+5000)')
    await alice.getByRole('button', { name: 'Save product' }).click()
    await alice.getByText('Saved.').waitFor()
    equal((await one(`select options from public.products where slug = 'modern-desk-lamp'`)).options,
      [{ name: 'Colour', values: [{ label: 'Black' }, { label: 'White', price_delta: 2000 }] }, { name: 'Size', values: [{ label: 'Small' }, { label: 'Large', price_delta: 5000 }] }], 'stored options')

    const shopper = await newPage()
    await shopper.goto(`${SITE}/shop?q=lamp`)
    await shopper.locator('article.product-card').getByRole('link', { name: 'Choose options' }).click()
    await shopper.getByTestId('product-options').waitFor()
    await shopper.getByTestId('add-to-cart').click()
    await shopper.getByText('Please choose: Colour, Size').waitFor()
    equal(await shopper.getByTestId('toast').count(), 0, 'added without choosing')
    await shopper.getByRole('radio', { name: /White/ }).click()
    await shopper.getByRole('radio', { name: /Large/ }).click()
    equal(amount(await shopper.getByTestId('product-price').textContent()), 41500 + 2000 + 5000, 'price with the chosen options')
    await shopper.getByTestId('add-to-cart').click()
    await shopper.getByRole('radio', { name: 'Black' }).click()
    await shopper.getByRole('radio', { name: 'Small' }).click()
    await shopper.getByRole('group', { name: 'Quantity' }).getByRole('button', { name: 'Increase quantity' }).click()
    await shopper.getByTestId('add-to-cart').click()
    await shopper.goto(`${SITE}/cart`)
    await shopper.getByTestId('cart-line').first().waitFor()
    equal((await shopper.getByTestId('cart-options').allTextContents()).sort(), ['Colour: Black · Size: Small', 'Colour: White · Size: Large'], 'bag lines')
    equal(amount(await shopper.getByTestId('cart-total').textContent()), 48500 + 2 * 41500, 'bag total')
    await shopper.reload()
    await shopper.getByTestId('cart-line').first().waitFor()
    equal(await shopper.getByTestId('cart-options').count(), 2, 'choices survive a refresh')
    const lampBefore = await stock('modern-desk-lamp')
    await shopper.getByTestId('go-to-checkout').click()
    await shopper.fill('#checkout-name', 'Option Shopper'); await shopper.fill('#checkout-phone', '0788777888')
    await fillKigaliAddress(shopper)
    await shopper.waitForFunction(() => document.querySelector('[data-testid="checkout-delivery"]')?.textContent.includes('2,000'))
    ok((await shopper.getByTestId('checkout-lines').textContent()).includes('Colour: White · Size: Large'), 'checkout shows the choice')
    equal(amount(await shopper.getByTestId('checkout-total').textContent()), 48500 + 2 * 41500 + 2000, 'server total')
    await placeOrder(shopper)
    const number = await orderNumberOnPage(shopper)
    equal((await shopper.getByTestId('order-item-options').allTextContents()).sort(), ['Colour: Black · Size: Small', 'Colour: White · Size: Large'], 'confirmation shows the choices')
    equal(await sql(`select i.selected_options, i.quantity, i.unit_price::float from public.order_items i join public.orders o on o.id = i.order_id where o.order_number = $1 order by i.unit_price`, [number]),
      [{ selected_options: { Size: 'Small', Colour: 'Black' }, quantity: 2, unit_price: 41500 }, { selected_options: { Size: 'Large', Colour: 'White' }, quantity: 1, unit_price: 48500 }], 'stored order lines')
    equal(await stock('modern-desk-lamp'), lampBefore - 3, 'stock deducted for all three lamps')
    await alice.goto(`${SITE}/admin/orders/${number}`)
    await alice.getByTestId('order-item-options').first().waitFor()
    equal(await alice.getByTestId('order-item-options').count(), 2, 'admin sees which options to pack')
    await shopper.context().close()
    await alice.goto(`${SITE}/admin/products`)
  })
  await step('admin creates a promotion that the storefront and checkout prices pick up, then deletes it', async () => {
    await alice.goto(`${SITE}/admin/promotions`)
    await alice.getByRole('button', { name: 'Add promotion' }).click()
    await alice.fill('#promotion-name', 'Flash 10'); await alice.fill('#promotion-value', '150')
    await alice.locator('fieldset label', { hasText: 'Minimal Smart Watch' }).locator('input').check()
    await alice.getByRole('button', { name: 'Save promotion' }).click()
    await alice.getByRole('alert').filter({ hasText: 'between 1 and 100' }).waitFor()
    await alice.fill('#promotion-value', '10')
    await alice.getByRole('button', { name: 'Save promotion' }).click()
    await alice.getByTestId('admin-promotions').locator('article', { hasText: 'Flash 10' }).getByText('Running now').waitFor()
    await guest.goto(`${SITE}/shop?q=watch`)
    await guest.locator('article.product-card').first().waitFor()
    const card = await guest.locator('article.product-card').textContent()
    ok(card.includes('73,800') && card.includes('82,000'), 'storefront shows the sale price and the original price')
    const watch = await one(`select id from public.products where slug = 'minimal-smart-watch'`)
    const quote = await one(`select public.checkout_quote($1::jsonb, null) as q`, [JSON.stringify([{ product_id: watch.id, quantity: 1 }])])
    equal([quote.q.lines[0].unit_price, quote.q.lines[0].promotion_name], [73800, 'Flash 10'], 'server checkout price')
    alice.once('dialog', (dialog) => dialog.accept())
    await alice.getByTestId('admin-promotions').locator('article', { hasText: 'Flash 10' }).getByRole('button', { name: 'Delete' }).click()
    await alice.waitForFunction(() => !document.body.textContent.includes('Flash 10'))
    equal((await one(`select count(*)::int as n from public.promotions where name = 'Flash 10'`)).n, 0, 'promotion removed')
  })
  await step('admin changes a delivery fee, the exchange rate and the Cash on Delivery switch', async () => {
    await alice.goto(`${SITE}/admin/settings`)
    const kigali = alice.getByTestId('delivery-kigali')
    await kigali.locator('#fee-kigali').fill('2,500')
    await kigali.getByRole('button', { name: 'Save' }).click()
    await alice.getByText('Saved.').waitFor()
    equal((await one(`select fee::float from public.delivery_methods where code = 'kigali'`)).fee, 2500, 'delivery fee')
    await alice.fill('#setting-rate', '1500'); await alice.uncheck('#setting-cod')
    await alice.getByTestId('store-settings').getByRole('button', { name: 'Save' }).click()
    await alice.waitForFunction(() => document.querySelector('#setting-rate')?.value === '1500' && !document.querySelector('#setting-cod')?.checked)
    equal((await sql(`select setting_key, setting_value from public.store_settings where setting_key in ('rwf_per_usd', 'cod_enabled') order by 1`)).map((row) => row.setting_value), [false, 1500], 'stored settings')
    ok((await alice.getByTestId('store-settings').textContent()).includes('Not connected'), 'online payment methods are shown as not connected')
    await sql(`update public.delivery_methods set fee = 2000 where code = 'kigali'`)
    await sql(`update public.store_settings set setting_value = '1400'::jsonb where setting_key = 'rwf_per_usd'`)
    await sql(`update public.store_settings set setting_value = 'true'::jsonb where setting_key = 'cod_enabled'`)
  })
  await step('admin sees the proof of payment and records the MoMo payment; the customer sees it as paid', async () => {
    await alice.goto(`${SITE}/admin/orders/${momoOrderNumber}`)
    await alice.getByTestId('payment-proofs').locator('img').waitFor()
    ok((await alice.getByTestId('payment-proofs').textContent()).includes('TX-998877'), 'transaction ID shown to the admin')
    alice.once('dialog', (dialog) => dialog.accept())
    await alice.getByRole('button', { name: 'Record payment received' }).click()
    await alice.waitForFunction(() => !document.body.textContent.includes('Record payment received'))
    equal((await one(`select p.status from public.payments p join public.orders o on o.id = p.order_id where o.order_number = $1`, [momoOrderNumber])).status, 'paid', 'payment status')
    await abroad.reload()
    await abroad.goto(`${SITE}/track`)
    await abroad.fill('#track-number', momoOrderNumber); await abroad.fill('#track-contact', '+254 700 000000')
    await abroad.getByRole('button', { name: 'Track order' }).click()
    await abroad.getByTestId('order-number').waitFor()
    equal(await abroad.getByTestId('momo-payment').count(), 0, 'payment instructions disappear once paid')
    ok((await abroad.locator('main').textContent()).includes('Paid'), 'customer sees Paid')
    const receiptText = await abroad.getByTestId('receipt').textContent()
    ok(receiptText.includes('Payment receipt') && receiptText.includes(momoOrderNumber) && receiptText.includes('Paid on'), 'customer sees a receipt with the order number and payment date')
    equal(amount(await abroad.getByTestId('receipt-amount').textContent()), amount(await abroad.getByTestId('order-total').textContent()), 'receipt amount equals the order total')
    equal(await abroad.getByTestId('print-receipt').count(), 1, 'receipt can be printed')
  })
  await step('a visitor is asked to rate the store after tracking an order; the rating is stored', async () => {
    const rater = await newPage(undefined, { askRating: true })
    await rater.goto(`${SITE}/track`)
    equal(await rater.getByTestId('rating-prompt').count(), 0, 'no question before the visitor has done anything')
    await rater.fill('#track-number', guestOrderNumber); await rater.fill('#track-contact', '0788123456')
    await rater.getByRole('button', { name: 'Track order' }).click()
    await rater.getByTestId('rating-prompt').waitFor({ timeout: 15000 })
    ok(await rater.getByTestId('rating-send').isDisabled(), 'cannot send without choosing stars')
    await rater.getByTestId('rating-prompt').getByRole('radio', { name: /Excellent/ }).click()
    await rater.fill('#rating-comment', 'Great service, fast answer')
    await rater.getByTestId('rating-send').click()
    await rater.getByTestId('rating-thanks').waitFor()
    equal(await one(`select rating, comment, context from public.site_ratings order by created_at desc limit 1`), { rating: 5, comment: 'Great service, fast answer', context: 'tracking' }, 'stored rating')
    ok((await one(`select count(*)::int as n from public.site_visits`)).n >= 1, 'visits are counted')
    await rater.goto(`${SITE}/shop`)
    await rater.locator('article.product-card').first().waitFor()
    await rater.waitForTimeout(1500)
    equal(await rater.getByTestId('rating-prompt').count(), 0, 'someone who has rated is not asked again')
    equal(rater.errors, [], 'page errors')
    await rater.context().close()
  })
  await step('admin enters a cost price and the report shows sales, items sold, profit, customers, visits and ratings', async () => {
    await alice.goto(`${SITE}/admin/products`)
    await alice.getByTestId('admin-products').locator('article', { hasText: 'Modern Desk Lamp' }).getByRole('button', { name: 'Edit' }).click()
    await alice.fill('#product-cost', '30000')
    await alice.getByRole('button', { name: 'Save product' }).click()
    await alice.getByText('Saved.').waitFor()
    equal((await one(`select c.cost_price::float as cost from public.product_costs c join public.products p on p.id = c.product_id where p.slug = 'modern-desk-lamp'`)).cost, 30000, 'stored cost price')
    await alice.getByTestId('admin-products').locator('article', { hasText: 'Modern Desk Lamp' }).getByRole('button', { name: 'Edit' }).click()
    equal(await alice.inputValue('#product-cost'), '30000', 'the cost price is shown again when editing')

    await alice.getByTestId('admin-reports-tab').click()
    await alice.getByTestId('report-total').waitFor()
    const truth = await one(`select
        (select count(*)::int from public.orders where status <> 'cancelled') as orders,
        (select coalesce(sum(i.quantity), 0)::int from public.order_items i join public.orders o on o.id = i.order_id where o.status <> 'cancelled') as items,
        (select coalesce(sum(total), 0)::float from public.orders where status <> 'cancelled') as total,
        (select coalesce(sum(i.line_total - c.cost_price * i.quantity), 0)::float from public.order_items i join public.orders o on o.id = i.order_id join public.product_costs c on c.product_id = i.product_id where o.status <> 'cancelled') as profit,
        (select count(*)::int from public.profiles where role = 'customer') as customers,
        (select count(*)::int from public.site_visits) as visits`)
    ok(truth.orders > 0 && truth.profit !== 0, 'there are orders and a profit to report')
    equal([amount(await alice.getByTestId('report-orders').textContent()), amount(await alice.getByTestId('report-items').textContent()), amount(await alice.getByTestId('report-total').textContent()),
      amount(await alice.getByTestId('report-profit').textContent()), amount(await alice.getByTestId('report-customers').textContent()), amount(await alice.getByTestId('report-visits').textContent())],
      [truth.orders, truth.items, truth.total, truth.profit, truth.customers, truth.visits], 'report numbers match the database')
    ok((await alice.getByTestId('report-products').textContent()).includes('Modern Desk Lamp'), 'sold products are listed')
    ok((await alice.getByTestId('report-ratings').textContent()).includes('Great service, fast answer'), 'the customer comment is shown')
    ok((await alice.getByTestId('report-rating').textContent()).includes('/ 5'), 'average rating is shown')
    await alice.getByRole('button', { name: 'Today' }).click()
    await alice.getByTestId('report-total').waitFor()
    equal(amount(await alice.getByTestId('report-orders').textContent()), truth.orders, 'today includes the orders placed today')
  })
  await step('admin answers a customer in the chat; the customer sees the reply and the assistant steps back', async () => {
    await alice.goto(`${SITE}/admin`)
    await alice.getByTestId('admin-chat-tab').locator('span').waitFor()
    await alice.getByTestId('admin-chat-tab').click()
    const row = alice.getByTestId('admin-conversations').getByRole('button', { name: /John Doe/ })
    equal((await row.getByTestId('unread-badge').textContent()).trim(), '3', 'unread customer messages')
    await row.click()
    await alice.getByTestId('admin-chat-messages').getByText('Do you have this in blue?').waitFor()
    equal(await alice.getByTestId('admin-chat-messages').locator('[data-sender="assistant"]').count(), 4, 'admin sees what the assistant answered')
    await alice.getByTestId('admin-chat-input').fill('Hello John, yes we have it in blue.')
    await alice.getByTestId('admin-chat-send').click()
    await alice.getByTestId('admin-chat-messages').getByText('yes we have it in blue').waitFor()
    await chatter.getByTestId('chat-messages').locator('[data-sender="admin"]', { hasText: 'yes we have it in blue' }).waitFor({ timeout: 15000 })
    await chatter.getByTestId('chat-input').fill('How can I pay?'); await chatter.getByTestId('chat-send').click()
    await chatter.getByTestId('chat-messages').locator('[data-sender="customer"]').nth(3).waitFor()
    await chatter.waitForTimeout(1500)
    equal(await chatter.getByTestId('chat-messages').locator('[data-sender="assistant"]').count(), 4, 'no automatic reply while the admin is answering')
    await alice.getByTestId('admin-chat-messages').getByText('How can I pay?').last().waitFor({ timeout: 15000 })
    await alice.getByRole('button', { name: 'Mark as closed' }).click()
    await alice.getByTestId('admin-conversations').getByText('Closed').waitFor()
  })
  await step('MoMo details and the assistant switch can be changed in admin settings', async () => {
    await alice.goto(`${SITE}/admin/settings`)
    await alice.locator('#setting-momo-number').waitFor()
    equal([await alice.inputValue('#setting-momo-number'), await alice.inputValue('#setting-momo-code')], ['0781425110', '488852'], 'current MoMo details')
    await alice.fill('#setting-momo-name', 'RAREMEDIA Ltd'); await alice.uncheck('#setting-assistant')
    await alice.getByTestId('store-settings').getByRole('button', { name: 'Save' }).click()
    await alice.getByText('Saved.').waitFor()   // every setting has been written
    await alice.waitForFunction(() => document.querySelector('#setting-momo-name')?.value === 'RAREMEDIA Ltd' && !document.querySelector('#setting-assistant')?.checked)
    equal((await sql(`select setting_value from public.store_settings where setting_key in ('momo_name', 'chat_assistant_enabled') order by setting_key`)).map((row) => row.setting_value), [false, 'RAREMEDIA Ltd'], 'stored settings')
    await sql(`update public.store_settings set setting_value = '"Isaie Uwiragiye"'::jsonb where setting_key = 'momo_name'`)
    await sql(`update public.store_settings set setting_value = 'true'::jsonb where setting_key = 'chat_assistant_enabled'`)
  })
  await alice.screenshot({ path: `${shots}desktop-admin-settings.png`, fullPage: true })
  await step('a customer session cannot use the admin data calls directly', async () => {
    const result = await bob.evaluate(async ({ url, anon, number }) => {
      const session = JSON.parse(Object.entries(localStorage).find(([key]) => key.includes('auth-token'))[1])
      const headers = { apikey: anon, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json', Prefer: 'return=representation' }
      const call = async (method, path, body) => { const r = await fetch(`${url}/rest/v1/${path}`, { method, headers, body: body && JSON.stringify(body) }); const json = await r.json(); return Array.isArray(json) ? json.length : r.status }
      return {
        readOrders: await call('GET', 'orders?select=id'),
        setStatus: await call('PATCH', `orders?order_number=eq.${number}`, { status: 'delivered' }),
        setFee: await call('PATCH', 'delivery_methods?code=eq.kigali', { fee: 0 }),
        setRate: await call('PATCH', 'store_settings?setting_key=eq.rwf_per_usd', { setting_value: 1 }),
        addProduct: await call('POST', 'products', { name: 'Free', slug: 'free', price: 0, stock_quantity: 99 }),
        readAudit: await call('GET', 'audit_logs?select=id'),
      }
    }, { url: local.url, anon: ANON_KEY, number: guestOrderNumber })
    equal(result, { readOrders: 0, setStatus: 0, setFee: 0, setRate: 0, addProduct: 403, readAudit: 0 }, 'direct API calls as a customer')
  })

  console.log('\nKinyarwanda')
  await step('cart, checkout, sign-in and tracking pages are translated', async () => {
    const page = await newPage()
    await addFromShop(page, 'Minimal Smart Watch')
    await page.selectOption('select[aria-label="Language"]', 'rw')
    await page.goto(`${SITE}/cart`)
    await page.getByTestId('go-to-checkout').filter({ hasText: 'Komeza wishyure' }).waitFor()
    await page.goto(`${SITE}/checkout`)
    await page.getByTestId('checkout-total').waitFor()
    const checkout = await page.locator('main').textContent()
    for (const phrase of ['Kwishyura', 'Amazina yombi', 'Intara', 'Akarere', 'Umurenge', 'Emeza ibyo utumije']) ok(checkout.includes(phrase), `checkout shows "${phrase}"`)
    await page.selectOption('#checkout-address-province', 'Kigali City')
    await page.getByText('Kugezwaho muri Kigali').waitFor()
    await page.getByText('Kwishyura ubishyikirijwe').waitFor()
    await page.screenshot({ path: `${shots}desktop-checkout-rw.png`, fullPage: true })
    await page.goto(`${SITE}/login`); await page.getByRole('button', { name: 'Injira' }).waitFor()
    await page.goto(`${SITE}/track`); await page.getByRole('button', { name: 'Kurikirana' }).waitFor()
    await page.context().close()
  })

  // -------------------------------------------------------------------------
  console.log('\nMobile layout (375 px wide)')
  const mobile = await newPage({ width: 375, height: 740 })
  const noOverflow = async (page, name) => {
    await page.waitForTimeout(250)
    const width = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }))
    if (width.scroll > width.client) throw new Error(`${name}: page is ${width.scroll}px wide in a ${width.client}px viewport`)
    await page.screenshot({ path: `${shots}mobile-${name}.png`, fullPage: true })
  }
  await step('no page scrolls sideways on a phone, and a full guest order can be placed', async () => {
    await mobile.goto(SITE); await mobile.locator('article.product-card').first().waitFor(); await noOverflow(mobile, 'home')
    await mobile.goto(`${SITE}/shop`); await mobile.locator('article.product-card', { hasText: 'Compact Bluetooth Speaker' }).getByRole('button', { name: 'Add to cart' }).click(); await noOverflow(mobile, 'shop')
    await mobile.getByRole('button', { name: 'Open menu' }).click()
    await mobile.getByRole('dialog').getByRole('link', { name: 'Track an order' }).waitFor(); await noOverflow(mobile, 'menu')
    await mobile.goto(`${SITE}/cart`); await mobile.getByTestId('cart-line').waitFor(); await noOverflow(mobile, 'cart')
    await mobile.getByTestId('sticky-checkout').click()
    await mobile.getByTestId('checkout-total').waitFor()
    await mobile.fill('#checkout-name', 'Mobile Shopper'); await mobile.fill('#checkout-phone', '0788555666')
    await fillKigaliAddress(mobile)
    await mobile.waitForFunction(() => document.querySelector('[data-testid="checkout-delivery"]')?.textContent.includes('2,000'))
    await noOverflow(mobile, 'checkout')
    await placeOrder(mobile)
    await orderNumberOnPage(mobile); await noOverflow(mobile, 'confirmation')
    for (const path of ['login', 'register', 'forgot-password', 'track']) { await mobile.goto(`${SITE}/${path}`); await mobile.locator('main h1').waitFor(); await noOverflow(mobile, path) }
  })
  await step('account pages fit a phone screen', async () => {
    await mobile.goto(`${SITE}/login`)
    await mobile.fill('#login-email', 'alice@example.com'); await mobile.fill('#login-password', 'correct-horse-1')
    await mobile.getByRole('button', { name: 'Sign in' }).click()
    await mobile.waitForURL(/\/account$/); await mobile.locator('#profile-name').waitFor(); await noOverflow(mobile, 'account')
    await mobile.goto(`${SITE}/account/orders`); await mobile.getByText(aliceOrderNumber).waitFor(); await noOverflow(mobile, 'orders')
    await mobile.getByText(aliceOrderNumber).click(); await mobile.getByTestId('order-number').waitFor(); await noOverflow(mobile, 'order-detail')
    await mobile.goto(`${SITE}/account/addresses`); await mobile.getByText('Muhoza, Musanze').waitFor(); await noOverflow(mobile, 'addresses')
  })

  await step('no JavaScript errors were logged in any browser session', async () => {
    const errors = [guest, alice, bob, abroad, mobile].flatMap((page) => page.errors)
    equal([...errors, ...chatter.errors], [], 'page errors')
  })
} finally {
  await browser.close()
  await new Promise((resolve) => vite.httpServer.close(resolve))
  await local.close()
}

const failed = results.filter((result) => !result.pass)
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`)
process.exit(failed.length ? 1 : 0)
