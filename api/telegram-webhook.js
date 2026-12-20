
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

  if (!TOKEN || !ADMIN_ID) {
    return res.status(500).json({
      success: false,
      message: "Telegram configuration missing"
    });
  }

  // Дополнительная защита webhook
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

    // Сообщение с чеком пересылается администратору
    if (hasReceipt) {
      const details =
        "💳 <b>Новый чек UZINmove</b>\n\n" +
        "👤 Имя: " + firstName + "\n" +
        "🆔 Telegram ID: " + telegramId + "\n" +
        "📱 Username: " + username + "\n" +
        "📄 Тип: " + (isPhoto ? "Фото" : "PDF / документ") + "\n\n" +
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
          "Он отправлен главному администратору UZINmove. " +
          "После проверки вы получите уведомление."
      });
    } else {
      // Приветствие и инструкции клиенту
      await telegramRequest("sendMessage", {
        chat_id: chatId,
        text:
          "Здравствуйте, " + firstName + "!\n\n" +
          "Это платёжный бот UZINmove.\n\n" +
          "Отправьте сюда фотографию или PDF чека " +
          "после оплаты.\n\n" +
          "Ваш чек будет передан администратору."
      });

      // Уведомление администратора о новом обращении
      if (String(chatId) !== String(ADMIN_ID)) {
        await telegramRequest("sendMessage", {
          chat_id: ADMIN_ID,
          text:
            "📩 Новое сообщение боту UZINmove\n\n" +
            "Имя: " + firstName + "\n" +
            "Telegram ID: " + telegramId + "\n" +
            "Username: " + username + "\n\n" +
            "Сообщение: " + (text || "Без текста")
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
