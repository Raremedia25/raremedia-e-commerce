import {
  Apple, Baby, BookOpen, Car, Dumbbell, Flower2, Gamepad2, Guitar, Laptop, Luggage, Paperclip, PawPrint, Refrigerator, Shirt,
  ShoppingBag, Smartphone, Sparkles, Utensils, Watch, type LucideIcon,
} from 'lucide-react'

/**
 * The store's product categories, in display order.
 * The same list is installed in the database by backend/supabase/migrations/0005_categories.sql;
 * here it supplies the Kinyarwanda name, the icon and a default picture for each category (matched by slug)
 * and the categories of the demo catalogue.
 */
export const storeCategories: { slug: string; image: string; name: string; rw: string; icon: LucideIcon }[] = [
  { slug: 'electronics', image: 'https://cdn.stocksnap.io/img-thumbs/960w/O4V3KXZI1T.jpg', name: 'Electronics', rw: 'Ikoranabuhanga', icon: Smartphone },
  { slug: 'fashion-clothing', image: 'https://cdn.stocksnap.io/img-thumbs/960w/BCRQWOTPWM.jpg', name: 'Fashion & Clothing', rw: 'Imideli n’imyambaro', icon: Shirt },
  { slug: 'home-kitchen', image: 'https://images.rawpixel.com/editor_1024/cHJpdmF0ZS9zdGF0aWMvaW1hZ2Uvd2Vic2l0ZS8yMDIyLTA0L2xyL2lzOTgwMC1pbWFnZS1rd3Z3c2RmOS5qcGc.jpg', name: 'Home & Kitchen', rw: 'Urugo n’igikoni', icon: Utensils },
  { slug: 'beauty-personal-care', image: 'https://cdn.stocksnap.io/img-thumbs/960w/PZ0Z7K0JRR.jpg', name: 'Beauty & Personal Care', rw: 'Ubwiza n’isuku y’umubiri', icon: Sparkles },
  { slug: 'computers-accessories', image: 'https://cdn.stocksnap.io/img-thumbs/960w/DUAHA1V312.jpg', name: 'Computers & Accessories', rw: 'Mudasobwa n’ibikoresho byazo', icon: Laptop },
  { slug: 'sports-outdoors', image: 'https://cdn.stocksnap.io/img-thumbs/960w/1Q2U0J72YG.jpg', name: 'Sports & Outdoors', rw: 'Siporo n’ibyo hanze', icon: Dumbbell },
  { slug: 'baby-kids', image: 'https://live.staticflickr.com/65535/53097229211_2b5d91eb29_b.jpg', name: 'Baby & Kids', rw: 'Impinja n’abana', icon: Baby },
  { slug: 'automotive', image: 'https://images.rawpixel.com/editor_1024/cHJpdmF0ZS9zdGF0aWMvaW1hZ2Uvd2Vic2l0ZS8yMDIyLTA0L2xyL3B4MTA2MzEyNS1pbWFnZS1rejJlOHlkdi5qcGc.jpg', name: 'Automotive', rw: 'Ibinyabiziga', icon: Car },
  { slug: 'office-stationery', image: 'https://cdn.stocksnap.io/img-thumbs/960w/QUDRF9ALH7.jpg', name: 'Office & Stationery', rw: 'Ibiro n’ibikoresho byo kwandika', icon: Paperclip },
  { slug: 'accessories', image: 'https://images.rawpixel.com/editor_1024/cHJpdmF0ZS9zdGF0aWMvaW1hZ2Uvd2Vic2l0ZS8yMDIyLTA0L2xyL2ZyZWVyYW5nZXBleGVsczA1NjU1LWltYWdlLWt6MmU0cXozLmpwZw.jpg', name: 'Accessories', rw: 'Ibikoresho byunganira', icon: Watch },
  { slug: 'home-appliances', image: 'https://cdn.stocksnap.io/img-thumbs/960w/0UTZ00FWC6.jpg', name: 'Home Appliances', rw: 'Ibikoresho byo mu rugo', icon: Refrigerator },
  { slug: 'food-beverages', image: 'https://cdn.stocksnap.io/img-thumbs/960w/JKL8K7OBGX.jpg', name: 'Food & Beverages', rw: 'Ibiribwa n’ibinyobwa', icon: Apple },
  { slug: 'books-education', image: 'https://cdn.stocksnap.io/img-thumbs/960w/U74O1AOW5J.jpg', name: 'Books & Educational Materials', rw: 'Ibitabo n’imfashanyigisho', icon: BookOpen },
  { slug: 'travel-luggage', image: 'https://cdn.stocksnap.io/img-thumbs/960w/LBOGQME99N.jpg', name: 'Travel & Luggage', rw: 'Ingendo n’ibikapu', icon: Luggage },
  { slug: 'musical-instruments', image: 'https://cdn.stocksnap.io/img-thumbs/960w/LZDL90URQB.jpg', name: 'Musical Instruments', rw: 'Ibikoresho bya muzika', icon: Guitar },
  { slug: 'garden-outdoor', image: 'https://live.staticflickr.com/65535/55395556340_2ce26a3e33_b.jpg', name: 'Garden & Outdoor Living', rw: 'Ubusitani n’ubuzima bwo hanze', icon: Flower2 },
  { slug: 'pet-supplies', image: 'https://cdn.stocksnap.io/img-thumbs/960w/YTB7ZXMUQQ.jpg', name: 'Pet Supplies', rw: 'Ibikoresho by’amatungo yo mu rugo', icon: PawPrint },
  { slug: 'gaming-entertainment', image: 'https://cdn.stocksnap.io/img-thumbs/960w/NUAITIXILP.jpg', name: 'Gaming & Entertainment', rw: 'Imikino n’imyidagaduro', icon: Gamepad2 },
]

const bySlug = new Map(storeCategories.map((category) => [category.slug, category]))

/** Icon for a category; categories an admin adds later get a neutral icon. */
export const categoryIcon = (slug: string): LucideIcon => bySlug.get(slug)?.icon ?? ShoppingBag
export const categoryKinyarwanda = (slug: string): string | undefined => bySlug.get(slug)?.rw

/** The picture that represents a category: the one stored in the database, or the store's default for that category. */
export const categoryImage = (category: { slug: string; image_url?: string | null }): string | undefined =>
  category.image_url || bySlug.get(category.slug)?.image
