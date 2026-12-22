import { createHash, randomUUID } from "node:crypto";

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
    const { image, mimeType } = req.body || {};
    const allowed = {
      "image/jpeg": { ext: "jpg", signature: b => b[0] === 255 && b[1] === 216 && b[2] === 255 },
      "image/png": { ext: "png", signature: b => b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) },
      "image/webp": { ext: "webp", signature: b => b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP" }
    };
    if (typeof image !== "string" || !allowed[mimeType] || image.length > 2900000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) {
      return res.status(400).json({ success: false, message: "Выбери JPG, PNG или WEBP размером до 2 МБ" });
    }
    const buffer = Buffer.from(image, "base64");
    if (!buffer.length || buffer.length > 2 * 1024 * 1024 || !allowed[mimeType].signature(buffer)) {
      return res.status(400).json({ success: false, message: "Файл не прошёл проверку. Попробуй другое изображение." });
    }
    const cookie = (req.headers.cookie || "").split(";").map(x => x.trim()).find(x => x.startsWith("uzinmove_client_session="));
    const token = cookie?.slice("uzinmove_client_session=".length) || "";
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return res.status(401).json({ success: false, message: "Войди в аккаунт снова" });

    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SECRET_KEY;
    if (!supabaseUrl || !supabaseKey) return res.status(500).json({ success: false, message: "Сервер не настроен" });
    const baseUrl = supabaseUrl.replace(/\/+$/, "");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const lookupQuery = new URLSearchParams({
      select: "id",
      client_session_token_hash: `eq.${tokenHash}`,
      client_session_expires_at: `gt.${new Date().toISOString()}`,
      registration_status: "eq.active",
      limit: "1"
    });
    const headers = { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` };
    const lookup = await fetch(`${baseUrl}/rest/v1/clients?${lookupQuery}`, { headers });
    if (!lookup.ok) {
      console.error("Avatar client lookup failed:", lookup.status);
      return res.status(500).json({ success: false, message: "Не удалось проверить аккаунт" });
    }
    const client = (await lookup.json())[0];
    if (!client) return res.status(401).json({ success: false, message: "Сессия истекла. Войди снова." });

    const path = `${client.id}/${randomUUID()}.${allowed[mimeType].ext}`;
    const upload = await fetch(`${baseUrl}/storage/v1/object/client-avatars/${path}`, {
      method: "POST",
      headers: { ...headers, "Content-Type": mimeType, "x-upsert": "false", "Cache-Control": "3600" },
      body: buffer
    });
    if (!upload.ok) {
      console.error("Avatar storage upload failed:", upload.status, await upload.text());
      return res.status(502).json({ success: false, message: "Не удалось сохранить изображение. Попробуй ещё раз." });
    }
    const avatarUrl = `${baseUrl}/storage/v1/object/public/client-avatars/${path}`;
    const updateQuery = new URLSearchParams({ id: `eq.${client.id}` });
    const update = await fetch(`${baseUrl}/rest/v1/clients?${updateQuery}`, {
      method: "PATCH",
      headers: { ...headers, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ avatar_url: avatarUrl })
    });
    if (!update.ok) {
      console.error("Avatar profile update failed:", update.status, await update.text());
      return res.status(500).json({ success: false, message: "Изображение загружено, но профиль не обновился. Обратись в поддержку." });
    }
    return res.status(200).json({ success: true, avatarUrl });
  } catch (error) {
    console.error("Client avatar upload error:", error);
    return res.status(500).json({ success: false, message: "Внутренняя ошибка сервера" });
  }
}
