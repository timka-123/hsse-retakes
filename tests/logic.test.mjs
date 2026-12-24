import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getSemesterNumber,
  getCurriculumSubjects,
  evaluateSituation,
  calculateMedicalCertDeadline,
  getRegistrationWindowStatus,
  encodeShareState,
  decodeShareState,
} from '../js/logic.js';

test('getSemesterNumber maps course and season correctly', () => {
  assert.equal(getSemesterNumber(1, 'fall'), 1);
  assert.equal(getSemesterNumber(1, 'spring'), 2);
  assert.equal(getSemesterNumber(3, 'fall'), 5);
  assert.equal(getSemesterNumber(4, 'spring'), 8);
});

test('getCurriculumSubjects returns program subjects and applies track names', () => {
  const firstSem = getCurriculumSubjects({ programId: 'pi', course: 1, season: 'fall' });
  assert.ok(firstSem.some((s) => s.name.includes('математический анализ')));
  assert.ok(firstSem.some((s) => s.type === 'practice'));

  const fifthSemHighload = getCurriculumSubjects({
    programId: 'pi',
    course: 3,
    season: 'fall',
    trackId: 'highload',
  });
  assert.ok(fifthSemHighload.some((s) => s.name.includes('Высоконагруженный бэкенд')));
});

test('evaluateSituation: 0 debts -> all clear', () => {
  const res = evaluateSituation({
    subjects: [
      { id: '1', name: 'Матан', type: 'exam', status: 'ok' },
      { id: '2', name: 'Проектный практикум', type: 'practice', status: 'ok' },
    ],
  });
  assert.equal(res.verdictCode, 'all_clear');
  assert.equal(res.isExpulsion, false);
  assert.equal(res.totalDebts, 0);
});

test('evaluateSituation: up to 3 debts -> retakes allowed, 3rd is edge', () => {
  const twoDebts = evaluateSituation({
    subjects: [
      { id: '1', name: 'Матан', type: 'exam', status: 'fail' },
      { id: '2', name: 'Ангема', type: 'exam', status: 'unexcused_absence' },
    ],
  });
  assert.equal(twoDebts.verdictCode, 'retakes_allowed');
  assert.equal(twoDebts.isExpulsion, false);
  assert.equal(twoDebts.totalDebts, 2);

  const threeDebts = evaluateSituation({
    subjects: [
      { id: '1', name: 'Матан', type: 'exam', status: 'fail' },
      { id: '2', name: 'Ангема', type: 'exam', status: 'fail' },
      { id: '3', name: 'Дискретка', type: 'exam', status: 'unexcused_absence' },
    ],
  });
  assert.equal(threeDebts.verdictCode, 'retakes_edge');
  assert.equal(threeDebts.isExpulsion, false);
  assert.equal(threeDebts.totalDebts, 3);
});

test('evaluateSituation: 4 debts (> 3) -> expulsion', () => {
  const res = evaluateSituation({
    subjects: [
      { id: '1', name: 'Матан', type: 'exam', status: 'fail' },
      { id: '2', name: 'Ангема', type: 'exam', status: 'fail' },
      { id: '3', name: 'Дискретка', type: 'exam', status: 'fail' },
      { id: '4', name: 'Алгосы', type: 'exam', status: 'unexcused_absence' },
    ],
  });
  assert.equal(res.verdictCode, 'expulsion_limit');
  assert.equal(res.isExpulsion, true);
  assert.equal(res.totalDebts, 4);
});

test('evaluateSituation: previous debts count toward the 3-debt limit', () => {
  const res = evaluateSituation({
    subjects: [
      { id: '1', name: 'Матан', type: 'exam', status: 'fail' },
      { id: '2', name: 'Ангема', type: 'exam', status: 'fail' },
    ],
    previousDebts: 2,
  });
  assert.equal(res.isExpulsion, true);
  assert.equal(res.totalDebts, 4);
  assert.equal(res.verdictCode, 'expulsion_limit');
});

test('evaluateSituation: failed practice -> expulsion without retake even as single debt', () => {
  const res = evaluateSituation({
    subjects: [
      { id: '1', name: 'Проектный практикум', type: 'practice', status: 'fail' },
    ],
  });
  assert.equal(res.isExpulsion, true);
  assert.equal(res.verdictCode, 'expulsion_practice');
  assert.equal(res.subjectBreakdown[0].attemptsLeft, 0);
});

test('evaluateSituation: excused absence on practice is NOT expulsion', () => {
  const res = evaluateSituation({
    subjects: [
      { id: '1', name: 'Проектный практикум', type: 'practice', status: 'excused_absence' },
    ],
  });
  assert.equal(res.isExpulsion, false);
  assert.equal(res.verdictCode, 'excused_only');
  assert.equal(res.totalDebts, 0);
});

test('evaluateSituation: failed elective does NOT count as academic debt', () => {
  const res = evaluateSituation({
    subjects: [
      { id: '1', name: 'Матан', type: 'exam', status: 'fail' },
      { id: '2', name: 'Ангема', type: 'exam', status: 'fail' },
      { id: '3', name: 'Дискретка', type: 'exam', status: 'fail' },
      { id: '4', name: 'Факультатив по Rust', type: 'elective', status: 'fail' },
    ],
  });
  assert.equal(res.isExpulsion, false);
  assert.equal(res.totalDebts, 3);
  assert.equal(res.failedElectives.length, 1);
});

test('evaluateSituation: failed commission -> expulsion', () => {
  const res = evaluateSituation({
    subjects: [
      { id: '1', name: 'Матан', type: 'exam', status: 'failed_commission' },
    ],
  });
  assert.equal(res.isExpulsion, true);
  assert.equal(res.verdictCode, 'expulsion_commission');
});

test('calculateMedicalCertDeadline skips weekends correctly', () => {
  const res = calculateMedicalCertDeadline('2026-12-24');
  assert.equal(res.deadlineIso, '2026-12-29');

  const res2 = calculateMedicalCertDeadline('2026-12-21');
  assert.equal(res2.deadlineIso, '2026-12-24');
});

test('getRegistrationWindowStatus identifies Mon-Wed window', () => {
  const mon = new Date('2026-12-21T12:00:00');
  const wed = new Date('2026-12-23T12:00:00');
  const thu = new Date('2026-12-24T12:00:00');
  assert.equal(getRegistrationWindowStatus(mon).isOpen, true);
  assert.equal(getRegistrationWindowStatus(wed).isOpen, true);
  assert.equal(getRegistrationWindowStatus(thu).isOpen, false);
});

test('share state encodes and decodes Cyrillic roundtrip', () => {
  const sample = { p: 'pi', c: 1, s: 'fall', d: { 'pi-1-matan': 'fail' }, custom: [{ n: 'Электив', t: 'elective', st: 'fail' }] };
  const enc = encodeShareState(sample);
  const dec = decodeShareState(enc);
  assert.deepEqual(dec, sample);
});
