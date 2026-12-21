
export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed"
    });
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;

  if (!token || !secret) {
    return res.status(500).json({
      success: false,
      message: "Configuration missing"
    });
  }

  if (
    req.headers.authorization !==
    `Bearer ${secret}`
  ) {
    return res.status(403).json({
      success: false,
      message: "Forbidden"
    });
  }

  try {
    const response = await fetch(
      `https://api.telegram.org/bot${token}/setWebhook`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          url: "https://uzinmove.vercel.app/api/telegram-webhook",
          secret_token: secret,
          allowed_updates: ["message", "callback_query"]
        })
      }
    );

    const result = await response.json();

    return res.status(response.ok ? 200 : 502).json({
      success: result.ok === true,
      telegram: result.description || "Webhook setup completed"
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Webhook setup failed"
    });
  }
}
