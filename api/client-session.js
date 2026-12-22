import { createHash } from "node:crypto";

export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET") {
    return res.status(405).json({ success: false, message: "Method not allowed" });
  }

  try {
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SECRET_KEY;
    if (!supabaseUrl || !supabaseKey) {
      return res.status(500).json({ success: false, message: "Сервер не настроен" });
    }

    const cookies = (req.headers.cookie || "").split(";").map(x => x.trim());
    const item = cookies.find(x => x.startsWith("uzinmove_client_session="));
    if (!item) {
      return res.status(401).json({ success: false, authorized: false, message: "Сессия клиента не найдена" });
    }

    const token = item.slice("uzinmove_client_session=".length);
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
      return res.status(401).json({ success: false, authorized: false, message: "Недействительная сессия" });
    }

    const tokenHash = createHash("sha256").update(token).digest("hex");
    const query = new URLSearchParams({
      select: "id,full_name,first_name,last_name,email,phone,plan_code,registration_status,telegram_id,password_hash,avatar_url,birth_date,gender,location,referral_code",
      client_session_token_hash: `eq.${tokenHash}`,
      client_session_expires_at: `gt.${new Date().toISOString()}`,
      limit: "1"
    });

    const response = await fetch(`${supabaseUrl.replace(/\/+$/, "")}/rest/v1/clients?${query}`, {
      headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` }
    });
    if (!response.ok) {
      console.error("Client session lookup failed:", response.status);
      return res.status(500).json({ success: false, message: "Не удалось проверить сессию клиента" });
    }

    const rows = await response.json();
    const client = rows[0];
    if (!client) {
      res.setHeader("Set-Cookie", "uzinmove_client_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
      return res.status(401).json({ success: false, authorized: false, message: "Сессия истекла" });
    }

    if (client.registration_status !== "active") {
      return res.status(200).json({
        success: true,
        authorized: false,
        status: client.registration_status,
        telegramLinked: Boolean(client.telegram_id)
      });
    }

    const referralQuery = new URLSearchParams({ select: "id", referred_by: `eq.${client.id}`, registration_status: "eq.active" });
    const referralResponse = await fetch(`${supabaseUrl.replace(/\/+$/, "")}/rest/v1/clients?${referralQuery}`, {
      headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` }
    });
    let referralCount = 0;
    if (referralResponse.ok) referralCount = (await referralResponse.json()).length;
    else console.error("Referral count lookup failed:", referralResponse.status);

    return res.status(200).json({
      success: true,
      authorized: true,
      client: (() => { const { password_hash, ...safeClient } = client; return { ...safeClient, hasPassword: Boolean(password_hash), referralCount }; })()
    });
  } catch (error) {
    console.error("Client session error:", error);
    return res.status(500).json({ success: false, message: "Внутренняя ошибка сервера" });
  }
}
