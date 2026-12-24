/**
 * Бизнес-логика калькулятора пересдач ВШПИ МФТИ.
 * Чистые функции без привязки к DOM — удобно тестировать и поддерживать.
 */

import { PROGRAMS, RULES, SUBJECT_TYPES } from './data.js';

/**
 * Вычисляет номер семестра (1..8 или 1..4) по курсу и сезону ('fall' | 'spring').
 */
export function getSemesterNumber(course, season) {
  const numericCourse = Number(course) || 1;
  return season === 'spring' ? numericCourse * 2 : numericCourse * 2 - 1;
}

/**
 * Возвращает список дисциплин для выбранной программы, курса, сезона и трека.
 */
export function getCurriculumSubjects({ programId, course, season, trackId }) {
  const program = PROGRAMS[programId] || PROGRAMS.pi;
  const semesterNum = getSemesterNumber(course, season);
  const rawList = program.semesters[semesterNum] || [];

  return rawList.map((subject) => {
    const resolvedName =
      trackId && subject.trackNames && subject.trackNames[trackId]
        ? subject.trackNames[trackId]
        : subject.name;

    return {
      ...subject,
      name: resolvedName,
      isCustom: false,
    };
  });
}

/**
 * Главная функция оценки ситуации студента ВШПИ МФТИ.
 *
 * @param {object} params
 * @param {Array<{id: string, name: string, type: string, status: string}>} params.subjects
 * @param {number} [params.previousDebts=0] Непогашенные долги прошлых семестров
 * @param {'fall'|'spring'} [params.season='fall'] Сезон текущей сессии
 * @param {boolean} [params.sessionOngoing=true] Идёт ли ещё основная сессия
 * @param {boolean} [params.receivesScholarship=false] Получает ли студент стипендию
 */
