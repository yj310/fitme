-- 옷 한 벌에 사진 여러 장 (대표 사진은 image_path 그대로).
-- photos: [{"path": "<user_id>/<uuid>.webp", "role": "worn" | "model" | "product", "other_color": false}, ...]
--   worn  = 내가 입은 사진 (AI 태그의 최우선 기준)
--   model = 쇼핑몰 모델 착용 사진, product = 상품 사진. other_color=true 면 색이 달라 핏 참고에만 쓴다.
-- 사진 파일은 기존 비공개 closet 버킷의 내 폴더에 있다 (스토리지 정책 그대로). 행 접근은 clothing_items RLS 그대로.
alter table public.clothing_items
  add column if not exists photos jsonb not null default '[]'::jsonb;

alter table public.clothing_items
  drop constraint if exists clothing_items_photos_check;
alter table public.clothing_items
  add constraint clothing_items_photos_check
  check (jsonb_typeof(photos) = 'array' and jsonb_array_length(photos) <= 8);
