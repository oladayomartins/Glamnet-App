-- Covers for the guides seeded in 20261209000000_blog_posts. The images ship
-- with the app under public/images/blog. Only posts still without a cover are
-- touched, so a cover an admin has already uploaded is kept.

UPDATE "BlogPost" SET "coverImageUrl" = '/images/blog/knotless-braids-price-uk.jpg', "coverImageAlt" = 'Woman with long medium knotless braids in a bright salon' WHERE "slug" = 'knotless-braids-price-uk' AND "coverImageUrl" = '';
UPDATE "BlogPost" SET "coverImageUrl" = '/images/blog/black-hairdresser-near-me.jpg', "coverImageAlt" = 'Black hairdresser combing a smiling client''s natural afro hair in a modern salon' WHERE "slug" = 'black-hairdresser-near-me' AND "coverImageUrl" = '';
UPDATE "BlogPost" SET "coverImageUrl" = '/images/blog/asian-bridal-makeup-uk.jpg', "coverImageAlt" = 'Makeup artist finishing a South Asian bride''s makeup, in a red and gold lehenga' WHERE "slug" = 'asian-bridal-makeup-uk' AND "coverImageUrl" = '';
UPDATE "BlogPost" SET "coverImageUrl" = '/images/blog/last-minute-hair-appointment.jpg', "coverImageAlt" = 'Woman checking a same-day booking on her phone in a salon chair' WHERE "slug" = 'last-minute-hair-appointment' AND "coverImageUrl" = '';
UPDATE "BlogPost" SET "coverImageUrl" = '/images/blog/silk-press-uk-cost-guide.jpg', "coverImageAlt" = 'Woman with a glossy, bouncy silk press on natural hair' WHERE "slug" = 'silk-press-uk-cost-guide' AND "coverImageUrl" = '';
UPDATE "BlogPost" SET "coverImageUrl" = '/images/blog/gele-tying-near-me.jpg', "coverImageAlt" = 'Woman wearing a sculpted gold aso-oke gele at a celebration' WHERE "slug" = 'gele-tying-near-me' AND "coverImageUrl" = '';
UPDATE "BlogPost" SET "coverImageUrl" = '/images/blog/biab-vs-gel-nails.jpg', "coverImageAlt" = 'Nude BIAB nails beside burgundy gel polish nails on a marble surface' WHERE "slug" = 'biab-vs-gel-nails' AND "coverImageUrl" = '';
UPDATE "BlogPost" SET "coverImageUrl" = '/images/blog/frontal-wig-install-cost-uk.jpg', "coverImageAlt" = 'Stylist adjusting a long body-wave lace frontal wig with a natural hairline' WHERE "slug" = 'frontal-wig-install-cost-uk' AND "coverImageUrl" = '';
UPDATE "BlogPost" SET "coverImageUrl" = '/images/blog/how-to-get-more-hair-clients-uk.jpg', "coverImageAlt" = 'Braider photographing a client''s finished braids for social media in her home salon' WHERE "slug" = 'how-to-get-more-hair-clients-uk' AND "coverImageUrl" = '';
