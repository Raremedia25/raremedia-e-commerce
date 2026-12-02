// Browser check of the starter catalogue (demo mode: no database needed).
// Builds the site without Supabase settings and verifies that every category
// lists its products, images load, prices show, and search, promotions and the
// cart work.
//
//   cd frontend && npm run test:catalogue
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { build, preview } from 'vite'

// Empty values win over a local .env file, so this test never touches a real database.
process.env.VITE_SUPABASE_URL = ''
process.env.VITE_SUPABASE_ANON_KEY = ''
const SITE = 'http://127.0.0.1:5182'
const products = JSON.parse(readFileSync(new URL('../../src/data/products.json', import.meta.url), 'utf8'))
const categories = [...new Set(products.map((product) => product.category))]
const outDir = fileURLToPath(new URL('./.dist-demo/', import.meta.url))
await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } })
const server = await preview({ logLevel: 'error', build: { outDir }, preview: { host: '127.0.0.1', port: 5182, strictPort: true } })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const errors = []
page.on('pageerror', (error) => errors.push(error.message))

let failed = 0
const check = (label, ok, detail = '') => { console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`); if (!ok) failed++ }
const amount = (text) => Number(String(text).replace(/[^\d.]/g, ''))
/** Scroll through the page so lazy images load, then count images that failed. */
async function brokenImages() {
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)) }
    await Promise.all([...document.querySelectorAll('article.product-card img')].map((img) => img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; setTimeout(r, 15000) })))
  })
  return page.evaluate(() => [...document.querySelectorAll('article.product-card img')].filter((img) => !img.naturalWidth).map((img) => img.src))
}

try {
  let total = 0, broken = []
  console.log('Products per category on the website')
  for (const category of categories) {
    await page.goto(`${SITE}/shop?category=${category}`)
    await page.locator('article.product-card').first().waitFor()
    const count = await page.locator('article.product-card').count()
    const title = (await page.locator('main h1').textContent()).trim()
    const bad = await brokenImages()
    broken.push(...bad)
    total += count
    check(`${title}`, count >= 10 && bad.length === 0, `${count} products, ${bad.length} images failed`)
  }
  await page.goto(`${SITE}/shop`)
  await page.locator('article.product-card').first().waitFor()
  const all = await page.locator('article.product-card').count()
  check('shop lists every product', all === total && all >= 188, `${all} products`)
  check('all product images load', broken.length === 0, broken.slice(0, 3).join(' '))

  console.log('\nPrices, search, promotions and cart')
  await page.goto(`${SITE}/shop?q=guitar`)
  await page.locator('article.product-card').first().waitFor()
  const guitars = await page.locator('article.product-card').allTextContents()
  check('search finds products', guitars.length === 3 && guitars.every((text) => /guitar/i.test(text)), `${guitars.length} results for "guitar"`)
  const acoustic = guitars.find((text) => text.includes('Acoustic Guitar'))
  check('promotion price, original price and saving are shown', /102,000/.test(acoustic) && /120,000/.test(acoustic) && /−15%/.test(acoustic) && /18,000/.test(acoustic))
  await page.goto(`${SITE}/shop?deals=true`)
  await page.locator('article.product-card').first().waitFor()
  const deals = await page.locator('article.product-card').count()
  check('deals page lists only promoted products', deals === 24, `${deals} products (22 new + 2 existing)`)
  await page.goto(`${SITE}/shop?q=${encodeURIComponent('Studio Wireless')}`)
  await page.locator('article.product-card').first().waitFor()
  check('existing promotion still shown', /52,000/.test(await page.locator('article.product-card').first().textContent()))

  await page.goto(`${SITE}/product/acoustic-guitar`)
  await page.getByTestId('image-carousel').waitFor()
  check('product page shows price and gallery', amount(await page.getByTestId('product-price').textContent()) === 102000 && await page.getByTestId('image-carousel').locator('img').count() === 2)
  await page.mouse.move(2, 500)
  await page.waitForFunction(() => document.querySelector('[data-testid="image-carousel"]')?.dataset.index === '1', null, { timeout: 8000 })
  check('product images move to the next one by themselves', true)
  await page.getByTestId('add-to-cart').click()
  await page.goto(`${SITE}/shop?category=food-beverages`)
  const honey = page.locator('article.product-card', { hasText: 'Natural Honey' })
  check('a product with options offers "Choose options" instead of adding blindly', await honey.getByRole('link', { name: 'Choose options' }).count() === 1 && await honey.getByRole('button', { name: 'Add to cart' }).count() === 0)
  await page.locator('article.product-card', { hasText: 'Dark Chocolate Bar' }).getByRole('button', { name: 'Add to cart' }).click()
  await page.waitForFunction(() => document.querySelector('article.product-card[data-image-index="1"]'), null, { timeout: 9000 })
  check('product cards rotate their images continuously', true)
  await page.goto(`${SITE}/cart`)
  await page.getByTestId('cart-line').first().waitFor()
  check('cart holds the products with the right total', await page.getByTestId('cart-line').count() === 2 && amount(await page.getByTestId('cart-total').textContent()) === 102000 + 3500)
  await page.selectOption('select[aria-label="Currency"]', 'USD')
  check('prices convert to USD', amount(await page.getByTestId('cart-total').textContent()) === 75.36)
  await page.selectOption('select[aria-label="Currency"]', 'RWF')

  console.log('\nProduct options and descriptions')
  await page.goto(`${SITE}/product/android-smartphone-128gb`)
  await page.getByTestId('product-options').waitFor()
  check('phone shows its options and base price', (await page.getByTestId('product-options').textContent()).includes('Storage') && amount(await page.getByTestId('product-price').textContent()) === 256500)
  await page.getByTestId('add-to-cart').click()
  await page.getByRole('status').filter({ hasText: 'Please choose: Storage, Colour' }).waitFor()
  check('nothing is added until every option is chosen', await page.getByTestId('toast').count() === 0)
  await page.getByRole('radio', { name: /256GB/ }).click()
  await page.getByRole('radio', { name: 'Blue' }).click()
  check('price follows the chosen storage (285,000 + 60,000, less 10%)', amount(await page.getByTestId('product-price').textContent()) === 310500)
  await page.getByTestId('add-to-cart').click()
  await page.getByRole('radio', { name: /128GB/ }).click()
  await page.getByRole('radio', { name: 'Black' }).click()
  await page.getByTestId('add-to-cart').click()
  await page.goto(`${SITE}/cart`)
  await page.getByTestId('cart-line').first().waitFor()
  const chosen = await page.getByTestId('cart-options').allTextContents()
  check('each choice is its own line in the bag', chosen.includes('Colour: Blue · Storage: 256GB') && chosen.includes('Colour: Black · Storage: 128GB'), chosen.join(' | '))
  check('bag total includes both phones', amount(await page.getByTestId('cart-total').textContent()) === 102000 + 3500 + 310500 + 256500)
  await page.goto(`${SITE}/product/long-grain-rice-5kg`)
  await page.getByRole('radio', { name: /25 kg/ }).click()
  check('food is sold by weight', amount(await page.getByTestId('product-price').textContent()) === 9000 + 33000)
  await page.goto(`${SITE}/product/classic-denim-jeans`)
  check('clothes offer sizes', await page.getByTestId('product-options').getByRole('radio').count() === 5)
  const undescribed = products.filter((product) => !product.description || product.description.trim().length < 20).map((product) => product.slug)
  check('every product has a description', undescribed.length === 0, undescribed.join(', '))
  check('the description is shown on the product page', (await page.getByTestId('product-description').textContent()).trim().length > 20)
  await page.goto(SITE)
  await page.getByTestId('category-tiles').waitFor()
  check('home page shows the 18 categories', await page.getByTestId('category-tiles').locator('a').count() === 18)
  await page.getByTestId('category-tiles').scrollIntoViewIfNeeded()
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="category-tiles"] img')].every((img) => img.complete), null, { timeout: 30000 })
  const tiles = await page.evaluate(() => [...document.querySelectorAll('[data-testid="category-tiles"] img')].map((img) => img.naturalWidth > 0 && img.style.display !== 'none'))
  check('every category has a picture that loads', tiles.length === 18 && tiles.every(Boolean), `${tiles.filter(Boolean).length} of ${tiles.length} pictures loaded`)
  check('no JavaScript errors', errors.length === 0, errors[0])
} finally {
  await browser.close()
  await new Promise((resolve) => server.httpServer.close(resolve))
}
console.log(`\n${failed ? `${failed} check(s) failed` : 'all checks passed'}`)
process.exit(failed ? 1 : 0)
