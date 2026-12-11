-- Shop imports keep more about the garment:
--   measurements: its measurements for the size the user owns (shop "실측 사이즈"), e.g.
--                 {"size": "M", "unit": "cm", "values": {"총장": 74, "가슴단면": 60}}; used to suggest sizes later.
--   source_url:   the product page it came from, so a later re-import can fill in what was missed.
alter table public.clothing_items
  add column if not exists measurements jsonb
  check (measurements is null or jsonb_typeof(measurements) = 'object');
alter table public.clothing_items
  add column if not exists source_url text
  check (source_url is null or (char_length(source_url) <= 2048 and source_url ~ '^https?://'));
