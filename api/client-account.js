import { createHash, randomUUID } from "node:crypto";
import { consumeClientOtp, normalizePhone, sendClientOtp } from "../lib/client-otp.js";
import { buildPlan } from "../lib/training-program.js";

function json(res, status, body) {
  return res.status(status).json(body);
}

export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  if (!["GET", "POST"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST");
    return json(res, 405, { success: false, message: "Method not allowed" });
  }

  try {
    const origin = req.headers.origin;
    const host = req.headers.host;
    if (req.method === "POST" && origin && host) {
      let originHost;
      try { originHost = new URL(origin).host; }
      catch { return json(res, 403, { success: false, message: "Недопустимый источник запроса" }); }
      if (originHost !== host) return json(res, 403, { success: false, message: "Недопустимый источник запроса" });
    }

    const action = req.body?.action;
    const allowedActions = ["logout", "delete", "avatar", "update_profile", "send_phone_code", "change_phone", "support", "workout_start", "workout_complete", "program_generate"];
    if (req.method === "POST" && !allowedActions.includes(action)) return json(res, 400, { success: false, message: "Неизвестное действие" });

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
      select: "id,full_name,phone,registration_status,birth_date",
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

    if (req.method === "GET") {
      const historyQuery = new URLSearchParams({
        select: "id,coach_code,coach_name,focus,exercises,status,started_at,completed_at,duration_seconds,program_id,performance",
        client_id: `eq.${client.id}`,
        status: "eq.completed",
        order: "completed_at.desc",
        limit: "100"
      });
      const profileQuery = new URLSearchParams({ select: "*", client_id: `eq.${client.id}`, limit: "1" });
      const programQuery = new URLSearchParams({ select: "*", client_id: `eq.${client.id}`, status: "eq.active", order: "created_at.desc", limit: "1" });
      const [historyResponse, profileResponse, programResponse] = await Promise.all([
        fetch(`${baseUrl}/rest/v1/client_workout_sessions?${historyQuery}`, { headers }),
        fetch(`${baseUrl}/rest/v1/client_training_profiles?${profileQuery}`, { headers }),
        fetch(`${baseUrl}/rest/v1/client_training_programs?${programQuery}`, { headers })
      ]);
      if (!historyResponse.ok || !profileResponse.ok || !programResponse.ok) {
        console.error("Client training data lookup failed:", historyResponse.status, profileResponse.status, programResponse.status);
        return json(res, 500, { success: false, message: "Не удалось загрузить данные тренировок." });
      }
      const [workouts, profiles, programs] = await Promise.all([historyResponse.json(), profileResponse.json(), programResponse.json()]);
      return json(res, 200, { success: true, workouts, totalCompleted: workouts.length, profile: profiles[0] || null, program: programs[0] || null });
    }

    if (action === "program_generate") {
      const body = req.body || {};
      const goal = body.goal;
      const level = body.level;
      const location = body.location;
      const daysPerWeek = Number(body.daysPerWeek);
      const sessionMinutes = Number(body.sessionMinutes);
      const limitations = typeof body.limitations === "string" ? body.limitations.trim().slice(0, 500) : "";
      const allowedGoals = new Set(["strength", "endurance", "mobility", "weight_management"]);
      const allowedLevels = new Set(["beginner", "intermediate", "advanced"]);
      const allowedEquipment = new Set(["bodyweight", "chair", "mat", "dumbbell", "resistance_band", "pullup_bar", "ab_wheel", "jump_rope"]);
      const equipment = Array.isArray(body.equipment) ? [...new Set(body.equipment.filter(x => allowedEquipment.has(x)))] : [];
      if (!allowedGoals.has(goal) || !allowedLevels.has(level) || !["home", "gym"].includes(location) ||
          !Number.isInteger(daysPerWeek) || daysPerWeek < 2 || daysPerWeek > 5 ||
          !Number.isInteger(sessionMinutes) || sessionMinutes < 15 || sessionMinutes > 60 ||
          !Array.isArray(body.equipment) || body.equipment.length > 8) {
        return json(res, 400, { success: false, message: "Проверь цель, уровень, место, инвентарь и частоту занятий." });
      }
      const redFlags = /(остр(ая|ые)? боль|боль\\s+(в|при|после)|болит|травм|операц|обморок|головокруж|необычн(ая|ые) одышк|врач запретил|ограничени[ея] врача)/i;
      if (redFlags.test(limitations)) {
        return json(res, 422, { success: false, safetyStop: true, message: "По указанным ограничениям сначала нужна оценка врача или квалифицированного специалиста. Сейчас программа не создана. Не тренируйся через боль или тревожные симптомы." });
      }
      if (client.birth_date) {
        const age = Math.floor((Date.now() - new Date(client.birth_date).getTime()) / 31557600000);
        if (age < 16) return json(res, 422, { success: false, safetyStop: true, message: "Для пользователей младше 16 лет программа должна быть составлена с участием родителя и квалифицированного специалиста." });
      }
      const profile = { goal, level, training_location: location, equipment, days_per_week: daysPerWeek, session_minutes: sessionMinutes, limitations };
      const saveProfile = await fetch(`${baseUrl}/rest/v1/client_training_profiles?on_conflict=client_id`, {
        method: "POST", headers: { ...headers, Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify({ client_id: client.id, ...profile, updated_at: new Date().toISOString() })
      });
      if (!saveProfile.ok) {
        console.error("Training profile save failed:", saveProfile.status, await saveProfile.text());
        return json(res, 500, { success: false, message: "Не удалось сохранить параметры программы." });
      }
      const plan = buildPlan({ goal, level, location, equipment, limitations, days_per_week: daysPerWeek, session_minutes: sessionMinutes });
      const title = ({ strength: "Сила и мышечный тонус", endurance: "Выносливость и энергия", mobility: "Мобильность и движение", weight_management: "Активность и контроль веса" })[goal];
      const archive = await fetch(`${baseUrl}/rest/v1/client_training_programs?client_id=eq.${encodeURIComponent(client.id)}&status=eq.active`, {
        method: "PATCH", headers: { ...headers, Prefer: "return=minimal" }, body: JSON.stringify({ status: "archived" })
      });
      if (!archive.ok) {
        console.error("Previous program archive failed:", archive.status, await archive.text());
        return json(res, 500, { success: false, message: "Не удалось обновить предыдущую программу." });
      }
      const create = await fetch(`${baseUrl}/rest/v1/client_training_programs`, {
        method: "POST", headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify({ client_id: client.id, title, goal, level, status: "active", generation_method: "adaptive_rules_v1", profile_snapshot: profile, plan })
      });
      if (!create.ok) {
        console.error("Training program creation failed:", create.status, await create.text());
        return json(res, 500, { success: false, message: "Не удалось сохранить персональную программу." });
      }
      const program = (await create.json())[0];
      return json(res, 201, { success: true, program, profile, engine: "adaptive_rules_v1", message: "Персональная программа на 4 недели создана и сохранена." });
    }

    if (action === "workout_start") {
      const { coachCode, coachName, focus, exercises, programId } = req.body || {};
      if (typeof coachCode !== "string" || !/^[a-z0-9_-]{2,40}$/i.test(coachCode) ||
          typeof coachName !== "string" || !coachName.trim() || coachName.length > 100 ||
          typeof focus !== "string" || !focus.trim() || focus.length > 120 ||
          !Array.isArray(exercises) || exercises.length < 1 || exercises.length > 20) {
        return json(res, 400, { success: false, message: "Некорректные данные тренировки." });
      }
      const safeExercises = exercises.map((exercise, index) => {
        if (!Array.isArray(exercise) || typeof exercise[0] !== "string" || typeof exercise[2] !== "string") return null;
        return { order: index + 1, name: exercise[0].slice(0, 100), prescription: exercise[2].slice(0, 80), instruction: typeof exercise[3] === "string" ? exercise[3].slice(0, 300) : "" };
      });
      if (safeExercises.some(x => !x)) return json(res, 400, { success: false, message: "Некорректный список упражнений." });
      if (programId != null && (typeof programId !== "string" || !/^[0-9a-f-]{36}$/i.test(programId))) return json(res, 400, { success: false, message: "Некорректная программа." });
      if (programId) {
        const ownedProgramQuery = new URLSearchParams({ select: "id", id: `eq.${programId}`, client_id: `eq.${client.id}`, status: "eq.active", limit: "1" });
        const ownedProgram = await fetch(`${baseUrl}/rest/v1/client_training_programs?${ownedProgramQuery}`, { headers });
        if (!ownedProgram.ok) return json(res, 500, { success: false, message: "Не удалось проверить программу." });
        if (!(await ownedProgram.json()).length) return json(res, 404, { success: false, message: "Персональная программа не найдена." });
      }
      const startResponse = await fetch(`${baseUrl}/rest/v1/client_workout_sessions`, {
        method: "POST",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify({ client_id: client.id, coach_code: coachCode, coach_name: coachName.trim(), focus: focus.trim(), exercises: safeExercises, program_id: programId || null })
      });
      if (!startResponse.ok) {
        console.error("Workout start failed:", startResponse.status, await startResponse.text());
        return json(res, 500, { success: false, message: "Не удалось начать тренировку." });
      }
      return json(res, 201, { success: true, workout: (await startResponse.json())[0] });
    }

    if (action === "workout_complete") {
      const sessionId = req.body?.sessionId;
      if (typeof sessionId !== "string" || !/^[0-9a-f-]{36}$/i.test(sessionId)) return json(res, 400, { success: false, message: "Не найдена тренировка." });
      const sessionQuery = new URLSearchParams({ select: "id,started_at", id: `eq.${sessionId}`, client_id: `eq.${client.id}`, status: "eq.started", limit: "1" });
      const sessionResponse = await fetch(`${baseUrl}/rest/v1/client_workout_sessions?${sessionQuery}`, { headers });
      if (!sessionResponse.ok) return json(res, 500, { success: false, message: "Не удалось проверить тренировку." });
      const session = (await sessionResponse.json())[0];
      if (!session) return json(res, 404, { success: false, message: "Активная тренировка не найдена." });
      const seconds = Math.max(0, Math.min(86400, Math.floor((Date.now() - new Date(session.started_at).getTime()) / 1000)));
      const updateQuery = new URLSearchParams({ id: `eq.${session.id}`, client_id: `eq.${client.id}`, status: "eq.started" });
      const update = await fetch(`${baseUrl}/rest/v1/client_workout_sessions?${updateQuery}`, {
        method: "PATCH",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify({ status: "completed", completed_at: new Date().toISOString(), duration_seconds: seconds, performance: Array.isArray(req.body?.performance) ? req.body.performance.slice(0, 20).map(item => ({ exerciseId: String(item?.exerciseId || "").slice(0, 60), name: String(item?.name || "").slice(0, 100), completed: item?.completed === true, setsDone: Math.max(0, Math.min(20, Number(item?.setsDone) || 0)), repsDone: String(item?.repsDone || "").slice(0, 40) })) : [] })
      });
      if (!update.ok) {
        console.error("Workout completion failed:", update.status, await update.text());
        return json(res, 500, { success: false, message: "Не удалось сохранить результат тренировки." });
      }
      return json(res, 200, { success: true, workout: (await update.json())[0] });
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
