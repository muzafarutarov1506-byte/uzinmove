}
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

    const plans = {
      "0": { code: "lohmach", price: 1000 },
      "1": { code: "gonzalyata", price: 2000 },
      "2": { code: "prosharennye", price: 3000 },
      lohmach: { code: "lohmach", price: 1000 },
      gonzalyata: { code: "gonzalyata", price: 2000 },
      prosharennye: { code: "prosharennye", price: 3000 }
    };

    const selectedPlan = plans[String(plan)];

    if (!selectedPlan) {
      return res.status(400).json({
        success: false,
        message: "Выберите тариф"
      });
    }

    const validPromo =
      typeof promo === "string" &&
      promo.trim().toUpperCase() === "PASHA";

    const originalPrice = selectedPlan.price;
    const discount = validPromo
      ? Math.round(originalPrice * 0.1)
      : 0;

    const finalPrice = originalPrice - discount;

    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SECRET_KEY;

    if (!supabaseUrl || !supabaseKey) {
      throw new Error("Server configuration error");
    }

    // Создаём одноразовый токен для Telegram
    const token = randomBytes(32).toString("base64url");

    // В базе сохраняем только хеш токена
    const tokenHash = createHash("sha256")
      .update(token)
      .digest("hex");

    // Ссылка действительна 30 минут
    const tokenExpiresAt = new Date(
      Date.now() + 30 * 60 * 1000
    ).toISOString();

    const response = await fetch(
      `${supabaseUrl}/rest/v1/clients?select=id,created_at`,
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
          email: typeof email === "string" && email.trim()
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
      console.error("Supabase error:", errorText);

      return res.status(500).json({
        success: false,
        message: "Не удалось сохранить регистрацию"
      });
    }

    const saved = await response.json();
    const clientId = saved[0]?.id;

    if (!clientId) {
      throw new Error("Client ID was not returned");
    }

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