export function evaluateSituation({
  subjects = [],
  previousDebts = 0,
  season = 'fall',
  sessionOngoing = true,
  receivesScholarship = false,
}) {
  const prevDebtsCount = Math.max(0, Math.min(20, Number(previousDebts) || 0));

  const failedPractices = [];
  const failedGia = [];
  const failedCommissions = [];
  const commissionSubjects = [];
  const regularDebts = [];
  const excusedAbsences = [];
  const excusedPractices = [];
  const failedElectives = [];

  for (const subj of subjects) {
    const status = subj.status || 'ok';
    if (status === 'ok') continue;

    const typeMeta = SUBJECT_TYPES[subj.type] || SUBJECT_TYPES.exam;

    // Факультативы по правилам МФТИ не считаются академической задолженностью
    if (!typeMeta.countsAsDebt) {
      if (status !== 'excused_absence') {
        failedElectives.push(subj);
      }
      continue;
    }

    // Уважительная неявка (при наличии документа) НЕ является неудом
    if (status === 'excused_absence') {
      excusedAbsences.push(subj);
      if (subj.type === 'practice' || subj.type === 'gia') {
        excusedPractices.push(subj);
      }
      continue;
    }

    // Провал комиссии (исчерпаны 2 попытки)
    if (status === 'failed_commission') {
      failedCommissions.push(subj);
    }

    // Провал проектного практикума / практики / ГИА
    if (subj.type === 'practice') {
      failedPractices.push(subj);
    } else if (subj.type === 'gia') {
      failedGia.push(subj);
    }

    // Идёт на комиссию (осталась 1 попытка)
    if (status === 'commission') {
      commissionSubjects.push(subj);
    }

    // Все перечисленные выше статусы (fail, unexcused_absence, commission, failed_commission) — академ. долг
    regularDebts.push(subj);
  }

  const currentDebtsCount = regularDebts.length;
  const totalDebts = currentDebtsCount + prevDebtsCount;
  const exceedsDebtLimit = totalDebts > RULES.maxDebts;
  const hasPracticeFail = failedPractices.length > 0;
  const hasGiaFail = failedGia.length > 0;
  const hasCommissionFail = failedCommissions.length > 0;

  const isExpulsion =
    hasPracticeFail || hasGiaFail || hasCommissionFail || exceedsDebtLimit;

  const retakePeriod =
    season === 'spring' ? RULES.summerRetakePeriod : RULES.winterRetakePeriod;

  // Определяем итоговый уровень вердикта
  let verdictCode = 'all_clear';
  let severity = 'ok'; // 'ok' | 'info' | 'warn' | 'danger' | 'critical'
  let headline = 'Всё чисто — пересдачи не нужны';
  let subheadline =
    'Академических задолженностей нет. Можешь выдохнуть и спокойно идти на каникулы.';

  if (isExpulsion) {
    severity = 'critical';
    if (hasPracticeFail) {
      verdictCode = 'expulsion_practice';
      headline = 'Отчисление без права пересдачи (проектный практикум)';
      subheadline =
        'По правилам ВШПИ МФТИ академическая задолженность по практике / проектному практикуму ведёт к отчислению без права пересдачи, независимо от числа остальных долгов.';
    } else if (hasGiaFail) {
      verdictCode = 'expulsion_gia';
      headline = 'Отчисление по итогам ГИА / ВКР';
      subheadline =
        'Неудовлетворительная оценка или неуважительная неявка на ГИА (защиту ВКР) ведёт к отчислению с правом повторного прохождения ГИА через восстановление.';
    } else if (hasCommissionFail) {
      verdictCode = 'expulsion_commission';
      headline = 'Отчисление — исчерпаны обе попытки пересдачи';
      subheadline =
        'На ликвидацию одного долга даётся максимум 2 попытки (обычная пересдача и комиссия). После провала комиссии студент подлежит отчислению.';
    } else {
      verdictCode = 'expulsion_limit';
      headline = `Отчисление — превышен лимит долгов (${totalDebts} из ${RULES.maxDebts})`;
      subheadline = `На момент окончания сессии допускается не более ${RULES.maxDebts} академических задолженностей. Всё, что больше — основание для отчисления.`;
    }
  } else if (totalDebts > 0) {
    const isEdge = totalDebts === RULES.maxDebts || commissionSubjects.length > 0;
    verdictCode = isEdge ? 'retakes_edge' : 'retakes_allowed';
    severity = isEdge ? 'danger' : 'warn';
    headline = isEdge
      ? `Допуск к пересдачам, но ты на грани (${totalDebts} из ${RULES.maxDebts})`
      : `Допуск к пересдачам есть (${totalDebts} из ${RULES.maxDebts})`;
    subheadline = isEdge
      ? 'Право на пересдачу сохраняется, но права на ошибку почти нет — соберись и закрой хвосты по плану.'
      : 'Отчисление не грозит — у тебя есть право на 2 попытки пересдачи по каждому предмету в период повторной аттестации.';
  } else if (excusedAbsences.length > 0) {
    verdictCode = 'excused_only';
    severity = 'info';
    headline = 'Уважительная неявка — нужно оформить документы и сдать позже';
    subheadline =
      'Если вовремя принести справку и заявления в дирекцию ВШПИ, неявка не станет «неудом» и ты сохранишь полноценную попытку сдачи.';
  }

  // Формируем конкретные причины риска (если есть несколько сразу — покажем все!)
  const expulsionReasons = [];
  if (hasPracticeFail) {
    expulsionReasons.push(
      `Задолженность по проектному практикуму / практике (${failedPractices
        .map((s) => s.name)
        .join(', ')}) — по правилам ВШПИ это отчисление без права пересдачи.`
    );
  }
  if (hasGiaFail) {
    expulsionReasons.push(
      `Задолженность по ГИА / ВКР (${failedGia.map((s) => s.name).join(', ')}).`
    );
  }
  if (hasCommissionFail) {
    expulsionReasons.push(
      `Не сдана 2-я пересдача (комиссия) по дисциплине: ${failedCommissions
        .map((s) => s.name)
        .join(', ')}.`
    );
  }
  if (exceedsDebtLimit) {
    expulsionReasons.push(
      `Превышен лимит академических задолженностей: ${totalDebts} при максимуме ${RULES.maxDebts} на момент окончания сессии.`
    );
  }

  // Формируем персонализированный чеклист шагов
  const steps = buildActionSteps({
    isExpulsion,
    hasPracticeFail,
    hasGiaFail,
    hasCommissionFail,
    exceedsDebtLimit,
    totalDebts,
    currentDebtsCount,
    prevDebtsCount,
    sessionOngoing,
    regularDebts,
    commissionSubjects,
    excusedAbsences,
    excusedPractices,
    failedElectives,
    receivesScholarship,
    retakePeriod,
  });

  // Подробная разбивка по каждому проблемному предмету
  const subjectBreakdown = regularDebts.map((subj) => {
    const isPractice = subj.type === 'practice' || subj.type === 'gia';
    let attemptsLeft = RULES.maxRetakeAttempts;
    let note = '1-я пересдача (преподавателю), затем при необходимости 2-я (комиссия >= 2 преподавателей).';

    if (isPractice) {
      attemptsLeft = 0;
      note = 'По практике (проектному практикуму) пересдачи не предусмотрены — отчисление без права пересдачи.';
    } else if (subj.status === 'failed_commission') {
      attemptsLeft = 0;
      note = 'Обе попытки пересдачи исчерпаны.';
    } else if (subj.status === 'commission') {
      attemptsLeft = 1;
      note = 'Последняя попытка — комиссия минимум из 2 преподавателей.';
    } else if (subj.status === 'unexcused_absence') {
      attemptsLeft = RULES.maxRetakeAttempts;
      note = 'Неуважительная неявка приравнена к «неуду». Если всё-таки была уважительная причина со справкой — срочно в дирекцию!';
    }

    return {
      ...subj,
      attemptsLeft,
      note,
    };
  });

  return {
    verdictCode,
    severity,
    headline,
    subheadline,
    isExpulsion,
    totalDebts,
    currentDebtsCount,
    prevDebtsCount,
    maxDebts: RULES.maxDebts,
    remainingMargin: Math.max(0, RULES.maxDebts - totalDebts),
    expulsionReasons,
    subjectBreakdown,
    excusedAbsences,
    failedElectives,
    commissionSubjects,
    retakePeriod,
    steps,
  };
}

