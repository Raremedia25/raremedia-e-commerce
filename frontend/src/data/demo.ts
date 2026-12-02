import type { Category, Product } from '../types'
import { storeCategories } from './categories'
import storeProducts from './products.json'
import promotionRules from './promotions.json'

export const demoCategories: Category[] = storeCategories.map((category) => ({ id: `cat-${category.slug}`, name: category.name, slug: category.slug, image_url: category.image }))
const category = (slug: string) => demoCategories.find((item) => item.slug === slug)!

const activePromotion = {
  id: 'promo-weekly',
  name: 'Weekly special',
  discount_type: 'percentage' as const,
  discount_value: 20,
  starts_at: new Date(Date.now() - 86400000).toISOString(),
  ends_at: new Date(Date.now() + 7 * 86400000).toISOString(),
  is_active: true,
}

export const demoProducts: Product[] = [
  { id: 'p1', name: 'Studio Wireless Headphones', slug: 'studio-wireless-headphones', gallery: ['https://images.unsplash.com/photo-1583394838336-acd977736f90?auto=format&fit=crop&w=900&q=85', 'https://images.unsplash.com/photo-1484704849700-f032a568e944?auto=format&fit=crop&w=900&q=85'], description: 'Comfortable over-ear wireless headphones with clear sound, long battery life and a clean everyday design.', price: 65000, currency: 'RWF', stock_quantity: 18, image_url: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=85', category_id: 'cat-electronics', category: category('electronics'), is_featured: true, is_active: true, promotion: activePromotion },
  { id: 'p2', name: 'Minimal Smart Watch', slug: 'minimal-smart-watch', gallery: ['https://images.unsplash.com/photo-1524592094714-0f0654e20314?auto=format&fit=crop&w=900&q=85', 'https://images.unsplash.com/photo-1546868871-7041f2a55e12?auto=format&fit=crop&w=900&q=85'], description: 'A versatile smartwatch for everyday activity, notifications and personal style.', price: 82000, currency: 'RWF', stock_quantity: 12, image_url: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=900&q=85', category_id: 'cat-electronics', category: category('electronics'), is_featured: true, is_active: true },
  { id: 'p3', name: 'Everyday Leather Backpack', slug: 'everyday-leather-backpack', gallery: ['https://images.unsplash.com/photo-1622560480605-d83c853bc5c3?auto=format&fit=crop&w=900&q=85'], description: 'A practical backpack with a refined silhouette and space for the things you carry every day.', price: 54000, currency: 'RWF', stock_quantity: 9, image_url: 'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=900&q=85', category_id: 'cat-fashion-clothing', category: category('fashion-clothing'), is_featured: true, is_active: true },
  { id: 'p4', name: 'Modern Desk Lamp', slug: 'modern-desk-lamp', gallery: ['https://images.unsplash.com/photo-1513506003901-1e6a229e2d15?auto=format&fit=crop&w=900&q=85'], description: 'A simple, modern desk lamp that brings warm light to your workspace.', price: 38000, currency: 'RWF', stock_quantity: 22, image_url: 'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?auto=format&fit=crop&w=900&q=85', category_id: 'cat-home-kitchen', category: category('home-kitchen'), is_featured: true, is_active: true },
  { id: 'p5', name: 'Classic Everyday Sneakers', slug: 'classic-everyday-sneakers', gallery: ['https://images.unsplash.com/photo-1460353581641-37baddab0fa2?auto=format&fit=crop&w=900&q=85', 'https://images.unsplash.com/photo-1491553895911-0055eca6402d?auto=format&fit=crop&w=900&q=85'], description: 'Easy-to-wear sneakers designed for comfort and versatile everyday outfits.', price: 47000, currency: 'RWF', stock_quantity: 15, image_url: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=85', category_id: 'cat-fashion-clothing', category: category('fashion-clothing'), is_featured: false, is_active: true, promotion: activePromotion },
  { id: 'p6', name: 'Ceramic Coffee Set', slug: 'ceramic-coffee-set', gallery: ['https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=900&q=85'], description: 'A beautifully simple ceramic set for slow mornings and sharing coffee.', price: 29000, currency: 'RWF', stock_quantity: 30, image_url: 'https://images.unsplash.com/photo-1511920170033-f8396924c348?auto=format&fit=crop&w=900&q=85', category_id: 'cat-home-kitchen', category: category('home-kitchen'), is_featured: false, is_active: true },
  { id: 'p7', name: 'Everyday Sunglasses', slug: 'everyday-sunglasses', gallery: ['https://images.unsplash.com/photo-1572635196237-14b3f281503f?auto=format&fit=crop&w=900&q=85'], description: 'A lightweight classic frame that pairs easily with everyday looks.', price: 22000, currency: 'RWF', stock_quantity: 25, image_url: 'https://images.unsplash.com/photo-1511499767150-a48a237f0083?auto=format&fit=crop&w=900&q=85', category_id: 'cat-accessories', category: category('accessories'), is_featured: false, is_active: true },
  { id: 'p8', name: 'Compact Bluetooth Speaker', slug: 'compact-bluetooth-speaker', gallery: ['https://images.unsplash.com/photo-1545454675-3531b543be5d?auto=format&fit=crop&w=900&q=85'], description: 'Portable sound in a compact form for home, work and travel.', price: 49000, currency: 'RWF', stock_quantity: 14, image_url: 'https://images.unsplash.com/photo-1608043152269-423dbba4e7e1?auto=format&fit=crop&w=900&q=85', category_id: 'cat-electronics', category: category('electronics'), is_featured: false, is_active: true },
]

// The store's starter products (the same list backend/supabase/seed_products.sql installs in the database).
const rules = promotionRules as Record<string, { discount_type: 'percentage' | 'fixed'; discount_value: number; days: number }>
const demoPromotion = (name: string) => ({
  id: `promo-${name}`, name, discount_type: rules[name].discount_type, discount_value: rules[name].discount_value,
  starts_at: new Date(Date.now() - 3600000).toISOString(), ends_at: new Date(Date.now() + rules[name].days * 86400000).toISOString(), is_active: true,
})
demoProducts.push(...storeProducts.map((product): Product => ({
  id: `demo-${product.slug}`, name: product.name, slug: product.slug, description: product.description, price: product.price, currency: 'RWF',
  stock_quantity: product.stock, image_url: product.image, gallery: product.gallery, options: product.options, category_id: `cat-${product.category}`, category: category(product.category),
  is_featured: false, is_active: true, promotion: 'promotion' in product && product.promotion ? demoPromotion(product.promotion) : undefined,
})))
