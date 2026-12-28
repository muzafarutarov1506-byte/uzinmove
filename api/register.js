
import { randomBytes, createHash, scryptSync } from "node:crypto";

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
      password,
      email,
      source,
      plan,
      promo,
      referralCode
    } = req.body || {};

    const normalizedPhone = typeof phone === "string" ? phone.replace(/[^0-9]/g, "") : "";
    const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    if (normalizedPhone.length < 7 || normalizedPhone.length > 15 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254 ||
        typeof password !== "string" || password.length < 8 || password.length > 128) {
      return res.status(400).json({
        success: false,
        message: "Укажите корректный номер телефона, электронную почту и пароль не короче 8 символов"
      });
    }

    const passwordSalt = randomBytes(16).toString("hex");
    const passwordHash = "scrypt$" + passwordSalt + "$" + scryptSync(password, passwordSalt, 64).toString("hex");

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

    const emailCheck = new URLSearchParams({ select: "id", email: `ilike.${normalizedEmail}`, limit: "1" });
    const emailExists = await fetch(`${normalizedUrl}/rest/v1/clients?${emailCheck}`, { headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` } });
    if (!emailExists.ok) return res.status(500).json({ success: false, message: "Не удалось проверить электронную почту." });
    if ((await emailExists.json()).length) return res.status(409).json({ success: false, message: "Эта электронная почта уже используется. Войдите в существующий аккаунт." });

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

    let referredBy = null;
    if (typeof referralCode === "string" && referralCode.trim()) {
      const referralQuery = new URLSearchParams({
        select: "id",
        referral_code: `eq.${referralCode.trim().toUpperCase()}`,
        registration_status: "eq.active",
        limit: "1"
      });
      const referralResponse = await fetch(`${normalizedUrl}/rest/v1/clients?${referralQuery}`, {
        headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` }
      });
      if (!referralResponse.ok) return res.status(500).json({ success: false, message: "Не удалось проверить реферальный код." });
      const referrer = (await referralResponse.json())[0];
      if (!referrer) return res.status(400).json({ success: false, message: "Реферальный код не найден или владелец аккаунта не активирован." });
      referredBy = referrer.id;
    }

    const clientReferralCode = "UZ" + randomBytes(4).toString("hex").toUpperCase();

    // Создаём одноразовый Telegram-токен
    const token = randomBytes(32).toString("base64url");

    const tokenHash = createHash("sha256")
      .update(token)
      .digest("hex");

    const clientSessionToken = randomBytes(32).toString("base64url");
    const clientSessionHash = createHash("sha256").update(clientSessionToken).digest("hex");
    const clientSessionExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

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
          first_name: name.trim().split(/\s+/)[0],
          last_name: name.trim().split(/\s+/).slice(1).join(" ") || null,
          referral_code: clientReferralCode,
          referred_by: referredBy,
          phone: `+${normalizedPhone}`,
          password_hash: passwordHash,

          email: normalizedEmail,

          referral_source: source.trim(),
          plan_code: selectedPlan.code,
          plan_price: originalPrice,
          promo_code: validPromo ? "PASHA" : null,
          discount_amount: discount,
          final_price: finalPrice,
          registration_status: "pending",
          telegram_link_token_hash: tokenHash,
          telegram_link_expires_at: tokenExpiresAt,
          client_session_token_hash: clientSessionHash,
          client_session_expires_at: clientSessionExpiresAt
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

      if (errorText.includes("23505") || errorText.includes("clients_phone_normalized_uidx")) {
        return res.status(409).json({
          success: false,
          message: "Этот номер телефона уже зарегистрирован. Войдите в существующий аккаунт."
        });
      }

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
    res.setHeader("Set-Cookie", `uzinmove_client_session=${clientSessionToken}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`);

    // Создаём персональную ссылку Telegram
    const botUsername = "UZINmovePaymentsBot";

    const telegramLink =
      `https://t.me/${botUsername}?start=${token}`;

    return res.status(201).json({
      success: true,
      message: "Регистрация успешно сохранена",
      clientId,
      price: finalPrice,
      referralCode: clientReferralCode,
      telegramLink,
      nextStep: "telegram_link_and_admin_approval"
    });

  } catch (error) {
    console.error("Registration error:", error);

    return res.status(500).json({
      success: false,
      message: "Внутренняя ошибка сервера"
    });
  }
}
