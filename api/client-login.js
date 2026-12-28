import { randomBytes, createHash, scryptSync, timingSafeEqual } from "node:crypto";

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}
function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}
function verifyPassword(password, stored) {
  if (typeof stored !== "string") return false;
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt" || !/^[a-f0-9]{32}$/.test(parts[1]) || !/^[a-f0-9]{128}$/.test(parts[2])) return false;
  const actual = scryptSync(password, parts[1], 64);
  const expected = Buffer.from(parts[2], "hex");
  return timingSafeEqual(actual, expected);
}

export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ success: false, message: "Method not allowed" });
  }
  try {
    const origin = req.headers.origin;
    const host = req.headers.host;
    if (origin && host) {
      let originHost;
      try { originHost = new URL(origin).host; } catch { return res.status(403).json({ success: false, message: "Недопустимый источник запроса" }); }
      if (originHost !== host) return res.status(403).json({ success: false, message: "Недопустимый источник запроса" });
    }

    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password;
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) || email.length > 254 || typeof password !== "string" || password.length < 8 || password.length > 128) {
      return res.status(400).json({ success: false, message: "Введите корректную электронную почту и пароль (не менее 8 символов)" });
    }

    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SECRET_KEY;
    if (!supabaseUrl || !supabaseKey) return res.status(500).json({ success: false, message: "Сервер не настроен" });

    const baseUrl = supabaseUrl.replace(/\/+$/, "");
    const query = new URLSearchParams({
      select: "id,password_hash,registration_status",
      email: `ilike.${email}`,
      limit: "1"
    });
    const headers = { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}`, "Content-Type": "application/json" };
    const lookup = await fetch(`${baseUrl}/rest/v1/clients?${query}`, { headers });
    if (!lookup.ok) {
      console.error("Client login lookup failed:", lookup.status);
      return res.status(500).json({ success: false, message: "Не удалось проверить данные входа" });
    }
    const rows = await lookup.json();
    const client = rows[0];
    if (!client || !client.password_hash || !verifyPassword(password, client.password_hash)) {
      return res.status(401).json({ success: false, message: "Неверная электронная почта или пароль" });
    }
    if (client.registration_status === "cancelled") {
      return res.status(403).json({ success: false, message: "Ваша заявка на регистрацию отклонена. Свяжитесь с поддержкой UZINmove." });
    }

    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const update = await fetch(`${baseUrl}/rest/v1/clients?id=eq.${encodeURIComponent(client.id)}`, {
      method: "PATCH",
      headers: { ...headers, Prefer: "return=minimal" },
      body: JSON.stringify({ client_session_token_hash: tokenHash, client_session_expires_at: expiresAt })
    });
    if (!update.ok) {
      console.error("Client login session update failed:", update.status, await update.text());
      return res.status(500).json({ success: false, message: "Не удалось создать сеанс" });
    }

    res.setHeader("Set-Cookie", `uzinmove_client_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`);
    if (client.registration_status !== "active") {
      return res.status(200).json({ success: true, pending: true, message: "Аккаунт ожидает подтверждения администратора" });
    }
    return res.status(200).json({ success: true, message: "Вход выполнен" });
  } catch (error) {
    console.error("Client login error:", error);
    return res.status(500).json({ success: false, message: "Внутренняя ошибка сервера" });
  }
}