function buildActionSteps({
  isExpulsion,
  hasPracticeFail,
  hasGiaFail,
  hasCommissionFail,
  exceedsDebtLimit,
  totalDebts,
  sessionOngoing,
  regularDebts,
  commissionSubjects,
  excusedAbsences,
  excusedPractices,
  failedElectives,
  receivesScholarship,
  retakePeriod,
}) {
  const steps = [];

  if (isExpulsion) {
    if (sessionOngoing && exceedsDebtLimit && !hasPracticeFail && !hasCommissionFail && !hasGiaFail) {
      const needToClose = totalDebts - RULES.maxDebts;
      steps.push({
        priority: 'urgent',
        title: `Пока сессия ещё идёт: закрой минимум ${needToClose} ${pluralize(needToClose, 'предмет', 'предмета', 'предметов')} до конца сессии`,
        detail:
          'Лимит в 3 долга фиксируется на момент окончания основной сессии. Если успеешь сдать хотя бы часть зачётов/экзаменов или оформить уважительную неявку по болезни — попадёшь в лимит и получишь допуск к пересдачам.',
      });
    }

    if (hasPracticeFail) {
      steps.push({
        priority: 'urgent',
        title: 'Срочно свяжись с ментором проекта и дирекцией ВШПИ',
        detail: sessionOngoing
          ? 'Пока ведомость по проектному практикуму не закрыта окончательно, выясни, можно ли досдать/защитить проект до конца сессии. Если причина срыва — болезнь, немедленно оформляй официальную справку и продление сессии.'
          : 'После фиксации «неуда» по практике студент подлежит отчислению без права пересдачи. Запишись в дирекцию ВШПИ (Физтех.Цифра, ауд. 3.23, hsse@mipt.ru), чтобы уточнить порядок академического отпуска или последующего восстановления.',
      });
    }

    if (hasCommissionFail || hasGiaFail || (!sessionOngoing && exceedsDebtLimit)) {
      steps.push({
        priority: 'urgent',
        title: 'Обратись в дирекцию ВШПИ и уточни варианты (академ / восстановление)',
        detail:
          'Не пропадай с радаров — приди в дирекцию ВШПИ (ауд. 3.23 «Физтех.Цифра», +7 (498) 713-92-27, hsse@mipt.ru) до выхода приказа об отчислении. Там подскажут реальные опции: академический отпуск (если есть основания), перевод или условия восстановления в следующем году.',
      });
    }

    const hasUnexcused = regularDebts.some((s) => s.status === 'unexcused_absence');
    if (hasUnexcused) {
      steps.push({
        priority: 'high',
        title: 'Проверь неуважительные неявки — вдруг есть законное основание',
        detail:
          'Любая неявка без документов считается «неудом». Если ты реально болел и укладываешься в срок 3 рабочих дня после закрытия справки — бегом в дирекцию с заявлением на уважительную неявку.',
      });
    }
  }

  // Блок уважительной неявки (актуален и сам по себе, и вместе с долгами)
  if (excusedAbsences.length > 0) {
    steps.push({
      priority: 'urgent',
      title: `Оформи уважительную неявку в дирекции ВШПИ (${excusedAbsences.length} ${pluralize(excusedAbsences.length, 'предмет', 'предмета', 'предметов')})`,
      detail:
        '1) Уведоми дирекцию сразу (не жди конца сессии). 2) В первый день выхода явись в дирекцию (ауд. 3.23), напиши заявление на уважительную неявку и заявление на продление сессии (при болезни). 3) Принеси медсправку не позднее 3 рабочих дней после её выдачи (закрытия). Пока документ не принят, неявка считается неуважительной (= неуд)!',
    });

    if (excusedPractices.length > 0) {
      steps.push({
        priority: 'high',
        title: 'Особый контроль по проектному практикуму с уважительной неявкой',
        detail:
          'Проектный практикум нельзя пересдавать после «неуда», поэтому критически важно, чтобы уважительная причина и продление сессии были оформлены документально до закрытия ведомости.',
      });
    }
  }

  // Блок пересдач (если нет отчисления и есть 1..3 долга)
  if (!isExpulsion && totalDebts > 0) {
    steps.push({
      priority: 'high',
      title: `Запланируй пересдачи на период: ${retakePeriod.label}`,
      detail:
        'Следи за графиком пересдач в личном кабинете МФТИ. Пересдачи могут идти каждый день, иногда по несколько в один день — распределяй подготовку заранее.',
    });

    steps.push({
      priority: 'high',
      title: 'Не пропусти окно записи в ЛК: с понедельника по среду на следующую неделю',
      detail:
        'Записываться нужно самостоятельно в личном кабинете строго с пн по ср на следующую неделю. Не успел — иди/пиши в Учебное управление (АК, каб. 413, edu.admin@phystech.edu, +7 (498) 744-65-88). Если не выберешь дату — запишут автоматически на ближайшую.',
    });

    if (commissionSubjects.length > 0) {
      steps.push({
        priority: 'urgent',
        title: `Подготовься к комиссии (последняя попытка): ${commissionSubjects
          .map((s) => s.name)
          .join(', ')}`,
        detail:
          'Вторая пересдача принимается комиссией минимум из двух преподавателей. Это финальная попытка — при неуде на комиссии следует отчисление. Проверь точные требования и программу на странице кафедры.',
      });
    }

    steps.push({
      priority: 'normal',
      title: 'Проверь требования кафедр и не опаздывай на пересдачу',
      detail:
        'За 5 дней до экзамена проверяй инфу о консультации на стенде/сайте кафедры. Приходи заранее: при опоздании более чем на 15 минут на экзамен могут не пустить (это сгорит как неуважительная неявка).',
    });
  }

  // Факультативы
  if (failedElectives.length > 0) {
    steps.push({
      priority: 'info',
      title: `Факультативы (${failedElectives.map((s) => s.name).join(', ')}) не считаются академическим долгом`,
      detail:
        'По правилам МФТИ и памятке дирекции ВШПИ «неуд» по факультативной дисциплине не входит в лимит из 3 задолженностей и не ведёт к отчислению.',
    });
  }

  // Стипендия
  if (receivesScholarship && (totalDebts > 0 || isExpulsion)) {
    steps.push({
      priority: 'info',
      title: 'Влияние на стипендию (ГАС и выплаты ВШПИ)',
      detail:
        'Наличие академической задолженности (а также оценка «удовлетворительно» для обычной ГАС) лишает государственной академической стипендии на следующий семестр. Уточняй условия восстановления/пересмотра выплат после закрытия сессии в дирекции.',
    });
  }

  // Если вообще нет проблем
  if (!isExpulsion && totalDebts === 0 && excusedAbsences.length === 0) {
    steps.push({
      priority: 'ok',
      title: 'Долгов нет — ты в безопасности',
      detail:
        'Если впереди ещё остались экзамены текущей сессии, помни базовые правила: не опаздывай больше чем на 15 минут, следи за консультациями за 5 дней и береги проектный практикум (его пересдавать нельзя).',
    });
  }

  return steps;
}

