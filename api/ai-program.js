import { createHash } from "node:crypto";

function json(res, status, body) {
  return res.status(status).json(body);
}

const allowedGoals = new Set(["strength", "endurance", "mobility", "weight_management"]);
const allowedLevels = new Set(["beginner", "intermediate", "advanced"]);
const allowedEquipment = new Set(["bodyweight", "chair", "mat", "dumbbell", "resistance_band", "pullup_bar", "ab_wheel", "jump_rope"]);

const library = {
  chair_squat: { name: "Приседание к стулу", category: "strength", equipment: ["chair"], reps: [8, 10], rest: 60, technique: "Отводи таз назад, коснись стула и поднимись. Колени направляй по линии стоп." },
  squat: { name: "Приседание с собственным весом", category: "strength", equipment: ["bodyweight"], reps: [8, 12], rest: 60, technique: "Стопы устойчиво на полу. Опускайся в комфортную глубину, не округляй спину." },
  wall_pushup: { name: "Отжимание от стены", category: "strength", equipment: ["bodyweight"], reps: [8, 12], rest: 45, technique: "Ладони на стене на уровне груди. Сгибай локти и приближай корпус к стене, сохраняя прямую линию тела." },
  incline_pushup: { name: "Отжимание от устойчивой опоры", category: "strength", equipment: ["chair"], reps: [6, 10], rest: 60, technique: "Используй только устойчивую опору. Опускай грудь к опоре, не проваливая поясницу." },
  glute_bridge: { name: "Ягодичный мост", category: "strength", equipment: ["mat"], reps: [10, 14], rest: 45, technique: "Лёжа на спине, стопы на полу. Подними таз без переразгибания поясницы и плавно опусти." },
  bird_dog: { name: "Птица-собака", category: "core", equipment: ["mat"], reps: [6, 10], rest: 45, technique: "На четвереньках вытягивай противоположные руку и ногу. Не вращай таз и не прогибай поясницу." },
  dead_bug: { name: "Dead bug", category: "core", equipment: ["mat"], reps: [6, 10], rest: 45, technique: "Лёжа на спине, медленно опускай противоположные руку и ногу. Сохраняй поясницу в комфортном нейтральном положении." },
  calf_raise: { name: "Подъём на носки", category: "strength", equipment: ["bodyweight"], reps: [10, 15], rest: 40, technique: "Держись за опору при необходимости. Поднимайся на носки и опускайся без раскачивания." },
  march: { name: "Марш на месте", category: "cardio", equipment: ["bodyweight"], reps: [30, 45], unit: "сек", rest: 30, technique: "Шагай в комфортном темпе, мягко ставь стопу и сохраняй свободное дыхание." },
  side_step: { name: "Шаги в стороны", category: "cardio", equipment: ["bodyweight"], reps: [30, 45], unit: "сек", rest: 30, technique: "Делай спокойные шаги вправо и влево без прыжков. Сохраняй равновесие." },
  cat_cow: { name: "Кошка-корова", category: "mobility", equipment: ["mat"], reps: [6, 10], rest: 30, technique: "На четвереньках плавно округляй и разгибай спину в небольшой комфортной амплитуде." },
  thoracic_rotation: { name: "Поворот грудного отдела", category: "mobility", equipment: ["mat"], reps: [6, 8], rest: 30, technique: "Лёжа на боку или на четвереньках, плавно поворачивай верхнюю часть корпуса без рывков." },
  shoulder_raise: { name: "Подъём гантели перед собой", category: "strength", equipment: ["dumbbell"], reps: [8, 12], rest: 45, technique: "Лёгкая гантель, поднимай до уровня плеча без раскачивания корпуса. Прекрати при дискомфорте." },
  band_row: { name: "Тяга эластичной ленты", category: "strength", equipment: ["resistance_band"], reps: [10, 14], rest: 45, technique: "Закрепи ленту надёжно. Веди локти назад, своди лопатки и не поднимай плечи." },
  plank: { name: "Планка с колен", category: "core", equipment: ["mat"], reps: [15, 30], unit: "сек", rest: 45, technique: "Опирайся на предплечья и колени. Удерживай корпус ровно, дыши свободно и закончи подход до потери формы." }
};

const templates = {
  strength: [
    ["chair_squat", "wall_pushup", "glute_bridge", "bird_dog", "calf_raise", "band_row"],
    ["squat", "incline_pushup", "dead_bug", "glute_bridge", "shoulder_raise", "calf_raise"],
    ["chair_squat", "band_row", "bird_dog", "wall_pushup", "glute_bridge", "plank"]
  ],
  endurance: [
    ["march", "side_step", "chair_squat", "calf_raise", "bird_dog", "cat_cow"],
    ["side_step", "march", "wall_pushup", "glute_bridge", "thoracic_rotation", "calf_raise"],
    ["march", "chair_squat", "side_step", "dead_bug", "cat_cow", "glute_bridge"]
  ],
  mobility: [
    ["cat_cow", "thoracic_rotation", "bird_dog", "glute_bridge", "calf_raise", "march"],
    ["thoracic_rotation", "cat_cow", "dead_bug", "side_step", "bird_dog", "glute_bridge"],
    ["cat_cow", "bird_dog", "thoracic_rotation", "march", "dead_bug", "calf_raise"]
  ],
  weight_management: [
    ["chair_squat", "march", "wall_pushup", "glute_bridge", "side_step", "bird_dog"],
    ["march", "squat", "side_step", "incline_pushup", "calf_raise", "dead_bug"],
    ["chair_squat", "march", "glute_bridge", "wall_pushup", "side_step", "cat_cow"]
  ]
};

