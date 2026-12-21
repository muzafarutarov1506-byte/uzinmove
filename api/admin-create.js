
import {
  randomBytes,
  scryptSync,
  timingSafeEqual
} from "node:crypto";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      message: "Method not allowed"
    });
  }

  try {
    const { setupSecret, password } = req.body || {};

    const expectedSecret = process.env.ADMIN_SETUP_SECRET;
    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SECRET_KEY;

    if (!expectedSecret || !supabaseUrl || !supabaseKey) {
      return res.status(500).json({
        success: false,
        message: "Сервер не настроен"
      });
    }

    if (
      typeof setupSecret !== "string" ||
      typeof password !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Некорректные данные"
      });
    }

    const supplied = Buffer.from(setupSecret);
    const expected = Buffer.from(expectedSecret);

    if (
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)
    ) {
      return res.status(403).json({
        success: false,
        message: "Доступ запрещён"
      });
    }

    if (password.length < 12 || password.length > 200) {
      return res.status(400).json({
        success: false,
        message: "Пароль должен содержать от 12 до 200 символов"
      });
    }

    const baseUrl = supabaseUrl.replace(/\/+$/, "");

    // Проверяем, не создан ли уже администратор
    const check = await fetch(
      `${baseUrl}/rest/v1/admin_users?select=id&limit=1`,
      {
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`
        }
      }
    );

    if (!check.ok) {
      return res.status(500).json({
        success: false,
        message: "Не удалось проверить администраторов"
      });
    }

    const existing = await check.json();

    if (existing.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Администратор уже создан"
      });
    }

    // Создаём соль и защищённый хеш пароля
    const salt = randomBytes(16);
    const hash = scryptSync(password, salt, 64);

    const passwordHash =
      `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;

    // Создаём главного администратора
    const response = await fetch(
      `${baseUrl}/rest/v1/admin_users`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
          Prefer: "return=minimal"
        },
        body: JSON.stringify({
          username: "uzinmove_admin",
          password_hash: passwordHash,
          role: "main_admin",
          is_active: true
        })
      }
    );

    if (!response.ok) {
      console.error(
        "Admin creation failed:",
        response.status,
        await response.text()
      );

      return res.status(500).json({
        success: false,
        message: "Не удалось создать администратора"
      });
    }

    return res.status(201).json({
      success: true,
      message: "Главный администратор создан",
      username: "uzinmove_admin"
    });

  } catch (error) {
    console.error("Admin creation error:", error);

    return res.status(500).json({
      success: false,
      message: "Внутренняя ошибка сервера"
    });
  }
}