/**
 * Рассчитывает крайний срок сдачи медсправки (+3 рабочих дня от даты закрытия, пропуская сб и вс).
 * @param {string} isoDate Дата выдачи/закрытия справки в формате YYYY-MM-DD
 * @returns {{ deadlineIso: string, formatted: string } | null}
 */
export function calculateMedicalCertDeadline(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(date.getTime())) return null;

  let added = 0;
  while (added < RULES.medicalCertWorkdays) {
    date.setUTCDate(date.getUTCDate() + 1);
    const day = date.getUTCDay(); // 0 = Sun, 6 = Sat
    if (day !== 0 && day !== 6) {
      added += 1;
    }
  }

  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const deadlineIso = `${yyyy}-${mm}-${dd}`;

  const weekdays = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  const months = [
    'января',
    'февраля',
    'марта',
    'апреля',
    'мая',
    'июня',
    'июля',
    'августа',
    'сентября',
    'октября',
    'ноября',
    'декабря',
  ];
  const formatted = `${date.getUTCDate()} ${months[date.getUTCMonth()]} ${yyyy} (${weekdays[date.getUTCDay()]})`;

  return { deadlineIso, formatted };
}

/**
 * Определяет статус окна записи на пересдачу (пн–ср) на указанную дату.
 * @param {Date} [now=new Date()]
 */
