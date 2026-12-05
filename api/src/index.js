export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization" };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    const json = (data, status = 200) => Response.json(data, { status, headers: { ...cors, "Content-Type": "application/json" } });
    const now = Math.floor(Date.now() / 1000);
    const userIdFromRequest = async () => {
      const token = request.headers.get("Authorization")?.replace("Bearer ", "");
      if (!token) return null;
      const session = await env.DB.prepare("SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?").bind(token, now).first();
      return session ? session.user_id : null;
    };
    const orderFee = (itemPrice) => Math.round(itemPrice * 0.05) + 70;
    const createOrder = async ({ lot, buyerId, amount, source }) => {
      const id = crypto.randomUUID();
      const fee = orderFee(amount);
      await env.DB.prepare(
        "INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, fee, total, source, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)"
      ).bind(id, lot.id, buyerId, lot.seller_id, amount, fee, amount + fee, source, now, now).run();
      return { id, amount, fee, total: amount + fee };
    };
    const ORDER_SELECT = `
      SELECT o.*, l.title, l.image_keys, l.brand, l.condition,
        bu.name AS buyer_name, bu.username AS buyer_username,
        su.name AS seller_name, su.username AS seller_username
      FROM orders o
      JOIN lots l ON l.id = o.lot_id
      LEFT JOIN users bu ON bu.id = o.buyer_id
      LEFT JOIN users su ON su.id = o.seller_id`;
    const withRole = (o, userId) => ({ ...o, role: o.seller_id === userId ? "seller" : "buyer" });
    await env.DB.prepare(`UPDATE lots SET status = 'ended' WHERE status = 'active' AND ends_at < ?`).bind(now).run();
    if (path === "/api/register" && request.method === "POST") {
      try {
        const { email, password, name } = await request.json();
        if (!email || !password) return json({ error: "Email and password required" }, 400);
        const id = crypto.randomUUID();
        const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(password + "lotly-salt"));
        const hashHex = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
        await env.DB.prepare("INSERT INTO users (id, email, password_hash, name) VALUES (?, ?, ?, ?)").bind(id, email.toLowerCase(), hashHex, name || "").run();
        const token = crypto.randomUUID();
        await env.DB.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)").bind(token, id, now + 86400 * 30).run();
        return json({ token, user: { id, email, name } });
      } catch (e) {
        return json({ error: e.message.includes("UNIQUE") ? "Email already registered" : e.message }, 400);
      }
    }
    if (path === "/api/login" && request.method === "POST") {
      try {
        const { email, password } = await request.json();
        const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(password + "lotly-salt"));
        const hashHex = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
        const user = await env.DB.prepare("SELECT * FROM users WHERE email = ? AND password_hash = ?").bind(email.toLowerCase(), hashHex).first();
        if (!user) return json({ error: "Invalid email or password" }, 401);
        const token = crypto.randomUUID();
        await env.DB.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)").bind(token, user.id, now + 86400 * 30).run();
        return json({ token, user: { id: user.id, email: user.email, name: user.name, balance: user.balance } });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path === "/api/me" && request.method === "GET") {
      const token = request.headers.get("Authorization")?.replace("Bearer ", "");
      if (!token) return json({ error: "No token" }, 401);
      const session = await env.DB.prepare("SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?").bind(token, now).first();
      if (!session) return json({ error: "Invalid session" }, 401);
      const user = await env.DB.prepare("SELECT id, email, name, balance FROM users WHERE id = ?").bind(session.user_id).first();
      return json({ user });
    }
    if (path === "/api/lots" && request.method === "GET") {
      const status = url.searchParams.get("status") || "active";
      const { results } = await env.DB.prepare(`
        SELECT l.*, (SELECT COUNT(*) FROM bids WHERE lot_id = l.id) as bid_count
        FROM lots l WHERE l.status = ? ORDER BY l.ends_at DESC LIMIT 50
      `).bind(status).all();
      return json({ lots: results });
    }
    if (path === "/api/lots" && request.method === "POST") {
      try {
        const token = request.headers.get("Authorization")?.replace("Bearer ", "");
        let sellerId = "demo";
        if (token) {
          const session = await env.DB.prepare("SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?").bind(token, now).first();
          if (session) sellerId = session.user_id;
        }
        const body = await request.json();
        const id = crypto.randomUUID();
        const endsAt = body.ends_at || Math.floor(Date.now() / 1000) + 86400;
        await env.DB.prepare(`INSERT INTO lots (id, seller_id, title, description, brand, category, condition, listing_type, starting_bid, current_bid, ends_at, image_keys) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, sellerId, body.title, body.description || "", body.brand || "", body.category || "general", body.condition || "good", body.listing_type || "auction", body.starting_bid || 100, body.starting_bid || 100, endsAt, body.image_key || null).run();
        return json({ id, status: "created" });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path.startsWith("/api/lots/") && path.endsWith("/bids")) {
      const lotId = path.split("/")[3];
      const { results } = await env.DB.prepare("SELECT * FROM bids WHERE lot_id = ? ORDER BY created_at DESC LIMIT 10").bind(lotId).all();
      return json({ bids: results });
    }
    {
      const vm = path.match(/^\/api\/lots\/([^/]+)\/view$/);
      if (vm && request.method === "POST") {
        const viewer = await userIdFromRequest();
        // the seller looking at their own listing doesn't count as a view
        const r = await env.DB.prepare("UPDATE lots SET views = views + 1 WHERE id = ? AND seller_id != ?").bind(vm[1], viewer || "").run();
        return json({ counted: r.meta.changes > 0 });
      }
    }
    if (path === "/api/upload" && request.method === "POST") {
      try {
        const form = await request.formData();
        const file = form.get("file");
        if (!file) return json({ error: "No file" }, 400);
        const key = crypto.randomUUID() + "-" + file.name.replace(/[^a-zA-Z0-9.-]/g, "");
        await env.IMAGES.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
        return json({ key });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path.startsWith("/api/image/")) {
      const key = path.replace("/api/image/", "");
      const obj = await env.IMAGES.get(key);
      if (!obj) return new Response("Not found", { status: 404, headers: cors });
      return new Response(obj.body, { headers: { ...cors, "Content-Type": obj.httpMetadata?.contentType || "image/jpeg" } });
    }
    if (path === "/api/my-bids" && request.method === "GET") {
      const token = request.headers.get("Authorization")?.replace("Bearer ", "");
      if (!token) return json({ lots: [] });
      const session = await env.DB.prepare("SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?").bind(token, now).first();
      if (!session) return json({ lots: [] });
      const { results } = await env.DB.prepare(`
        SELECT DISTINCT l.*, b.amount as my_bid
        FROM lots l JOIN bids b ON b.lot_id = l.id
        WHERE b.bidder_id = ? ORDER BY b.created_at DESC
      `).bind(session.user_id).all();
      return json({ lots: results });
    }
    if (path === "/api/offers" && request.method === "POST") {
      try {
        const token = request.headers.get("Authorization")?.replace("Bearer ", "");
        if (!token) return json({ error: "Sign in to make an offer" }, 401);
        const session = await env.DB.prepare("SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?").bind(token, now).first();
        if (!session) return json({ error: "Invalid session" }, 401);
        const body = await request.json();
        const amount = Math.round(parseFloat(body.amount) * 100);
        const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(body.lot_id).first();
        if (!lot) return json({ error: "Lot not found" }, 404);
        if (lot.listing_type !== "fixed") return json({ error: "Offers only on fixed price listings" }, 400);
        if (amount >= lot.current_bid) return json({ error: "Offer must be below the price" }, 400);
        const id = crypto.randomUUID();
        await env.DB.prepare("INSERT INTO offers (id, lot_id, buyer_id, amount) VALUES (?, ?, ?, ?)").bind(id, body.lot_id, session.user_id, amount).run();
        return json({ status: "offer sent", id });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path === "/api/offers" && request.method === "GET") {
      const token = request.headers.get("Authorization")?.replace("Bearer ", "");
      if (!token) return json({ offers: [] });
      const session = await env.DB.prepare("SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?").bind(token, now).first();
      if (!session) return json({ offers: [] });
      const { results } = await env.DB.prepare(`
        SELECT o.*, l.title, l.image_keys FROM offers o
        JOIN lots l ON l.id = o.lot_id
        WHERE o.buyer_id = ? OR l.seller_id = ?
        ORDER BY o.created_at DESC
      `).bind(session.user_id, session.user_id).all();
      return json({ offers: results });
    }
    if (path === "/api/bids" && request.method === "POST") {
      try {
        const token = request.headers.get("Authorization")?.replace("Bearer ", "");
        let bidderId = "demo";
        if (token) {
          const session = await env.DB.prepare("SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?").bind(token, now).first();
          if (session) bidderId = session.user_id;
        }
        const body = await request.json();
        const amount = Math.round(parseFloat(body.amount) * 100);
        const lotId = body.lot_id;
        const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lotId).first();
        if (!lot) return json({ error: "Lot not found" }, 404);
        if (lot.status !== "active") return json({ error: "Auction has ended" }, 400);
        if (amount <= lot.current_bid) return json({ error: "Bid must be higher than current bid" }, 400);
        const bidId = crypto.randomUUID();
        await env.DB.prepare("INSERT INTO bids (id, lot_id, bidder_id, amount) VALUES (?, ?, ?, ?)").bind(bidId, lotId, bidderId, amount).run();
        await env.DB.prepare("UPDATE lots SET current_bid = ? WHERE id = ?").bind(amount, lotId).run();
        return json({ status: "bid placed", amount });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path === "/api/messages" && request.method === "POST") {
      try {
        const token = request.headers.get("Authorization")?.replace("Bearer ", "");
        if (!token) return json({ error: "Sign in to message" }, 401);
        const session = await env.DB.prepare("SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?").bind(token, now).first();
        if (!session) return json({ error: "Invalid session" }, 401);
        const body = await request.json();
        const text = typeof body.body === "string" ? body.body.trim().slice(0, 2000) : "";
        if (!text) return json({ error: "Message can't be empty" }, 400);
        if (!body.to_user || body.to_user === session.user_id) return json({ error: "Invalid recipient" }, 400);
        const id = crypto.randomUUID();
        await env.DB.prepare("INSERT INTO messages (id, lot_id, from_user, to_user, body, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(id, body.lot_id || null, session.user_id, body.to_user, text, now).run();
        return json({ status: "sent", id });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path === "/api/messages" && request.method === "GET") {
      const token = request.headers.get("Authorization")?.replace("Bearer ", "");
      if (!token) return json({ messages: [] });
      const session = await env.DB.prepare("SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?").bind(token, now).first();
      if (!session) return json({ messages: [] });
      const { results } = await env.DB.prepare(`
        SELECT m.*, u.name as from_name FROM messages m
        LEFT JOIN users u ON u.id = m.from_user
        WHERE m.from_user = ? OR m.to_user = ?
        ORDER BY m.created_at DESC LIMIT 50
      `).bind(session.user_id, session.user_id).all();
      return json({ messages: results });
    }
    {
      // Conversation = messages between the current user and one other user about one listing (or none).
      // Conversation id format: "<lot_id|none>.<other_user_id>"
      const parseConv = (raw) => {
        const i = raw.indexOf(".");
        if (i < 1) return null;
        const lot = raw.slice(0, i);
        const other = raw.slice(i + 1);
        return other ? { lotId: lot === "none" ? null : lot, otherId: other } : null;
      };
      const cm = path.match(/^\/api\/conversations(?:\/([^/]+)(?:\/(messages|read))?)?$/);
      if (cm) {
        try {
          const userId = await userIdFromRequest();
          if (!userId) return json({ error: "Sign in" }, 401);
          if (!cm[1]) {
            if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
            const { results } = await env.DB.prepare(`
              WITH c AS (
                SELECT m.*,
                  CASE WHEN m.from_user = ?1 THEN m.to_user ELSE m.from_user END AS other_id,
                  ROW_NUMBER() OVER (PARTITION BY COALESCE(m.lot_id, ''), CASE WHEN m.from_user = ?1 THEN m.to_user ELSE m.from_user END ORDER BY m.created_at DESC, m.rowid DESC) AS rn,
                  SUM(CASE WHEN m.to_user = ?1 AND m.read_at IS NULL THEN 1 ELSE 0 END) OVER (PARTITION BY COALESCE(m.lot_id, ''), CASE WHEN m.from_user = ?1 THEN m.to_user ELSE m.from_user END) AS unread
                FROM messages m WHERE m.from_user = ?1 OR m.to_user = ?1
              )
              SELECT c.id AS last_message_id, c.lot_id, c.other_id, c.body AS last_body, c.from_user AS last_from, c.created_at AS last_at, c.unread,
                l.title AS lot_title, l.image_keys AS lot_image_keys, u.name AS other_name
              FROM c LEFT JOIN lots l ON l.id = c.lot_id LEFT JOIN users u ON u.id = c.other_id
              WHERE c.rn = 1 ORDER BY c.created_at DESC LIMIT 100`).bind(userId).all();
            const conversations = results.map((r) => ({
              id: `${r.lot_id || "none"}.${r.other_id}`,
              lot_id: r.lot_id, lot_title: r.lot_title, lot_image_keys: r.lot_image_keys,
              other_id: r.other_id, other_name: r.other_name || (r.other_id === "demo" ? "Lot-ly seller" : "User"),
              last_body: r.last_body, last_from_me: r.last_from === userId, last_at: r.last_at, unread: r.unread || 0,
            }));
            return json({ conversations, unread_total: conversations.reduce((n, c) => n + c.unread, 0) });
          }
          const conv = parseConv(decodeURIComponent(cm[1]));
          if (!conv || conv.otherId === userId) return json({ error: "Invalid conversation" }, 400);
          const sub = cm[2];
          if (!sub || sub === "messages") {
            if (request.method === "GET") {
              const { results } = await env.DB.prepare(`
                SELECT id, lot_id, from_user, to_user, body, created_at, read_at FROM messages
                WHERE ((from_user = ?1 AND to_user = ?2) OR (from_user = ?2 AND to_user = ?1)) AND COALESCE(lot_id, '') = ?3
                ORDER BY created_at ASC, rowid ASC LIMIT 500`).bind(userId, conv.otherId, conv.lotId || "").all();
              const lot = conv.lotId ? await env.DB.prepare("SELECT id, title, image_keys, current_bid, status, seller_id FROM lots WHERE id = ?").bind(conv.lotId).first() : null;
              if (conv.lotId && !lot && results.length === 0) return json({ error: "Listing not found" }, 404);
              const other = await env.DB.prepare("SELECT id, name FROM users WHERE id = ?").bind(conv.otherId).first();
              if (!other && results.length === 0 && !(lot && lot.seller_id === conv.otherId)) return json({ error: "User not found" }, 404);
              return json({
                conversation: { id: `${conv.lotId || "none"}.${conv.otherId}`, lot, other_id: conv.otherId, other_name: other?.name || (conv.otherId === "demo" ? "Lot-ly seller" : "User") },
                messages: results.map((m) => ({ ...m, mine: m.from_user === userId })),
              });
            }
            if (request.method === "POST" && sub === "messages") {
              const body = await request.json();
              const text = typeof body.body === "string" ? body.body.trim().slice(0, 2000) : "";
              if (!text) return json({ error: "Message can't be empty" }, 400);
              if (conv.lotId) {
                const lot = await env.DB.prepare("SELECT id, seller_id FROM lots WHERE id = ?").bind(conv.lotId).first();
                if (!lot) return json({ error: "Listing not found" }, 404);
              }
              const id = crypto.randomUUID();
              await env.DB.prepare("INSERT INTO messages (id, lot_id, from_user, to_user, body, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(id, conv.lotId, userId, conv.otherId, text, now).run();
              return json({ message: { id, lot_id: conv.lotId, from_user: userId, to_user: conv.otherId, body: text, created_at: now, read_at: null, mine: true } });
            }
            return json({ error: "Method not allowed" }, 405);
          }
          if (sub === "read") {
            if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
            const r = await env.DB.prepare("UPDATE messages SET read_at = ? WHERE to_user = ? AND from_user = ? AND COALESCE(lot_id, '') = ? AND read_at IS NULL").bind(now, userId, conv.otherId, conv.lotId || "").run();
            return json({ marked: r.meta.changes });
          }
        } catch (e) {
          return json({ error: e.message }, 400);
        }
      }
    }
    if (path === "/api/orders" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ orders: [] });
      const role = url.searchParams.get("role");
      const where = role === "buyer" ? "o.buyer_id = ?" : role === "seller" ? "o.seller_id = ?" : "(o.buyer_id = ? OR o.seller_id = ?)";
      const binds = role === "buyer" || role === "seller" ? [userId] : [userId, userId];
      const { results } = await env.DB.prepare(`${ORDER_SELECT} WHERE ${where} ORDER BY o.created_at DESC LIMIT 100`).bind(...binds).all();
      return json({ orders: results.map((o) => withRole(o, userId)) });
    }
    {
      const m = path.match(/^\/api\/orders\/([^/]+)(?:\/(ship|deliver|confirm))?$/);
      if (m) {
        try {
          const userId = await userIdFromRequest();
          if (!userId) return json({ error: "Sign in" }, 401);
          const order = await env.DB.prepare(`${ORDER_SELECT} WHERE o.id = ?`).bind(m[1]).first();
          if (!order) return json({ error: "Order not found" }, 404);
          const isSeller = order.seller_id === userId;
          const isBuyer = order.buyer_id === userId;
          if (!isSeller && !isBuyer) return json({ error: "Not your order" }, 403);
          const action = m[2];
          if (!action) {
            if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
            return json({ order: withRole(order, userId) });
          }
          if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);
          let result;
          if (action === "ship") {
            if (!isSeller) return json({ error: "Only the seller can mark an order as shipped" }, 403);
            if (order.status !== "pending") return json({ error: `Cannot ship an order that is ${order.status}` }, 409);
            const body = await request.json().catch(() => ({}));
            const carrier = typeof body.carrier === "string" ? body.carrier.trim().slice(0, 40) || null : null;
            const tracking = typeof body.tracking_number === "string" ? body.tracking_number.trim().slice(0, 64) || null : null;
            result = await env.DB.prepare("UPDATE orders SET status = 'shipped', carrier = ?, tracking_number = ?, shipped_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'").bind(carrier, tracking, now, now, order.id).run();
          } else if (action === "deliver") {
            if (!isSeller && !isBuyer) return json({ error: "Not your order" }, 403);
            if (order.status !== "shipped") return json({ error: `Cannot mark delivered an order that is ${order.status}` }, 409);
            result = await env.DB.prepare("UPDATE orders SET status = 'delivered', delivered_at = ?, updated_at = ? WHERE id = ? AND status = 'shipped'").bind(now, now, order.id).run();
          } else {
            if (!isBuyer) return json({ error: "Only the buyer can confirm receipt" }, 403);
            if (order.status !== "delivered") return json({ error: `Cannot confirm an order that is ${order.status}` }, 409);
            // Release the held funds to the seller exactly once. The batch runs as one transaction:
            // 1) flip delivered -> confirmed and mark the payout due, 2) credit the seller only if the payout is due,
            // 3) mark the payout paid. A repeated/raced confirm matches nothing in step 1, so steps 2-3 are no-ops.
            const batch = await env.DB.batch([
              env.DB.prepare("UPDATE orders SET status = 'confirmed', confirmed_at = ?, updated_at = ?, payout_status = 'due' WHERE id = ? AND status = 'delivered'").bind(now, now, order.id),
              env.DB.prepare("UPDATE users SET balance = COALESCE(balance, 0) + ? WHERE id = ? AND (SELECT payout_status FROM orders WHERE id = ?) = 'due'").bind(order.amount, order.seller_id, order.id),
              env.DB.prepare("UPDATE orders SET payout_status = 'paid' WHERE id = ? AND payout_status = 'due'").bind(order.id),
            ]);
            result = batch[0];
          }
          if (!result.meta.changes) return json({ error: "Order was updated by someone else, refresh and try again" }, 409);
          const updated = await env.DB.prepare(`${ORDER_SELECT} WHERE o.id = ?`).bind(order.id).first();
          return json({ order: withRole(updated, userId) });
        } catch (e) {
          return json({ error: e.message }, 400);
        }
      }
    }
    if (path === "/api/stats" && request.method === "GET") {
      const userId = await userIdFromRequest();
      if (!userId) return json({ error: "Sign in" }, 401);
      const day = 86400;
      const since = now - 29 * day;
      const [ord, lotsAgg, offerAgg, daily, top, user] = await Promise.all([
        env.DB.prepare(`SELECT COUNT(*) AS sales,
            COALESCE(SUM(amount), 0) AS revenue,
            COALESCE(SUM(CASE WHEN status = 'confirmed' THEN amount END), 0) AS payout_completed,
            COALESCE(SUM(CASE WHEN status != 'confirmed' THEN amount END), 0) AS payout_pending,
            COALESCE(SUM(fee), 0) AS buyer_fees,
            SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS to_ship,
            SUM(CASE WHEN status = 'shipped' THEN 1 ELSE 0 END) AS in_transit,
            SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS awaiting_confirmation,
            SUM(CASE WHEN status = 'confirmed' THEN 1 ELSE 0 END) AS completed
          FROM orders WHERE seller_id = ?`).bind(userId).first(),
        env.DB.prepare(`SELECT
            SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
            SUM(CASE WHEN status = 'sold' THEN 1 ELSE 0 END) AS sold,
            SUM(CASE WHEN status = 'ended' THEN 1 ELSE 0 END) AS ended,
            COALESCE(SUM(views), 0) AS views_total
          FROM lots WHERE seller_id = ?`).bind(userId).first(),
        env.DB.prepare("SELECT COUNT(*) AS n FROM offers o JOIN lots l ON l.id = o.lot_id WHERE l.seller_id = ? AND o.status = 'pending'").bind(userId).first(),
        env.DB.prepare("SELECT strftime('%Y-%m-%d', created_at, 'unixepoch') AS d, COUNT(*) AS sales, SUM(amount) AS revenue FROM orders WHERE seller_id = ? AND created_at >= ? GROUP BY d").bind(userId, since).all(),
        env.DB.prepare(`SELECT l.id, l.title, l.image_keys, l.status, l.current_bid AS price, l.views,
            (SELECT COUNT(*) FROM bids b WHERE b.lot_id = l.id) AS bids,
            (SELECT COUNT(*) FROM offers o WHERE o.lot_id = l.id) AS offers,
            (SELECT amount FROM orders o WHERE o.lot_id = l.id) AS sold_amount
          FROM lots l WHERE l.seller_id = ?
          ORDER BY (l.views + 5 * (SELECT COUNT(*) FROM offers o WHERE o.lot_id = l.id) + 5 * (SELECT COUNT(*) FROM bids b WHERE b.lot_id = l.id) + CASE WHEN l.status = 'sold' THEN 100 ELSE 0 END) DESC, l.created_at DESC
          LIMIT 5`).bind(userId).all(),
        env.DB.prepare("SELECT balance FROM users WHERE id = ?").bind(userId).first(),
      ]);
      // 30 daily buckets (UTC), oldest first, zero-filled
      const byDay = Object.fromEntries(daily.results.map((r) => [r.d, r]));
      const series = [];
      for (let i = 29; i >= 0; i--) {
        const d = new Date((now - i * day) * 1000).toISOString().slice(0, 10);
        series.push({ date: d, sales: byDay[d]?.sales || 0, revenue: byDay[d]?.revenue || 0 });
      }
      return json({
        sales: ord.sales, revenue: ord.revenue,
        payout_completed: ord.payout_completed, payout_pending: ord.payout_pending, buyer_fees: ord.buyer_fees,
        balance: user?.balance || 0,
        to_ship: ord.to_ship || 0, in_transit: ord.in_transit || 0, awaiting_confirmation: ord.awaiting_confirmation || 0, completed: ord.completed || 0,
        active: lotsAgg.active || 0, sold_listings: lotsAgg.sold || 0, ended: lotsAgg.ended || 0,
        pendingOffers: offerAgg.n || 0,
        views_total: lotsAgg.views_total || 0,
        daily: series, top_listings: top.results,
        // legacy keys (previous /api/stats shape)
        sold: ord.sales, total: ord.revenue,
      });
    }
    if (path === "/api/offers/respond" && request.method === "POST") {
      try {
        const token = request.headers.get("Authorization")?.replace("Bearer ", "");
        if (!token) return json({ error: "Sign in" }, 401);
        const session = await env.DB.prepare("SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?").bind(token, now).first();
        if (!session) return json({ error: "Invalid session" }, 401);
        const body = await request.json();
        const offer = await env.DB.prepare("SELECT o.*, l.seller_id FROM offers o JOIN lots l ON l.id = o.lot_id WHERE o.id = ?").bind(body.offer_id).first();
        if (!offer || offer.seller_id !== session.user_id) return json({ error: "Not your offer to respond to" }, 403);
        if (body.action !== "accepted" && body.action !== "declined") return json({ error: "Invalid action" }, 400);
        if (offer.status !== "pending") return json({ error: `Offer already ${offer.status}` }, 409);
        if (body.action === "accepted") {
          const sold = await env.DB.prepare("UPDATE lots SET status = 'sold', current_bid = ? WHERE id = ? AND status = 'active'").bind(offer.amount, offer.lot_id).run();
          if (!sold.meta.changes) return json({ error: "Lot is no longer available" }, 409);
        }
        await env.DB.prepare("UPDATE offers SET status = ? WHERE id = ?").bind(body.action, body.offer_id).run();
        if (body.action === "accepted") {
          const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(offer.lot_id).first();
          const order = await createOrder({ lot, buyerId: offer.buyer_id, amount: offer.amount, source: "offer" });
          return json({ status: body.action, order_id: order.id });
        }
        return json({ status: body.action });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    if (path === "/api/purchase" && request.method === "POST") {
      try {
        const token = request.headers.get("Authorization")?.replace("Bearer ", "");
        if (!token) return json({ error: "Sign in to purchase" }, 401);
        const session = await env.DB.prepare("SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?").bind(token, now).first();
        if (!session) return json({ error: "Invalid session" }, 401);
        const body = await request.json();
        const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(body.lot_id).first();
        if (!lot) return json({ error: "Lot not found" }, 404);
        if (lot.status !== "active") return json({ error: "Lot not available" }, 400);
        if (lot.seller_id === session.user_id) return json({ error: "You can't buy your own listing" }, 400);
        const itemPrice = lot.current_bid;
        const fee = orderFee(itemPrice);
        const total = itemPrice + fee;
        const sold = await env.DB.prepare("UPDATE lots SET status = 'sold' WHERE id = ? AND status = 'active'").bind(lot.id).run();
        if (!sold.meta.changes) return json({ error: "Lot not available" }, 400);
        // Seller funds are held as pending on the order and only credited to balance when the buyer confirms receipt.
        const order = await createOrder({ lot, buyerId: session.user_id, amount: itemPrice, source: "purchase" });
        return json({ status: "purchased", itemPrice, fee, total, order_id: order.id });
      } catch (e) {
        return json({ error: e.message }, 400);
      }
    }
    return new Response("Lot-ly API", { headers: cors });
  }
};
