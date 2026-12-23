import { createHash } from "node:crypto";

function send(res, status, body) {
  return res.status(status).json(body);
}

function getCookie(req, name) {
  const prefix = name + "=";
  const item = (req.headers.cookie || "").split(";").map(x => x.trim()).find(x => x.startsWith(prefix));
  return item ? item.slice(prefix.length) : "";
}

export default async function handler(req, res) {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  if (!["GET", "POST"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST");
    return send(res, 405, { success: false, message: "Method not allowed" });
  }

  try {
    if (req.method === "POST") {
      const origin = req.headers.origin;
      const host = req.headers.host;
      if (origin && host) {
        let originHost;
        try { originHost = new URL(origin).host; }
        catch { return send(res, 403, { success: false, message: "Недопустимый источник запроса" }); }
        if (originHost !== host) return send(res, 403, { success: false, message: "Недопустимый источник запроса" });
      }
    }

    const base = process.env.SUPABASE_URL?.replace(/\/+$/, "");
    const key = process.env.SUPABASE_SECRET_KEY;
    if (!base || !key) return send(res, 500, { success: false, message: "Сервер не настроен" });

    const token = getCookie(req, "uzinmove_client_session");
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return send(res, 401, { success: false, message: "Войди в аккаунт снова." });

    const tokenHash = createHash("sha256").update(token).digest("hex");
    const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
    const authQuery = new URLSearchParams({
      select: "id,registration_status",
      client_session_token_hash: `eq.${tokenHash}`,
      client_session_expires_at: `gt.${new Date().toISOString()}`,
      limit: "1"
    });
    const authResponse = await fetch(`${base}/rest/v1/clients?${authQuery}`, { headers });
    if (!authResponse.ok) return send(res, 500, { success: false, message: "Не удалось проверить аккаунт." });
    const client = (await authResponse.json())[0];
    if (!client || client.registration_status !== "active") return send(res, 401, { success: false, message: "Аккаунт не активирован или сессия истекла." });

    if (req.method === "GET") {
      const query = new URLSearchParams({
        select: "id,coach_code,coach_name,focus,exercises,status,started_at,completed_at,duration_seconds",
        client_id: `eq.${client.id}`,
        status: "eq.completed",
        order: "completed_at.desc",
        limit: "100"
      });
      const response = await fetch(`${base}/rest/v1/client_workout_sessions?${query}`, { headers });
      if (!response.ok) {
        console.error("Workout history lookup failed:", response.status, await response.text());
        return send(res, 500, { success: false, message: "Не удалось загрузить историю тренировок." });
      }
      const workouts = await response.json();
      return send(res, 200, { success: true, workouts, totalCompleted: workouts.length });
    }

    const action = req.body?.action;
    if (action === "start") {
      const { coachCode, coachName, focus, exercises } = req.body || {};
      if (typeof coachCode !== "string" || !/^[a-z0-9_-]{2,40}$/i.test(coachCode) ||
          typeof coachName !== "string" || !coachName.trim() || coachName.length > 100 ||
          typeof focus !== "string" || !focus.trim() || focus.length > 120 ||
          !Array.isArray(exercises) || exercises.length < 1 || exercises.length > 20) {
        return send(res, 400, { success: false, message: "Некорректные данные тренировки." });
      }
      const safeExercises = exercises.map((exercise, index) => {
        if (!Array.isArray(exercise) || typeof exercise[0] !== "string" || typeof exercise[2] !== "string") return null;
        return { order: index + 1, name: exercise[0].slice(0, 100), prescription: exercise[2].slice(0, 80), instruction: typeof exercise[3] === "string" ? exercise[3].slice(0, 300) : "" };
      });
      if (safeExercises.some(x => !x)) return send(res, 400, { success: false, message: "Некорректный список упражнений." });

      const response = await fetch(`${base}/rest/v1/client_workout_sessions`, {
        method: "POST",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify({ client_id: client.id, coach_code: coachCode, coach_name: coachName.trim(), focus: focus.trim(), exercises: safeExercises })
      });
      if (!response.ok) {
        console.error("Workout start failed:", response.status, await response.text());
        return send(res, 500, { success: false, message: "Не удалось начать тренировку." });
      }
      const rows = await response.json();
      return send(res, 201, { success: true, workout: rows[0] });
    }

    if (action === "complete") {
      const sessionId = req.body?.sessionId;
      if (typeof sessionId !== "string" || !/^[0-9a-f-]{36}$/i.test(sessionId)) {
        return send(res, 400, { success: false, message: "Не найдена тренировка." });
      }
      const lookup = new URLSearchParams({ select: "id,started_at", id: `eq.${sessionId}`, client_id: `eq.${client.id}`, status: "eq.started", limit: "1" });
      const found = await fetch(`${base}/rest/v1/client_workout_sessions?${lookup}`, { headers });
      if (!found.ok) return send(res, 500, { success: false, message: "Не удалось проверить тренировку." });
      const session = (await found.json())[0];
      if (!session) return send(res, 404, { success: false, message: "Активная тренировка не найдена." });
      const seconds = Math.max(0, Math.min(86400, Math.floor((Date.now() - new Date(session.started_at).getTime()) / 1000)));
      const updateQuery = new URLSearchParams({ id: `eq.${session.id}`, client_id: `eq.${client.id}`, status: "eq.started" });
      const update = await fetch(`${base}/rest/v1/client_workout_sessions?${updateQuery}`, {
        method: "PATCH",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify({ status: "completed", completed_at: new Date().toISOString(), duration_seconds: seconds })
      });
      if (!update.ok) {
        console.error("Workout completion failed:", update.status, await update.text());
        return send(res, 500, { success: false, message: "Не удалось сохранить результат тренировки." });
      }
      return send(res, 200, { success: true, workout: (await update.json())[0] });
    }

    return send(res, 400, { success: false, message: "Неизвестное действие." });
  } catch (error) {
    console.error("Client workouts error:", error);
    return send(res, 500, { success: false, message: "Внутренняя ошибка сервера." });
  }
}
