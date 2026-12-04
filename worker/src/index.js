export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/api/health") {
      return Response.json({ status: "ok", app: "Lot-ly" });
    }

    if (path === "/api/lots" && request.method === "GET") {
      const { results } = await env.DB.prepare(
        "SELECT * FROM lots WHERE status = 'active' ORDER BY ends_at ASC LIMIT 50"
      ).all();
      return Response.json({ lots: results });
    }

    if (path === "/api/lots" && request.method === "POST") {
      // TODO: auth check
      const body = await request.json();
      const id = crypto.randomUUID();
      await env.DB.prepare(
        `INSERT INTO lots (id, seller_id, title, description, brand, category, starting_bid, ends_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        id,
        body.seller_id || "demo",
        body.title,
        body.description || "",
        body.brand || "",
        body.category || "general",
        body.starting_bid,
        body.ends_at
      ).run();
      return Response.json({ id, status: "created" });
    }

    return new Response("Lot-ly API", { status: 200 });
  }
};
