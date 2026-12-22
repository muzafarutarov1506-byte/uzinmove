
import {
  createHmac,
  timingSafeEqual
} from "node:crypto";

export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");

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

    // Получаем cookie администратора
    const cookies = (req.headers.cookie || "")
      .split(";")
      .map(item => item.trim());

    const sessionCookie = cookies.find(item =>
      item.startsWith("uzinmove_admin_session=")
    );

    if (!sessionCookie) {
      return res.status(401).json({
        success: false,
        message: "Необходим вход администратора"
      });
    }

    const token = sessionCookie.slice(
      "uzinmove_admin_session=".length
    );

    const parts = token.split(".");

    if (
      parts.length !== 2 ||
      !/^[A-Za-z0-9_-]+$/.test(parts[0]) ||
      !/^[A-Za-z0-9_-]+$/.test(parts[1])
    ) {
      return res.status(401).json({
        success: false,
        message: "Недействительная сессия"
      });
    }

    const [payload, signature] = parts;

    const expectedSignature = createHmac("sha256", secret)
      .update(payload)
      .digest();

    const receivedSignature = Buffer.from(
      signature,
      "base64url"
    );

    if (
      receivedSignature.length !== expectedSignature.length ||
      !timingSafeEqual(receivedSignature, expectedSignature)
    ) {
      return res.status(401).json({
        success: false,
        message: "Недействительная подпись"
      });
    }

    let session;

    try {
      session = JSON.parse(
        Buffer.from(payload, "base64url").toString("utf8")
      );
    } catch {
      return res.status(401).json({
        success: false,
        message: "Повреждённая сессия"
      });
    }

    if (
      typeof session.id !== "string" ||
      typeof session.username !== "string" ||
      typeof session.role !== "string" ||
      typeof session.exp !== "number" ||
      session.exp <= Date.now()
    ) {
      return res.status(401).json({
        success: false,
        message: "Сессия недействительна или истекла"
      });
    }

    const baseUrl = supabaseUrl.replace(/\/+$/, "");

    // Проверяем, что администратор всё ещё активен
    const adminQuery = new URLSearchParams({
      id: `eq.${session.id}`,
      username: `eq.${session.username}`,
      is_active: "eq.true",
      select: "id,username,role",
      limit: "1"
    });

    const adminResponse = await fetch(
      `${baseUrl}/rest/v1/admin_users?${adminQuery}`,
      {
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`
        }
      }
    );

    if (!adminResponse.ok) {
      console.error(
        "Admin verification failed:",
        adminResponse.status
      );

      return res.status(500).json({
        success: false,
        message: "Ошибка проверки администратора"
      });
    }

    const admins = await adminResponse.json();
    const admin = admins[0];

    if (!admin || admin.role !== session.role) {
      return res.status(401).json({
        success: false,
        message: "Доступ администратора отсутствует"
      });
    }

    // Получаем последние 100 регистраций
    // Не запрашиваем секретные Telegram-токены
    const clientColumns = [
      "id",
      "full_name",
      "phone",
      "email",
      "referral_source",
      "plan_code",
      "plan_price",
      "promo_code",
      "discount_amount",
      "final_price",
      "registration_status",
      "created_at",
      "telegram_id",
      "telegram_linked_at"
    ].join(",");

    const clientQuery = new URLSearchParams({
      select: clientColumns,
      order: "created_at.desc",
      limit: "100"
    });

    const clientsResponse = await fetch(
      `${baseUrl}/rest/v1/clients?${clientQuery}`,
      {
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
          Prefer: "count=exact"
        }
      }
    );

    if (!clientsResponse.ok) {
      console.error(
        "Clients query failed:",
        clientsResponse.status
      );

      return res.status(500).json({
        success: false,
        message: "Не удалось загрузить клиентов"
      });
    }

    const clients = await clientsResponse.json();

    if (!Array.isArray(clients)) {
      return res.status(500).json({
        success: false,
        message: "Некорректный ответ базы данных"
      });
    }

    const contentRange =
      clientsResponse.headers.get("content-range") || "";

    const totalMatch = contentRange.match(/\/(\d+)$/);

    const totalClients = totalMatch
      ? Number(totalMatch[1])
      : clients.length;

    const supportQuery = new URLSearchParams({
      select: "id,client_id,subject,message,status,created_at",
      order: "created_at.desc",
      limit: "100"
    });
    const supportResponse = await fetch(`${baseUrl}/rest/v1/client_support_requests?${supportQuery}`, {
      headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` }
    });
    if (!supportResponse.ok) {
      console.error("Support requests query failed:", supportResponse.status, await supportResponse.text());
      return res.status(500).json({ success: false, message: "Не удалось загрузить обращения поддержки" });
    }
    const supportRequests = await supportResponse.json();

    return res.status(200).json({
      success: true,
      admin: {
        username: admin.username,
        role: admin.role
      },
      totalClients,
      clients,
      supportRequests
    });

  } catch (error) {
    console.error("Admin clients error:", error);

    return res.status(500).json({
      success: false,
      message: "Внутренняя ошибка сервера"
    });
  }
}
