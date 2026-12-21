
import {
  createHmac,
  timingSafeEqual
} from "node:crypto";

export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");

  const cookieName = "uzinmove_admin_session";

  function clearSession() {
    res.setHeader(
      "Set-Cookie",
      `${cookieName}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`
    );
  }

  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed"
    });
  }

  try {
    const secret = process.env.ADMIN_SESSION_SECRET;
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SECRET_KEY;

    if (!secret || !supabaseUrl || !supabaseKey) {
      return res.status(500).json({
        success: false,
        message: "Сервер не настроен"
      });
    }

    const cookies = (req.headers.cookie || "")
      .split(";")
      .map(item => item.trim());

    const sessionCookie = cookies.find(item =>
      item.startsWith(`${cookieName}=`)
    );

    if (!sessionCookie) {
      return res.status(401).json({
        success: false,
        message: "Необходим вход"
      });
    }

    const token = sessionCookie.slice(cookieName.length + 1);
    const parts = token.split(".");

    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      clearSession();

      return res.status(401).json({
        success: false,
        message: "Недействительная сессия"
      });
    }

    const [payload, signature] = parts;

    const expectedSignature = createHmac("sha256", secret)
      .update(payload)
      .digest();

    let receivedSignature;

    try {
      receivedSignature = Buffer.from(signature, "base64url");
    } catch {
      receivedSignature = Buffer.alloc(0);
    }

    if (
      receivedSignature.length !== expectedSignature.length ||
      !timingSafeEqual(receivedSignature, expectedSignature)
    ) {
      clearSession();

      return res.status(401).json({
        success: false,
        message: "Недействительная подпись сессии"
      });
    }

    let session;

    try {
      session = JSON.parse(
        Buffer.from(payload, "base64url").toString("utf8")
      );
    } catch {
      clearSession();

      return res.status(401).json({
        success: false,
        message: "Повреждённая сессия"
      });
    }

    if (
      !session.id ||
      !session.username ||
      !session.role ||
      typeof session.exp !== "number" ||
      session.exp <= Date.now()
    ) {
      clearSession();

      return res.status(401).json({
        success: false,
        message: "Сессия истекла"
      });
    }

    const baseUrl = supabaseUrl.replace(/\/+$/, "");

    const query = new URLSearchParams({
      id: `eq.${session.id}`,
      username: `eq.${session.username}`,
      is_active: "eq.true",
      select: "id,username,role",
      limit: "1"
    });

    const response = await fetch(
      `${baseUrl}/rest/v1/admin_users?${query}`,
      {
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`
        }
      }
    );

    if (!response.ok) {
      console.error("Admin session database error:", response.status);

      return res.status(500).json({
        success: false,
        message: "Не удалось проверить администратора"
      });
    }

    const users = await response.json();
    const admin = users[0];

    if (!admin || admin.role !== session.role) {
      clearSession();

      return res.status(401).json({
        success: false,
        message: "Учётная запись недоступна"
      });
    }

    return res.status(200).json({
      success: true,
      admin: {
        username: admin.username,
        role: admin.role
      }
    });

  } catch (error) {
    console.error("Admin session error:", error);

    return res.status(500).json({
      success: false,
      message: "Внутренняя ошибка сервера"
    });
  }
}
