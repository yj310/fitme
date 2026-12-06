-- 가방·액세서리 카테고리: 옷장에 등록하고, 코디에 선택적으로 더한다 (bag / accessory).
-- 세부 종류는 앱 분류표(taxonomy.json)가 정하고, DB는 카테고리만 검사한다.
alter table public.clothing_items
  drop constraint if exists clothing_items_category_check;
alter table public.clothing_items
  add constraint clothing_items_category_check
  check (category in ('outer','top','bottom','dress','shoes','bag','accessory'));

alter table public.outfit_items
  drop constraint if exists outfit_items_role_check;
alter table public.outfit_items
  add constraint outfit_items_role_check
  check (role in ('outer','top','bottom','dress','shoes','bag','accessory'));
