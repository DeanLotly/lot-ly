// Feature 52: titles and seed picking for the signed-in home rails. No I/O.

const TITLE_MAX = 36;

export const shortFavoriteTitle = (title, max = TITLE_MAX) => {
  const t = String(title || "").trim().replace(/\s+/g, " ");
  if (!t) return "a favorite";
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1).replace(/\s+\S*$/, "").replace(/[,:;.–—-]+$/, "");
  return (cut || t.slice(0, max - 1)).trim() + "…";
};

export const becauseYouTitle = (seed) =>
  "Because you favorited " + shortFavoriteTitle(seed && seed.title);

/** Most recent favorite that has a category or brand we can match on. */
export const pickBecauseSeed = (favorites) => {
  const list = Array.isArray(favorites) ? favorites : [];
  return list.find((f) => f && f.id && (f.category || f.brand)) || list.find((f) => f && f.id) || null;
};