export function getRegistrationWindowStatus(now = new Date()) {
  const day = now.getDay(); // 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat
  const isOpen = day >= 1 && day <= 3;

  if (isOpen) {
    const daysLeft = 3 - day;
    const suffix =
      daysLeft === 0
        ? 'сегодня последний день (среда)!'
        : `до среды включительно (осталось ${daysLeft} ${pluralize(daysLeft, 'день', 'дня', 'дней')})`;
    return {
      isOpen: true,
      title: 'Окно записи в ЛК сейчас ОТКРЫТО (пн–ср)',
      detail: `Можешь записаться на пересдачу на следующую неделю — ${suffix}`,
    };
  }

  const daysUntilMon = day === 0 ? 1 : 8 - day;
  return {
    isOpen: false,
    title: 'Окно записи в ЛК сейчас закрыто (открывается в пн–ср)',
    detail: `До ближайшего понедельника: ${daysUntilMon} ${pluralize(daysUntilMon, 'день', 'дня', 'дней')}. Если нужно срочно заявить дату на следующую неделю — обратись в Учебное управление (АК, каб. 413).`,
  };
}

export function pluralize(count, one, few, many) {
  const abs = Math.abs(count) % 100;
  const lastDigit = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (lastDigit > 1 && lastDigit < 5) return few;
  if (lastDigit === 1) return one;
  return many;
}

/**
 * Кодирует состояние навигатора в компактную URL-безопасную строку (base64url JSON).
 */
export function encodeShareState(state) {
  try {
    const json = JSON.stringify(state);
    const bytes = new TextEncoder().encode(json);
    let binary = '';
    for (const b of bytes) binary += String.fromCharCode(b);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch {
    return '';
  }
}

/**
 * Декодирует состояние навигатора из URL-строки.
 */
export function decodeShareState(encoded) {
  if (!encoded) return null;
  try {
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json);
  } catch {
    return null;
  }
}
