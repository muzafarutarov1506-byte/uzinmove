
import { createHash } from "node:crypto";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed"
    });
  }

  const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
  const ADMIN_ID = process.env.TELEGRAM_ADMIN_ID;
  const WEBHOOK_SECRET = process.env.TELEGRAM_WEBHOOK_SECRET;
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_KEY = process.env.SUPABASE_SECRET_KEY;

  if (!TOKEN || !ADMIN_ID || !SUPABASE_URL || !SUPABASE_KEY) {
    return res.status(500).json({
      success: false,
      message: "Server configuration missing"
    });
  }

  if (
    WEBHOOK_SECRET &&
    req.headers["x-telegram-bot-api-secret-token"] !== WEBHOOK_SECRET
  ) {
    return res.status(403).json({
      success: false,
      message: "Forbidden"
    });
  }

  try {
    const update =
      typeof req.body === "string"
        ? JSON.parse(req.body)
        : req.body || {};

    const message = update.message;

    if (!message || !message.chat) {
      return res.status(200).json({ success: true });
    }

    const chatId = message.chat.id;
    const chatType = message.chat.type;
    const from = message.from || {};

    const firstName = from.first_name || "Клиент";
    const username = from.username
      ? "@" + from.username
      : "не указан";

    const telegramId = from.id || chatId;
    const text = message.text || message.caption || "";

    const photos = message.photo || [];
    const document = message.document || null;

    const isPhoto = photos.length > 0;

    const isDocument =
      document &&
      (
        document.mime_type === "application/pdf" ||
        document.mime_type === "image/jpeg" ||
        document.mime_type === "image/png"
      );

    const hasReceipt = isPhoto || isDocument;

    async function telegramRequest(method, data) {
      const response = await fetch(
        `https://api.telegram.org/bot${TOKEN}/${method}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify(data)
        }
      );

      const result = await response.json();

      if (!response.ok || !result.ok) {
        throw new Error(
          result.description || "Telegram API error"
        );
      }

      return result;
    }

    async function supabaseRequest(path, options = {}) {
      const response = await fetch(
        `${SUPABASE_URL}/rest/v1/${path}`,
        {
          ...options,
          headers: {
            "Content-Type": "application/json",
            "apikey": SUPABASE_KEY,
            "Authorization": `Bearer ${SUPABASE_KEY}`,
            ...(options.headers || {})
          }
        }
      );

      if (!response.ok) {
        const errorText = await response.text();
        console.error("Supabase error:", errorText);
        throw new Error("Database operation failed");
      }

      const responseText = await response.text();

      return responseText ? JSON.parse(responseText) : [];
    }

    // 1. Обработка персональной ссылки привязки
    if (text.startsWith("/start")) {
      const parts = text.trim().split(/\s+/);
      const linkToken = parts[1];

      if (!linkToken) {
        await telegramRequest("sendMessage", {
          chat_id: chatId,
          text:
            "Здравствуйте, " + firstName + "!\n\n" +
            "Это официальный бот UZINmove.\n\n" +
            "Чтобы привязать аккаунт, вернитесь на сайт " +
            "и нажмите кнопку перехода в Telegram."
        });

        return res.status(200).json({ success: true });
      }

      if (chatType !== "private") {
        await telegramRequest("sendMessage", {
          chat_id: chatId,
          text: "Привязка аккаунта доступна только в личном чате с ботом."
        });

        return res.status(200).json({ success: true });
      }

      // Проверяем формат токена
      if (!/^[A-Za-z0-9_-]{43}$/.test(linkToken)) {
        await telegramRequest("sendMessage", {
          chat_id: chatId,
          text: "Ссылка недействительна. Получите новую ссылку на сайте UZINmove."
        });

        return res.status(200).json({ success: true });
      }

      const tokenHash = createHash("sha256")
        .update(linkToken)
        .digest("hex");

      // Одновременно проверяем токен и погашаем его.
      // Повторно использовать токен будет невозможно.
      const filters = new URLSearchParams({
        select: "id,full_name,plan_code,final_price",
        telegram_link_token_hash: `eq.${tokenHash}`,
        telegram_link_expires_at: `gt.${new Date().toISOString()}`
      });

      const linkedClients = await supabaseRequest(
        `clients?${filters.toString()}`,
        {
          method: "PATCH",
          headers: {
            "Prefer": "return=representation"
          },
          body: JSON.stringify({
            telegram_id: telegramId,
            telegram_link_token_hash: null,
            telegram_link_expires_at: null,
            telegram_linked_at: new Date().toISOString()
          })
        }
      );

      if (!linkedClients.length) {
        await telegramRequest("sendMessage", {
          chat_id: chatId,
          text:
            "Не удалось привязать аккаунт.\n\n" +
            "Возможно, ссылка уже использована или срок её действия истёк.\n\n" +
            "Вернитесь на сайт UZINmove и получите новую ссылку."
        });

        return res.status(200).json({ success: true });
      }

      const client = linkedClients[0];

      await telegramRequest("sendMessage", {
        chat_id: chatId,
        text:
          "✅ Аккаунт UZINmove успешно привязан!\n\n" +
          "Клиент: " + client.full_name + "\n" +
          "Тариф: " + client.plan_code + "\n" +
          "Стоимость: " + client.final_price + " UZS\n\n" +
          "Заявка отправлена администратору на подтверждение доступа.\n\n" +
          "После подтверждения вы автоматически попадёте в личный кабинет UZINmove. Оставьте страницу сайта открытой."
      });

      await telegramRequest("sendMessage", {
        chat_id: ADMIN_ID,
        text:
          "🔗 <b>Новый аккаунт привязан</b>\n\n" +
          "Клиент: " + client.full_name + "\n" +
          "Client ID: " + client.id + "\n" +
          "Telegram ID: " + telegramId + "\n" +
          "Username: " + username,
        parse_mode: "HTML"
      });

      return res.status(200).json({ success: true });
    }

    // 2. Ищем привязанного клиента
    const clientFilters = new URLSearchParams({
      select: "id,full_name,plan_code,final_price,registration_status",
      telegram_id: `eq.${telegramId}`,
      limit: "1"
    });

    const clients = await supabaseRequest(
      `clients?${clientFilters.toString()}`
    );

    const client = clients[0] || null;

    // 3. Принимаем чек
    if (hasReceipt) {
      const details =
        "💳 <b>Новый чек UZINmove</b>\n\n" +
        "👤 Имя в Telegram: " + firstName + "\n" +
        "🆔 Telegram ID: " + telegramId + "\n" +
        "📱 Username: " + username + "\n" +
        "📄 Тип: " + (isPhoto ? "Фото" : "PDF / документ") + "\n\n" +
        (
          client
            ? "👤 Клиент сайта: " + client.full_name + "\n" +
              "🆔 Client ID: " + client.id + "\n" +
              "📦 Тариф: " + client.plan_code + "\n" +
              "💰 Сумма: " + client.final_price + " UZS\n\n"
            : "⚠️ Аккаунт сайта не привязан!\n\n"
        ) +
        "⚠️ Оплата ожидает проверки.";

      await telegramRequest("sendMessage", {
        chat_id: ADMIN_ID,
        text: details,
        parse_mode: "HTML"
      });

      await telegramRequest("copyMessage", {
        chat_id: ADMIN_ID,
        from_chat_id: chatId,
        message_id: message.message_id
      });

      await telegramRequest("sendMessage", {
        chat_id: chatId,
        text:
          "✅ Ваш чек получен!\n\n" +
          (
            client
              ? "Чек связан с вашим аккаунтом UZINmove.\n\n"
              : "Внимание: ваш Telegram пока не связан с аккаунтом сайта.\n\n"
          ) +
          "Чек отправлен администратору. После проверки вы получите уведомление."
      });

    } else {
      // 4. Обычные сообщения
      await telegramRequest("sendMessage", {
        chat_id: chatId,
        text:
          "Здравствуйте, " + firstName + "!\n\n" +
          "Это платёжный бот UZINmove.\n\n" +
          (
            client
              ? "Ваш аккаунт привязан.\n\n"
              : "Ваш аккаунт сайта пока не привязан.\n\n"
          ) +
          "Отправьте фотографию или PDF чека после оплаты."
      });

      if (String(chatId) !== String(ADMIN_ID)) {
        await telegramRequest("sendMessage", {
          chat_id: ADMIN_ID,
          text:
            "📩 Новое сообщение боту UZINmove\n\n" +
            "Имя: " + firstName + "\n" +
            "Telegram ID: " + telegramId + "\n" +
            "Username: " + username + "\n" +
            "Клиент сайта: " +
            (client ? client.full_name : "Не привязан") +
            "\n\nСообщение: " + (text || "Без текста")
        });
      }
    }

    return res.status(200).json({
      success: true
    });

  } catch (error) {
    console.error("Telegram webhook error:", error);

    return res.status(500).json({
      success: false,
      message: "Telegram processing error"
    });
  }
}
