// Product options: size, storage, weight, colour...
//
// A product defines option groups; the customer picks one value in each. The
// price shown here (product price + the chosen values' differences) is for
// display. The database recalculates it at checkout and is the authority.
import type { Locale, Product, ProductOptionGroup } from '../types'

/** What the customer chose: group name -> value label, e.g. { Storage: '256GB', Colour: 'Blue' }. */
export type Selection = Record<string, string>

export const optionGroups = (product: Product): ProductOptionGroup[] => product.options ?? []
export const hasOptions = (product: Product) => optionGroups(product).length > 0

/** Identifies a cart line: the same product with different options is a different line. */
export function lineKey(productId: string, selection: Selection | undefined): string {
  const entries = Object.entries(selection ?? {}).sort(([a], [b]) => a.localeCompare(b))
  return entries.length ? `${productId}|${entries.map(([name, value]) => `${name}=${value}`).join('|')}` : productId
}

/** Groups the customer has not chosen yet (or whose chosen value no longer exists). */
export function missingGroups(product: Product, selection: Selection | undefined): string[] {
  return optionGroups(product).filter((group) => !group.values.some((value) => value.label === selection?.[group.name])).map((group) => group.name)
}

/** The selection reduced to this product's own groups and existing values. */
export function cleanSelection(product: Product, selection: Selection | undefined): Selection {
  const clean: Selection = {}
  for (const group of optionGroups(product)) {
    const chosen = selection?.[group.name]
    if (chosen && group.values.some((value) => value.label === chosen)) clean[group.name] = chosen
  }
  return clean
}

/** Sum of the price differences of the chosen values (in the product's currency). */
export function optionDelta(product: Product, selection: Selection | undefined): number {
  return optionGroups(product).reduce((sum, group) => {
    const value = group.values.find((item) => item.label === selection?.[group.name])
    return sum + (value?.price_delta ?? 0)
  }, 0)
}

const groupNamesRw: Record<string, string> = {
  Size: 'Ingano', 'Shoe size': 'Nimero y’inkweto', Colour: 'Ibara', Color: 'Ibara', Storage: 'Ububiko', 'Memory and storage': 'Ububiko',
  Weight: 'Uburemere', Volume: 'Ingano', Capacity: 'Ingano', Thickness: 'Umubyimba', Age: 'Imyaka', 'Wheel size': 'Ingano y’ipine',
  Set: 'Seti', Pack: 'Ipaki',
}
/** Group name in the customer's language (common names are translated; others are shown as entered by the admin). */
export const groupLabel = (locale: Locale, name: string) => (locale === 'rw' && groupNamesRw[name]) || name

/** "Colour: Blue · Storage: 256GB". Always in the same (alphabetical) order, wherever the choice is shown. */
export function describeSelection(locale: Locale, selection: Selection | null | undefined): string {
  return Object.entries(selection ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([name, value]) => `${groupLabel(locale, name)}: ${value}`).join(' · ')
}

// --- Admin: options are edited as plain text, one group per line -------------
//   Size: S, M, L, XL
//   Storage: 128GB, 256GB (+60000)

export function formatOptions(groups: ProductOptionGroup[]): string {
  return groups.map((group) => `${group.name}: ${group.values.map((value) => (value.price_delta ? `${value.label} (${value.price_delta > 0 ? '+' : ''}${value.price_delta})` : value.label)).join(', ')}`).join('\n')
}

/** Returns the groups, or null when a line cannot be understood. */
export function parseOptions(text: string): ProductOptionGroup[] | null {
  const groups: ProductOptionGroup[] = []
  for (const line of text.split('\n').map((item) => item.trim()).filter(Boolean)) {
    const colon = line.indexOf(':')
    if (colon < 1) return null
    const name = line.slice(0, colon).trim()
    // Split on commas, but not the thousands comma inside a price such as "(+2,000)".
    const values = line.slice(colon + 1).split(/,(?![^()]*\))/).map((item) => item.trim()).filter(Boolean).map((item) => {
      const match = item.match(/^(.*?)\s*\(\s*([+-]?\s*[\d\s,.]+)\s*\)$/)
      if (!match) return { label: item }
      const delta = Number(match[2].replace(/[\s,]/g, ''))
      return Number.isFinite(delta) && delta !== 0 ? { label: match[1].trim(), price_delta: delta } : { label: match[1].trim() }
    })
    if (!name || name.length > 40 || !values.length || values.some((value) => !value.label || value.label.length > 40)) return null
    if (new Set(values.map((value) => value.label)).size !== values.length || groups.some((group) => group.name === name)) return null
    groups.push({ name, values })
  }
  return groups.length <= 6 ? groups : null
}
