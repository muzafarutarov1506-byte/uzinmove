import {
  createHmac,
  timingSafeEqual
} from "node:crypto";

const COOKIE_NAME = "uzinmove_admin_session";
const ALLOWED_STATUSES = new Set(["approved", "rejected"]);

function jsonError(res, status, message) {
  return res.status(status).json({ success: false, message });
}

function readCookie(req) {
  const cookies = (req.headers.cookie || "").split(";").map(v => v.trim());
  const item = cookies.find(v => v.startsWith(COOKIE_NAME + "="));
  return item ? item.slice(COOKIE_NAME.length + 1) : null;
}

function verifySession(token, secret) {
  if (!token || typeof token !== "string") return null;

  const parts = token.split(".");
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) ||
      !/^[A-Za-z0-9_-]+$/.test(parts[1])) return null;

  const [payload, signature] = parts;
  const expected = createHmac("sha256", secret).update(payload).digest();
  const received = Buffer.from(signature, "base64url");

  if (received.length !== expected.length ||
      !timingSafeEqual(received, expected)) return null;

  try {
    const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!session.id || !session.username || !session.role ||
        typeof session.exp !== "number" || session.exp <= Date.now()) return null;
    return session;
  } catch {
    return null;
  }
}

export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return jsonError(res, 405, "Method not allowed");
  }

  // SameSite cookies are the primary CSRF protection; reject explicitly cross-site requests too.
  if (req.headers["sec-fetch-site"] === "cross-site") {
    return jsonError(res, 403, "Запрос отклонён");
  }

  const secret = process.env.ADMIN_SESSION_SECRET;
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SECRET_KEY;

  if (!secret || !supabaseUrl || !supabaseKey) {
    return jsonError(res, 500, "Сервер не настроен");
  }

  const session = verifySession(readCookie(req), secret);
  if (!session) return jsonError(res, 401, "Необходим повторный вход");

  if (session.role !== "main_admin") {
    return jsonError(res, 403, "Недостаточно прав");
  }

  let body = req.body || {};
  if (typeof body === "string") {
    try { body = JSON.parse(body); }
    catch { return jsonError(res, 400, "Некорректный запрос"); }
  }

  const clientId = typeof body.clientId === "string" ? body.clientId.trim() : "";
  const status = typeof body.status === "string" ? body.status : "";

  if (!clientId || clientId.length > 128 || !ALLOWED_STATUSES.has(status)) {
    return jsonError(res, 400, "Укажите клиента и допустимый статус");
  }

  try {
    const baseUrl = supabaseUrl.replace(/\/+$/, "");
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

    if (!adminResponse.ok) {
      console.error("Admin update verification failed:", adminResponse.status);
      return jsonError(res, 500, "Не удалось проверить права администратора");
    }

    const admins = await adminResponse.json();
    if (!admins[0] || admins[0].role !== "main_admin") {
      return jsonError(res, 403, "Недостаточно прав");
    }

    // Only pending applications can be decided here. Payment status is never set by this endpoint.
    const query = new URLSearchParams({
      id: `eq.${clientId}`,
      registration_status: "eq.pending",
      select: "id,full_name,registration_status"
    });

    const updateResponse = await fetch(`${baseUrl}/rest/v1/clients?${query}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        Prefer: "return=representation"
      },
      body: JSON.stringify({ registration_status: status })
    });

    if (!updateResponse.ok) {
      console.error("Client status update failed:", updateResponse.status);
      return jsonError(res, 500, "Не удалось изменить статус клиента");
    }

    const updated = await updateResponse.json();
    if (!Array.isArray(updated) || !updated[0]) {
      return jsonError(res, 409, "Заявка уже обработана или не найдена. Обновите список.");
    }

    return res.status(200).json({
      success: true,
      client: {
        id: updated[0].id,
        full_name: updated[0].full_name,
        registration_status: updated[0].registration_status
      }
    });
  } catch (error) {
    console.error("Admin client status error:", error);
    return jsonError(res, 500, "Внутренняя ошибка сервера");
  }
}