function buildPlan(profile) {
  const baseSets = profile.level === "beginner" ? 2 : 3;
  const exerciseCount = profile.session_minutes <= 20 ? 4 : profile.session_minutes <= 35 ? 5 : 6;
  const days = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница"];
  const weeks = [];
  for (let week = 1; week <= 4; week++) {
    const sessions = [];
    for (let day = 0; day < profile.days_per_week; day++) {
      const template = templates[profile.goal][day % 3];
      const chosen = template.filter(key => {
        const item = library[key];
        return item.equipment.every(e => e === "bodyweight" || profile.equipment.includes(e));
      }).slice(0, exerciseCount);
      const exercises = chosen.map((key, index) => {
        const item = library[key];
        const progression = week === 1 ? 0 : week === 2 ? 1 : week === 3 ? 2 : 3;
        const sets = Math.min(baseSets + (week >= 3 && profile.level !== "beginner" ? 1 : 0), 4);
        const low = item.reps[0] + (item.unit ? 0 : progression * (profile.level === "beginner" ? 1 : 2));
        const high = item.reps[1] + (item.unit ? progression * 5 : progression * (profile.level === "beginner" ? 1 : 2));
        return {
          id: key,
          name: item.name,
          category: item.category,
          sets,
          reps: low === high ? String(low) : low + "–" + high,
          unit: item.unit || "повторений",
          restSeconds: item.rest,
          technique: item.technique,
          animationCategory: item.category === "cardio" ? "cardio" : item.category === "mobility" ? "mobility" : "strength",
          order: index + 1
        };
      });
      sessions.push({
        id: "w" + week + "d" + (day + 1),
        title: ["Тренировка A", "Тренировка B", "Тренировка C"][day % 3],
        day: days[day],
        durationMinutes: profile.session_minutes,
        warmup: "5 минут спокойной разминки: ходьба на месте и мягкие движения суставами.",
        cooldown: "3–5 минут спокойного восстановления. Не растягивайся через боль.",
        exercises
      });
    }
    weeks.push({ number: week, focus: week === 1 ? "Освоение техники" : week === 2 ? "Закрепление привычки" : week === 3 ? "Постепенное увеличение объёма" : "Контрольная неделя без форсирования", sessions });
  }
  return {
    version: 1,
    durationWeeks: 4,
    daysPerWeek: profile.days_per_week,
    sessionMinutes: profile.session_minutes,
    progressionNote: "Прогрессия — ориентир, а не обязательство. Увеличивай объём только при хорошем самочувствии и сохранении техники.",
    recovery: ["Между силовыми занятиями оставляй не менее одного дня восстановления.", "В свободные дни допустима прогулка в комфортном темпе.", "Прекращай упражнение при боли, головокружении, боли в груди или необычной одышке."],
    weeks
  };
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
      try { originHost = new URL(origin).host; } catch { return json(res, 403, { success: false, message: "Недопустимый источник запроса" }); }
      if (originHost !== host) return json(res, 403, { success: false, message: "Недопустимый источник запроса" });
    }
    const baseUrl = process.env.SUPABASE_URL?.replace(/\/+$/, "");
    const key = process.env.SUPABASE_SECRET_KEY;
    if (!baseUrl || !key) return json(res, 500, { success: false, message: "Сервер не настроен" });
    const cookie = (req.headers.cookie || "").split(";").map(x => x.trim()).find(x => x.startsWith("uzinmove_client_session="));
    const token = cookie?.slice("uzinmove_client_session=".length) || "";
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return json(res, 401, { success: false, message: "Войдите в аккаунт снова." });
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const headers = { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" };
    const clientQuery = new URLSearchParams({ select: "id,registration_status,birth_date", client_session_token_hash: "eq." + tokenHash, client_session_expires_at: "gt." + new Date().toISOString(), limit: "1" });
    const clientResponse = await fetch(baseUrl + "/rest/v1/clients?" + clientQuery, { headers });
    if (!clientResponse.ok) return json(res, 500, { success: false, message: "Не удалось проверить аккаунт." });
    const client = (await clientResponse.json())[0];
    if (!client || client.registration_status !== "active") return json(res, 401, { success: false, message: "Сессия недействительна. Войдите снова." });

    const profileQuery = new URLSearchParams({ select: "*", client_id: "eq." + client.id, limit: "1" });
    const programQuery = new URLSearchParams({ select: "*", client_id: "eq." + client.id, status: "eq.active", order: "created_at.desc", limit: "1" });
    if (req.method === "GET") {
      const [p, g] = await Promise.all([
        fetch(baseUrl + "/rest/v1/client_training_profiles?" + profileQuery, { headers }),
        fetch(baseUrl + "/rest/v1/client_training_programs?" + programQuery, { headers })
      ]);
      if (!p.ok || !g.ok) return json(res, 500, { success: false, message: "Не удалось загрузить персональную программу." });
      return json(res, 200, { success: true, profile: (await p.json())[0] || null, program: (await g.json())[0] || null });
    }

    if (req.body?.action !== "generate") return json(res, 400, { success: false, message: "Неизвестное действие." });
    const body = req.body || {};
    const goal = body.goal;
    const level = body.level;
    const location = body.location;
    const daysPerWeek = Number(body.daysPerWeek);
    const sessionMinutes = Number(body.sessionMinutes);
    const limitations = typeof body.limitations === "string" ? body.limitations.trim().slice(0, 500) : "";
    const equipment = Array.isArray(body.equipment) ? [...new Set(body.equipment.filter(x => allowedEquipment.has(x)))] : [];
    if (!allowedGoals.has(goal) || !allowedLevels.has(level) || !["home", "gym"].includes(location) ||
        !Number.isInteger(daysPerWeek) || daysPerWeek < 2 || daysPerWeek > 5 ||
        !Number.isInteger(sessionMinutes) || sessionMinutes < 15 || sessionMinutes > 60 ||
        !Array.isArray(body.equipment) || body.equipment.length > 8) {
      return json(res, 400, { success: false, message: "Проверь цель, уровень, место, инвентарь и частоту занятий." });
    }
    const redFlags = /(остр(ая|ые)? боль|боль в груди|обморок|головокруж|недавн(яя|ые) операц|после операц|свеж(ая|ие) травм|необычн(ая|ые) одышк|врач запретил)/i;
    if (redFlags.test(limitations)) {
      return json(res, 422, { success: false, safetyStop: true, message: "По указанным ограничениям сначала нужна оценка врача или квалифицированного специалиста. Сейчас программа не создана. Не тренируйся через боль или тревожные симптомы." });
    }
    if (client.birth_date) {
      const age = Math.floor((Date.now() - new Date(client.birth_date).getTime()) / 31557600000);
      if (age < 16) return json(res, 422, { success: false, safetyStop: true, message: "Для пользователей младше 16 лет программа должна быть составлена с участием родителя и квалифицированного специалиста." });
    }

    const profile = { goal, level, training_location: location, equipment, days_per_week: daysPerWeek, session_minutes: sessionMinutes, limitations };
    const saveProfile = await fetch(baseUrl + "/rest/v1/client_training_profiles?on_conflict=client_id", {
      method: "POST",
      headers: { ...headers, Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify({ client_id: client.id, ...profile, updated_at: new Date().toISOString() })
    });
    if (!saveProfile.ok) {
      console.error("Training profile save failed:", saveProfile.status, await saveProfile.text());
      return json(res, 500, { success: false, message: "Не удалось сохранить параметры программы." });
    }

    const plan = buildPlan({ goal, level, location, equipment, days_per_week: daysPerWeek, session_minutes: sessionMinutes });
    const title = ({ strength: "Сила и мышечный тонус", endurance: "Выносливость и энергия", mobility: "Мобильность и движение", weight_management: "Активность и контроль веса" })[goal];
    const archive = await fetch(baseUrl + "/rest/v1/client_training_programs?client_id=eq." + encodeURIComponent(client.id) + "&status=eq.active", {
      method: "PATCH", headers: { ...headers, Prefer: "return=minimal" }, body: JSON.stringify({ status: "archived" })
    });
    if (!archive.ok) {
      console.error("Previous program archive failed:", archive.status, await archive.text());
      return json(res, 500, { success: false, message: "Не удалось обновить предыдущую программу." });
    }
    const create = await fetch(baseUrl + "/rest/v1/client_training_programs", {
      method: "POST", headers: { ...headers, Prefer: "return=representation" },
      body: JSON.stringify({ client_id: client.id, title, goal, level, status: "active", generation_method: "adaptive_rules_v1", profile_snapshot: profile, plan })
    });
    if (!create.ok) {
      console.error("Training program creation failed:", create.status, await create.text());
      return json(res, 500, { success: false, message: "Не удалось сохранить персональную программу." });
    }
    const program = (await create.json())[0];
    return json(res, 201, { success: true, program, profile, engine: "adaptive_rules_v1", message: "Персональная программа на 4 недели создана и сохранена." });
  } catch (error) {
    console.error("AI program error:", error);
    return json(res, 500, { success: false, message: "Внутренняя ошибка сервера." });
  }
}
