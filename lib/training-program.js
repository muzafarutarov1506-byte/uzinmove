// Adaptive UZINmove training-plan builder. This is a deterministic rules engine, not an external LLM.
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

  jump_squat: { name: "Приседание с выпрыгиванием", category: "cardio", equipment: ["bodyweight"], reps: [6, 8], rest: 90, advancedOnly: true, technique: "Выполняй только при хорошей переносимости прыжков. Приземляйся мягко, колени направляй по линии стоп. Прекрати при потере контроля." },
  shoulder_raise: { name: "Подъём гантели перед собой", category: "strength", equipment: ["dumbbell"], reps: [8, 12], rest: 60, advancedOnly: true, technique: "Поднимай лёгкую гантель до уровня плеча без раскачивания корпуса. Опускай плавно." },
  dead_hang: { name: "Вис на турнике", category: "strength", equipment: ["pullup_bar"], reps: [15, 30], unit: "сек", rest: 90, advancedOnly: true, technique: "Только на надёжно закреплённом турнике. Не раскачивайся, дыши свободно и прекрати при дискомфорте в плечах." },
  hanging_knee_raise: { name: "Подъём согнутых ног в висе", category: "core", equipment: ["pullup_bar"], reps: [5, 8], rest: 60, advancedOnly: true, technique: "Поднимай согнутые колени без раскачивания. Выполняй только при уверенном контроле виса." },
  lying_leg_raise: { name: "Подъём согнутых ног лёжа", category: "core", equipment: ["mat"], reps: [8, 12], rest: 45, technique: "Лёжа на спине, поднимай согнутые ноги к животу и медленно опускай. Не допускай чрезмерного прогиба поясницы." },
  ab_wheel: { name: "Ролик для пресса с коленей", category: "core", equipment: ["ab_wheel", "mat"], reps: [4, 6], rest: 60, advancedOnly: true, technique: "Начинай с очень короткой амплитуды. Сохраняй напряжение живота и нейтральную поясницу. Не продолжай при потере контроля." },
  jump_rope: { name: "Скакалка", category: "cardio", equipment: ["jump_rope"], reps: [20, 30], unit: "сек", rest: 30, advancedOnly: true, technique: "Невысокие прыжки, мягкое приземление, вращение преимущественно кистями. Не используй при дискомфорте в суставах." },
  plank: { name: "Планка с колен", category: "core", equipment: ["mat"], reps: [15, 30], unit: "сек", rest: 45, technique: "Опирайся на предплечья и колени. Удерживай корпус ровно, дыши свободно и закончи подход до потери формы." }
};

const templates = {
  strength: [
    ["chair_squat", "wall_pushup", "glute_bridge", "bird_dog", "calf_raise", "band_row"],
    ["squat", "incline_pushup", "dead_bug", "glute_bridge", "calf_raise", "plank"],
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

export function buildPlan(profile) {
  const baseSets = profile.level === "beginner" ? 2 : 3;
  const exerciseCount = profile.session_minutes <= 20 ? 4 : profile.session_minutes <= 35 ? 5 : 6;
  const days = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница"];
  const weeks = [];
  for (let week = 1; week <= 4; week++) {
    const sessions = [];
    for (let day = 0; day < profile.days_per_week; day++) {
      const advancedStrength = [
        ["jump_squat", "shoulder_raise", "dead_hang", "lying_leg_raise", "ab_wheel", "jump_rope"],
        ["jump_squat", "shoulder_raise", "hanging_knee_raise", "dead_hang", "plank", "jump_rope"],
        ["jump_squat", "shoulder_raise", "lying_leg_raise", "ab_wheel", "plank", "jump_rope"]
      ];
      const template = profile.level === "advanced" && profile.goal === "strength" ? advancedStrength[day % 3] : templates[profile.goal][day % 3];
      const eligible = key => {
        const item = library[key];
        const notes = String(profile.limitations || "").toLowerCase();
        if (item.advancedOnly && profile.level !== "advanced") return false;
        if (/(прыж|скакалк|бег)/i.test(notes) && ["jump_squat", "jump_rope"].includes(key)) return false;
        if (/(колен|колен[а-я]*)/i.test(notes) && ["jump_squat", "jump_rope", "squat", "chair_squat"].includes(key)) return false;
        if (/(плеч|запяст)/i.test(notes) && ["dead_hang", "hanging_knee_raise", "shoulder_raise", "wall_pushup", "incline_pushup"].includes(key)) return false;
        if (/(спин|поясниц)/i.test(notes) && ["ab_wheel", "dead_bug", "lying_leg_raise"].includes(key)) return false;
        return item.equipment.every(e => e === "bodyweight" || profile.equipment.includes(e));
      };
      const chosen = [...template.filter(eligible), ...templates[profile.goal][day % 3].filter(key => !template.includes(key) && eligible(key))].slice(0, exerciseCount);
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

