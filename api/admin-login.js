
import {
  scryptSync,
  timingSafeEqual,
  createHmac
} from "node:crypto";

export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json");

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed"
    });
  }

  try {
    const { username, password } = req.body || {};

    if (
      typeof username !== "string" ||
      typeof password !== "string" ||
      !username.trim() ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "Введите логин и пароль"
      });
    }

    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SECRET_KEY;
    const sessionSecret = process.env.ADMIN_SESSION_SECRET;

    if (!supabaseUrl || !supabaseKey || !sessionSecret) {
      console.error("Admin login configuration is missing");

      return res.status(500).json({
        success: false,
        message: "Сервер не настроен"
      });
    }

    const baseUrl = supabaseUrl.replace(/\/+$/, "");

    const query = new URLSearchParams({
      username: `eq.${username.trim()}`,
      is_active: "eq.true",
      select: "id,username,password_hash,role"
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
      console.error("Admin database error:", response.status);

      return res.status(500).json({
        success: false,
        message: "Ошибка проверки учётной записи"
      });
    }

    const users = await response.json();
    const admin = users[0];

    if (!admin) {
      return res.status(401).json({
        success: false,
        message: "Неверный логин или пароль"
      });
    }

    const parts = admin.password_hash.split("$");

    if (parts.length !== 3 || parts[0] !== "scrypt") {
      return res.status(500).json({
        success: false,
        message: "Неверный формат пароля администратора"
      });
    }

    const salt = Buffer.from(parts[1], "hex");
    const storedHash = Buffer.from(parts[2], "hex");

    const suppliedHash = scryptSync(
      password,
      salt,
      storedHash.length
    );

    if (
      storedHash.length !== suppliedHash.length ||
      !timingSafeEqual(storedHash, suppliedHash)
    ) {
      return res.status(401).json({
        success: false,
        message: "Неверный логин или пароль"
      });
    }

    const expiresAt = Date.now() + 8 * 60 * 60 * 1000;

    const payload = Buffer.from(
      JSON.stringify({
        id: admin.id,
        username: admin.username,
        role: admin.role,
        exp: expiresAt
      })
    ).toString("base64url");

    const signature = createHmac("sha256", sessionSecret)
      .update(payload)
      .digest("base64url");

    const token = `${payload}.${signature}`;

    res.setHeader("Set-Cookie", [
      `uzinmove_admin_session=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800`
    ]);

    return res.status(200).json({
      success: true,
      message: "Вход выполнен успешно",
      username: admin.username,
      role: admin.role
    });

  } catch (error) {
    console.error("Admin login error:", error);

    return res.status(500).json({
      success: false,
      message: "Внутренняя ошибка сервера"
    });
  }
}
