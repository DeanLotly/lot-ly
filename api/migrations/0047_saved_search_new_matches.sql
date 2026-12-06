-- Feature 49: how many new matches each saved search has found since the member last opened it (0 to 99).
-- It is bumped by the match step that already updates last_match_at, and reset when the member opens the search,
-- so showing the count costs no extra reads.
ALTER TABLE saved_searches ADD COLUMN new_matches INTEGER NOT NULL DEFAULT 0;
