// Feature 47: a label preview and packing slip for the seller. Pure functions, no I/O.
//
// This is NOT postage. It shows the seller exactly what the label will carry (from, to, weight, size, service) so they can
// check the address and the package before they buy postage elsewhere or, later, from Lot-ly once USPS labels are on.
// The ship-to address is only ever given to the seller of an order the buyer has checked out.

const cleanLine = (v) => (v == null ? "" : String(v).replace(/\s+/g, " ").trim());

/** "SMITH, 4 lb 2 oz" style weight text. Null when unknown. */
export const weightText = (oz) => {
  const n = Number(oz);
  if (!Number.isFinite(n) || n <= 0) return null;
  const lb = Math.floor(n / 16);
  const rest = Math.round((n - lb * 16) * 10) / 10;
  if (lb && rest) return `${lb} lb ${rest} oz`;
  if (lb) return `${lb} lb`;
  return `${rest} oz`;
};

const dimsText = (l, w, h) => {
  const a = [l, w, h].map(Number);
  if (a.some((x) => !Number.isFinite(x) || x <= 0)) return null;
  return a.map((x) => Math.round(x * 10) / 10).join(" × ") + " in";
};

/** The service USPS would most likely use. A suggestion only. Under 1 lb ships First-Class-priced as Ground Advantage too. */
export const suggestService = (totalOz) => {
  const n = Number(totalOz);
  if (!Number.isFinite(n) || n <= 0) return "USPS Ground Advantage";
  if (n > 70 * 16) return "Too heavy for USPS (70 lb limit)";
  return "USPS Ground Advantage";
};

const addressBlock = (a) => {
  if (!a) return null;
  const cityLine = [cleanLine(a.city), [cleanLine(a.state), cleanLine(a.zip)].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const lines = [cleanLine(a.name), cleanLine(a.line1), cleanLine(a.line2), cityLine].filter(Boolean);
  if (a.country && String(a.country).toUpperCase() !== "US" && String(a.country).toUpperCase() !== "USA") lines.push(cleanLine(a.country));
  return { name: cleanLine(a.name), lines, zip: cleanLine(a.zip) };
};

/**
 * order: the order row (ship_* columns, id, shipping_type, ship_by).
 * lines: [{ title, variant_label, quantity, weight_oz, length_in, width_in, height_in, package_preset }]
 * shipFrom: { name, line1, line2, city, state, zip } or null.
 */
export const buildLabelPreview = ({ order, lines, shipFrom, sellerName }) => {
  const to = addressBlock({
    name: order.ship_name, line1: order.ship_line1, line2: order.ship_line2,
    city: order.ship_city, state: order.ship_state, zip: order.ship_zip, country: order.ship_country,
  });
  const fromFull = !!(shipFrom && shipFrom.line1 && shipFrom.city && shipFrom.state && shipFrom.zip);
  const from = shipFrom ? addressBlock({ ...shipFrom, name: shipFrom.name || sellerName || "" }) : null;

  const items = (lines || []).map((l) => ({
    title: cleanLine(l.title) || "Item",
    variant_label: cleanLine(l.variant_label) || null,
    quantity: Math.max(1, Number(l.quantity) || 1),
  }));

  let totalOz = 0;
  let known = 0;
  for (const l of lines || []) {
    const w = Number(l.weight_oz);
    if (Number.isFinite(w) && w > 0) { totalOz += w * Math.max(1, Number(l.quantity) || 1); known += 1; }
  }
  const allWeights = (lines || []).length > 0 && known === (lines || []).length;
  const single = (lines || []).length === 1 ? lines[0] : null;
  const dims = single ? dimsText(single.length_in, single.width_in, single.height_in) : null;

  const missing = [];
  if (!fromFull) missing.push("ship_from");
  if (!allWeights) missing.push("weight");

  const notes = [];
  if (!fromFull) notes.push("Add your return address in Selling settings so it prints on the label.");
  if (!allWeights) notes.push((lines || []).length > 1 ? "Some listings in this order have no weight. Weigh the package before you buy postage." : "This listing has no weight saved. Weigh the package before you buy postage.");
  if (totalOz > 70 * 16) notes.push("USPS does not carry packages over 70 lb.");

  return {
    order_ref: String(order.id || "").slice(0, 8).toUpperCase(),
    from, to,
    items,
    package: {
      weight_oz: allWeights ? Math.round(totalOz * 10) / 10 : null,
      weight_text: allWeights ? weightText(totalOz) : null,
      dims_text: dims,
      preset: single && single.package_preset ? cleanLine(single.package_preset) : null,
      partial_weight_oz: known && !allWeights ? Math.round(totalOz * 10) / 10 : null,
    },
    service: suggestService(allWeights ? totalOz : 0),
    ship_by: order.ship_by || null,
    missing, notes,
    preview_only: true,
  };
};
