-- "Who it's for" on clothing and shoe listings. Both optional. gender: women | men | unisex. age_group: adult | kids | baby.
-- Shown on the listing and sent to Google, Pinterest and Meta as gender and age_group (empty = guessed from the title, as before).
ALTER TABLE lots ADD COLUMN gender TEXT;
ALTER TABLE lots ADD COLUMN age_group TEXT;
