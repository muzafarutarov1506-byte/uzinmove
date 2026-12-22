import { createHash, randomUUID } from "node:crypto";
import { consumeClientOtp, normalizePhone, sendClientOtp } from "../lib/client-otp.js";

function json(res, status, body) {
  return res.status(status).json(body);
}

export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return json(res, 405, { success: false, message: "Method not allowed" });
  }

  try {
    const origin = req.headers.origin;
    const host = req.headers.host;
    if (origin && host) {
      let originHost;
      try { originHost = new URL(origin).host; }
      catch { return json(res, 403, { success: false, message: "Недопустимый источник запроса" }); }
      if (originHost !== host) return json(res, 403, { success: false, message: "Недопустимый источник запроса" });
    }

    const action = req.body?.action;
    const allowedActions = ["logout", "delete", "avatar", "update_profile", "send_phone_code", "change_phone", "support"];
    if (!allowedActions.includes(action)) return json(res, 400, { success: false, message: "Неизвестное действие" });

    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseKey = process.env.SUPABASE_SECRET_KEY;
    if (!supabaseUrl || !supabaseKey) return json(res, 500, { success: false, message: "Сервер не настроен" });

    const cookie = (req.headers.cookie || "").split(";").map(x => x.trim()).find(x => x.startsWith("uzinmove_client_session="));
    const token = cookie?.slice("uzinmove_client_session=".length) || "";
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
      res.setHeader("Set-Cookie", "uzinmove_client_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
      return json(res, 401, { success: false, message: "Войдите в аккаунт снова." });
    }

    const baseUrl = supabaseUrl.replace(/\/+$/, "");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const headers = {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      "Content-Type": "application/json"
    };
    const lookupQuery = new URLSearchParams({
      select: "id,full_name,phone,registration_status",
      client_session_token_hash: `eq.${tokenHash}`,
      client_session_expires_at: `gt.${new Date().toISOString()}`,
      limit: "1"
    });
    const lookup = await fetch(`${baseUrl}/rest/v1/clients?${lookupQuery}`, { headers });
    if (!lookup.ok) {
      console.error("Client account lookup failed:", lookup.status);
      return json(res, 500, { success: false, message: "Не удалось проверить аккаунт" });
    }
    const client = (await lookup.json())[0];
    if (!client) {
      res.setHeader("Set-Cookie", "uzinmove_client_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
      return json(res, 401, { success: false, message: "Сессия истекла. Войдите снова." });
    }
    if (client.registration_status !== "active") {
      return json(res, 403, { success: false, message: "Профиль станет доступен после подтверждения регистрации." });
    }

    if (action === "avatar") {
      const { image, mimeType } = req.body || {};
      const allowed = {
        "image/jpeg": { ext: "jpg", signature: b => b[0] === 255 && b[1] === 216 && b[2] === 255 },
        "image/png": { ext: "png", signature: b => b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) },
        "image/webp": { ext: "webp", signature: b => b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP" }
      };
      if (typeof image !== "string" || !allowed[mimeType] || image.length > 2900000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) {
        return json(res, 400, { success: false, message: "Выбери JPG, PNG или WEBP размером до 2 МБ" });
      }
      const buffer = Buffer.from(image, "base64");
      if (!buffer.length || buffer.length > 2 * 1024 * 1024 || !allowed[mimeType].signature(buffer)) {
        return json(res, 400, { success: false, message: "Файл не прошёл проверку. Попробуй другое изображение." });
      }
      const path = `${client.id}/${randomUUID()}.${allowed[mimeType].ext}`;
      const upload = await fetch(`${baseUrl}/storage/v1/object/client-avatars/${path}`, {
        method: "POST",
        headers: { ...headers, "Content-Type": mimeType, "x-upsert": "false", "Cache-Control": "3600" },
        body: buffer
      });
      if (!upload.ok) {
        console.error("Avatar storage upload failed:", upload.status, await upload.text());
        return json(res, 502, { success: false, message: "Не удалось сохранить изображение. Попробуй ещё раз." });
      }
      const avatarUrl = `${baseUrl}/storage/v1/object/public/client-avatars/${path}`;
      const update = await fetch(`${baseUrl}/rest/v1/clients?id=eq.${encodeURIComponent(client.id)}`, {
        method: "PATCH",
        headers: { ...headers, Prefer: "return=minimal" },
        body: JSON.stringify({ avatar_url: avatarUrl })
      });
      if (!update.ok) {
        console.error("Avatar profile update failed:", update.status, await update.text());
        return json(res, 500, { success: false, message: "Изображение загружено, но профиль не обновился." });
      }
      return json(res, 200, { success: true, avatarUrl });
    }

    if (action === "update_profile") {
      const firstName = typeof req.body.firstName === "string" ? req.body.firstName.trim() : "";
      const lastName = typeof req.body.lastName === "string" ? req.body.lastName.trim() : "";
      const birthDate = typeof req.body.birthDate === "string" && req.body.birthDate ? req.body.birthDate : null;
      const gender = typeof req.body.gender === "string" && req.body.gender ? req.body.gender : null;
      const location = typeof req.body.location === "string" ? req.body.location.trim() : "";
      if (firstName.length < 2 || firstName.length > 60 || lastName.length > 60) {
        return json(res, 400, { success: false, message: "Имя должно содержать 2–60 символов, фамилия — до 60." });
      }
      if (birthDate && (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate) || Number.isNaN(Date.parse(birthDate)) || birthDate < "1900-01-01" || birthDate > new Date().toISOString().slice(0, 10))) {
        return json(res, 400, { success: false, message: "Проверь дату рождения." });
      }
      if (gender && !["male", "female", "not_specified"].includes(gender)) {
        return json(res, 400, { success: false, message: "Выбери корректный вариант пола." });
      }
      if (location.length > 120) return json(res, 400, { success: false, message: "Местонахождение должно быть не длиннее 120 символов." });
      const fullName = [firstName, lastName].filter(Boolean).join(" ");
      const update = await fetch(`${baseUrl}/rest/v1/clients?id=eq.${encodeURIComponent(client.id)}`, {
        method: "PATCH",
        headers: { ...headers, Prefer: "return=minimal" },
        body: JSON.stringify({
          first_name: firstName,
          last_name: lastName || null,
          full_name: fullName,
          birth_date: birthDate,
          gender,
          location: location || null
        })
      });
      if (!update.ok) {
        console.error("Client profile update failed:", update.status, await update.text());
        return json(res, 500, { success: false, message: "Не удалось сохранить профиль." });
      }
      return json(res, 200, { success: true, fullName, message: "Личные данные сохранены." });
    }

    if (action === "send_phone_code") {
      const digits = normalizePhone(req.body?.phone);
      if (digits.length < 7 || digits.length > 15) return json(res, 400, { success: false, message: "Укажи корректный номер телефона." });
      const targetPhone = `+${digits}`;
      if (targetPhone === client.phone) return json(res, 400, { success: false, message: "Это уже твой текущий номер." });
      const duplicateQuery = new URLSearchParams({ select: "id", phone: `eq.${targetPhone}`, id: `neq.${client.id}`, limit: "1" });
      const duplicate = await fetch(`${baseUrl}/rest/v1/clients?${duplicateQuery}`, { headers });
      if (!duplicate.ok) return json(res, 500, { success: false, message: "Не удалось проверить номер." });
      if ((await duplicate.json()).length) return json(res, 409, { success: false, message: "Этот номер уже используется в другом аккаунте." });
      const sent = await sendClientOtp({ baseUrl, key: supabaseKey, clientId: client.id, purpose: "phone_change", phone: digits });
      if (!sent.ok) return json(res, sent.status, { success: false, message: sent.message });
      return json(res, 200, { success: true, message: sent.message });
    }

    if (action === "change_phone") {
      const digits = normalizePhone(req.body?.phone);
      if (digits.length < 7 || digits.length > 15) return json(res, 400, { success: false, message: "Укажи корректный номер телефона." });
      const targetPhone = `+${digits}`;
      const duplicateQuery = new URLSearchParams({ select: "id", phone: `eq.${targetPhone}`, id: `neq.${client.id}`, limit: "1" });
      const duplicate = await fetch(`${baseUrl}/rest/v1/clients?${duplicateQuery}`, { headers });
      if (!duplicate.ok) return json(res, 500, { success: false, message: "Не удалось проверить номер." });
      if ((await duplicate.json()).length) return json(res, 409, { success: false, message: "Этот номер уже используется в другом аккаунте." });
      const verified = await consumeClientOtp({ baseUrl, key: supabaseKey, clientId: client.id, purpose: "phone_change", phone: digits, code: req.body?.code });
      if (!verified.ok) return json(res, verified.status, { success: false, message: verified.message });
      const update = await fetch(`${baseUrl}/rest/v1/clients?id=eq.${encodeURIComponent(client.id)}`, {
        method: "PATCH",
        headers: { ...headers, Prefer: "return=minimal" },
        body: JSON.stringify({ phone: targetPhone })
      });
      if (!update.ok) {
        console.error("Client phone update failed:", update.status, await update.text());
        return json(res, 500, { success: false, message: "Код подтверждён, но номер не удалось изменить." });
      }
      return json(res, 200, { success: true, phone: targetPhone, message: "Номер телефона подтверждён и обновлён." });
    }

    if (action === "support") {
      const subject = typeof req.body?.subject === "string" ? req.body.subject.trim() : "";
      const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
      if (subject.length < 3 || subject.length > 120 || message.length < 10 || message.length > 3000) {
        return json(res, 400, { success: false, message: "Укажи тему (3–120 символов) и сообщение (10–3000 символов)." });
      }
      const response = await fetch(`${baseUrl}/rest/v1/client_support_requests?select=id,created_at`, {
        method: "POST",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify({ client_id: client.id, subject, message })
      });
      if (!response.ok) {
        console.error("Support ticket creation failed:", response.status, await response.text());
        return json(res, 500, { success: false, message: "Не удалось отправить обращение. Попробуй ещё раз." });
      }
      const ticket = (await response.json())[0];
      return json(res, 201, { success: true, ticketId: ticket?.id, message: "Обращение отправлено в техническую поддержку." });
    }

    const clientFilter = new URLSearchParams({ id: `eq.${client.id}` });
    let actionResponse;
    if (action === "logout") {
      actionResponse = await fetch(`${baseUrl}/rest/v1/clients?${clientFilter}`, {
        method: "PATCH",
        headers: { ...headers, Prefer: "return=minimal" },
        body: JSON.stringify({ client_session_token_hash: null, client_session_expires_at: null })
      });
    } else {
      actionResponse = await fetch(`${baseUrl}/rest/v1/clients?${clientFilter}`, {
        method: "DELETE",
        headers: { ...headers, Prefer: "return=minimal" }
      });
    }
    if (!actionResponse.ok) {
      console.error("Client account action failed:", actionResponse.status, await actionResponse.text());
      return json(res, 500, { success: false, message: action === "delete" ? "Не удалось удалить аккаунт" : "Не удалось завершить сеанс" });
    }

    res.setHeader("Set-Cookie", "uzinmove_client_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
    return json(res, 200, { success: true, message: action === "delete" ? "Аккаунт удалён" : "Вы вышли из аккаунта" });
  } catch (error) {
    console.error("Client account action error:", error);
    return json(res, 500, { success: false, message: "Внутренняя ошибка сервера" });
  }
}
