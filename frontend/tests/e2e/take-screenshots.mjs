// Takes pictures of the running site and saves them in the project's `images` folder.
// Nothing is ordered or changed: products are only put in this browser's bag.
//
//   Start the site first (port 5180), then:   cd frontend && node tests/e2e/take-screenshots.mjs
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const SITE = process.env.SITE_URL || 'http://localhost:5180'
const folder = fileURLToPath(new URL('../../../images/', import.meta.url))
mkdirSync(folder, { recursive: true })

const browser = await chromium.launch()
// These pictures are not real visits: do not count them, and keep the "rate us" question out of the pictures.
const quiet = () => { try { localStorage.setItem('rm-visit-day', new Date().toISOString().slice(0, 10)); sessionStorage.setItem('rm-rating-dismissed', '1') } catch { /* about:blank */ } }
const problems = []
const check = (name, passed, detail = '') => { console.log(`${passed ? '  ok  ' : ' FAIL '} ${name}${detail ? ` — ${detail}` : ''}`); if (!passed) problems.push(name) }

async function settle(page) {
  await page.waitForLoadState('networkidle').catch(() => undefined)
  await page.waitForTimeout(700)
}
async function shot(page, name, options = {}) {
  await settle(page)
  await page.screenshot({ path: `${folder}${name}.png`, ...options })
  console.log(`  saved images/${name}.png`)
}
const noSidewaysScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

// --- Computer -----------------------------------------------------------------
const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } })
await desktop.addInitScript(quiet)
const page = await desktop.newPage()
await page.goto(SITE)
await page.locator('article.product-card').first().waitFor()
await shot(page, '01-home')
check('no bag panel while the bag is empty', await page.getByTestId('cart-sidebar').count() === 0)
const hero = page.getByTestId('hero')
check('the top banner advertises many products', await hero.locator('[data-slide="product"]').count() >= 10, `${await hero.locator('[data-slide]').count()} slides`)
await hero.locator('button[aria-current]').nth(1).click()
await shot(page, '01b-home-product-advert')

await page.goto(`${SITE}/shop`)
await page.locator('article.product-card').first().waitFor()
await shot(page, '02-shop')

const addButtons = page.locator('article.product-card').getByRole('button', { name: 'Add to cart' })
await addButtons.nth(0).click()
await page.getByTestId('cart-sidebar').waitFor()
await addButtons.nth(1).click()
await addButtons.nth(2).click()
check('bag panel appears on the right after choosing products', await page.getByTestId('sidebar-line').count() === 3)
const box = await page.getByTestId('cart-sidebar').boundingBox()
check('bag panel is on the right edge and fully on screen', Math.round(box.x + box.width) === 1440 && box.y >= 0 && Math.round(box.y + box.height) <= 900, JSON.stringify(box))
check('shop page does not scroll sideways with the panel', await noSidewaysScroll(page))
const chat = await page.getByTestId('chat-open').boundingBox()
check('chat button does not cover the panel', chat.x + chat.width <= box.x)
await shot(page, '03-shop-with-bag-on-right')

await page.mouse.wheel(0, 1600)
await page.waitForTimeout(500)
const scrolled = await page.getByTestId('cart-sidebar').boundingBox()
check('bag panel stays in view while scrolling', scrolled.y >= 0 && scrolled.y < 200 && Math.round(scrolled.y + scrolled.height) <= 900, JSON.stringify(scrolled))

await page.goto(`${SITE}/product/android-smartphone-128gb`)
await page.getByTestId('product-options').waitFor()
await page.getByRole('radio', { name: /256GB/ }).click()
await page.getByRole('radio', { name: 'Blue' }).click()
await page.getByTestId('add-to-cart').click()
check('a product with options shows its choice in the panel', (await page.getByTestId('cart-sidebar').textContent()).includes('256GB'))
check('product page does not scroll sideways with the panel', await noSidewaysScroll(page))
await shot(page, '04-product-options-and-bag')

await page.getByRole('button', { name: 'Hide bag' }).click()
check('the panel can be hidden', await page.getByTestId('cart-sidebar').count() === 0)

await page.goto(`${SITE}/shop?category=fashion-clothing`)
await page.locator('article.product-card').first().waitFor()
await shot(page, '05-category')

await page.goto(`${SITE}/cart`)
await page.getByTestId('cart-line').first().waitFor()
check('the bag page itself has no second panel', await page.getByTestId('cart-sidebar').count() === 0)
await shot(page, '06-bag-page')

await page.goto(`${SITE}/checkout`)
await settle(page)
await shot(page, '07-checkout', { fullPage: true })

await page.goto(`${SITE}/track`)
await shot(page, '08-track-order')
await page.goto(`${SITE}/login`)
await shot(page, '09-sign-in')

await page.goto(SITE)
await page.getByTestId('chat-open').click()
await page.getByTestId('chat-panel').waitFor()
await shot(page, '10-chat')
await desktop.close()

// --- Smaller laptop: the panel must still fit ------------------------------------
const laptop = await browser.newContext({ viewport: { width: 1280, height: 720 } })
await laptop.addInitScript(quiet)
const small = await laptop.newPage()
await small.goto(`${SITE}/shop`)
await small.locator('article.product-card').first().waitFor()
await small.locator('article.product-card').getByRole('button', { name: 'Add to cart' }).first().click()
await small.getByTestId('cart-sidebar').waitFor()
check('1280px laptop: no sideways scroll with the panel', await noSidewaysScroll(small))
await shot(small, '11-laptop-shop-with-bag')
await laptop.close()

// --- Phone ----------------------------------------------------------------------
const phone = await browser.newContext({ viewport: { width: 375, height: 760 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
await phone.addInitScript(quiet)
const mobile = await phone.newPage()
await mobile.goto(SITE)
await mobile.locator('article.product-card').first().waitFor()
await shot(mobile, '12-phone-home')
await mobile.goto(`${SITE}/shop`)
await mobile.locator('article.product-card').first().waitFor()
await mobile.locator('article.product-card').getByRole('button', { name: 'Add to cart' }).first().click()
check('phone: no side panel (the bag is in the bottom bar)', !(await mobile.getByTestId('cart-sidebar').isVisible().catch(() => false)))
check('phone: no sideways scroll', await noSidewaysScroll(mobile))
await shot(mobile, '13-phone-shop')
await mobile.goto(`${SITE}/product/classic-denim-jeans`)
await mobile.getByTestId('product-options').waitFor()
await shot(mobile, '14-phone-product')
await phone.close()

await browser.close()
console.log(problems.length ? `\n${problems.length} problem(s): ${problems.join('; ')}` : `\nAll checks passed. Pictures are in ${folder}`)
process.exit(problems.length ? 1 : 0)
