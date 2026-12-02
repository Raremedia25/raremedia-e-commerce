-- Optional sample catalogue for development / preview.
insert into public.categories (name, slug, description, sort_order, image_url) values
  ('Electronics', 'electronics', 'Useful technology for everyday life.', 1, 'https://images.unsplash.com/photo-1498049794561-7780e7231661?auto=format&fit=crop&w=700&q=80'),
  ('Fashion & Clothing', 'fashion-clothing', 'Everyday style and essentials.', 2, 'https://images.unsplash.com/photo-1483985988355-763728e1935b?auto=format&fit=crop&w=700&q=80'),
  ('Home & Kitchen', 'home-kitchen', 'Thoughtful pieces for your space.', 3, 'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?auto=format&fit=crop&w=700&q=80'),
  ('Accessories', 'accessories', 'Finishing touches and useful extras.', 10, 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=700&q=80')
on conflict (slug) do nothing;

insert into public.products (category_id, name, slug, sku, description, price, currency, stock_quantity, image_url, is_featured, is_active)
select c.id, v.name, v.slug, v.sku, v.description, v.price, 'RWF', v.stock, v.image_url, v.featured, true
from (values
  ('Studio Wireless Headphones','studio-wireless-headphones','RM-ELE-001','Comfortable over-ear wireless headphones with clear sound and long battery life.',65000,18,'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=85',true,'electronics'),
  ('Minimal Smart Watch','minimal-smart-watch','RM-ELE-002','A versatile smartwatch for everyday activity and personal style.',82000,12,'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=900&q=85',true,'electronics'),
  ('Everyday Leather Backpack','everyday-leather-backpack','RM-FAS-001','A practical backpack with a refined silhouette.',54000,9,'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=900&q=85',true,'fashion-clothing'),
  ('Modern Desk Lamp','modern-desk-lamp','RM-HOM-001','A simple modern desk lamp for your workspace.',38000,22,'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?auto=format&fit=crop&w=900&q=85',true,'home-kitchen'),
  ('Classic Everyday Sneakers','classic-everyday-sneakers','RM-FAS-002','Easy-to-wear sneakers designed for everyday comfort.',47000,15,'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=85',false,'fashion-clothing'),
  ('Ceramic Coffee Set','ceramic-coffee-set','RM-HOM-002','A simple ceramic set for slow mornings and sharing coffee.',29000,30,'https://images.unsplash.com/photo-1511920170033-f8396924c348?auto=format&fit=crop&w=900&q=85',false,'home-kitchen'),
  ('Everyday Sunglasses','everyday-sunglasses','RM-ACC-001','A lightweight classic frame for everyday looks.',22000,25,'https://images.unsplash.com/photo-1511499767150-a48a237f0083?auto=format&fit=crop&w=900&q=85',false,'accessories'),
  ('Compact Bluetooth Speaker','compact-bluetooth-speaker','RM-ELE-003','Portable sound in a compact form for home, work and travel.',49000,14,'https://images.unsplash.com/photo-1608043152269-423dbba4e7e1?auto=format&fit=crop&w=900&q=85',false,'electronics')
) as v(name,slug,sku,description,price,stock,image_url,featured,category_slug)
join public.categories c on c.slug = v.category_slug
on conflict (slug) do nothing;

-- Demonstration promotion: 20% off two products for seven days from execution.
with promo as (
  insert into public.promotions (name, description, discount_type, discount_value, starts_at, ends_at, is_active)
  select 'Welcome deals', 'Sample promotion for testing the sale-price presentation.', 'percentage', 20, now() - interval '1 day', now() + interval '7 days', true
  where not exists (select 1 from public.promotions where name = 'Welcome deals')
  returning id
)
insert into public.promotion_products (promotion_id, product_id)
select promo.id, p.id from promo cross join public.products p
where p.slug in ('studio-wireless-headphones','classic-everyday-sneakers')
on conflict do nothing;

-- Extra gallery images (the product page shows them as an auto-advancing gallery).
insert into public.product_images (product_id, image_url, sort_order)
select p.id, v.image_url, v.sort_order
from (values
  ('studio-wireless-headphones', 'https://images.unsplash.com/photo-1583394838336-acd977736f90?auto=format&fit=crop&w=900&q=85', 1),
  ('studio-wireless-headphones', 'https://images.unsplash.com/photo-1484704849700-f032a568e944?auto=format&fit=crop&w=900&q=85', 2),
  ('minimal-smart-watch', 'https://images.unsplash.com/photo-1524592094714-0f0654e20314?auto=format&fit=crop&w=900&q=85', 1),
  ('minimal-smart-watch', 'https://images.unsplash.com/photo-1546868871-7041f2a55e12?auto=format&fit=crop&w=900&q=85', 2),
  ('everyday-leather-backpack', 'https://images.unsplash.com/photo-1622560480605-d83c853bc5c3?auto=format&fit=crop&w=900&q=85', 1),
  ('modern-desk-lamp', 'https://images.unsplash.com/photo-1513506003901-1e6a229e2d15?auto=format&fit=crop&w=900&q=85', 1),
  ('classic-everyday-sneakers', 'https://images.unsplash.com/photo-1460353581641-37baddab0fa2?auto=format&fit=crop&w=900&q=85', 1),
  ('classic-everyday-sneakers', 'https://images.unsplash.com/photo-1491553895911-0055eca6402d?auto=format&fit=crop&w=900&q=85', 2),
  ('ceramic-coffee-set', 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=900&q=85', 1),
  ('everyday-sunglasses', 'https://images.unsplash.com/photo-1572635196237-14b3f281503f?auto=format&fit=crop&w=900&q=85', 1),
  ('compact-bluetooth-speaker', 'https://images.unsplash.com/photo-1545454675-3531b543be5d?auto=format&fit=crop&w=900&q=85', 1)
) as v(slug, image_url, sort_order)
join public.products p on p.slug = v.slug
where not exists (select 1 from public.product_images i where i.product_id = p.id and i.image_url = v.image_url);
