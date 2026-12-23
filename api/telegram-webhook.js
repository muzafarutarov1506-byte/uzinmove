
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
    const callback = update.callback_query;

    async function telegramRequest(method, data) {
      const response = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.description || "Telegram API error");
      return result;
    }

    async function supabaseRequest(path, options = {}) {
      const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
        ...options,
        headers: {
          "Content-Type": "application/json",
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
          ...(options.headers || {})
        }
      });
      if (!response.ok) {
        console.error("Supabase error:", await response.text());
        throw new Error("Database operation failed");
      }
      const responseText = await response.text();
      return responseText ? JSON.parse(responseText) : [];
    }

    if (callback) {
      const callbackId = callback.id;
      const callbackChatId = callback.message?.chat?.id;
      const callbackUserId = callback.from?.id;
      const match = String(callback.data || "").match(/^(approve|reject):([0-9a-f-]{36})$/i);
      if (String(callbackUserId) !== String(ADMIN_ID) ||
          String(callbackChatId) !== String(ADMIN_ID) || !match) {
        await telegramRequest("answerCallbackQuery", {
          callback_query_id: callbackId, text: "Нет доступа к этому действию.", show_alert: true
        });
        return res.status(200).json({ success: true });
      }

      const action = match[1].toLowerCase();
      const clientId = match[2];
      const nextStatus = action === "approve" ? "active" : "cancelled";
      const filters = new URLSearchParams({
        id: `eq.${clientId}`,
        registration_status: "eq.pending",
        select: "id,full_name,telegram_id"
      });
      const changed = await supabaseRequest(`clients?${filters.toString()}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ registration_status: nextStatus })
      });

      if (!changed.length) {
        await telegramRequest("answerCallbackQuery", {
          callback_query_id: callbackId,
          text: "Заявка уже обработана или не найдена.",
          show_alert: true
        });
        return res.status(200).json({ success: true });
      }

      const approvedClient = changed[0];
      const decisionText = action === "approve" ? "✅ Заявка ПРИНЯТА" : "❌ Заявка ОТКЛОНЕНА";
      await telegramRequest("answerCallbackQuery", {
        callback_query_id: callbackId,
        text: action === "approve" ? "Клиент одобрен" : "Заявка отклонена"
      });
      await telegramRequest("editMessageText", {
        chat_id: callbackChatId,
        message_id: callback.message.message_id,
        text: decisionText + "\n\nКлиент: " + approvedClient.full_name + "\nClient ID: " + approvedClient.id,
        reply_markup: { inline_keyboard: [] }
      });

      if (approvedClient.telegram_id) {
        await telegramRequest("sendMessage", {
          chat_id: approvedClient.telegram_id,
          text: action === "approve"
            ? "🎉 Ваша регистрация в UZINmove подтверждена! Теперь вы можете войти в личный кабинет по номеру телефона и паролю."
            : "К сожалению, ваша заявка на регистрацию в UZINmove отклонена. Если считаете это ошибкой, свяжитесь с поддержкой."
        });
      }
      return res.status(200).json({ success: true });
    }

    if (!message || !message.chat) return res.status(200).json({ success: true });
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

    // 1. Обработка персональной ссылки привязки
    if (text.startsWith("/start")) {
      // Обновляем список событий вебхука: Telegram должен присылать нажатия inline-кнопок.
      if (WEBHOOK_SECRET) {
        await telegramRequest("setWebhook", {
          url: "https://uzinmove.vercel.app/api/telegram-webhook",
          secret_token: WEBHOOK_SECRET,
          allowed_updates: ["message", "callback_query"]
        });
      }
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

      // Telegram ID уникален: не позволяем одному Telegram-аккаунту
      // случайно перезаписать привязку другого клиента.
      const existingTelegramQuery = new URLSearchParams({
        select: "id",
        telegram_id: `eq.${telegramId}`,
        limit: "1"
      });
      const existingTelegramClients = await supabaseRequest(
        `clients?${existingTelegramQuery.toString()}`
      );
      if (existingTelegramClients.length) {
        await telegramRequest("sendMessage", {
          chat_id: chatId,
          text: "Этот Telegram уже привязан к аккаунту UZINmove. Если нужно изменить привязку, обратись в поддержку."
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
          "📝 <b>Новая заявка на регистрацию UZINmove</b>\n\n" +
          "Клиент: " + String(client.full_name || "").replace(/[&<>"]/g, "") + "\n" +
          "Client ID: " + client.id + "\n" +
          "Telegram ID: " + telegramId + "\n" +
          "Username: " + username + "\n\nВыберите действие:",
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [[
            { text: "✅ Принять", callback_data: "approve:" + client.id },
            { text: "❌ Отклонить", callback_data: "reject:" + client.id }
          ]]
        }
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
