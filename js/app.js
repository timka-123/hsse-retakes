/**
 * Лёгкий минималистичный UI-контроллер навигатора по пересдачам ВШПИ МФТИ.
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

const STORAGE_KEY = 'hsse_retakes_state_v2';
const THEME_KEY = 'hsse_retakes_theme';

const DEFAULT_STATE = {
  view: 'wizard', // 'wizard' | 'handbook' | 'curriculum'
  step: 1, // 1 | 2 | 3
  programId: 'pi',
  course: 1,
  season: 'fall',
  trackId: '',
  statuses: {},
  customSubjects: [],
  previousDebts: 0,
  sessionOngoing: true,
  receivesScholarship: false,
  medCertDate: '',
  detailsOpen: false,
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

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved && saved.programId && PROGRAMS[saved.programId]) {
        return { ...DEFAULT_STATE, ...saved };
      }
    }
  } catch {
    // ignore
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
    themeBtnLabel.textContent = theme === 'dark' ? '☀' : '☾';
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

  document.querySelectorAll('.nav-link').forEach((tab) => {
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
  }, 2400);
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
  document.querySelectorAll('.nav-link').forEach((tab) => {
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

  if (state.step === 1) appRoot.innerHTML = renderStep1();
  else if (state.step === 2) appRoot.innerHTML = renderStep2();
  else appRoot.innerHTML = renderStep3();

  bindWizardEvents();
}

function renderStep1() {
  const program = PROGRAMS[state.programId] || PROGRAMS.pi;
  const showTracks = program.tracks.length > 0 && state.course >= program.tracksFromCourse;
  const fallSem = getSemesterNumber(state.course, 'fall');
  const springSem = getSemesterNumber(state.course, 'spring');

  return `
    <div class="page-head">
      <h1>Пересдачи в ВШПИ</h1>
      <p>Выбери свою программу, курс и семестр, чтобы узнать, что делать дальше.</p>
    </div>

    <div class="field-group">
      <span class="field-label">Программа</span>
      <div class="radio-stack">
        ${Object.values(PROGRAMS)
          .map(
            (p) => `
            <button
              type="button"
              class="radio-item ${state.programId === p.id ? 'is-selected' : ''}"
              data-select-program="${p.id}"
            >
              <span class="radio-item-main">
                <strong>${escapeHtml(p.name)}</strong>
                <small>${escapeHtml(p.level)} · ${escapeHtml(p.partners)}</small>
              </span>
              <span class="radio-dot"></span>
            </button>
          `
          )
          .join('')}
      </div>
    </div>

    <div class="field-group">
      <span class="field-label">Курс</span>
      <div class="segmented">
        ${program.courses
          .map(
            (c) => `
            <button
              type="button"
              class="seg-btn ${state.course === c ? 'is-selected' : ''}"
              data-select-course="${c}"
            >
              ${c} курс
            </button>
          `
          )
          .join('')}
      </div>
    </div>

    <div class="field-group">
      <span class="field-label">Семестр</span>
      <div class="segmented">
        <button
          type="button"
          class="seg-btn ${state.season === 'fall' ? 'is-selected' : ''}"
          data-select-season="fall"
        >
          Осенний (${fallSem} сем.)
        </button>
        <button
          type="button"
          class="seg-btn ${state.season === 'spring' ? 'is-selected' : ''}"
          data-select-season="spring"
        >
          Весенний (${springSem} сем.)
        </button>
      </div>
    </div>

    ${
      showTracks
        ? `
      <div class="field-group">
        <span class="field-label">Трек специализации</span>
        <select class="input" style="width: 100%; background: var(--surface);" id="track-select">
          <option value="" ${!state.trackId ? 'selected' : ''}>Общий план (без трека)</option>
          ${program.tracks
            .map(
              (t) =>
                `<option value="${t.id}" ${state.trackId === t.id ? 'selected' : ''}>${escapeHtml(t.name)}</option>`
            )
            .join('')}
        </select>
      </div>
    `
        : ''
    }

    <div style="margin-top: 28px;">
      <button type="button" class="btn btn-primary btn-full" data-go-step="2">
        Продолжить →
      </button>
    </div>
  `;
}

function renderStep2() {
  const subjects = getActiveSubjectsWithStatus();
  const evalRes = getCurrentEvaluation();
  const program = PROGRAMS[state.programId] || PROGRAMS.pi;
  const semNum = getSemesterNumber(state.course, state.season);

  const hasAnySelection =
    Object.keys(state.statuses).length > 0 ||
    state.customSubjects.length > 0 ||
    state.previousDebts > 0;

  return `
    <div class="page-head">
      <button type="button" class="back-link" data-go-step="1">← ${escapeHtml(program.shortName)}, ${state.course} курс, ${semNum} семестр</button>
      <h1>Отметь проблемные предметы</h1>
      <p>Укажи, где вышел неуд, неявка или комиссия. Остальные оставь как «Сдано».</p>
    </div>

    <div class="status-strip" data-severity="${evalRes.severity}">
      <div class="status-strip-left">
        <span class="status-dot"></span>
        <span>
          <strong>Долгов: ${evalRes.totalDebts} из ${RULES.maxDebts}</strong>
          <span style="color: var(--text-muted);"> · ${escapeHtml(evalRes.headline)}</span>
        </span>
      </div>
      ${
        hasAnySelection
          ? `<button type="button" class="text-btn" id="preset-clear">Сбросить</button>`
          : ''
      }
    </div>

    <div class="list-card">
      ${subjects.map((subj) => renderSubjectItem(subj)).join('')}
    </div>

    <details class="disclosure" id="extra-details" ${state.detailsOpen ? 'open' : ''}>
      <summary>Дополнительно: свой предмет, прошлые долги, стипендия</summary>
      <div class="disclosure-body">
        <form class="inline-add" id="add-custom-form">
          <input
            type="text"
            class="input input-grow"
            id="custom-subject-name"
            placeholder="Название предмета или факультатива"
            maxlength="120"
            required
          />
          <select class="input" id="custom-subject-type">
            <option value="exam">Экзамен</option>
            <option value="credit">Зачёт</option>
            <option value="practice">Практика</option>
            <option value="elective">Факультатив</option>
          </select>
          <button type="submit" class="btn btn-outline">Добавить</button>
        </form>

        <div class="check-row">
          <span>Непогашенные долги с прошлых семестров</span>
          <div class="stepper-mini">
            <button type="button" id="prev-debt-minus">−</button>
            <strong>${state.previousDebts}</strong>
            <button type="button" id="prev-debt-plus">+</button>
          </div>
        </div>

        <div class="check-row">
          <label>
            <input type="checkbox" id="opt-session-ongoing" ${state.sessionOngoing ? 'checked' : ''} />
            <span>Основная сессия ещё продолжается</span>
          </label>
        </div>

        <div class="check-row">
          <label>
            <input type="checkbox" id="opt-scholarship" ${state.receivesScholarship ? 'checked' : ''} />
            <span>Получаю стипендию</span>
          </label>
        </div>
      </div>
    </details>

    <div class="btn-row">
      <button type="button" class="btn btn-outline" data-go-step="1">Назад</button>
      <button type="button" class="btn btn-primary" data-go-step="3">Посмотреть план действий →</button>
    </div>
  `;
}

function renderSubjectItem(subj) {
  const typeMeta = SUBJECT_TYPES[subj.type] || SUBJECT_TYPES.exam;
  const isPractice = subj.type === 'practice' || subj.type === 'gia';
  const status = subj.status || 'ok';

  let itemCls = 'subject-item';
  if (status === 'excused_absence') itemCls += ' is-excused';
  else if (status === 'failed_commission' || (isPractice && status !== 'ok')) itemCls += ' is-critical';
  else if (status !== 'ok' && typeMeta.countsAsDebt) itemCls += ' is-flagged';

  let subNote = escapeHtml(typeMeta.label.toLowerCase());
  if (subj.type === 'practice') {
    subNote += ' · <span class="danger-note">без права пересдачи</span>';
  } else if (subj.type === 'elective') {
    subNote += ' · не идёт в лимит долгов';
  }

  const shortOptionLabels = {
    ok: 'Сдано',
    fail: 'Неуд / незачёт',
    unexcused_absence: 'Неявка (без справки)',
    excused_absence: 'Болел (есть справка)',
    commission: 'Иду на комиссию',
    failed_commission: 'Не сдал комиссию',
  };

  return `
    <div class="${itemCls}">
      <div>
        <div class="subject-title">${escapeHtml(subj.name)}</div>
        <span class="subject-sub">${subNote}</span>
      </div>
      <div class="subject-right">
        <select
          class="clean-select ${status !== 'ok' ? 'is-active' : ''}"
          data-subject-status="${escapeHtml(subj.id)}"
          data-is-custom="${subj.isCustom ? '1' : '0'}"
          aria-label="${escapeHtml(subj.name)}"
        >
          ${SUBJECT_STATUSES.map((st) => {
            if (isPractice && (st.id === 'commission' || st.id === 'failed_commission')) {
              return '';
            }
            const label = shortOptionLabels[st.id] || st.label;
            return `<option value="${st.id}" ${status === st.id ? 'selected' : ''}>${escapeHtml(label)}</option>`;
          }).join('')}
        </select>
        ${
          subj.isCustom
            ? `<button type="button" class="remove-btn" data-remove-custom="${escapeHtml(subj.id)}" title="Удалить">×</button>`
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

  const practiceFailed = evalRes.subjectBreakdown.some(
    (s) => s.type === 'practice' || s.type === 'gia'
  );

  return `
    <div class="page-head">
      <button type="button" class="back-link" data-go-step="2">← Изменить предметы</button>
      <h1>Разбор ситуации</h1>
      <p>${escapeHtml(program.shortName)} · ${state.course} курс, ${semNum} семестр</p>
    </div>

    <div class="verdict-box" data-severity="${evalRes.severity}">
      <h2>${escapeHtml(evalRes.headline)}</h2>
      <p>${escapeHtml(evalRes.subheadline)}</p>
      <div class="verdict-meta">
        <span>Долгов: <strong>${evalRes.totalDebts} из ${evalRes.maxDebts}</strong></span>
        <span>Практикум: <strong>${practiceFailed ? 'завал' : 'ок'}</strong></span>
        <span>Пересдачи: <strong>${escapeHtml(evalRes.retakePeriod.label)}</strong></span>
      </div>
    </div>

    <div class="section-block">
      <h3>Что делать дальше</h3>
      <ul class="clean-steps">
        ${evalRes.steps
          .map(
            (step) => `
            <li>
              <strong>${escapeHtml(step.title)}</strong>
              <span>${escapeHtml(step.detail)}</span>
            </li>
          `
          )
          .join('')}
      </ul>
    </div>

    ${
      evalRes.subjectBreakdown.length > 0 || evalRes.excusedAbsences.length > 0
        ? `
      <div class="section-block">
        <h3>По предметам</h3>
        <ul class="clean-steps">
          ${evalRes.subjectBreakdown
            .map((item) => {
              const attemptsText =
                item.attemptsLeft === 0
                  ? '0 попыток'
                  : item.attemptsLeft === 1
                  ? 'осталась 1 попытка (комиссия)'
                  : '2 попытки (пересдача + комиссия)';
              return `
                <li>
                  <strong>${escapeHtml(item.name)} — ${attemptsText}</strong>
                  <span>${escapeHtml(item.note)}</span>
                </li>
              `;
            })
            .join('')}
          ${evalRes.excusedAbsences
            .map(
              (item) => `
              <li>
                <strong>${escapeHtml(item.name)} — уважительная неявка</strong>
                <span>Не считается долгом после подачи заявления и справки в дирекцию ВШПИ (в течение 3 рабочих дней после закрытия справки).</span>
              </li>
            `
            )
            .join('')}
        </ul>
      </div>
    `
        : ''
    }

    ${
      evalRes.excusedAbsences.length > 0
        ? `
      <div class="helper-card">
        <strong>Крайний срок подачи медсправки (+3 рабочих дня)</strong>
        <div style="margin-top: 8px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
          <input type="date" class="input" id="med-cert-date" value="${escapeHtml(state.medCertDate)}" />
          ${
            medDeadline
              ? `<span>Сдать до: <strong>${escapeHtml(medDeadline.formatted)}</strong></span>`
              : '<span>Выбери дату закрытия справки</span>'
          }
        </div>
      </div>
    `
        : ''
    }

    ${
      !evalRes.isExpulsion && (evalRes.totalDebts > 0 || evalRes.excusedAbsences.length > 0)
        ? `
      <div class="helper-card">
        <strong>${escapeHtml(regWindow.title)}</strong><br />
        <span>${escapeHtml(regWindow.detail)}</span>
      </div>
    `
        : ''
    }

    <div class="helper-card">
      <strong>Контакты</strong><br />
      <span>Дирекция ВШПИ: «Физтех.Цифра», ауд. 3.23 · <a href="mailto:${CONTACTS.hsseDirectorate.email}">${CONTACTS.hsseDirectorate.email}</a> · ${CONTACTS.hsseDirectorate.phone}</span><br />
      <span>Учебное управление: АК, каб. 413 · <a href="mailto:${CONTACTS.eduAdmin.email}">${CONTACTS.eduAdmin.email}</a> · ${CONTACTS.eduAdmin.phone}</span>
    </div>

    <div class="btn-row">
      <button type="button" class="btn btn-outline" id="btn-reset-all">Начать заново</button>
      <button type="button" class="btn btn-primary" id="btn-copy-share">Поделиться ссылкой</button>
    </div>
  `;
}

function renderHandbookView() {
  const regWindow = getRegistrationWindowStatus(new Date());
  const medDeadline = calculateMedicalCertDeadline(state.medCertDate);

  return `
    <div class="page-head">
      <h1>Памятка по сессии ВШПИ</h1>
      <p>Коротко о правилах зачётов, экзаменов и пересдач на Физтехе.</p>
    </div>

    <div class="prose-list">
      ${HANDBOOK_SECTIONS.map(
        (sec) => `
        <div class="prose-card">
          <h3>${escapeHtml(sec.title)}</h3>
          ${sec.body.map((p) => `<p>${escapeHtml(p)}</p>`).join('')}
        </div>
      `
      ).join('')}

      <div class="prose-card">
        <h3>Калькулятор срока подачи справки</h3>
        <p>Медсправка подаётся в дирекцию не позднее 3 рабочих дней после её выдачи (закрытия).</p>
        <div style="margin-top: 8px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
          <input type="date" class="input" id="med-cert-date" value="${escapeHtml(state.medCertDate)}" />
          ${
            medDeadline
              ? `<span>Крайний срок: <strong>${escapeHtml(medDeadline.formatted)}</strong></span>`
              : ''
          }
        </div>
      </div>

      <div class="prose-card">
        <h3>${escapeHtml(regWindow.title)}</h3>
        <p>${escapeHtml(regWindow.detail)}</p>
      </div>

      <div class="prose-card">
        <h3>Контакты и документы</h3>
        <p><strong>Дирекция ВШПИ:</strong> ${escapeHtml(CONTACTS.hsseDirectorate.address)} · <a href="mailto:${CONTACTS.hsseDirectorate.email}">${CONTACTS.hsseDirectorate.email}</a> · ${CONTACTS.hsseDirectorate.phone}</p>
        <p><strong>Учебное управление:</strong> ${escapeHtml(CONTACTS.eduAdmin.address)} · <a href="mailto:${CONTACTS.eduAdmin.email}">${CONTACTS.eduAdmin.email}</a> · ${CONTACTS.eduAdmin.phone}</p>
        <p>
          <a href="${CONTACTS.links.departments}" target="_blank" rel="noopener noreferrer">Страницы кафедр</a> ·
          <a href="${CONTACTS.links.regulationPdf}" target="_blank" rel="noopener noreferrer">Положение о промежуточной аттестации (PDF)</a>
        </p>
      </div>
    </div>
  `;
}

function renderCurriculumView() {
  const prog = PROGRAMS[state.curriculumProgramId] || PROGRAMS.pi;
  const course = prog.courses.includes(state.curriculumCourse) ? state.curriculumCourse : 1;
  const fallSem = getSemesterNumber(course, 'fall');
  const springSem = getSemesterNumber(course, 'spring');

  const renderSemList = (title, list) => `
    <div class="section-block">
      <h3>${escapeHtml(title)}</h3>
      <div class="list-card">
        ${list
          .map((s) => {
            const typeMeta = SUBJECT_TYPES[s.type] || SUBJECT_TYPES.exam;
            const isPractice = s.type === 'practice' || s.type === 'gia';
            return `
              <div class="subject-item">
                <div>
                  <div class="subject-title">${escapeHtml(s.name)}</div>
                  <span class="subject-sub">
                    ${escapeHtml(typeMeta.label.toLowerCase())}
                    ${isPractice ? ' · <span class="danger-note">без пересдачи</span>' : ''}
                  </span>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    </div>
  `;

  return `
    <div class="page-head">
      <h1>Учебные планы ВШПИ</h1>
      <p>Дисциплины с <a href="${prog.url}" target="_blank" rel="noopener noreferrer">hsse.mipt.ru</a> по курсам и семестрам.</p>
    </div>

    <div class="field-group">
      <div class="segmented">
        ${Object.values(PROGRAMS)
          .map(
            (p) => `
            <button
              type="button"
              class="seg-btn ${prog.id === p.id ? 'is-selected' : ''}"
              data-curr-program="${p.id}"
            >
              ${escapeHtml(p.shortName)}
            </button>
          `
          )
          .join('')}
      </div>
    </div>

    <div class="field-group">
      <div class="segmented">
        ${prog.courses
          .map(
            (c) => `
            <button
              type="button"
              class="seg-btn ${course === c ? 'is-selected' : ''}"
              data-curr-course="${c}"
            >
              ${c} курс
            </button>
          `
          )
          .join('')}
      </div>
    </div>

    ${renderSemList(`${fallSem} семестр (осень)`, prog.semesters[fallSem] || [])}
    ${renderSemList(`${springSem} семестр (весна)`, prog.semesters[springSem] || [])}
  `;
}

/* ----------------------------- Обработчики ----------------------------- */

