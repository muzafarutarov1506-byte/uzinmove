
import { randomBytes, createHash } from "node:crypto";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed"
    });
  }

  try {
    const {
      name,
      phone,
      email,
      source,
      plan,
      promo
    } = req.body || {};

    // Проверяем обязательные поля
    if (
      typeof name !== "string" ||
      !name.trim() ||
      typeof phone !== "string" ||
      !phone.trim() ||
      typeof source !== "string" ||
      !source.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Заполните обязательные поля"
      });
    }

    // Проверяем тариф
    const plans = {
      "0": { code: "lohmach", price: 1000 },
      "1": { code: "gonzalyata", price: 2000 },
      "2": { code: "prosharennye", price: 3000 }
    };

    const selectedPlan = plans[String(plan)];

    if (!selectedPlan) {
      return res.status(400).json({
        success: false,
        message: "Выберите тариф"
      });
    }

    // Проверяем промокод
    const validPromo =
      typeof promo === "string" &&
      promo.trim().toUpperCase() === "PASHA";

    const originalPrice = selectedPlan.price;

    const discount = validPromo
      ? Math.round(originalPrice * 0.1)
      : 0;

    const finalPrice = originalPrice - discount;

    // Настройки Supabase
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SECRET_KEY;

    if (!supabaseUrl || !supabaseKey) {
      console.error("Supabase environment variables are missing");

      return res.status(500).json({
        success: false,
        message: "Ошибка конфигурации сервера"
      });
    }

    // Проверяем адрес Supabase
    const normalizedUrl = supabaseUrl.replace(/\/+$/, "");

    if (!/^https:\/\/[a-zA-Z0-9.-]+$/.test(normalizedUrl)) {
      return res.status(500).json({
        success: false,
        message: "Неверный адрес базы данных"
      });
    }

    // Создаём одноразовый Telegram-токен
    const token = randomBytes(32).toString("base64url");

    const tokenHash = createHash("sha256")
      .update(token)
      .digest("hex");

    // Срок действия ссылки — 30 минут
    const tokenExpiresAt = new Date(
      Date.now() + 30 * 60 * 1000
    ).toISOString();

    // Сохраняем клиента в Supabase
    const response = await fetch(
      `${normalizedUrl}/rest/v1/clients?select=id,created_at`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": supabaseKey,
          "Authorization": `Bearer ${supabaseKey}`,
          "Prefer": "return=representation"
        },
        body: JSON.stringify({
          full_name: name.trim(),
          phone: phone.trim(),

          email:
            typeof email === "string" && email.trim()
              ? email.trim()
              : null,

          referral_source: source.trim(),
          plan_code: selectedPlan.code,
          plan_price: originalPrice,
          promo_code: validPromo ? "PASHA" : null,
          discount_amount: discount,
          final_price: finalPrice,
          registration_status: "pending",
          telegram_link_token_hash: tokenHash,
          telegram_link_expires_at: tokenExpiresAt
        })
      }
    );

    if (!response.ok) {
      const errorText = await response.text();

      console.error(
        "Supabase registration error:",
        response.status,
        errorText
      );

      return res.status(500).json({
        success: false,
        message: "Не удалось сохранить регистрацию в базе данных"
      });
    }

    const saved = await response.json();

    if (!Array.isArray(saved) || !saved[0]?.id) {
      console.error("Supabase returned unexpected data");

      return res.status(500).json({
        success: false,
        message: "База данных вернула некорректный ответ"
      });
    }

    const clientId = saved[0].id;

    // Создаём персональную ссылку Telegram
    const botUsername = "UZINmovePaymentsBot";

    const telegramLink =
      `https://t.me/${botUsername}?start=${token}`;

    return res.status(201).json({
      success: true,
      message: "Регистрация успешно сохранена",
      clientId,
      price: finalPrice,
      telegramLink
    });

  } catch (error) {
    console.error("Registration error:", error);

    return res.status(500).json({
      success: false,
      message: "Внутренняя ошибка сервера"
    });
  }
}
