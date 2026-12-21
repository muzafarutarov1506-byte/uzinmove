import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    return res.status(405).json({ success: false, message: "Method not allowed" });
  }

  try {
    const secret = process.env.ADMIN_SESSION_SECRET;
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SECRET_KEY;
    if (!secret || !supabaseUrl || !supabaseKey) {
      return res.status(500).json({ success: false, message: "Сервер не настроен" });
    }

    const cookies = (req.headers.cookie || "").split(";").map(x => x.trim());
    const cookie = cookies.find(x => x.startsWith("uzinmove_admin_session="));
    if (!cookie) {
      return res.status(401).json({ success: false, message: "Необходим вход администратора" });
    }

    const token = cookie.slice("uzinmove_admin_session=".length);
    const parts = token.split(".");
    if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[A-Za-z0-9_-]+$/.test(parts[1])) {
      return res.status(401).json({ success: false, message: "Недействительная сессия администратора" });
    }

    const [payload, signature] = parts;
    const expected = createHmac("sha256", secret).update(payload).digest();
    const received = Buffer.from(signature, "base64url");
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
      return res.status(401).json({ success: false, message: "Недействительная подпись" });
    }

    let session;
    try { session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")); }
    catch { return res.status(401).json({ success: false, message: "Повреждённая сессия" }); }

    if (typeof session.id !== "string" || typeof session.username !== "string" ||
        typeof session.exp !== "number" || session.exp <= Date.now()) {
      return res.status(401).json({ success: false, message: "Сессия истекла" });
    }

    const baseUrl = supabaseUrl.replace(/\\/+$/, "");
    const adminQuery = new URLSearchParams({
      id: `eq.${session.id}`,
      username: `eq.${session.username}`,
      is_active: "eq.true",
      select: "id,username,role",
      limit: "1"
    });
    const adminResponse = await fetch(`${baseUrl}/rest/v1/admin_users?${adminQuery}`, {
      headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` }
    });
    if (!adminResponse.ok) return res.status(500).json({ success: false, message: "Ошибка проверки администратора" });
    const admins = await adminResponse.json();
    const admin = admins[0];
    if (!admin || admin.role !== "main_admin" || session.role !== admin.role) {
      return res.status(403).json({ success: false, message: "Недостаточно прав для подтверждения клиента" });
    }

    const clientId = req.body && req.body.clientId;
    if (typeof clientId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(clientId)) {
      return res.status(400).json({ success: false, message: "Некорректный ID клиента" });
    }

    const clientQuery = new URLSearchParams({
      id: `eq.${clientId}`,
      registration_status: "eq.pending",
      telegram_id: "not.is.null",
      select: "id,full_name,telegram_id",
      limit: "1"
    });
    const updateResponse = await fetch(`${baseUrl}/rest/v1/clients?${clientQuery}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        Prefer: "return=representation"
      },
      body: JSON.stringify({ registration_status: "active" })
    });
    if (!updateResponse.ok) {
      console.error("Client approval failed:", updateResponse.status, await updateResponse.text());
      return res.status(500).json({ success: false, message: "Не удалось подтвердить клиента" });
    }

    const updated = await updateResponse.json();
    const client = updated[0];
    if (!client) {
      return res.status(409).json({ success: false, message: "Клиент ещё не привязал Telegram или уже подтверждён" });
    }

    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    if (botToken && client.telegram_id) {
      try {
        await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: client.telegram_id,
            text: "✅ Ваш аккаунт UZINmove подтверждён! Вернитесь на сайт — личный кабинет откроется автоматически. Если страница закрыта, откройте сайт и нажмите «Личный кабинет»."
          })
        });
      } catch (notifyError) {
        console.error("Client approval Telegram notification failed:", notifyError);
      }
    }

    return res.status(200).json({
      success: true,
      message: "Клиент подтверждён",
      client: { id: client.id, full_name: client.full_name }
    });
  } catch (error) {
    console.error("Admin client approval error:", error);
    return res.status(500).json({ success: false, message: "Внутренняя ошибка сервера" });
  }
}
