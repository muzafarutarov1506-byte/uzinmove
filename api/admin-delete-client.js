import { createHmac, timingSafeEqual } from "node:crypto";

export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "DELETE") {
    res.setHeader("Allow", "DELETE");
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
    try {
      session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    } catch {
      return res.status(401).json({ success: false, message: "Повреждённая сессия администратора" });
    }

    if (typeof session.id !== "string" || typeof session.username !== "string" ||
        typeof session.role !== "string" || typeof session.exp !== "number" ||
        session.exp <= Date.now()) {
      return res.status(401).json({ success: false, message: "Сессия истекла или недействительна" });
    }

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
      return res.status(500).json({ success: false, message: "Ошибка проверки администратора" });
    }

    const admins = await adminResponse.json();
    const admin = admins[0];
    if (!admin || admin.role !== "main_admin" || session.role !== admin.role) {
      return res.status(403).json({ success: false, message: "Удалять клиентов может только главный администратор" });
    }

    const clientId = req.body && req.body.clientId;
    if (typeof clientId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(clientId)) {
      return res.status(400).json({ success: false, message: "Некорректный ID клиента" });
    }

    const deleteQuery = new URLSearchParams({
      id: `eq.${clientId}`,
      select: "id,full_name,email"
    });
    const deleteResponse = await fetch(`${baseUrl}/rest/v1/clients?${deleteQuery}`, {
      method: "DELETE",
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        Prefer: "return=representation"
      }
    });

    if (!deleteResponse.ok) {
      console.error("Client deletion failed:", deleteResponse.status, await deleteResponse.text());
      return res.status(500).json({ success: false, message: "Не удалось удалить клиента из базы" });
    }

    const deleted = await deleteResponse.json();
    if (!Array.isArray(deleted) || deleted.length === 0) {
      return res.status(404).json({ success: false, message: "Клиент не найден или уже удалён" });
    }

    return res.status(200).json({
      success: true,
      message: "Клиент удалён",
      client: { id: deleted[0].id, full_name: deleted[0].full_name }
    });
  } catch (error) {
    console.error("Admin client deletion error:", error);
    return res.status(500).json({ success: false, message: "Внутренняя ошибка сервера" });
  }
}
