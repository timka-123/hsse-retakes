/**
 * UI-контроллер навигатора по пересдачам ВШПИ МФТИ.
 */

import {
  CONTACTS,
  HANDBOOK_SECTIONS,
  PROGRAMS,
  RULES,
  SUBJECT_STATUSES,
  SUBJECT_TYPES,
} from './data.js';
import {
  calculateMedicalCertDeadline,
  decodeShareState,
  encodeShareState,
  evaluateSituation,
  getCurriculumSubjects,
  getRegistrationWindowStatus,
  getSemesterNumber,
} from './logic.js';

const STORAGE_KEY = 'hsse_retakes_state_v1';
const THEME_KEY = 'hsse_retakes_theme';

const DEFAULT_STATE = {
  view: 'wizard', // 'wizard' | 'handbook' | 'curriculum'
  step: 1, // 1 | 2 | 3
  programId: 'pi',
  course: 1,
  season: 'fall', // 'fall' | 'spring'
  trackId: '',
  statuses: {}, // { [subjectId]: statusId }
  customSubjects: [], // [{ id, name, type, status }]
  previousDebts: 0,
  sessionOngoing: true,
  receivesScholarship: false,
  medCertDate: '',
  // Для вкладки «Учебные планы»
  curriculumProgramId: 'pi',
  curriculumCourse: 1,
};

let state = loadInitialState();

const appRoot = document.getElementById('app-root');
const toastEl = document.getElementById('toast');
const themeBtn = document.getElementById('theme-toggle');
const themeBtnLabel = document.getElementById('theme-toggle-label');
const brandHomeBtn = document.getElementById('brand-home-btn');

initTheme();
bindGlobalEvents();
render();

/* ----------------------------- Инициализация ----------------------------- */

function loadInitialState() {
  // 1. Проверяем ссылку с расшаренным состоянием (?s=...)
  const params = new URLSearchParams(window.location.search);
  const shared = params.get('s');
  if (shared) {
    const parsed = decodeShareState(shared);
    if (parsed && parsed.programId && PROGRAMS[parsed.programId]) {
      return {
        ...DEFAULT_STATE,
        ...parsed,
        view: 'wizard',
        step: parsed.step || 3,
      };
    }
  }

  // 2. Иначе пробуем localStorage
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved && saved.programId && PROGRAMS[saved.programId]) {
        return { ...DEFAULT_STATE, ...saved };
      }
    }
  } catch {
    // ignore storage errors
  }

  return { ...DEFAULT_STATE };
}

function persistState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

function initTheme() {
  let theme = null;
  try {
    theme = localStorage.getItem(THEME_KEY);
  } catch {
    // ignore
  }
  if (!theme) {
    theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  }
  applyTheme(theme);
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  if (themeBtnLabel) {
    themeBtnLabel.textContent = theme === 'dark' ? 'Светлая' : 'Тёмная';
  }
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // ignore
  }
}

function bindGlobalEvents() {
  themeBtn?.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    applyTheme(current === 'dark' ? 'light' : 'dark');
  });

  brandHomeBtn?.addEventListener('click', () => {
    state.view = 'wizard';
    state.step = 1;
    persistState();
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  document.querySelectorAll('.nav-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      state.view = tab.dataset.view;
      persistState();
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
}

function showToast(message) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add('is-visible');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    toastEl.classList.remove('is-visible');
  }, 2600);
}

/* ----------------------------- Хелперы данных ----------------------------- */

function getActiveSubjectsWithStatus() {
  const base = getCurriculumSubjects({
    programId: state.programId,
    course: state.course,
    season: state.season,
    trackId: state.trackId,
  }).map((subj) => ({
    ...subj,
    status: state.statuses[subj.id] || 'ok',
  }));

  const custom = (state.customSubjects || []).map((subj) => ({
    ...subj,
    isCustom: true,
    status: subj.status || 'ok',
  }));

  return [...base, ...custom];
}

