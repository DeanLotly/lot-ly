// Blocking a member (App Store rule 1.2: apps with user content must let people block abusive users).
// Blocking already stopped the blocked member from messaging, bidding, buying and making offers (protections.js buyerGate)
// and hid both members' listings from each other. These SQL pieces also hide what the blocked member already sent:
// their messages in your threads, their conversations in your inbox and unread count, and their public questions.
// `viewer` and `sender` are SQL expressions (a "?1" parameter or a column).
export const notBlockedByViewerSql = (viewer, sender) =>
  `NOT EXISTS (SELECT 1 FROM blocks bk WHERE bk.blocker_id = ${viewer} AND bk.blocked_id = ${sender})`;

/** Messages in one thread, oldest first. ?1 viewer, ?2 other member, ?3 listing id or ''. Their messages vanish if the viewer blocked them. */
export const THREAD_MESSAGES_SQL = `
  SELECT id, lot_id, from_user, to_user, body, created_at, read_at, kind, image_key, offer_id, safety_flag FROM messages
  WHERE ((from_user = ?1 AND to_user = ?2) OR (from_user = ?2 AND to_user = ?1)) AND COALESCE(lot_id, '') = ?3
    AND NOT (from_user = ?2 AND EXISTS (SELECT 1 FROM blocks bk WHERE bk.blocker_id = ?1 AND bk.blocked_id = ?2))
  ORDER BY created_at ASC, rowid ASC LIMIT 500`;
