import { createHash } from "node:crypto";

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
      try { originHost = new URL(origin).host; } catch {
        return res.status(403).json({ success: false, message: "Недопустимый источник запроса" });
      }
      if (originHost !== host) {
        return res.status(403).json({ success: false, message: "Недопустимый источник запроса" });
      }
    }

    const action = req.body && req.body.action;
    if (action !== "logout" && action !== "delete") {
      return res.status(400).json({ success: false, message: "Неизвестное действие" });
    }

    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SECRET_KEY;
    if (!supabaseUrl || !supabaseKey) {
      return res.status(500).json({ success: false, message: "Сервер не настроен" });
    }

    const cookies = (req.headers.cookie || "").split(";").map(x => x.trim());
    const cookie = cookies.find(x => x.startsWith("uzinmove_client_session="));
    if (!cookie) {
      res.setHeader("Set-Cookie", "uzinmove_client_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
      return res.status(401).json({ success: false, message: "Сессия клиента не найдена. Войди снова." });
    }

    const token = cookie.slice("uzinmove_client_session=".length);
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
      res.setHeader("Set-Cookie", "uzinmove_client_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
      return res.status(401).json({ success: false, message: "Недействительная сессия" });
    }

    const tokenHash = createHash("sha256").update(token).digest("hex");
    const baseUrl = supabaseUrl.replace(/\/+$/, "");
    const lookup = new URLSearchParams({
      select: "id",
      client_session_token_hash: `eq.${tokenHash}`,
      client_session_expires_at: `gt.${new Date().toISOString()}`,
      limit: "1"
    });
    const headers = {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      "Content-Type": "application/json"
    };

    const lookupResponse = await fetch(`${baseUrl}/rest/v1/clients?${lookup}`, { headers });
    if (!lookupResponse.ok) {
      console.error("Client account lookup failed:", lookupResponse.status);
      return res.status(500).json({ success: false, message: "Не удалось проверить аккаунт" });
    }
    const rows = await lookupResponse.json();
    const client = rows[0];
    if (!client) {
      res.setHeader("Set-Cookie", "uzinmove_client_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
      return res.status(401).json({ success: false, message: "Сессия истекла. Войди снова." });
    }

    const clientFilter = new URLSearchParams({ id: `eq.${client.id}` });
    let actionResponse;
    if (action === "logout") {
      actionResponse = await fetch(`${baseUrl}/rest/v1/clients?${clientFilter}`, {
        method: "PATCH",
        headers: { ...headers, Prefer: "return=minimal" },
        body: JSON.stringify({
          client_session_token_hash: null,
          client_session_expires_at: null
        })
      });
    } else {
      actionResponse = await fetch(`${baseUrl}/rest/v1/clients?${clientFilter}`, {
        method: "DELETE",
        headers: { ...headers, Prefer: "return=minimal" }
      });
    }

    if (!actionResponse.ok) {
      console.error("Client account action failed:", actionResponse.status, await actionResponse.text());
      return res.status(500).json({
        success: false,
        message: action === "delete" ? "Не удалось удалить аккаунт" : "Не удалось завершить сеанс"
      });
    }

    res.setHeader("Set-Cookie", "uzinmove_client_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
    return res.status(200).json({
      success: true,
      message: action === "delete" ? "Аккаунт удалён" : "Вы вышли из аккаунта"
    });
  } catch (error) {
    console.error("Client account action error:", error);
    return res.status(500).json({ success: false, message: "Внутренняя ошибка сервера" });
  }
}
