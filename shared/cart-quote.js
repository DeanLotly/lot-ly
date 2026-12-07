/** True when this cart quote response is still the latest request. An older empty quote must not replace a newer one. */
export const isLatestQuote = (seq, latest) => seq === latest
