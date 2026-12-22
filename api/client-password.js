import { createHash, randomBytes, scryptSync } from "node:crypto";
import { consumeClientOtp, normalizePhone, sendClientOtp } from "../lib/client-otp.js";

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
      try { originHost = new URL(origin).host; }
      catch { return res.status(403).json({ success: false, message: "Недопустимый источник запроса" }); }
      if (originHost !== host) return res.status(403).json({ success: false, message: "Недопустимый источник запроса" });
    }

    const cookie = (req.headers.cookie || "").split(";").map(x => x.trim()).find(x => x.startsWith("uzinmove_client_session="));
    const token = cookie?.slice("uzinmove_client_session=".length) || "";
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return res.status(401).json({ success: false, message: "Войдите в аккаунт снова." });

    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SECRET_KEY;
    if (!supabaseUrl || !supabaseKey) return res.status(500).json({ success: false, message: "Сервер не настроен." });

    const baseUrl = supabaseUrl.replace(/\/+$/, "");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const headers = { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}`, "Content-Type": "application/json" };
    const query = new URLSearchParams({
      select: "id,phone,registration_status",
      client_session_token_hash: `eq.${tokenHash}`,
      client_session_expires_at: `gt.${new Date().toISOString()}`,
      limit: "1"
    });
    const lookup = await fetch(`${baseUrl}/rest/v1/clients?${query}`, { headers });
    if (!lookup.ok) return res.status(500).json({ success: false, message: "Не удалось проверить аккаунт." });
    const client = (await lookup.json())[0];
    if (!client) return res.status(401).json({ success: false, message: "Сессия истекла. Войдите снова." });
    if (client.registration_status !== "active") return res.status(403).json({ success: false, message: "Аккаунт ещё не активирован." });

    const action = req.body?.action;
    const phone = normalizePhone(client.phone);
    if (!phone) return res.status(400).json({ success: false, message: "В аккаунте не указан корректный номер телефона." });

    if (action === "send_code") {
      const sent = await sendClientOtp({ baseUrl, key: supabaseKey, clientId: client.id, purpose: "password_change", phone });
      if (!sent.ok) return res.status(sent.status).json({ success: false, message: sent.message });
      return res.status(200).json({ success: true, message: sent.message });
    }

    if (action !== "change_with_code") {
      return res.status(400).json({ success: false, message: "Неизвестное действие." });
    }

    const password = req.body?.password;
    if (typeof password !== "string" || password.length < 8 || password.length > 128) {
      return res.status(400).json({ success: false, message: "Пароль должен содержать от 8 до 128 символов." });
    }

    const verified = await consumeClientOtp({
      baseUrl,
      key: supabaseKey,
      clientId: client.id,
      purpose: "password_change",
      phone,
      code: req.body?.code
    });
    if (!verified.ok) return res.status(verified.status).json({ success: false, message: verified.message });

    const salt = randomBytes(16).toString("hex");
    const hash = scryptSync(password, salt, 64).toString("hex");
    const passwordHash = `scrypt$${salt}$${hash}`;
    const update = await fetch(`${baseUrl}/rest/v1/clients?id=eq.${encodeURIComponent(client.id)}`, {
      method: "PATCH",
      headers: { ...headers, Prefer: "return=minimal" },
      body: JSON.stringify({ password_hash: passwordHash })
    });
    if (!update.ok) {
      console.error("Client password update failed:", update.status, await update.text());
      return res.status(500).json({ success: false, message: "Код подтверждён, но пароль не удалось сохранить." });
    }
    return res.status(200).json({ success: true, message: "Новый пароль сохранён." });
  } catch (error) {
    console.error("Client password update error:", error);
    return res.status(500).json({ success: false, message: "Внутренняя ошибка сервера." });
  }
}
