-- RAREMEDIA E-COMMERCE: a picture for each of the 18 categories.
-- Run AFTER 0007_momo_proofs_and_chat.sql. Safe to run more than once.
--
-- Each category is represented by the photo of one of its own starter products.
-- The website already falls back to these same pictures when a category has no
-- image_url, so this migration only makes the database the place they live.
update public.categories c set image_url = v.image_url
from (values
  ('electronics', 'https://cdn.stocksnap.io/img-thumbs/960w/O4V3KXZI1T.jpg'),
  ('fashion-clothing', 'https://cdn.stocksnap.io/img-thumbs/960w/BCRQWOTPWM.jpg'),
  ('home-kitchen', 'https://images.rawpixel.com/editor_1024/cHJpdmF0ZS9zdGF0aWMvaW1hZ2Uvd2Vic2l0ZS8yMDIyLTA0L2xyL2lzOTgwMC1pbWFnZS1rd3Z3c2RmOS5qcGc.jpg'),
  ('beauty-personal-care', 'https://cdn.stocksnap.io/img-thumbs/960w/PZ0Z7K0JRR.jpg'),
  ('computers-accessories', 'https://cdn.stocksnap.io/img-thumbs/960w/DUAHA1V312.jpg'),
  ('sports-outdoors', 'https://cdn.stocksnap.io/img-thumbs/960w/1Q2U0J72YG.jpg'),
  ('baby-kids', 'https://live.staticflickr.com/65535/53097229211_2b5d91eb29_b.jpg'),
  ('automotive', 'https://images.rawpixel.com/editor_1024/cHJpdmF0ZS9zdGF0aWMvaW1hZ2Uvd2Vic2l0ZS8yMDIyLTA0L2xyL3B4MTA2MzEyNS1pbWFnZS1rejJlOHlkdi5qcGc.jpg'),
  ('office-stationery', 'https://cdn.stocksnap.io/img-thumbs/960w/QUDRF9ALH7.jpg'),
  ('accessories', 'https://images.rawpixel.com/editor_1024/cHJpdmF0ZS9zdGF0aWMvaW1hZ2Uvd2Vic2l0ZS8yMDIyLTA0L2xyL2ZyZWVyYW5nZXBleGVsczA1NjU1LWltYWdlLWt6MmU0cXozLmpwZw.jpg'),
  ('home-appliances', 'https://cdn.stocksnap.io/img-thumbs/960w/0UTZ00FWC6.jpg'),
  ('food-beverages', 'https://cdn.stocksnap.io/img-thumbs/960w/JKL8K7OBGX.jpg'),
  ('books-education', 'https://cdn.stocksnap.io/img-thumbs/960w/U74O1AOW5J.jpg'),
  ('travel-luggage', 'https://cdn.stocksnap.io/img-thumbs/960w/LBOGQME99N.jpg'),
  ('musical-instruments', 'https://cdn.stocksnap.io/img-thumbs/960w/LZDL90URQB.jpg'),
  ('garden-outdoor', 'https://live.staticflickr.com/65535/55395556340_2ce26a3e33_b.jpg'),
  ('pet-supplies', 'https://cdn.stocksnap.io/img-thumbs/960w/YTB7ZXMUQQ.jpg'),
  ('gaming-entertainment', 'https://cdn.stocksnap.io/img-thumbs/960w/NUAITIXILP.jpg')
) as v(slug, image_url)
where c.slug = v.slug;
