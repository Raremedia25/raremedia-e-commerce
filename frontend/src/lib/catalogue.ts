import { demoCategories, demoProducts } from '../data/demo'
import type { Category, Product } from '../types'
import { isSupabaseConfigured, supabase } from './supabase'

type Catalogue = { categories: Category[]; products: Product[]; source: 'supabase' | 'demo' }

// Several components on a page need the catalogue (header, page, cart). Share one
// request between them and reuse it for a short while.
const CACHE_MS = 20_000
let cached: { at: number; promise: Promise<Catalogue> } | null = null

/** The catalogue. Pass `fresh: true` when stale prices or stock would matter (cart, checkout errors). */
export function getCatalogue(options: { fresh?: boolean } = {}): Promise<Catalogue> {
  if (!options.fresh && cached && Date.now() - cached.at < CACHE_MS) return cached.promise
  const promise = loadCatalogue()
  cached = { at: Date.now(), promise }
  promise.catch(() => { if (cached?.promise === promise) cached = null })
  return promise
}

async function loadCatalogue(): Promise<Catalogue> {
  if (!isSupabaseConfigured || !supabase) {
    return { categories: demoCategories, products: demoProducts, source: 'demo' }
  }

  const [categoryResult, productResult] = await Promise.all([
    supabase.from('categories').select('id,name,slug,image_url').eq('is_active', true).order('sort_order'),
    supabase.from('products').select('id,name,slug,description,price,currency,stock_quantity,image_url,category_id,is_featured,is_active,created_at,options,product_images(image_url,sort_order),categories(id,name,slug,image_url),promotion_products(promotions(id,name,discount_type,discount_value,starts_at,ends_at,is_active))').eq('is_active', true).order('created_at', { ascending: false }),
  ])

  if (categoryResult.error) throw categoryResult.error
  if (productResult.error) throw productResult.error

  const now = Date.now()
  const products: Product[] = (productResult.data ?? []).map((raw: any) => {
    const links = Array.isArray(raw.promotion_products) ? raw.promotion_products : []
    const active = links.map((link: any) => link.promotions).filter((p: any) =>
      p && p.is_active && new Date(p.starts_at).getTime() <= now && new Date(p.ends_at).getTime() >= now,
    )
    return {
      ...raw,
      category: raw.categories ?? null,
      options: Array.isArray(raw.options) ? raw.options : [],
      gallery: (Array.isArray(raw.product_images) ? [...raw.product_images] : [])
        .sort((a: any, b: any) => a.sort_order - b.sort_order).map((image: any) => image.image_url as string),
      promotion: active[0] ?? null,
    } as Product
  })

  return { categories: (categoryResult.data ?? []) as Category[], products, source: 'supabase' }
}

/** All images of a product, main image first, without duplicates or blanks. */
export function productImages(product: Product): string[] {
  return [...new Set([product.image_url, ...(product.gallery ?? [])].filter(Boolean))]
}

/**
 * Product ids ranked by real sales (database function best_selling_products).
 * Empty when Supabase is not connected or nothing has been sold yet — callers
 * must not present anything as a "best seller" in that case.
 */
export async function getBestSellerIds(limit = 8): Promise<string[]> {
  if (!isSupabaseConfigured || !supabase) return []
  const { data, error } = await supabase.rpc('best_selling_products', { p_limit: limit })
  if (error || !Array.isArray(data)) return []
  return [...data].sort((a: any, b: any) => a.sales_rank - b.sales_rank).map((row: any) => row.product_id as string)
}
