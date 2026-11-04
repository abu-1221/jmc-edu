const assert = require('assert'); const { init } = require('./server.cjs'); const ExcelJS = require('exceljs');
let base, results = [];
const tok = {};
async function call(who, method, path, body, raw) {
  const r = await fetch(base + '/api/' + path, { method, headers: { 'Content-Type': 'application/json', ...(tok[who] ? { Authorization: 'Bearer ' + tok[who] } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (raw) return r;
  const j = await r.json().catch(() => ({})); return { status: r.status, ...j };
}
async function t(name, fn) { try { await fn(); results.push('PASS ' + name); } catch (e) { results.push('FAIL ' + name + ' :: ' + e.message); process.exitCode = 1; } }
(async () => {
  process.env.PORT = 0; const { server, db } = await init(); base = 'http://127.0.0.1:' + server.address().port;
  // Simulate pre-fix production: v19's first deploy had seeded compat maxima 6/10 into
  // app_settings (keys verified absent before that deploy). v20 must correct them to the
  // owner-approved 5/4 default exactly once, without touching owner-set values.
  await db.query("INSERT INTO app_settings(key,value) VALUES('day_order_count','6'),('periods_per_day','10') ON CONFLICT (key) DO NOTHING");
  for (const [w, m] of [['stu', '9000000001'], ['staff', '9000000002'], ['inch', '9000000003'], ['admin', '9000000004'], ['super', '9000000005'], ['staff2', '9000000006']]) { const r = await call(null, 'POST', 'login', { mobile: m, password: 'Pass@123' }); assert(r.token, 'login ' + w); tok[w] = r.token; }
  const sid = (n) => db.query('SELECT id FROM students WHERE name=$1', [n]).then(r => r.rows[0].id);
  const all = await db.query('SELECT id FROM students WHERE class_id=1 ORDER BY id'); const ids = all.rows.map(r => r.id);
  const s1 = ids[0], s2 = ids[1], s3 = ids[2], s5 = ids[4];

  await t('day settings: approved 5/4/75 default, one-time v20 correction of the earlier 6/10 seed, Director label, no thresholds', async () => {
    const r = await call('admin', 'GET', 'admin/settings');
    assert.equal(r.settings.day_order_count, '5'); assert.equal(r.settings.periods_per_day, '4'); assert.equal(r.settings.period_minutes, '75'); assert.equal(r.settings.admin_role_label, 'Director');
    const flag = await db.query("SELECT v FROM app_meta WHERE k='v20_dayfix'"); assert.equal(flag.rows.length, 1, 'v20 correction flag recorded');
    assert(!('attendance_continuation_below' in r.settings) || !r.settings.attendance_continuation_below); assert(!('attendance_redo_below' in r.settings) || !r.settings.attendance_redo_below);
    const b = await call(null, 'GET', 'public/branding'); assert.equal(b.branding ? b.branding.admin_role_label : b.admin_role_label, 'Director');
  });
  await t('settings validation: ranges + redo must be below continuation', async () => {
    let r = await call('admin', 'POST', 'admin/settings', { day_order_count: '9' }); assert.equal(r.status, 400);
    r = await call('admin', 'POST', 'admin/settings', { periods_per_day: '0' }); assert.equal(r.status, 400);
    r = await call('admin', 'POST', 'admin/settings', { period_minutes: '10' }); assert.equal(r.status, 400);
    r = await call('admin', 'POST', 'admin/settings', { attendance_continuation_below: '70', attendance_redo_below: '75' }); assert.equal(r.status, 400); assert(/lower/.test(r.error));
    r = await call('admin', 'POST', 'admin/settings', { attendance_continuation_below: '75', attendance_redo_below: '70' }); assert.equal(r.status, 200);
    r = await call('staff', 'POST', 'admin/settings', { day_order_count: '5' }); assert.equal(r.status, 403);
  });
  await t('subject_staff backfilled from subject_details; GET/add/remove allotment', async () => {
    const g = await call('staff', 'GET', 'admin/subject-staff?subject_id=1');
    assert.equal(g.staff.length, 1); assert.equal(g.staff[0].name, 'Staff Ravi');
    let r = await call('staff', 'POST', 'admin/subject-staff', { subject_id: 1, staff_user_id: 6 }); assert.equal(r.status, 403, 'staff cannot allot');
    r = await call('admin', 'POST', 'admin/subject-staff', { subject_id: 1, staff_user_id: 6 }); assert.equal(r.status, 200);
    const g2 = await call('staff', 'GET', 'admin/subject-staff?subject_id=1'); assert.equal(g2.staff.length, 2);
    r = await call('admin', 'POST', 'admin/subject-staff', { subject_id: 1, staff_user_id: 99999 }); assert.equal(r.status, 400);
  });
  await t('roster: unallotted staff blocked; allotted staff gets att% + marks enrichment', async () => {
    const roster = (w) => call(w, 'GET', 'admin/roster?class_id=1&date=2026-10-12&hour=1');
    let r = await roster('staff'); assert.equal(r.status, 200); assert(r.subject && r.subject.name === 'Data Structures');
    const stu = r.students.find(s => s.id === s1); assert(stu.att && 'pct' in stu.att && stu.marks !== undefined, 'enrichment fields');
    r = await roster('staff2'); assert.equal(r.status, 200, 'staff2 allotted to subject 1 from previous test');
    await call('admin', 'POST', 'admin/subject-staff', { subject_id: 1, staff_user_id: 6, action: 'remove' });
    r = await roster('staff2'); assert.equal(r.status, 403, 'after removal blocked');
  });
  await t('threshold fixture: <70 redo, 70-<75 continuation, >=75 none, redo precedence, then cleared', async () => {
    const mark = (date, sidList) => call('staff', 'POST', 'admin/attendance', { class_id: 1, date, hour: 1, records: sidList });
    // student 3: subj3 3/4 (75%) + subj1 4/6 => 7/10 = 70.0 -> continuation boundary
    assert.equal((await mark('2026-10-19', [{ student_id: s3, status: 'present' }])).status, 200);
    assert.equal((await mark('2026-10-20', [{ student_id: s3, status: 'present' }])).status, 200);
    assert.equal((await mark('2026-10-21', [{ student_id: s3, status: 'present' }])).status, 200);
    assert.equal((await mark('2026-10-22', [{ student_id: s3, status: 'present' }])).status, 200);
    assert.equal((await mark('2026-10-23', [{ student_id: s3, status: 'absent' }])).status, 200);
    assert.equal((await mark('2026-10-28', [{ student_id: s3, status: 'absent' }])).status, 200);
    // student 2: subj3 4/4 + subj1 0/3 => 4/7 = 57.1 -> redo
    for (const d of ['2026-10-19', '2026-10-20', '2026-10-21']) assert.equal((await mark(d, [{ student_id: s2, status: 'absent' }])).status, 200, 'fresh backdated mark for unmarked student allowed');
    const range = (s, a, b) => call('staff', 'GET', `admin/attendance-range?student_id=${s}&from=${a}&to=${b}`);
    let r = await range(s3, '2026-09-01', '2026-10-31'); assert.equal(r.rule, 'Continuation', '70.0 boundary -> continuation: ' + r.pct);
    r = await range(s2, '2026-09-01', '2026-10-31'); assert.equal(r.rule, 'Redo', '57.1 -> redo: ' + r.pct);
    r = await range(s5, '2026-09-01', '2026-09-04'); assert.equal(r.rule, null, '75.0 -> neither: ' + r.pct);
    r = await range(s1, '2026-09-01', '2026-09-04'); assert.equal(r.rule, null, 'exactly 75 -> neither');
    // clear fixture thresholds
    const clr = await call('admin', 'POST', 'admin/settings', { attendance_continuation_below: '', attendance_redo_below: '' });
    assert.equal(clr.status, 200);
    r = await range(s2, '2026-09-01', '2026-10-31'); assert.equal(r.rule, null, 'no rule once Director values cleared');
    const sget = await call('admin', 'GET', 'admin/settings');
    assert(!sget.settings.attendance_continuation_below && !sget.settings.attendance_redo_below, 'fixture thresholds removed');
  });
  await t('attendance POST: fresh mark OK, any re-mark by staff blocked (any date), admin can overwrite, unallotted blocked', async () => {
    const recs = (v) => ids.map((id, i) => ({ student_id: id, status: v(i) }));
    let r = await call('staff', 'POST', 'admin/attendance', { class_id: 1, date: '2026-10-12', hour: 1, records: recs(i => i % 3 === 2 ? 'absent' : 'present') });
    assert.equal(r.status, 200, JSON.stringify(r));
    r = await call('staff', 'POST', 'admin/attendance', { class_id: 1, date: '2026-10-12', hour: 1, records: recs(() => 'present') });
    assert.equal(r.status, 403); assert(/correction/i.test(r.error), 're-mark blocked with correction guidance');
    const todayIST = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    r = await call('staff', 'POST', 'admin/attendance', { class_id: 1, date: '2026-10-12', hour: 1, records: [{ student_id: s1, status: 'absent' }] });
    assert.equal(r.status, 403, 'single-student change also blocked');
    r = await call('admin', 'POST', 'admin/attendance', { class_id: 1, date: '2026-10-12', hour: 1, records: [{ student_id: s1, status: 'present' }] });
    assert.equal(r.status, 200, 'Director override any record');
    r = await call('staff2', 'POST', 'admin/attendance', { class_id: 1, date: '2026-10-13', hour: 1, records: recs(() => 'present') });
    assert.equal(r.status, 403, 'unallotted staff2 blocked');
    r = await call('staff', 'POST', 'admin/attendance', { class_id: 1, date: '2026-10-13', hour: 1, records: recs(i => i === 0 ? 'absent' : 'present') });
    assert.equal(r.status, 200, 'fresh mark other date fine');
  });
  await t('correction flow: exact scope, dup, cross-staff, decide once, apply once, Director direct', async () => {
    let r = await call('staff', 'POST', 'admin/attendance-corrections', { student_id: s1, date: '2026-09-01', hour: 1, reason: 'Wrongly absent' });
    assert.equal(r.status, 200, JSON.stringify(r)); const cid1 = r.id;
    r = await call('staff', 'POST', 'admin/attendance-corrections', { student_id: s1, date: '2026-09-01', hour: 1 }); assert.equal(r.status, 409, 'dup pending');
    r = await call('staff2', 'POST', 'admin/attendance-corrections', { student_id: s1, date: '2026-09-01', hour: 1 }); assert.equal(r.status, 403, 'not allotted to subject 3');
    r = await call('admin', 'POST', 'admin/attendance-corrections', { student_id: s1, date: '2026-09-02', hour: 1 }); assert.equal(r.status, 403, 'admin cannot request');
    r = await call('staff', 'POST', 'admin/attendance-corrections', { student_id: s1, date: '2026-09-05', hour: 1 }); assert.equal(r.status, 404, 'no marked row');
    const gA = await call('admin', 'GET', 'admin/attendance-corrections?status=pending'); assert(gA.corrections.some(c => c.id === cid1 && c.student === 'Stu One'));
    const gS = await call('staff', 'GET', 'admin/attendance-corrections'); assert(gS.corrections.every(c => c.requested_by_name === 'Staff Ravi'), 'staff sees only own');
    r = await call('inch', 'POST', 'admin/attendance-correction-decide', { id: cid1, action: 'approve' }); assert.equal(r.status, 403, 'incharge cannot decide');
    r = await call('staff', 'POST', 'admin/attendance-correct', { id: cid1, status: 'present' }); assert.equal(r.status, 409, 'cannot apply while pending');
    r = await call('admin', 'POST', 'admin/attendance-correction-decide', { id: cid1, action: 'approve' }); assert.equal(r.status, 200);
    r = await call('admin', 'POST', 'admin/attendance-correction-decide', { id: cid1, action: 'deny' }); assert.equal(r.status, 404, 'decide once only');
    r = await call('staff2', 'POST', 'admin/attendance-correct', { id: cid1, status: 'present' }); assert.equal(r.status, 403, 'other staff cannot apply');
    const before = await db.query("SELECT student_id, status FROM attendance WHERE date='2026-09-01' AND hour=1 ORDER BY student_id");
    r = await call('staff', 'POST', 'admin/attendance-correct', { id: cid1, status: 'absent' }); assert.equal(r.status, 200);
    const after = await db.query("SELECT student_id, status FROM attendance WHERE date='2026-09-01' AND hour=1 ORDER BY student_id");
    const changed = after.rows.filter((row, i) => row.status !== before.rows[i].status);
    assert.equal(changed.length, 1); assert.equal(changed[0].student_id, s1, 'exactly the requested student/date/hour changed');
    r = await call('staff', 'POST', 'admin/attendance-correct', { id: cid1, status: 'present' }); assert.equal(r.status, 409, 'cannot reuse applied request');
    let r2 = await call('staff', 'POST', 'admin/attendance-corrections', { student_id: s2, date: '2026-09-01', hour: 1, reason: 'Fix' });
    r = await call('admin', 'POST', 'admin/attendance-correct', { id: r2.id, status: 'od' }); assert.equal(r.status, 200, 'Director direct, even pending');
    r = await call('stu', 'GET', 'admin/attendance-corrections'); assert(r.status === 403 || r.status === 404);
    const rc = await call('staff', 'POST', 'admin/attendance-corrections', { student_id: s2, date: '2026-09-02', hour: 1, reason: 'Concurrent check' });
    assert.equal(rc.status, 200); await call('admin', 'POST', 'admin/attendance-correction-decide', { id: rc.id, action: 'approve' });
    const both = await Promise.all([1, 2].map(() => call('staff', 'POST', 'admin/attendance-correct', { id: rc.id, status: 'leave' })));
    assert.deepEqual(both.map(x => x.status).sort(), [200, 409], 'concurrent applies: exactly one consumes the grant');
    r = await call('admin', 'POST', 'admin/attendance-correct', { id: cid1, status: 'present' }); assert.equal(r.status, 200, 'Director restores original value');
    const restored = await db.query("SELECT status FROM attendance WHERE student_id=$1 AND date='2026-09-01' AND hour=1", [s1]);
    assert.equal(restored.rows[0].status, 'present');
  });
  await t('attendance-range: hour-wise + day-wise, basis label, staff filtered to own subjects, student blocked', async () => {
    const r = await call('staff', 'GET', `admin/attendance-range?student_id=${s1}&from=2026-09-01&to=2026-09-04`);
    assert.equal(r.status, 200); assert(/marked hours/.test(r.basis));
    const sub3 = r.subjects.find(x => x.subject_id === 3); assert(sub3 && sub3.present === 3 && sub3.total === 4 && sub3.pct === 75, JSON.stringify(r.subjects));
    assert.equal(r.days.length, 4); assert(r.days.every(d => d.total >= 1));
    const r2 = await call('staff2', 'GET', `admin/attendance-range?student_id=${s1}&from=2026-09-01&to=2026-09-04`);
    assert.equal(r2.subjects.length, 0, 'staff2 sees only own subjects (none for class-1 student)');
    const r3 = await call('stu', 'GET', `admin/attendance-range?student_id=${s1}&from=2026-09-01&to=2026-09-04`); assert(r3.status === 403 || r3.status === 404);
    const r4 = await call('staff', 'GET', `admin/attendance-range?student_id=${s1}&from=2026-09-04&to=2026-09-01`); assert.equal(r4.status, 400);
  });
  await t('mark config: validation, balance message, component ids, legacy-name id maps history, rename keeps marks', async () => {
    let r = await call('admin', 'POST', 'admin/subject-mark-config', { subject_id: 2, internal_total: 40, components: [{ name: 'Model', max: 20, entry_max: 50 }] });
    assert.equal(r.status, 400); assert(/balance 20/.test(r.error), 'balance shown: ' + r.error);
    r = await call('admin', 'POST', 'admin/subject-mark-config', { subject_id: 2, internal_total: 40, components: [{ name: 'A', max: 20 }, { name: 'A', max: 20 }] });
    assert.equal(r.status, 400, 'dup names');
    r = await call('admin', 'POST', 'admin/subject-mark-config', { subject_id: 2, internal_total: 40, components: Array.from({ length: 13 }, (_, i) => ({ name: 'C' + i, max: 40 / 13 })) });
    assert.equal(r.status, 400, 'max 12 components');
    r = await call('admin', 'POST', 'admin/subject-mark-config', {
      subject_id: 2, internal_total: 40, convert_to: 75, components: [
        { id: 'Internal Assessment 1', name: 'Model Exam', max: 20, entry_max: 75 },
        { name: 'Seminar', max: 5 },
        { name: 'Attendance', max: 15, type: 'attendance' }]
    });
    assert.equal(r.status, 200, JSON.stringify(r));
    const g = await call('staff', 'GET', 'admin/subject-mark-config?subject_id=2');
    assert.equal(g.config.total, 40); assert.equal(g.config.convert_to, 75); assert.equal(g.config.components.length, 3);
    assert.equal(g.sample.components.length, 6, 'sample mirrors current layout');
    assert.equal(g.sample.components[0].id, 'Internal Assessment 1', 'sample ids map legacy rows');
    await db.query('DELETE FROM mark_sheets WHERE subject_id=2');
    const ms = await call('staff', 'GET', 'admin/marksheet?subject_id=2');
    assert.deepEqual(ms.assessments.map(a => a.key), ['Internal Assessment 1', 'Seminar']);
    assert.equal(ms.sheets['Internal Assessment 1'].status, 'open'); assert.equal(ms.sheets['Seminar'].status, 'open');
    // legacy CIA-1 marks (40/75) must NOT auto-appear: entry_max now 50, old rows are 75-max -> incomplete, not overwritten
    const row1 = ms.students.find(x => x.student_id === s1);
    assert.equal(row1.marks['Internal Assessment 1'], 40, 'historical 75-max rows map when definition matches');
    // protection: changing entry max must not let writes overwrite history
    await call('admin', 'POST', 'admin/subject-mark-config', { subject_id: 2, internal_total: 40, convert_to: 75, components: [
      { id: 'Internal Assessment 1', name: 'Model Exam', max: 20, entry_max: 50 }, { name: 'Seminar', max: 5 }, { name: 'Attendance', max: 15, type: 'attendance' }] });
    const prot = await call('staff', 'POST', 'admin/marksheet', { subject_id: 2, assessment: 'Internal Assessment 1', action: 'draft', records: [{ student_id: s1, marks: 30 }] });
    assert.equal(prot.status, 409, 'write blocked when entry max differs from history: ' + prot.status);
    const intact = await db.query("SELECT marks_obtained FROM marks WHERE subject_id=2 AND assessment='Internal Assessment 1' AND student_id=$1", [s1]);
    assert.equal(Number(intact.rows[0].marks_obtained), 40, 'historical value untouched');
    await call('admin', 'POST', 'admin/subject-mark-config', { subject_id: 2, internal_total: 40, convert_to: 75, components: [
      { id: 'Internal Assessment 1', name: 'Model Exam', max: 20, entry_max: 75 }, { name: 'Seminar', max: 5 }, { name: 'Attendance', max: 15, type: 'attendance' }] });
    const stillThere = await db.query("SELECT count(*)::int n FROM marks WHERE subject_id=2 AND assessment='Internal Assessment 1'");
    assert.equal(stillThere.rows[0].n, 8, 'historical rows untouched');
  });
  await t('configured marksheet: entry limits from config, core gating, internal scaled to fixed total, converted to 75', async () => {
    const recs = (v) => ids.map((id, i) => ({ student_id: id, marks: typeof v === 'function' ? v(i) : v }));
    let r = await call('staff', 'POST', 'admin/marksheet', { subject_id: 2, assessment: 'Model Exam', action: 'draft', records: recs(30) });
    assert.equal(r.status, 400, 'display name is not the storage id');
    r = await call('staff', 'POST', 'admin/marksheet', { subject_id: 2, assessment: 'CIA-1 Legacy', action: 'draft', records: recs(30) });
    assert.equal(r.status, 400, 'unknown column rejected when config active');
    r = await call('staff', 'POST', 'admin/marksheet', { subject_id: 2, assessment: 'Internal Assessment 1', action: 'lock', records: recs(76) });
    assert.equal(r.status, 400, 'above entry max 75 rejected');
    r = await call('staff', 'POST', 'admin/marksheet', { subject_id: 2, assessment: 'Internal Assessment 1', action: 'lock', records: recs(40) });
    assert.equal(r.status, 200, JSON.stringify(r));
    r = await call('staff', 'POST', 'admin/marksheet', { subject_id: 2, assessment: 'Seminar', action: 'lock', records: recs(4) });
    assert.equal(r.status, 200);
    for (const d of ['2026-10-26', '2026-10-27']) await db.query('INSERT INTO attendance(student_id,subject_id,date,hour,status) SELECT id,2,$1,1,$2 FROM students WHERE class_id=1', [d, 'present']);
    const ms = await call('staff', 'GET', 'admin/marksheet?subject_id=2');
    const row1 = ms.students.find(x => x.student_id === s1);
    // Model: 40/75 * 20 = 10.67 ; Seminar: 4/5 * 5 = 4 ; Attendance: 2/2 * 15 = 15 => internal 29.67, converted 29.67/40*75 = 55.63
    assert.equal(row1.internal, 29.67, 'scaled internal: ' + row1.internal);
    assert.equal(row1.attendanceScore, 15);
    assert.equal(ms.readiness.ready, true, 'core locked + attendance present');
    r = await call('staff', 'POST', 'admin/subject-submit', { subject_id: 2, action: 'submit', confirm_attendance: true });
    assert.equal(r.status, 200, JSON.stringify(r));
    const si = await call('stu', 'GET', 'student/internal');
    const sub = si.subjects.find(x => x.id === 2);
    assert.equal(sub.internal, 29.67); assert.equal(sub.converted, 55.63, 'converted to 75: ' + sub.converted);
    assert.equal(sub.pass, null, 'no pass/fail for configured subjects in internal-only phase');
    assert(sub.mark_config && sub.mark_config.per, 'component breakdown exposed');
  });
  await t('config edit preserves raw marks; rename keeps storage; delete restores legacy view', async () => {
    const before = await call('stu', 'GET', 'student/internal');
    const beforeSub = before.subjects.find(x => x.id === 2);
    let r = await call('admin', 'POST', 'admin/subject-mark-config', {
      subject_id: 2, internal_total: 40, convert_to: 100, components: [
        { id: 'Internal Assessment 1', name: 'Model (renamed)', max: 20, entry_max: 75 },
        { id: 'Seminar', name: 'Seminar v2', max: 10 },
        { id: 'Attendance', name: 'Attendance', max: 10, type: 'attendance' }]
    });
    assert.equal(r.status, 200);
    const after = await call('stu', 'GET', 'student/internal');
    const afterSub = after.subjects.find(x => x.id === 2);
    assert.equal(afterSub.internal, beforeSub.internal, 'submitted final is frozen by config snapshot');
    assert.equal(afterSub.converted, beforeSub.converted, 'converted frozen too (snapshot convert_to=75, not 100)');
    r = await call('admin', 'POST', 'admin/subject-mark-config', {
      subject_id: 2, internal_total: 40, convert_to: 75, components: [
        { id: 'Internal Assessment 1', name: 'Model Exam', max: 20, entry_max: 75 },
        { id: 'Seminar', name: 'Seminar', max: 5 },
        { id: 'Attendance', name: 'Attendance', max: 15, type: 'attendance' }]
    });
    assert.equal(r.status, 200, 'config restored');
    const rawRows = await db.query("SELECT count(*)::int n, count(*) FILTER (WHERE assessment='Internal Assessment 1' AND max_marks=75)::int h FROM marks WHERE subject_id=2"); assert.equal(rawRows.rows[0].n, 16, 'no marks deleted'); assert.equal(rawRows.rows[0].h, 8, 'historical rows still 75-max');
    r = await call('admin', 'DELETE', 'admin/subject-mark-config?subject_id=2');
    assert.equal(r.status, 200);
    const ms = await call('staff', 'GET', 'admin/marksheet?subject_id=2');
    assert(ms.assessments.some(a => a.key === 'Assignment 1'), 'legacy columns back after config delete');
  });
  await t('legacy submission without config snapshot still reads on the legacy path', async () => {
    const snap = await db.query('SELECT config_snapshot FROM subject_submissions WHERE subject_id=3');
    assert(snap.rows.length >= 1, 'seeded legacy submission exists');
    assert.equal(snap.rows[0].config_snapshot, null, 'legacy submission has no snapshot');
    const si = await call('stu', 'GET', 'student/internal');
    const sub3 = si.subjects.find(x => x.id === 3);
    assert(sub3, 'legacy subject still listed');
    assert(sub3.internal !== null && sub3.internal !== undefined, 'legacy internal still computed without snapshot: ' + JSON.stringify(sub3));
  });
  await t('admin/report: attendance xlsx + marks pdf, filters, explicit labels, 404 on no match', async () => {
    const x = await call('admin', 'GET', 'admin/report?kind=attendance&format=xlsx', null, true);
    assert.equal(x.status, 200); assert((x.headers.get('content-type') || '').includes('spreadsheetml'));
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(await x.arrayBuffer()));
    assert(wb.worksheets.length >= 2, 'one sheet per class');
    const headRow = wb.worksheets[0].getRow(4);
    assert(/\(marked hrs\)/.test(String(headRow.getCell(5).value)), 'denominator labelled');
    const p = await call('admin', 'GET', 'admin/report?kind=marks&format=pdf&class_id=1', null, true);
    assert.equal(p.status, 200); const buf = Buffer.from(await p.arrayBuffer()); assert.equal(buf.subarray(0, 5).toString(), '%PDF-');
    const f = await call('admin', 'GET', 'admin/report?kind=attendance&format=xlsx&reg_no=99seed01', null, true);
    const wb2 = new ExcelJS.Workbook(); await wb2.xlsx.load(Buffer.from(await f.arrayBuffer()));
    const dataRows = []; wb2.worksheets[0].eachRow(r => { if (String(r.getCell(2).value || '') === '99SEED01') dataRows.push(r); });
    assert.equal(dataRows.length, 1, 'filtered to exactly one student row');
    const nf = await call('admin', 'GET', 'admin/report?kind=attendance&format=xlsx&name=zzz-no-such', null, true);
    assert.equal(nf.status, 404);
    const inch = await call('inch', 'GET', 'admin/report?kind=attendance&format=xlsx', null, true);
    const wb3 = new ExcelJS.Workbook(); await wb3.xlsx.load(Buffer.from(await inch.arrayBuffer()));
    assert.equal(wb3.worksheets.length, 1, 'incharge sees own dept only');
  });
  await t('timetable validation follows settings: day 7 rejected at count 6, allowed at 7', async () => {
    let r = await call('admin', 'POST', 'admin/college', { kind: 'day_order', class_id: 1, date: '2026-11-02', day_order: 7 });
    assert.equal(r.status, 400, 'day 7 beyond count 6');
    r = await call('admin', 'POST', 'admin/settings', { day_order_count: '7' });
    assert.equal(r.status, 200);
    r = await call('admin', 'POST', 'admin/college', { kind: 'day_order', class_id: 1, date: '2026-11-02', day_order: 7 });
    assert.equal(r.status, 200, 'allowed after Director raises count');
    r = await call('admin', 'POST', 'admin/college', { kind: 'timetable', class_id: 1, subject_id: 1, weekday: 2, hour: 11 });
    assert.equal(r.status, 400, 'hour beyond periods 10');
    await call('admin', 'POST', 'admin/settings', { day_order_count: '6' });
  });

  await t('timetable day captions come from the real day-order mapping, not invented weekdays', async () => {
    /* deterministic state: earlier cases in this file add day-order overrides near today and raise the day count to 7, which moves the 'default Monday' mapping. Reset to the default 5-day calendar with no overrides so the assertions do not depend on the run date. */
    await db.query('DELETE FROM date_day_orders WHERE class_id=1'); await db.query("INSERT INTO app_settings(key,value) VALUES('day_order_count','5') ON CONFLICT(key) DO UPDATE SET value='5'");
    let r = await call('stu', 'GET', 'college/timetable');
    assert.equal(r.status, 200); assert(r.dayDates && typeof r.dayDates === 'object', 'dayDates present');
    const d1 = r.dayDates['1']; assert(d1, 'Day 1 has a grounded recent date');
    const wd = new Date(d1 + 'T12:00:00Z').getUTCDay(); assert.equal(wd, 1, 'Day 1 caption date is an actual Monday (default mapping)');
    const age = (Date.now() - new Date(d1 + 'T12:00:00Z').getTime()) / 864e5; assert(age >= -1 && age <= 7, 'Day 1 caption is within the last week');
    const y = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
    await db.query('INSERT INTO date_day_orders(class_id,date,day_order) VALUES(1,$1,5) ON CONFLICT(class_id,date) DO UPDATE SET day_order=5', [y]);
    r = await call('stu', 'GET', 'college/timetable');
    assert.equal(r.dayDates['5'], y, 'configured override date becomes the Day 5 caption');
  });

  results.forEach(r => console.log(r));
  const fails = results.filter(r => r.startsWith('FAIL')).length;
  console.log(fails ? fails + ' FAILURES' : 'ALL ' + results.length + ' PASS');
  server.close(); process.exit(process.exitCode || 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