function getCurrentEvaluation() {
  return evaluateSituation({
    subjects: getActiveSubjectsWithStatus(),
    previousDebts: state.previousDebts,
    season: state.season,
    sessionOngoing: state.sessionOngoing,
    receivesScholarship: state.receivesScholarship,
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* ------------------------------- Рендеринг ------------------------------- */

function render() {
  document.querySelectorAll('.nav-tab').forEach((tab) => {
    tab.classList.toggle('is-active', tab.dataset.view === state.view);
  });

  if (state.view === 'handbook') {
    appRoot.innerHTML = renderHandbookView();
    bindHandbookEvents();
    return;
  }

  if (state.view === 'curriculum') {
    appRoot.innerHTML = renderCurriculumView();
    bindCurriculumEvents();
    return;
  }

  appRoot.innerHTML = renderWizardView();
  bindWizardEvents();
}

function renderWizardView() {
  const program = PROGRAMS[state.programId] || PROGRAMS.pi;
  const semNum = getSemesterNumber(state.course, state.season);

  const heroHtml = `
    <section class="hero">
      <span class="hero-eyebrow">Высшая школа программной инженерии МФТИ</span>
      <h1>Пересдачи в ВШПИ</h1>
      <p>Выбери программу, курс, семестр и проблемные предметы — сразу получишь вердикт по правилам ВШПИ МФТИ и чёткий план, что делать дальше.</p>
    </section>
  `;

  const stepperHtml = `
    <div class="stepper" role="tablist" aria-label="Шаги навигатора">
      <button type="button" class="step-pill ${state.step === 1 ? 'is-active' : state.step > 1 ? 'is-done' : ''}" data-go-step="1">
        <span class="step-num">${state.step > 1 ? '✓' : '1'}</span>
        <span class="step-meta">
          <strong>Курс и семестр</strong>
          <small>${escapeHtml(program.shortName)} · ${state.course} курс, ${semNum} сем.</small>
        </span>
      </button>
      <button type="button" class="step-pill ${state.step === 2 ? 'is-active' : state.step > 2 ? 'is-done' : ''}" data-go-step="2">
        <span class="step-num">${state.step > 2 ? '✓' : '2'}</span>
        <span class="step-meta">
          <strong>Предметы и долги</strong>
          <small>Отметь неуды, неявки и практику</small>
        </span>
      </button>
      <button type="button" class="step-pill ${state.step === 3 ? 'is-active' : ''}" data-go-step="3">
        <span class="step-num">3</span>
        <span class="step-meta">
          <strong>Вердикт и план</strong>
          <small>Что грозит и куда бежать</small>
        </span>
      </button>
    </div>
  `;

  let bodyHtml = '';
  if (state.step === 1) bodyHtml = renderStep1();
  else if (state.step === 2) bodyHtml = renderStep2();
  else bodyHtml = renderStep3();

  return heroHtml + stepperHtml + bodyHtml;
}

function renderStep1() {
  const program = PROGRAMS[state.programId] || PROGRAMS.pi;
  const showTracks = program.tracks.length > 0 && state.course >= program.tracksFromCourse;
  const fallSem = getSemesterNumber(state.course, 'fall');
  const springSem = getSemesterNumber(state.course, 'spring');
  const currentSubjectsCount = getCurriculumSubjects({
    programId: state.programId,
    course: state.course,
    season: state.season,
    trackId: state.trackId,
  }).length;

  return `
    <div class="rules-strip">
      <div class="rule-mini">
        <strong>Максимум ${RULES.maxDebts} пересдачи</strong>
        <span>Более ${RULES.maxDebts} долгов на конец сессии — отчисление. Факультативы не считаются.</span>
      </div>
      <div class="rule-mini is-critical">
        <strong>Проектный практикум = без пересдачи</strong>
        <span>Задолженность по практике (проекту) ведёт к отчислению без права пересдачи.</span>
      </div>
      <div class="rule-mini">
        <strong>2 попытки и запись пн–ср</strong>
        <span>2-я попытка — комиссия (от 2 преподавателей). Запись в ЛК с пн по ср на следующую неделю.</span>
      </div>
    </div>

    <section class="card">
      <h2 class="card-title">1. Выбери образовательную программу ВШПИ</h2>
      <p class="card-subtitle">Подтянем дисциплины из учебного плана с hsse.mipt.ru (любые элективы потом можно добавить вручную).</p>

      <span class="section-label">Программа обучения</span>
      <div class="grid-3">
        ${Object.values(PROGRAMS)
          .map(
            (p) => `
            <button
              type="button"
              class="choice-card ${state.programId === p.id ? 'is-selected' : ''}"
              data-select-program="${p.id}"
            >
              <div class="choice-card-top">
                <span class="badge badge-exam">${escapeHtml(p.code)}</span>
                <span class="badge">${escapeHtml(p.shortName)}</span>
              </div>
              <strong>${escapeHtml(p.name)}</strong>
              <p>${escapeHtml(p.level)} · Партнёры: ${escapeHtml(p.partners)}</p>
            </button>
          `
          )
          .join('')}
      </div>

      <div style="margin-top: 22px;">
        <span class="section-label">Курс</span>
        <div class="${program.courses.length === 2 ? 'grid-2' : 'grid-4'}">
          ${program.courses
            .map(
              (c) => `
              <button
                type="button"
                class="pill-btn ${state.course === c ? 'is-selected' : ''}"
                data-select-course="${c}"
              >
                ${c} курс
                <small>${c * 2 - 1}–${c * 2} семестры</small>
              </button>
            `
            )
            .join('')}
        </div>
      </div>

      <div style="margin-top: 22px;">
        <span class="section-label">Семестр / сессия</span>
        <div class="grid-2">
          <button
            type="button"
            class="pill-btn ${state.season === 'fall' ? 'is-selected' : ''}"
            data-select-season="fall"
          >
            ${fallSem} семестр (осень · зимняя сессия)
            <small>Пересдачи: ${escapeHtml(RULES.winterRetakePeriod.label)}</small>
          </button>
          <button
            type="button"
            class="pill-btn ${state.season === 'spring' ? 'is-selected' : ''}"
            data-select-season="spring"
          >
            ${springSem} семестр (весна · летняя сессия)
            <small>Пересдачи: ${escapeHtml(RULES.summerRetakePeriod.label)}</small>
          </button>
        </div>
      </div>

      ${
        showTracks
          ? `
        <div style="margin-top: 22px;">
          <span class="section-label">Трек специализации (опционально)</span>
          <div class="grid-2">
            <button
              type="button"
              class="pill-btn ${!state.trackId ? 'is-selected' : ''}"
              data-select-track=""
            >
              Общий план (без привязки к треку)
            </button>
            ${program.tracks
              .map(
                (t) => `
                <button
                  type="button"
                  class="pill-btn ${state.trackId === t.id ? 'is-selected' : ''}"
                  data-select-track="${t.id}"
                >
                  ${escapeHtml(t.name)}
                </button>
              `
              )
              .join('')}
          </div>
        </div>
      `
          : ''
      }

      <div class="actions-bar">
        <span style="font-size: 14px; color: var(--text-muted);">
          В учебном плане загружено дисциплин: <strong>${currentSubjectsCount}</strong>
        </span>
        <button type="button" class="btn btn-primary" data-go-step="2">
          Перейти к предметам →
        </button>
      </div>
    </section>
  `;
}

function renderStep2() {
  const subjects = getActiveSubjectsWithStatus();
  const evalRes = getCurrentEvaluation();
  const program = PROGRAMS[state.programId] || PROGRAMS.pi;
  const semNum = getSemesterNumber(state.course, state.season);

  const dotsHtml = [1, 2, 3]
    .map((idx) => {
      let cls = 'meter-dot';
      if (evalRes.totalDebts >= idx) {
        if (evalRes.totalDebts > RULES.maxDebts) cls += ' is-critical';
        else if (evalRes.totalDebts === RULES.maxDebts) cls += ' is-danger';
        else cls += ' is-filled';
      }
      return `<span class="${cls}"></span>`;
    })
    .join('');

  return `
    <div class="live-bar" data-severity="${evalRes.severity}">
      <div class="live-metrics">
        <div class="debt-meter" title="Лимит академических задолженностей на конец сессии: 3">
          <div class="meter-dots">${dotsHtml}</div>
          <strong>${evalRes.totalDebts} / ${RULES.maxDebts}</strong>
        </div>
        <div class="live-status-text">
          <strong>${escapeHtml(evalRes.headline)}</strong>
          <small>${escapeHtml(program.shortName)} · ${state.course} курс, ${semNum} семестр</small>
        </div>
      </div>
      <button type="button" class="btn btn-primary" data-go-step="3">
        Разобрать ситуацию →
      </button>
    </div>

    <section class="card">
      <h2 class="card-title">2. Отметь проблемные предметы</h2>
      <p class="card-subtitle">
        Оставь «Сдано / норм» у закрытых предметов, а для проблемных выбери статус. Сразу видно, что будет на конец сессии.
      </p>

      <div class="quick-presets">
        <button type="button" class="chip-btn" id="preset-clear">Сбросить все статусы</button>
        <button type="button" class="chip-btn" id="preset-one-fail">Пример: 1 неуд</button>
        <button type="button" class="chip-btn" id="preset-practice">Пример: завал практикума</button>
        <button type="button" class="chip-btn" id="preset-excused">Пример: заболел (справка)</button>
      </div>

      <div class="subject-list">
        ${subjects.map((subj) => renderSubjectRow(subj)).join('')}
      </div>

      <form class="custom-form" id="add-custom-form">
        <input
          type="text"
          class="text-input"
          id="custom-subject-name"
          placeholder="Добавить свой предмет, электив или факультатив..."
          maxlength="120"
          required
        />
        <select class="text-input" id="custom-subject-type" aria-label="Тип дисциплины">
          <option value="exam">Экзамен</option>
          <option value="credit">Зачёт / дифзачёт</option>
          <option value="practice">Проектный практикум / практика</option>
          <option value="elective">Факультатив (не идёт в долги)</option>
        </select>
        <button type="submit" class="btn btn-secondary">+ Добавить</button>
      </form>
    </section>

    <section class="card">
      <h2 class="card-title">Дополнительные обстоятельства</h2>
      <p class="card-subtitle">Влияют на общий счётчик долгов и рекомендации по срочным шагам.</p>

      <div class="options-grid">
        <div class="option-box">
          <span style="font-size: 14px; font-weight: 600;">Непогашенные долги с прошлых семестров</span>
          <div class="counter-control">
            <button type="button" class="counter-btn" id="prev-debt-minus" aria-label="Уменьшить">−</button>
            <span class="counter-val">${state.previousDebts}</span>
            <button type="button" class="counter-btn" id="prev-debt-plus" aria-label="Увеличить">+</button>
          </div>
          <small style="color: var(--text-subtle); font-size: 12px;">Суммируются с текущими в лимит 3 долга</small>
        </div>

        <div class="option-box">
          <label>
            <input type="checkbox" id="opt-session-ongoing" ${state.sessionOngoing ? 'checked' : ''} />
            <span>Основная сессия ещё не закончилась</span>
          </label>
          <small style="color: var(--text-subtle); font-size: 12px;">Если да — подскажем, сколько предметов нужно закрыть до финала сессии</small>
        </div>

        <div class="option-box">
          <label>
            <input type="checkbox" id="opt-scholarship" ${state.receivesScholarship ? 'checked' : ''} />
            <span>Получаю стипендию (ГАС / выплаты)</span>
          </label>
          <small style="color: var(--text-subtle); font-size: 12px;">Добавим блок о последствиях для стипендии</small>
        </div>
      </div>

      <div class="actions-bar">
        <button type="button" class="btn btn-secondary" data-go-step="1">← Назад к курсу</button>
        <button type="button" class="btn btn-primary" data-go-step="3">Показать вердикт и план →</button>
      </div>
    </section>
  `;
}

function renderSubjectRow(subj) {
  const typeMeta = SUBJECT_TYPES[subj.type] || SUBJECT_TYPES.exam;
  const isPractice = subj.type === 'practice' || subj.type === 'gia';
  const status = subj.status || 'ok';

  let rowClass = 'subject-row';
  if (isPractice) rowClass += ' is-practice';
  if (status === 'excused_absence') rowClass += ' has-excused';
  else if (
    status === 'failed_commission' ||
    (isPractice && status !== 'ok')
  ) {
    rowClass += ' has-critical';
  } else if (status !== 'ok' && typeMeta.countsAsDebt) {
    rowClass += ' has-issue';
  }

  let typeBadgeClass = 'badge';
  if (subj.type === 'exam') typeBadgeClass += ' badge-exam';
  else if (isPractice) typeBadgeClass += ' badge-practice';
  else if (subj.type === 'elective') typeBadgeClass += ' badge-elective';

  const warningText =
    subj.type === 'practice'
      ? '<span class="badge badge-critical">Без права пересдачи</span>'
      : subj.type === 'elective'
      ? '<span class="badge badge-elective">Не идёт в лимит долгов</span>'
      : '';

  return `
    <div class="${rowClass}">
      <div class="subject-info">
        <span class="subject-name">${escapeHtml(subj.name)}</span>
        <div class="subject-badges">
          <span class="${typeBadgeClass}">${escapeHtml(typeMeta.label)}</span>
          ${warningText}
          ${subj.isCustom ? '<span class="badge">Свой предмет</span>' : ''}
        </div>
      </div>

      <div class="subject-controls">
        <select
          class="status-select"
          data-subject-status="${escapeHtml(subj.id)}"
          data-is-custom="${subj.isCustom ? '1' : '0'}"
          aria-label="Статус по предмету ${escapeHtml(subj.name)}"
        >
          ${SUBJECT_STATUSES.map((st) => {
            if (isPractice && (st.id === 'commission' || st.id === 'failed_commission')) {
              return '';
            }
            return `<option value="${st.id}" ${status === st.id ? 'selected' : ''}>${escapeHtml(st.label)}</option>`;
          }).join('')}
        </select>

        ${
          subj.isCustom
            ? `<button type="button" class="icon-btn" data-remove-custom="${escapeHtml(subj.id)}" title="Удалить предмет" aria-label="Удалить предмет">×</button>`
            : ''
        }
      </div>
    </div>
  `;
}

function renderStep3() {
  const evalRes = getCurrentEvaluation();
  const program = PROGRAMS[state.programId] || PROGRAMS.pi;
  const semNum = getSemesterNumber(state.course, state.season);
  const regWindow = getRegistrationWindowStatus(new Date());
  const medDeadline = calculateMedicalCertDeadline(state.medCertDate);

  const kickerMap = {
    ok: 'Всё спокойно',
    info: 'Нужно оформить документы',
    warn: 'Допуск к пересдачам',
    danger: 'Опасная зона · на грани',
    critical: 'Критическая ситуация · отчисление',
  };

  const practiceOk = !evalRes.subjectBreakdown.some(
    (s) => s.type === 'practice' || s.type === 'gia'
  );

  return `
    <section class="verdict-hero" data-severity="${evalRes.severity}">
      <span class="verdict-kicker">${kickerMap[evalRes.severity] || 'Результат'}</span>
      <h2>${escapeHtml(evalRes.headline)}</h2>
      <p>${escapeHtml(evalRes.subheadline)}</p>

      <div class="stats-grid">
        <div class="stat-box">
          <small>Академических долгов</small>
          <strong>${evalRes.totalDebts} из ${evalRes.maxDebts}</strong>
        </div>
        <div class="stat-box">
          <small>Проектный практикум</small>
          <strong>${practiceOk ? 'Без неудов' : 'Завал (отчисление)'}</strong>
        </div>
        <div class="stat-box">
          <small>Период пересдач</small>
          <strong>${escapeHtml(evalRes.retakePeriod.label)}</strong>
        </div>
        <div class="stat-box">
          <small>Программа и семестр</small>
          <strong>${escapeHtml(program.shortName)} · ${semNum} сем.</strong>
        </div>
      </div>
    </section>

    ${
      evalRes.expulsionReasons.length > 0
        ? `
      <section class="card" style="border-color: var(--critical-border);">
        <h3 class="card-title" style="color: var(--critical);">Основания для отчисления</h3>
        <ul style="margin: 8px 0 0; padding-left: 20px; color: var(--text);">
          ${evalRes.expulsionReasons.map((r) => `<li style="margin-bottom: 6px;">${escapeHtml(r)}</li>`).join('')}
        </ul>
      </section>
    `
        : ''
    }

    <section class="card">
      <h3 class="card-title">Что делать дальше — пошаговый план</h3>
      <p class="card-subtitle">Собрано по правилам ВШПИ МФТИ и Положению о промежуточной аттестации.</p>

      <div class="steps-list">
        ${evalRes.steps
          .map((step) => {
            const badgeLabels = {
              urgent: ['Срочно', 'badge-critical'],
              high: ['Важно', 'badge-warn'],
              normal: ['Не забудь', 'badge-exam'],
              info: ['На заметку', 'badge-info'],
              ok: ['Всё хорошо', 'badge-elective'],
            };
            const [label, cls] = badgeLabels[step.priority] || ['Шаг', 'badge'];
            return `
              <div class="step-card" data-priority="${step.priority}">
                <div class="step-card-header">
                  <span class="badge ${cls}">${label}</span>
                  <strong>${escapeHtml(step.title)}</strong>
                </div>
                <p>${escapeHtml(step.detail)}</p>
              </div>
            `;
          })
          .join('')}
      </div>
    </section>

    ${
      evalRes.subjectBreakdown.length > 0 || evalRes.excusedAbsences.length > 0
        ? `
      <section class="card">
        <h3 class="card-title">Разбор по отмеченным предметам</h3>
        <p class="card-subtitle">Сколько попыток осталось и какой статус у каждой дисциплины.</p>

        ${evalRes.subjectBreakdown
          .map((item) => {
            const st = SUBJECT_STATUSES.find((x) => x.id === item.status);
            const attemptBadge =
              item.attemptsLeft === 0
                ? '<span class="badge badge-critical">0 попыток</span>'
                : item.attemptsLeft === 1
                ? '<span class="badge badge-danger">1 попытка (комиссия)</span>'
                : '<span class="badge badge-warn">2 попытки (пересдача + комиссия)</span>';
            return `
              <div class="breakdown-item">
                <div class="breakdown-head">
                  <strong>${escapeHtml(item.name)}</strong>
                  <div class="subject-badges">
                    <span class="badge">${escapeHtml(st ? st.shortLabel : item.status)}</span>
                    ${attemptBadge}
                  </div>
                </div>
                <p>${escapeHtml(item.note)}</p>
              </div>
            `;
          })
          .join('')}

        ${evalRes.excusedAbsences
          .map(
            (item) => `
            <div class="breakdown-item" style="border-color: var(--info-border); background: var(--info-bg);">
              <div class="breakdown-head">
                <strong>${escapeHtml(item.name)}</strong>
                <span class="badge badge-info">Уважительная неявка (не долг после справки)</span>
              </div>
              <p>Принеси заявление на уважительную неявку и справку в дирекцию ВШПИ не позднее 3 рабочих дней после её закрытия.</p>
            </div>
          `
          )
          .join('')}
      </section>
    `
        : ''
    }

    <section class="card">
      <h3 class="card-title">Полезные калькуляторы сроков</h3>
      <div class="grid-2">
        <div class="tool-box">
          <h3>Окно записи на пересдачу в ЛК</h3>
          <p>Запись открыта строго <strong>с понедельника по среду</strong> на следующую неделю.</p>
          <div class="deadline-result" style="margin-top: 0; ${
            regWindow.isOpen
              ? 'background: var(--ok-bg); border-color: var(--ok-border);'
              : 'background: var(--warn-bg); border-color: var(--warn-border);'
          }">
            <strong>${escapeHtml(regWindow.title)}</strong><br />
            <span>${escapeHtml(regWindow.detail)}</span>
          </div>
        </div>

        <div class="tool-box">
          <h3>Дедлайн сдачи медсправки (+3 рабочих дня)</h3>
          <p>Укажи дату выдачи/закрытия справки, чтобы не просрочить подачу в дирекцию.</p>
          <div class="inline-date-row">
            <input type="date" class="text-input" id="med-cert-date" value="${escapeHtml(state.medCertDate)}" />
          </div>
          ${
            medDeadline
              ? `<div class="deadline-result">Крайний срок сдачи справки (без учёта праздников): <strong>${escapeHtml(medDeadline.formatted)}</strong></div>`
              : ''
          }
        </div>
      </div>
    </section>

    <section class="card">
      <h3 class="card-title">Куда писать и идти (контакты)</h3>
      <div class="contact-grid">
        <div class="contact-card">
          <h3>${escapeHtml(CONTACTS.hsseDirectorate.name)}</h3>
          <ul>
            <li>Адрес: ${escapeHtml(CONTACTS.hsseDirectorate.address)}</li>
            <li>Почта: <a href="mailto:${CONTACTS.hsseDirectorate.email}">${CONTACTS.hsseDirectorate.email}</a></li>
            <li>Телефон: <a href="tel:+74987139227">${CONTACTS.hsseDirectorate.phone}</a></li>
            <li>Сайт: <a href="${CONTACTS.hsseDirectorate.site}" target="_blank" rel="noopener noreferrer">hsse.mipt.ru</a></li>
          </ul>
        </div>
        <div class="contact-card">
          <h3>${escapeHtml(CONTACTS.eduAdmin.name)}</h3>
          <ul>
            <li>Адрес: ${escapeHtml(CONTACTS.eduAdmin.address)}</li>
            <li>Почта: <a href="mailto:${CONTACTS.eduAdmin.email}">${CONTACTS.eduAdmin.email}</a></li>
            <li>Телефон: <a href="tel:+74987446588">${CONTACTS.eduAdmin.phone}</a></li>
            <li>Порядок кафедр: <a href="${CONTACTS.links.departments}" target="_blank" rel="noopener noreferrer">mipt.ru/institute-departments</a></li>
          </ul>
        </div>
      </div>

      <div class="actions-bar">
        <div style="display: flex; gap: 10px; flex-wrap: wrap;">
          <button type="button" class="btn btn-secondary" data-go-step="2">← Изменить предметы</button>
          <button type="button" class="btn btn-ghost" id="btn-reset-all">Начать заново</button>
        </div>
        <button type="button" class="btn btn-primary" id="btn-copy-share">Скопировать ссылку на расклад</button>
      </div>
    </section>
  `;
}

function renderHandbookView() {
  const regWindow = getRegistrationWindowStatus(new Date());
  const medDeadline = calculateMedicalCertDeadline(state.medCertDate);

  return `
    <section class="hero">
      <span class="hero-eyebrow">Официальная памятка к сессии</span>
      <h1>Правила сессии и пересдач ВШПИ МФТИ</h1>
      <p>Выжимка из письма дирекции ВШПИ и Положения о текущем контроле успеваемости и промежуточной аттестации МФТИ — без воды.</p>
    </section>

    <div class="handbook-grid" style="margin-bottom: 18px;">
      ${HANDBOOK_SECTIONS.map(
        (sec) => `
        <article class="handbook-card">
          <span class="badge ${sec.id === 'practice' ? 'badge-critical' : 'badge-exam'}">${escapeHtml(sec.badge)}</span>
          <h3>${escapeHtml(sec.title)}</h3>
          ${sec.body.map((p) => `<p>${escapeHtml(p)}</p>`).join('')}
        </article>
      `
      ).join('')}
    </div>

    <section class="card">
      <h2 class="card-title">Быстрые инструменты</h2>
      <div class="grid-2">
        <div class="tool-box">
          <h3>Статус окна записи в ЛК прямо сейчас</h3>
          <p>Запись на пересдачи открыта с понедельника по среду на следующую неделю.</p>
          <div class="deadline-result" style="margin-top: 0; ${
            regWindow.isOpen
              ? 'background: var(--ok-bg); border-color: var(--ok-border);'
              : 'background: var(--warn-bg); border-color: var(--warn-border);'
          }">
            <strong>${escapeHtml(regWindow.title)}</strong><br />
            <span>${escapeHtml(regWindow.detail)}</span>
          </div>
        </div>

        <div class="tool-box">
          <h3>Калькулятор дедлайна медсправки</h3>
          <p>Справка подаётся в дирекцию не позднее 3 рабочих дней после закрытия.</p>
          <input type="date" class="text-input" id="med-cert-date" value="${escapeHtml(state.medCertDate)}" />
          ${
            medDeadline
              ? `<div class="deadline-result">Крайний срок (без праздников): <strong>${escapeHtml(medDeadline.formatted)}</strong></div>`
              : ''
          }
        </div>
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">Контакты и официальные документы</h2>
      <div class="contact-grid">
        <div class="contact-card">
          <h3>${escapeHtml(CONTACTS.hsseDirectorate.name)}</h3>
          <ul>
            <li>${escapeHtml(CONTACTS.hsseDirectorate.address)}</li>
            <li><a href="mailto:${CONTACTS.hsseDirectorate.email}">${CONTACTS.hsseDirectorate.email}</a></li>
            <li><a href="tel:+74987139227">${CONTACTS.hsseDirectorate.phone}</a></li>
            <li><a href="${CONTACTS.hsseDirectorate.site}" target="_blank" rel="noopener noreferrer">Официальный сайт ВШПИ</a></li>
          </ul>
        </div>
        <div class="contact-card">
          <h3>${escapeHtml(CONTACTS.eduAdmin.name)}</h3>
          <ul>
            <li>${escapeHtml(CONTACTS.eduAdmin.address)}</li>
            <li><a href="mailto:${CONTACTS.eduAdmin.email}">${CONTACTS.eduAdmin.email}</a></li>
            <li><a href="tel:+74987446588">${CONTACTS.eduAdmin.phone}</a></li>
            <li><a href="${CONTACTS.links.regulationPdf}" target="_blank" rel="noopener noreferrer">Положение о промежуточной аттестации (PDF)</a></li>
            <li><a href="${CONTACTS.links.departments}" target="_blank" rel="noopener noreferrer">Страницы кафедр МФТИ</a></li>
          </ul>
        </div>
      </div>
    </section>
  `;
}

function renderCurriculumView() {
  const prog = PROGRAMS[state.curriculumProgramId] || PROGRAMS.pi;
  const course = prog.courses.includes(state.curriculumCourse) ? state.curriculumCourse : 1;
  const fallSem = getSemesterNumber(course, 'fall');
  const springSem = getSemesterNumber(course, 'spring');
  const fallSubjects = prog.semesters[fallSem] || [];
  const springSubjects = prog.semesters[springSem] || [];

  const renderTable = (title, list) => `
    <section class="card">
      <h3 class="card-title">${escapeHtml(title)}</h3>
      <table class="curriculum-table">
        <thead>
          <tr>
            <th>Дисциплина</th>
            <th>Тип</th>
            <th>Правило пересдачи</th>
          </tr>
        </thead>
        <tbody>
          ${list
            .map((s) => {
              const typeMeta = SUBJECT_TYPES[s.type] || SUBJECT_TYPES.exam;
              const isPractice = s.type === 'practice' || s.type === 'gia';
              const ruleCell = isPractice
                ? '<span class="badge badge-critical">Отчисление без пересдачи</span>'
                : s.type === 'elective'
                ? '<span class="badge badge-elective">Не идёт в лимит долгов</span>'
                : '<span class="badge">До 2 попыток (в лимите 3 долгов)</span>';
              return `
                <tr>
                  <td><strong>${escapeHtml(s.name)}</strong></td>
                  <td><span class="badge ${s.type === 'exam' ? 'badge-exam' : isPractice ? 'badge-practice' : ''}">${escapeHtml(typeMeta.label)}</span></td>
                  <td>${ruleCell}</td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>
    </section>
  `;

  return `
    <section class="hero">
      <span class="hero-eyebrow">Данные с hsse.mipt.ru</span>
      <h1>Учебные планы ВШПИ МФТИ</h1>
      <p>Дисциплины по программам, курсам и семестрам с пометкой, где есть право пересдачи, а где завал сразу ведёт к отчислению.</p>
    </section>

    <section class="card">
      <span class="section-label">Программа</span>
      <div class="grid-3" style="margin-bottom: 18px;">
        ${Object.values(PROGRAMS)
          .map(
            (p) => `
            <button
              type="button"
              class="choice-card ${prog.id === p.id ? 'is-selected' : ''}"
              data-curr-program="${p.id}"
            >
              <span class="badge badge-exam" style="align-self: flex-start;">${escapeHtml(p.code)}</span>
              <strong>${escapeHtml(p.name)}</strong>
              <p>${escapeHtml(p.partners)}</p>
            </button>
          `
          )
          .join('')}
      </div>

      <span class="section-label">Курс</span>
      <div class="${prog.courses.length === 2 ? 'grid-2' : 'grid-4'}">
        ${prog.courses
          .map(
            (c) => `
            <button
              type="button"
              class="pill-btn ${course === c ? 'is-selected' : ''}"
              data-curr-course="${c}"
            >
              ${c} курс (${c * 2 - 1}–${c * 2} сем.)
            </button>
          `
          )
          .join('')}
      </div>

      <p style="margin: 14px 0 0; font-size: 13px; color: var(--text-subtle);">
        Официальная страница программы:
        <a href="${prog.url}" target="_blank" rel="noopener noreferrer">${prog.url}</a>.
        Точный набор элективов может отличаться в зависимости от года набора и трека.
      </p>
    </section>

    ${renderTable(`${course} курс · ${fallSem} семестр (осень)`, fallSubjects)}
    ${renderTable(`${course} курс · ${springSem} семестр (весна)`, springSubjects)}
  `;
}

/* ----------------------------- Обработчики ----------------------------- */

function bindWizardEvents() {
  // Навигация по шагам
  appRoot.querySelectorAll('[data-go-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.step = Number(btn.dataset.goStep);
      persistState();
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  // Шаг 1: программа, курс, семестр, трек
  appRoot.querySelectorAll('[data-select-program]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextProgId = btn.dataset.selectProgram;
      state.programId = nextProgId;
      const prog = PROGRAMS[nextProgId];
      if (!prog.courses.includes(state.course)) {
        state.course = prog.courses[0];
      }
      state.trackId = '';
      persistState();
      render();
    });
  });

  appRoot.querySelectorAll('[data-select-course]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.course = Number(btn.dataset.selectCourse);
      const prog = PROGRAMS[state.programId];
      if (state.course < prog.tracksFromCourse) {
        state.trackId = '';
      }
      persistState();
      render();
    });
  });

  appRoot.querySelectorAll('[data-select-season]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.season = btn.dataset.selectSeason;
      persistState();
      render();
    });
  });

  appRoot.querySelectorAll('[data-select-track]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.trackId = btn.dataset.selectTrack;
      persistState();
      render();
    });
  });

  // Шаг 2: изменение статусов предметов
  appRoot.querySelectorAll('[data-subject-status]').forEach((select) => {
    select.addEventListener('change', () => {
      const id = select.dataset.subjectStatus;
      const isCustom = select.dataset.isCustom === '1';
      const val = select.value;

      if (isCustom) {
        state.customSubjects = state.customSubjects.map((s) =>
          s.id === id ? { ...s, status: val } : s
        );
      } else {
        if (val === 'ok') delete state.statuses[id];
        else state.statuses[id] = val;
      }

      persistState();
      render();
    });
  });

  // Удаление пользовательского предмета
  appRoot.querySelectorAll('[data-remove-custom]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.removeCustom;
      state.customSubjects = state.customSubjects.filter((s) => s.id !== id);
      persistState();
      render();
    });
  });

  // Добавление пользовательского предмета
  const customForm = document.getElementById('add-custom-form');
  customForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const nameInput = document.getElementById('custom-subject-name');
    const typeSelect = document.getElementById('custom-subject-type');
    const name = nameInput.value.trim();
    if (!name) return;

    state.customSubjects.push({
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      type: typeSelect.value,
      status: 'fail',
    });

    persistState();
    render();
    showToast(`Добавлен предмет «${name}»`);
  });

  // Пресеты на Шаге 2
  document.getElementById('preset-clear')?.addEventListener('click', () => {
    state.statuses = {};
    state.customSubjects = state.customSubjects.map((s) => ({ ...s, status: 'ok' }));
    state.previousDebts = 0;
    persistState();
    render();
    showToast('Статусы сброшены');
  });

  document.getElementById('preset-one-fail')?.addEventListener('click', () => {
    const list = getCurriculumSubjects({
      programId: state.programId,
      course: state.course,
      season: state.season,
      trackId: state.trackId,
    });
    const firstExam = list.find((s) => s.type === 'exam') || list[0];
    state.statuses = firstExam ? { [firstExam.id]: 'fail' } : {};
    state.previousDebts = 0;
    persistState();
    render();
  });

  document.getElementById('preset-practice')?.addEventListener('click', () => {
    const list = getCurriculumSubjects({
      programId: state.programId,
      course: state.course,
      season: state.season,
      trackId: state.trackId,
    });
    const practice = list.find((s) => s.type === 'practice');
    state.statuses = practice ? { [practice.id]: 'fail' } : {};
    persistState();
    render();
  });

  document.getElementById('preset-excused')?.addEventListener('click', () => {
    const list = getCurriculumSubjects({
      programId: state.programId,
      course: state.course,
      season: state.season,
      trackId: state.trackId,
    });
    const firstExam = list.find((s) => s.type === 'exam') || list[0];
    state.statuses = firstExam ? { [firstExam.id]: 'excused_absence' } : {};
    state.previousDebts = 0;
    persistState();
    render();
  });

  // Доп. обстоятельства
  document.getElementById('prev-debt-minus')?.addEventListener('click', () => {
    state.previousDebts = Math.max(0, state.previousDebts - 1);
    persistState();
    render();
  });

  document.getElementById('prev-debt-plus')?.addEventListener('click', () => {
    state.previousDebts = Math.min(10, state.previousDebts + 1);
    persistState();
    render();
  });

  document.getElementById('opt-session-ongoing')?.addEventListener('change', (e) => {
    state.sessionOngoing = e.target.checked;
    persistState();
    render();
  });

  document.getElementById('opt-scholarship')?.addEventListener('change', (e) => {
    state.receivesScholarship = e.target.checked;
    persistState();
    render();
  });

  // Шаг 3: дата справки, сброс, шаринг
  document.getElementById('med-cert-date')?.addEventListener('change', (e) => {
    state.medCertDate = e.target.value;
    persistState();
    render();
  });

  document.getElementById('btn-reset-all')?.addEventListener('click', () => {
    state = { ...DEFAULT_STATE };
    persistState();
    window.history.replaceState({}, '', window.location.pathname);
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  document.getElementById('btn-copy-share')?.addEventListener('click', async () => {
    const payload = {
      programId: state.programId,
      course: state.course,
      season: state.season,
      trackId: state.trackId,
      statuses: state.statuses,
      customSubjects: state.customSubjects,
      previousDebts: state.previousDebts,
      sessionOngoing: state.sessionOngoing,
      receivesScholarship: state.receivesScholarship,
      step: 3,
    };
    const encoded = encodeShareState(payload);
    const url = `${window.location.origin}${window.location.pathname}?s=${encoded}`;

    try {
      await navigator.clipboard.writeText(url);
      showToast('Ссылка скопирована в буфер обмена');
    } catch {
      window.history.replaceState({}, '', `?s=${encoded}`);
      showToast('Ссылка обновлена в адресной строке');
    }
  });
}

function bindHandbookEvents() {
  document.getElementById('med-cert-date')?.addEventListener('change', (e) => {
    state.medCertDate = e.target.value;
    persistState();
    render();
  });
}

function bindCurriculumEvents() {
  appRoot.querySelectorAll('[data-curr-program]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.curriculumProgramId = btn.dataset.currProgram;
      const prog = PROGRAMS[state.curriculumProgramId];
      if (!prog.courses.includes(state.curriculumCourse)) {
        state.curriculumCourse = prog.courses[0];
      }
      persistState();
      render();
    });
  });

  appRoot.querySelectorAll('[data-curr-course]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.curriculumCourse = Number(btn.dataset.currCourse);
      persistState();
      render();
    });
  });
}
