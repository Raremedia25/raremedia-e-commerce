-- RAREMEDIA E-COMMERCE: the store's 18 product categories.
-- Run AFTER 0004_storefront.sql. Safe to run more than once.
--
-- Products keep their category: the two sample categories that changed name
-- ("Fashion", "Home & Living") are renamed in place rather than replaced.

update public.categories set slug = 'fashion-clothing', name = 'Fashion & Clothing'
where slug = 'fashion' and not exists (select 1 from public.categories where slug = 'fashion-clothing');

update public.categories set slug = 'home-kitchen', name = 'Home & Kitchen'
where slug = 'home-living' and not exists (select 1 from public.categories where slug = 'home-kitchen');

insert into public.categories (name, slug, sort_order) values
  ('Electronics', 'electronics', 1),
  ('Fashion & Clothing', 'fashion-clothing', 2),
  ('Home & Kitchen', 'home-kitchen', 3),
  ('Beauty & Personal Care', 'beauty-personal-care', 4),
  ('Computers & Accessories', 'computers-accessories', 5),
  ('Sports & Outdoors', 'sports-outdoors', 6),
  ('Baby & Kids', 'baby-kids', 7),
  ('Automotive', 'automotive', 8),
  ('Office & Stationery', 'office-stationery', 9),
  ('Accessories', 'accessories', 10),
  ('Home Appliances', 'home-appliances', 11),
  ('Food & Beverages', 'food-beverages', 12),
  ('Books & Educational Materials', 'books-education', 13),
  ('Travel & Luggage', 'travel-luggage', 14),
  ('Musical Instruments', 'musical-instruments', 15),
  ('Garden & Outdoor Living', 'garden-outdoor', 16),
  ('Pet Supplies', 'pet-supplies', 17),
  ('Gaming & Entertainment', 'gaming-entertainment', 18)
on conflict (slug) do update set name = excluded.name, sort_order = excluded.sort_order, is_active = true;
