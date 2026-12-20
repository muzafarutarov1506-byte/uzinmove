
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
      "0": {
        code: "lohmach",
        price: 1000
      },
      "1": {
        code: "gonzalyata",
        price: 2000
      },
      "2": {
        code: "prosharennye",
        price: 3000
      },
      lohmach: {
        code: "lohmach",
        price: 1000
      },
      gonzalyata: {
        code: "gonzalyata",
        price: 2000
      },
      prosharennye: {
        code: "prosharennye",
        price: 3000
      }
    };

    const selectedPlan = plans[String(plan)];

    if (!selectedPlan) {
      return res.status(400).json({
        success: false,
        message: "Выберите тариф"
      });
    }

    // Проверяем промокод на сервере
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
          registration_status: "pending"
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

    return res.status(201).json({
      success: true,
      message: "Регистрация успешно сохранена",
      clientId: saved[0]?.id,
      price: finalPrice
    });

  } catch (error) {
    console.error("Registration error:", error);

    return res.status(500).json({
      success: false,
      message: "Внутренняя ошибка сервера"
    });
  }
}
