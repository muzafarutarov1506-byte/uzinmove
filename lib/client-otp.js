import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

function headers(key) {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json"
  };
}

export function normalizePhone(value) {
  return String(value || "").replace(/[^0-9]/g, "");
}

function hashCode(clientId, purpose, phone, code, secret) {
  return createHmac("sha256", secret)
    .update(`${clientId}:${purpose}:${phone}:${code}`)
    .digest("hex");
}

async function patchOtp(baseUrl, key, id, values) {
  const query = new URLSearchParams({ id: `eq.${id}` });
  return fetch(`${baseUrl}/rest/v1/client_otps?${query}`, {
    method: "PATCH",
    headers: { ...headers(key), Prefer: "return=minimal" },
    body: JSON.stringify(values)
  });
}

export async function sendClientOtp({ baseUrl, key, clientId, purpose, phone }) {
  const providerToken = process.env.DEVSMS_API_TOKEN;
  if (!providerToken) {
    return { ok: false, status: 503, message: "SMS пока не подключены: добавь DEVSMS_API_TOKEN в Vercel." };
  }

  const now = Date.now();
  const since = new Date(now - 15 * 60 * 1000).toISOString();
  const recentQuery = new URLSearchParams({
    select: "id,created_at",
    client_id: `eq.${clientId}`,
    purpose: `eq.${purpose}`,
    created_at: `gte.${since}`,
    order: "created_at.desc",
    limit: "4"
  });
  const recentResponse = await fetch(`${baseUrl}/rest/v1/client_otps?${recentQuery}`, {
    headers: headers(key)
  });
  if (!recentResponse.ok) {
    console.error("OTP rate limit lookup failed:", recentResponse.status);
    return { ok: false, status: 500, message: "Не удалось подготовить SMS-код." };
  }
  const recent = await recentResponse.json();
  if (recent.length >= 3) {
    return { ok: false, status: 429, message: "Слишком много SMS-кодов. Попробуй через 15 минут." };
  }
  if (recent[0] && now - new Date(recent[0].created_at).getTime() < 60_000) {
    return { ok: false, status: 429, message: "Подожди минуту перед повторной отправкой кода." };
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const secret = process.env.OTP_HASH_SECRET || key;
  const codeHash = hashCode(clientId, purpose, phone, code, secret);
  const expiresAt = new Date(now + 5 * 60 * 1000).toISOString();

  const insert = await fetch(`${baseUrl}/rest/v1/client_otps`, {
    method: "POST",
    headers: { ...headers(key), Prefer: "return=representation" },
    body: JSON.stringify({
      client_id: clientId,
      purpose,
      phone,
      code_hash: codeHash,
      expires_at: expiresAt
    })
  });
  if (!insert.ok) {
    console.error("OTP record insert failed:", insert.status, await insert.text());
    return { ok: false, status: 500, message: "Не удалось подготовить SMS-код." };
  }
  const rows = await insert.json();
  const otpId = rows?.[0]?.id;
  if (!otpId) return { ok: false, status: 500, message: "Не удалось подготовить SMS-код." };

  const isMockPreview =
    process.env.OTP_MODE === "mock" &&
    process.env.VERCEL_ENV === "preview" &&
    process.env.VERCEL_GIT_COMMIT_REF === "sms-test";

  if (isMockPreview) {
    return {
      ok: true,
      testMode: true,
      testCode: code,
      expiresAt,
      message: "Тестовый SMS не отправлялся. Используй код ниже; он действует 5 минут."
    };
  }

  const smsResponse = await fetch("https://devsms.uz/api/sms/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${providerToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      phone,
      type: "universal_otp",
      template_type: purpose === "password_change" ? 2 : 1,
      service_name: process.env.DEVSMS_SERVICE_NAME || "UZINmove",
      otp_code: code
    })
  });

  let smsResult = {};
  try { smsResult = await smsResponse.json(); } catch { /* provider returned non-JSON */ }
  if (!smsResponse.ok || smsResult.success !== true) {
    await patchOtp(baseUrl, key, otpId, { consumed_at: new Date().toISOString() });
    console.error("DevSMS rejected OTP:", smsResponse.status, smsResult.error || "unknown error");
    return { ok: false, status: 502, message: "SMS-провайдер не отправил код. Проверь баланс, шаблон и настройки аккаунта." };
  }

  return { ok: true, expiresAt, message: "Код отправлен по SMS. Он действует 5 минут." };
}

export async function consumeClientOtp({ baseUrl, key, clientId, purpose, phone, code }) {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) {
    return { ok: false, status: 400, message: "Введи шестизначный SMS-код." };
  }
  const query = new URLSearchParams({
    select: "id,code_hash,attempts,expires_at",
    client_id: `eq.${clientId}`,
    purpose: `eq.${purpose}`,
    phone: `eq.${phone}`,
    consumed_at: "is.null",
    expires_at: `gt.${new Date().toISOString()}`,
    order: "created_at.desc",
    limit: "1"
  });
  const response = await fetch(`${baseUrl}/rest/v1/client_otps?${query}`, {
    headers: headers(key)
  });
  if (!response.ok) {
    console.error("OTP lookup failed:", response.status);
    return { ok: false, status: 500, message: "Не удалось проверить SMS-код." };
  }
  const otp = (await response.json())[0];
  if (!otp || otp.attempts >= 5) {
    return { ok: false, status: 400, message: "Код не найден или срок его действия истёк. Запроси новый." };
  }

  const secret = process.env.OTP_HASH_SECRET || key;
  const actual = Buffer.from(hashCode(clientId, purpose, phone, code, secret), "hex");
  const expected = Buffer.from(otp.code_hash, "hex");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    const attempts = Math.min(5, Number(otp.attempts || 0) + 1);
    const values = { attempts };
    if (attempts >= 5) values.consumed_at = new Date().toISOString();
    await patchOtp(baseUrl, key, otp.id, values);
    return { ok: false, status: 400, message: attempts >= 5 ? "Лимит попыток исчерпан. Запроси новый SMS-код." : "Неверный SMS-код." };
  }

  const consumed = await patchOtp(baseUrl, key, otp.id, { consumed_at: new Date().toISOString() });
  if (!consumed.ok) {
    console.error("OTP consumption failed:", consumed.status);
    return { ok: false, status: 500, message: "Не удалось завершить проверку кода." };
  }
  return { ok: true };
}
