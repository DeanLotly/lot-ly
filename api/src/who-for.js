// "Who it's for" for clothing and shoes: optional gender (women, men, unisex) and age group (adult, kids, baby).
export const GENDERS = ["women", "men", "unisex"];
export const AGE_GROUPS = ["adult", "kids", "baby"];
export const GENDER_LABEL = { women: "Women", men: "Men", unisex: "Unisex" };
export const AGE_LABEL = { adult: "Adult", kids: "Kids", baby: "Baby" };

const GENDER_WORDS = { women: "women", woman: "women", womens: "women", "women's": "women", female: "women", ladies: "women", girls: "women",
  men: "men", man: "men", mens: "men", "men's": "men", male: "men", boys: "men", unisex: "unisex", "all genders": "unisex", neutral: "unisex" };
const AGE_WORDS = { adult: "adult", adults: "adult", kids: "kids", kid: "kids", child: "kids", children: "kids", youth: "kids", baby: "baby", babies: "baby", infant: "baby", toddler: "baby", newborn: "baby" };

/** "women" | "men" | "unisex", "" for blank, or null when the value is not one we know. */
export const normalizeGender = (v) => {
  const s = String(v == null ? "" : v).trim().toLowerCase();
  if (!s) return "";
  return GENDER_WORDS[s] || null;
};
/** "adult" | "kids" | "baby", "" for blank, or null when the value is not one we know. */
export const normalizeAgeGroup = (v) => {
  const s = String(v == null ? "" : v).trim().toLowerCase();
  if (!s) return "";
  return AGE_WORDS[s] || null;
};

/** A plain message when the body carries a value we do not know, otherwise null. Only looks at fields that are present. */
export const whoForError = (body) => {
  if (!body) return null;
  if (body.gender != null && normalizeGender(body.gender) === null) return "Choose women, men or unisex for who it's for.";
  if (body.age_group != null && normalizeAgeGroup(body.age_group) === null) return "Choose adult, kids or baby for the age group.";
  return null;
};

/** Save the fields that are present in the body onto the listing. Quiet if the columns do not exist yet. */
export async function saveWhoFor(env, lotId, body) {
  if (!body || (body.gender == null && body.age_group == null)) return;
  const sets = [];
  const binds = [];
  if (body.gender != null) { sets.push("gender = ?"); binds.push(normalizeGender(body.gender) || null); }
  if (body.age_group != null) { sets.push("age_group = ?"); binds.push(normalizeAgeGroup(body.age_group) || null); }
  try { await env.DB.prepare(`UPDATE lots SET ${sets.join(", ")} WHERE id = ?`).bind(...binds, lotId).run(); } catch (_e) { /* column arrives with migration 0073 */ }
}
