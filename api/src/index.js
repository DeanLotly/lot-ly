export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    const json = (data, status = 200) => Response.json(data, { status, headers: { ...cors, "Content-Type": "application/json" } });

    if (path === "/api/health") return json({ status: "ok", app: "Lot-ly" });

    if (path === "/api/lots" && request.method === "GET") {
      const { results } = await env.DB.prepare("SELECT * FROM lots WHERE status = 'active' ORDER BY ends_at ASC LIMIT 50").all();
      return json({ lots: results });
    }

    if (path === "/api/lots" && request.method === "POST") {
      try {
        const body = await request.json();
        const id = crypto.randomUUID();
        const endsAt = body.ends_at || Math.floor(Date.now() / 1000) + 86400;
        await env.DB.prepare(`INSERT INTO lots (id, seller_id, title, description, brand, category, starting_bid, current_bid, ends_at, image_keys) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, body.seller_id || "demo", body.title, body.description || "", body.brand || "", body.category || "general", body.starting_bid || 100, body.starting_bid || 100, endsAt, body.image_key || null).run();
        return json({ id, status: "created" });
      } catch (e) { return json({ error: e.message }, 400); }
    }

    if (path === "/api/upload" && request.method === "POST") {
      try {
        const form = await request.formData();
        const file = form.get("file");
        if (!file) return json({ error: "No file" }, 400);
        const key = crypto.randomUUID() + "-" + file.name.replace(/[^a-zA-Z0-9.-]/g, "");
        await env.IMAGES.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
        return json({ key });
      } catch (e) { return json({ error: e.message }, 400); }
    }

    if (path.startsWith("/api/image/")) {
      const key = path.replace("/api/image/", "");
      const obj = await env.IMAGES.get(key);
      if (!obj) return new Response("Not found", { status: 404, headers: cors });
      return new Response(obj.body, { headers: { ...cors, "Content-Type": obj.httpMetadata?.contentType || "image/jpeg" } });
    }

    if (path === "/api/bids" && request.method === "POST") {
      try {
        const body = await request.json();
        const amount = Math.round(parseFloat(body.amount) * 100);
        const lotId = body.lot_id;
        const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lotId).first();
        if (!lot) return json({ error: "Lot not found" }, 404);
        if (amount <= lot.current_bid) return json({ error: "Bid must be higher than current bid" }, 400);
        const bidId = crypto.randomUUID();
        await env.DB.prepare("INSERT INTO bids (id, lot_id, bidder_id, amount) VALUES (?, ?, ?, ?)").bind(bidId, lotId, body.bidder_id || "demo", amount).run();
        await env.DB.prepare("UPDATE lots SET current_bid = ? WHERE id = ?").bind(amount, lotId).run();
        return json({ status: "bid placed", amount });
      } catch (e) { return json({ error: e.message }, 400); }
    }

    return new Response("Lot-ly API", { headers: cors });
  }
};