function bindWizardEvents() {
  appRoot.querySelectorAll('[data-go-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.step = Number(btn.dataset.goStep);
      persistState();
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  appRoot.querySelectorAll('[data-select-program]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.programId = btn.dataset.selectProgram;
      const prog = PROGRAMS[state.programId];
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

  document.getElementById('track-select')?.addEventListener('change', (e) => {
    state.trackId = e.target.value;
    persistState();
    render();
  });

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

  appRoot.querySelectorAll('[data-remove-custom]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.removeCustom;
      state.customSubjects = state.customSubjects.filter((s) => s.id !== id);
      persistState();
      render();
    });
  });

  const extraDetails = document.getElementById('extra-details');
  extraDetails?.addEventListener('toggle', () => {
    state.detailsOpen = extraDetails.open;
    persistState();
  });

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
    state.detailsOpen = true;

    persistState();
    render();
    showToast(`Добавлен «${name}»`);
  });

  document.getElementById('preset-clear')?.addEventListener('click', () => {
    state.statuses = {};
    state.customSubjects = [];
    state.previousDebts = 0;
    persistState();
    render();
  });

  document.getElementById('prev-debt-minus')?.addEventListener('click', () => {
    state.previousDebts = Math.max(0, state.previousDebts - 1);
    state.detailsOpen = true;
    persistState();
    render();
  });

  document.getElementById('prev-debt-plus')?.addEventListener('click', () => {
    state.previousDebts = Math.min(10, state.previousDebts + 1);
    state.detailsOpen = true;
    persistState();
    render();
  });

  document.getElementById('opt-session-ongoing')?.addEventListener('change', (e) => {
    state.sessionOngoing = e.target.checked;
    state.detailsOpen = true;
    persistState();
  });

  document.getElementById('opt-scholarship')?.addEventListener('change', (e) => {
    state.receivesScholarship = e.target.checked;
    state.detailsOpen = true;
    persistState();
  });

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
      showToast('Ссылка скопирована');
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
