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
  for (const [w, m] of [['stu', '9000000001'], ['stu2', '9000000007'], ['staff', '9000000002'], ['staff2', '9000000006'], ['inch', '9000000003'], ['admin', '9000000004'], ['super', '9000000005']]) { const r = await call(null, 'POST', 'login', { mobile: m, password: 'Pass@123' }); assert(r.token, 'login ' + w); tok[w] = r.token; }
  const sid = (n) => db.query('SELECT id FROM students WHERE name=$1', [n]).then(r => r.rows[0].id);
  const all = await db.query('SELECT id FROM students WHERE class_id=1 ORDER BY id'); const ids = all.rows.map(r => r.id);
  const recs = (v) => ids.map((id, i) => ({ student_id: id, marks: typeof v === 'function' ? v(i) : v }));

  await t('legacy backfill: complete subject locked+submitted, partial subject locked only', async () => {
    const a = await call('staff', 'GET', 'admin/marksheet?subject_id=3');
    assert.equal(a.submission.status, 'submitted'); CORE = ['Internal Assessment 1', 'Internal Assessment 2', 'Assignment 1', 'Assignment 2', 'Library'];
    CORE.forEach(k => assert.equal(a.sheets[k].status, 'locked', k));
    const b = await call('staff', 'GET', 'admin/marksheet?subject_id=2');
    assert.equal(b.sheets['Internal Assessment 1'].status, 'locked'); assert.equal(b.sheets['Internal Assessment 2'].status, 'open'); assert.equal(b.submission.status, 'open');
    assert.equal((await db.query('SELECT count(*)::int n FROM marks')).rows[0].n, 8 * 5 + 8, 'no marks lost');
  });
  await t('student sees legacy result unchanged (final generated)', async () => {
    const r = await call('stu', 'GET', 'student/internal'); const s = r.subjects.find(x => x.id === 3);
    assert.equal(s.submitted, true); assert.notEqual(s.internal, null); assert(s.ciaScore > 0);
    const m = await call('stu', 'GET', 'student/marks'); assert.equal(m.marks.filter(x => x.subject_id === 3).length, 5);
  });
  await t('draft save keeps column unlocked and hidden from student', async () => {
    const r = await call('staff', 'POST', 'admin/marksheet', { subject_id: 1, assessment: 'Internal Assessment 1', action: 'draft', records: recs(i => i < 4 ? 50 + i : '') });
    assert.equal(r.status, 200); assert.equal(r.saved, 4); assert.equal(r.status, 200);
    const g = await call('staff', 'GET', 'admin/marksheet?subject_id=1'); assert.equal(g.sheets['Internal Assessment 1'].status, 'open');
    const m = await call('stu', 'GET', 'student/marks'); assert.equal(m.marks.filter(x => x.subject_id === 1).length, 0);
  });
  await t('draft with cleared cell deletes that mark; extra column needs max', async () => {
    let r = await call('staff', 'POST', 'admin/marksheet', { subject_id: 1, assessment: 'Practical', action: 'draft', records: recs(i => 20 + i) }); assert.equal(r.status, 400, 'practical needs max_marks');
    r = await call('staff', 'POST', 'admin/marksheet', { subject_id: 1, assessment: 'Practical', action: 'draft', max_marks: 50, records: recs(i => 20 + i) }); assert.equal(r.status, 200);
    r = await call('staff', 'POST', 'admin/marksheet', { subject_id: 1, assessment: 'Practical', action: 'draft', max_marks: 50, records: recs(i => i === 0 ? '' : 20 + i) }); assert.equal(r.status, 200); assert.equal(r.saved, 7);
    assert.equal((await db.query("SELECT count(*)::int n FROM marks WHERE subject_id=1 AND assessment='Practical'")).rows[0].n, 7);
  });
  await t('lock rejects missing rows / out-of-range / bad assessment', async () => {
    let r = await call('staff', 'POST', 'admin/marksheet', { subject_id: 1, assessment: 'Internal Assessment 1', action: 'lock', records: recs(i => i < 4 ? 50 : '') }); assert.equal(r.status, 400); assert(/no mark/.test(r.error));
    r = await call('staff', 'POST', 'admin/marksheet', { subject_id: 1, assessment: 'Internal Assessment 1', action: 'lock', records: recs(i => i === 0 ? 76 : 50) }); assert.equal(r.status, 400);
    r = await call('staff', 'POST', 'admin/marksheet', { subject_id: 1, assessment: 'Assignment 1', action: 'lock', records: recs(4) }); assert.equal(r.status, 400);
    r = await call('staff', 'POST', 'admin/marksheet', { subject_id: 1, assessment: 'Bogus', action: 'lock', records: [] }); assert.equal(r.status, 400);
    r = await call('staff', 'POST', 'admin/marksheet', { subject_id: 1, assessment: 'Internal Assessment 1', action: 'draft', records: [{ student_id: 99999, marks: 3 }] }); assert.equal(r.status, 400);
    const g = await call('staff', 'GET', 'admin/marksheet?subject_id=1'); assert.equal(g.sheets['Internal Assessment 1'].status, 'open');
  });
  await t('Save & Lock locks the whole column; edits then rejected for staff AND admin; student now sees marks', async () => {
    let r = await call('staff', 'POST', 'admin/marksheet', { subject_id: 1, assessment: 'Internal Assessment 1', action: 'lock', records: recs(i => 40 + i * 5) }); assert.equal(r.status, 200); assert.equal(r.status, 200);
    r = await call('staff', 'POST', 'admin/marksheet', { subject_id: 1, assessment: 'Internal Assessment 1', action: 'draft', records: recs(70) }); assert.equal(r.status, 403);
    r = await call('admin', 'POST', 'admin/marksheet', { subject_id: 1, assessment: 'Internal Assessment 1', action: 'lock', records: recs(70) }); assert.equal(r.status, 403);
    r = await call('staff2', 'POST', 'admin/marks', { subject_id: 1, assessment: 'Internal Assessment 1', max_marks: 75, records: recs(70) }); assert.equal(r.status, 403, 'legacy endpoint also locked');
    const m = await call('stu', 'GET', 'student/marks'); assert.equal(m.marks.filter(x => x.subject_id === 1).length, 1);
    const v = (await db.query("SELECT marks_obtained FROM marks WHERE subject_id=1 AND assessment='Internal Assessment 1' ORDER BY student_id")).rows.map(x => Number(x.marks_obtained)); assert.deepEqual(v, ids.map((_, i) => 40 + i * 5));
  });
  await t('unlock request flow: staff request -> admin sees it -> grant -> staff edits -> locks again; logged', async () => {
    let r = await call('staff', 'POST', 'admin/sheet-access', { subject_id: 1, assessment: 'Internal Assessment 1', action: 'request', reason: '' }); assert.equal(r.status, 400);
    r = await call('staff', 'POST', 'admin/sheet-access', { subject_id: 1, assessment: 'Internal Assessment 1', action: 'request', reason: 'Student 3 mark was typed wrong' }); assert.equal(r.status, 200);
    r = await call('staff', 'POST', 'admin/sheet-access', { subject_id: 1, assessment: 'Internal Assessment 1', action: 'grant' }); assert.equal(r.status, 403, 'staff cannot grant');
    r = await call('inch', 'POST', 'admin/sheet-access', { subject_id: 4, assessment: 'Internal Assessment 1', action: 'grant' }); assert.notEqual(r.status, 200, 'incharge cannot grant');
    assert.equal((await call('staff', 'GET', 'admin/approvals')).status, 403);
    const ap = await call('admin', 'GET', 'admin/approvals'); assert.equal(ap.pending.length, 1); assert(/typed wrong/.test(ap.pending[0].reason)); assert.equal(ap.pending[0].requested_by, 'Staff Ravi');
    r = await call('admin', 'POST', 'admin/sheet-access', { subject_id: 1, assessment: 'Internal Assessment 1', action: 'grant' }); assert.equal(r.status, 200);
    r = await call('staff', 'POST', 'admin/marksheet', { subject_id: 1, assessment: 'Internal Assessment 1', action: 'draft', records: recs(60) }); assert.equal(r.status, 400, 'unlocked allows only Save & Lock');
    const m = await call('stu', 'GET', 'student/marks'); assert.equal(m.marks.filter(x => x.subject_id === 1).length, 1, 'student keeps seeing published marks during edit window');
    r = await call('staff', 'POST', 'admin/marksheet', { subject_id: 1, assessment: 'Internal Assessment 1', action: 'lock', records: recs(i => i === 2 ? 71 : 40 + i * 5) }); assert.equal(r.status, 200);
    assert.equal(Number((await db.query("SELECT marks_obtained FROM marks WHERE subject_id=1 AND assessment='Internal Assessment 1' AND student_id=$1", [ids[2]])).rows[0].marks_obtained), 71);
    r = await call('staff', 'POST', 'admin/marksheet', { subject_id: 1, assessment: 'Internal Assessment 1', action: 'draft', records: recs(1) }); assert.equal(r.status, 403, 'locked again');
    const log = (await call('admin', 'GET', 'admin/approvals')).log.map(l => l.action); ['saved and locked', 'edit access requested', 'edit access granted', 'edited and locked again'].forEach(a => assert(log.includes(a), a));
  });
  await t('deny request and admin relock', async () => {
    await call('staff', 'POST', 'admin/sheet-access', { subject_id: 1, assessment: 'Internal Assessment 1', action: 'request', reason: 'just checking' });
    let r = await call('admin', 'POST', 'admin/sheet-access', { subject_id: 1, assessment: 'Internal Assessment 1', action: 'deny', note: 'no' }); assert.equal(r.status, 200);
    assert.equal((await call('admin', 'GET', 'admin/approvals')).pending.length, 0);
    await call('admin', 'POST', 'admin/sheet-access', { subject_id: 1, assessment: 'Internal Assessment 1', action: 'grant' });
    r = await call('admin', 'POST', 'admin/sheet-access', { subject_id: 1, assessment: 'Internal Assessment 1', action: 'relock' }); assert.equal(r.status, 200);
    assert.equal((await call('staff', 'GET', 'admin/marksheet?subject_id=1')).sheets['Internal Assessment 1'].status, 'locked');
  });
  await t('submit blocked until all core columns locked + attendance exists + confirmed', async () => {
    let r = await call('staff', 'POST', 'admin/subject-submit', { subject_id: 1, action: 'submit', confirm_attendance: true }); assert.equal(r.status, 409); assert(r.problems.length >= 5, JSON.stringify(r.problems));
    const g = await call('staff', 'GET', 'admin/marksheet?subject_id=1'); assert.equal(g.readiness.ready, false);
    for (const [a, v] of [['Internal Assessment 2', 55], ['Assignment 1', 3], ['Assignment 2', 2], ['Library', 1]]) { r = await call('staff', 'POST', 'admin/marksheet', { subject_id: 1, assessment: a, action: 'lock', records: recs(v) }); assert.equal(r.status, 200, a + r.error); }
    r = await call('staff', 'POST', 'admin/subject-submit', { subject_id: 1, action: 'submit', confirm_attendance: true }); assert.equal(r.status, 409); assert(/Attendance is missing/.test(r.error));
    // mark attendance for hour 1 on a Monday (subject 1) for all students
    r = await call('staff', 'POST', 'admin/attendance', { class_id: 1, date: '2026-09-28', hour: 1, records: ids.map((id, i) => ({ student_id: id, status: i < 2 ? 'absent' : 'present' })) }); assert.equal(r.status, 200, JSON.stringify(r));
    r = await call('staff', 'POST', 'admin/subject-submit', { subject_id: 1, action: 'submit' }); assert.equal(r.status, 400, 'needs confirmation');
    const s1 = await call('stu', 'GET', 'student/internal'); assert.equal(s1.subjects.find(x => x.id === 1).internal, null, 'no final result yet');
  });
  await t('submit generates final result; attendance snapshot freezes it; student sees it', async () => {
    let r = await call('staff', 'POST', 'admin/subject-submit', { subject_id: 1, action: 'submit', confirm_attendance: true }); assert.equal(r.status, 200);
    const s = (await call('stu', 'GET', 'student/internal')).subjects.find(x => x.id === 1);
    assert.equal(s.submitted, true); assert.notEqual(s.internal, null);
    const before = s.internal;
    await call('staff', 'POST', 'admin/attendance', { class_id: 1, date: '2026-10-05', hour: 1, records: ids.map(id => ({ student_id: id, status: 'absent' })) });
    const s2 = (await call('stu', 'GET', 'student/internal')).subjects.find(x => x.id === 1); assert.equal(s2.internal, before, 'frozen by snapshot');
    r = await call('staff', 'POST', 'admin/subject-submit', { subject_id: 1, action: 'submit', confirm_attendance: true }); assert.equal(r.status, 409, 'already submitted');
    r = await call('staff', 'POST', 'admin/subject-submit', { subject_id: 1, action: 'reopen' }); assert.equal(r.status, 403);
  });
  await t('granting edit on a core column of a submitted subject withdraws the final result until resubmitted', async () => {
    let r = await call('staff', 'POST', 'admin/sheet-access', { subject_id: 1, assessment: 'Assignment 1', action: 'request', reason: 'wrong assignment mark' }); assert.equal(r.status, 200);
    r = await call('admin', 'POST', 'admin/sheet-access', { subject_id: 1, assessment: 'Assignment 1', action: 'grant' }); assert.equal(r.reopened, true);
    assert.equal((await call('stu', 'GET', 'student/internal')).subjects.find(x => x.id === 1).internal, null);
    await call('staff', 'POST', 'admin/marksheet', { subject_id: 1, assessment: 'Assignment 1', action: 'lock', records: recs(1) });
    r = await call('staff', 'POST', 'admin/subject-submit', { subject_id: 1, action: 'submit', confirm_attendance: true }); assert.equal(r.status, 200);
    assert.notEqual((await call('stu', 'GET', 'student/internal')).subjects.find(x => x.id === 1).internal, null);
    r = await call('admin', 'POST', 'admin/subject-submit', { subject_id: 1, action: 'reopen' }); assert.equal(r.status, 200);
    assert.equal((await call('stu', 'GET', 'student/internal')).subjects.find(x => x.id === 1).internal, null);
  });
  await t('role scoping: student blocked, incharge limited to own dept, staff sees consolidated', async () => {
    assert.notEqual((await call('stu', 'GET', 'admin/marksheet?subject_id=1')).status, 200);
    assert.equal((await call('inch', 'GET', 'admin/marksheet?subject_id=1')).status, 403);
    assert.equal((await call('inch', 'GET', 'admin/marksheet?subject_id=4')).status, 200);
    assert.equal((await call('inch', 'GET', 'admin/consolidated?class_id=1')).status, 403);
    assert.equal((await call('inch', 'GET', 'admin/consolidated?class_id=2')).status, 200);
    assert.equal((await call('staff', 'GET', 'admin/consolidated?class_id=1')).status, 200);
    assert.equal((await call(null, 'GET', 'admin/consolidated?class_id=1')).status, 401);
    assert.equal((await call('inch', 'POST', 'admin/marksheet', { subject_id: 1, assessment: 'Library', action: 'draft', records: [] })).status, 403);
  });
  await t('consolidated view has every student x subject with statuses', async () => {
    const c = await call('admin', 'GET', 'admin/consolidated?class_id=1');
    assert.equal(c.students.length, 8); assert.equal(c.subjects.length, 3);
    const sub1 = c.subjects.find(s => s.id === 1); assert.equal(sub1.sheets['Internal Assessment 1'].status, 'locked');
    assert.equal(c.students[0].per[3].marks['Internal Assessment 1'], 60); assert.notEqual(c.students[0].per[3].final, null);
    assert.equal(c.students[0].per[1].final, null, 'subject 1 was reopened');
  });
  await t('xlsx exports are real workbooks with full dates incl. day name', async () => {
    for (const kind of ['attendance', 'marks', 'consolidated']) {
      const r = await call('admin', 'GET', 'admin/export?class_id=1&kind=' + kind, null, true); assert.equal(r.status, 200);
      assert(/spreadsheetml/.test(r.headers.get('content-type'))); assert(/\.xlsx"/.test(r.headers.get('content-disposition')));
      const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(await r.arrayBuffer()));
      const names = wb.worksheets.map(w => w.name); assert(names.length >= 1, kind);
      const ws = wb.worksheets[0]; const gen = String(ws.getRow(2).getCell(1).value); assert(/Generated (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), \d+ \w+ \d{4}/.test(gen), gen);
      if (kind === 'marks') { assert.equal(ws.rowCount, 6 + 8 * 3); assert.equal(ws.getRow(4).getCell(5).value, 'CIA-1 /75'); }
      if (kind === 'attendance') {
        const nums = [], dashes = [];
        for (let r = 5; r <= 12; r++) for (let c = 4; c <= 7; c++) { const v = ws.getRow(r).getCell(c).value; if (typeof v === 'number') nums.push(v); else if (v === '-') dashes.push(v); }
        assert(nums.includes(0), 'actual 0% preserved as number, not dash: ' + JSON.stringify(nums));
        assert(nums.some(v => v > 0), 'marked values preserved: ' + JSON.stringify(nums));
        assert.equal(dashes.length, 8, 'one unmarked subject x 8 students renders as explicit dash, got ' + dashes.length);
        assert.equal(ws.rowCount, 4 + 8 + 2, 'legend rows appended');
        const legend = String(ws.getRow(4 + 8 + 2).getCell(1).value);
        assert(/no marked hours yet/.test(legend), legend);
      }
      if (kind === 'consolidated') assert.deepEqual(names, ['Attendance', 'Marks', 'Status']);
    }
    assert.equal((await call('admin', 'GET', 'admin/export?class_id=1&kind=csv')).status, 400);
    assert.equal((await call('inch', 'GET', 'admin/export?class_id=1&kind=marks', null, true)).status, 403);
  });
  await t('parent/student/other endpoints still work', async () => {
    assert.equal((await call('stu', 'GET', 'student/dashboard')).status, 200);
    assert.equal((await call('stu', 'GET', 'student/exams')).status, 200);
    assert.equal((await call('admin', 'GET', 'admin/ranklist?class_id=1')).status, 200);
    assert.equal((await call('admin', 'GET', 'admin/summary')).status, 200);
    assert.equal((await call('stu2', 'GET', 'student/internal')).status, 200);
  });
  await t('public branding: defaults without login, then settings-driven', async () => {
    const r = await fetch(base + '/api/public/branding'); assert.equal(r.status, 200);
    const b = await r.json();
    assert.equal(b.app_name, 'JMC EDU'); assert.equal(b.college_name, 'Jamal Mohamed College'); assert.equal(b.college_place, 'Tiruchirappalli');
    const sv = await call('admin', 'POST', 'admin/settings', { app_name: 'BDU TRACKER', college_name: 'Bharathidasan University', college_tagline: '', college_place: 'Trichy' });
    assert.equal(sv.status, 200, JSON.stringify(sv));
    const b2 = await (await fetch(base + '/api/public/branding')).json();
    assert.equal(b2.app_name, 'BDU TRACKER'); assert.equal(b2.college_name, 'Bharathidasan University'); assert.equal(b2.college_tagline, ''); assert.equal(b2.college_place, 'Trichy');
    const sv2 = await call('admin', 'POST', 'admin/settings', { app_name: 'JMC EDU', college_name: 'Jamal Mohamed College', college_tagline: '(Autonomous)', college_place: 'Tiruchirappalli' });
    assert.equal(sv2.status, 200);
    assert([403,404].includes((await call('stu', 'POST', 'admin/settings', { app_name: 'HACK' })).status), 'student blocked from settings');
    assert.equal((await call('staff', 'POST', 'admin/settings', { app_name: 'HACK' })).status, 403);
  });
  await t('import students: validation, dupes, login creation, dept scoping', async () => {
    const bad = await call('admin', 'POST', 'admin/import-students', { class_id: 1, rows: [] }); assert.equal(bad.status, 400);
    const noCls = await call('admin', 'POST', 'admin/import-students', { class_id: 999, rows: [{ name: 'X', reg_no: 'X1' }] }); assert.equal(noCls.status, 404);
    const rows = [
      { name: 'Imp One', reg_no: '26IMP001', roll_no: 'R1', mobile: '9800000001' },
      { name: 'Imp Two', reg_no: '26IMP002', roll_no: 'R2' },
      { name: '', reg_no: '26IMP003' },
      { name: 'Imp Dupe', reg_no: '99SEED01' },
      { name: 'Imp BadMob', reg_no: '26IMP004', mobile: '123' },
      { name: 'Imp One Again', reg_no: '26IMP001' },
      { name: 'Imp DupeMob', reg_no: '26IMP005', mobile: '9800000001' }
    ];
    const r = await call('admin', 'POST', 'admin/import-students', { class_id: 1, rows });
    assert.equal(r.status, 200, JSON.stringify(r));
    assert.equal(r.inserted, 2, JSON.stringify(r)); assert.equal(r.skipped.length, 5, JSON.stringify(r.skipped));
    const login = await call(null, 'POST', 'login', { mobile: '9800000001', password: 'student123' });
    assert(login.token, 'imported student with mobile can log in');
    const re = await call('admin', 'POST', 'admin/import-students', { class_id: 1, rows: [{ name: 'Imp One', reg_no: '26IMP001', mobile: '9800000099' }] });
    assert.equal(re.inserted, 0); assert.equal(re.skipped.length, 1); assert(/already exists/.test(re.skipped[0].reason));
    const list = await call('admin', 'GET', 'admin/students?class_id=1');
    const two = list.students.find(x => x.reg_no === '26IMP002'); assert(two, 'no-login imported student listed'); assert.equal(two.mobile, null);
    const inD = await call('inch', 'POST', 'admin/import-students', { class_id: 2, rows: [{ name: 'Y', reg_no: '26IMP900' }] });
    assert.equal(inD.status, 200, 'incharge own dept (class 2 = Commerce, dept 2)');
    const outD = await call('inch', 'POST', 'admin/import-students', { class_id: 1, rows: [{ name: 'Z', reg_no: '26IMP901' }] });
    assert.equal(outD.status, 403, 'incharge blocked outside dept');
    assert([403,404].includes((await call('stu', 'POST', 'admin/import-students', { class_id: 1, rows: [{ name: 'W', reg_no: '26IMP902' }] })).status), 'student blocked from import');
  });
  const lg = (mobile, pw, ip, origin) => fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip, ...(origin ? { Origin: origin } : {}) }, body: JSON.stringify({ mobile, password: pw }) });
  await t('security: unknown number and wrong password look identical', async () => {
    const a = await lg('9111111111', 'x', '10.8.0.1'); const b = await lg('9000000001', 'wrong-pass', '10.8.0.2');
    assert.equal(a.status, 401); assert.equal(b.status, 401); assert.deepEqual(await a.json(), await b.json());
  });
  await t('security: unknown-number response time matches wrong-password time (measured, not assumed)', async () => {
    const med = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
    /* many distinct numbers, each tried only twice, so the per-number slow-down (after 10 failures) never enters the measurement */
    const time = async (mobiles, base_ip) => { const out = []; for (let i = 0; i < mobiles.length; i++) { const t0 = process.hrtime.bigint(); await lg(mobiles[i], 'wrong-' + i, base_ip + i); out.push(Number(process.hrtime.bigint() - t0) / 1e6); } return med(out); };
    const real = ['9000000001', '9000000002', '9000000003', '9000000004', '9000000005'], fake = (k) => real.map((_, i) => '93' + k + String(1000000 + i).slice(1));
    await time(fake(0), '10.7.9.'); /* warm up */
    const kn = [], un = []; for (let r = 0; r < 4; r++) { kn.push(await time(real, '10.7.' + (10 + r) + '.')); un.push(await time(fake(r + 1), '10.7.' + (20 + r) + '.')); }
    const known = med(kn), unknown = med(un);
    const ratio = unknown / known; console.log('   timing medians ms: known-number wrong-pw=' + known.toFixed(1) + ' unknown-number=' + unknown.toFixed(1) + ' ratio=' + ratio.toFixed(2));
    assert(ratio > 0.8 && ratio < 1.25, 'timing differs too much: ratio ' + ratio);
  });
  await t('security: throttle blocks only the attacking IP+number, never the real user elsewhere', async () => {
    let last; for (let i = 0; i < 6; i++) last = await lg('9000000007', 'bad' + i, '10.9.0.50');
    assert.equal(last.status, 429, 'attacker IP+number pair blocked after 5 failures');
    assert.equal((await lg('9000000007', 'bad', '10.9.0.51')).status, 401, 'same number from another IP is not locked');
    assert.equal((await lg('9000000007', 'Pass@123', '10.9.0.52')).status, 200, 'real user logs in while an attack is running');
    assert.equal((await lg('9000000007', 'Pass@123', '10.9.0.50')).status, 429, 'attacking IP stays blocked even with the right password until the window ends');
  });
  await t('security: shared Wi-Fi with many correct logins is never throttled', async () => {
    for (let i = 0; i < 15; i++) assert.equal((await lg('9000000001', 'Pass@123', '10.9.2.2')).status, 200, 'login ' + i);
  });
  await t('security: distributed guessing on one number is only slowed, never locks the number', async () => {
    const t0 = Date.now(); let st = []; for (let i = 0; i < 14; i++) st.push((await lg('9000000006', 'x' + i, '10.9.3.' + i)).status);
    assert(st.every(x => x === 401), 'no 429 from many IPs: ' + st.join());
    const late = process.hrtime.bigint(); const r = await lg('9000000006', 'Pass@123', '10.9.4.1'); const ms = Number(process.hrtime.bigint() - late) / 1e6;
    assert.equal(r.status, 200, 'real user still logs in'); console.log('   distributed-failure backoff: real login took ' + ms.toFixed(0) + ' ms; 14 failures took ' + (Date.now() - t0) + ' ms total');
  });
  await t('security: same-origin CORS only', async () => {
    const foreign = await fetch(base + '/api/public/branding', { headers: { Origin: 'https://evil.example' } });
    assert.equal(foreign.headers.get('access-control-allow-origin'), null, 'foreign origin gets no CORS grant');
    const own = await fetch(base + '/api/public/branding', { headers: { Origin: 'https://edutrack-two-mauve.vercel.app' } });
    assert.equal(own.headers.get('access-control-allow-origin'), 'https://edutrack-two-mauve.vercel.app');
  });
  await t('security: sessions end when the account is reset, re-roled or deleted; legacy tokens still work until cutoff', async () => {
    const crypto = require('crypto'); const hh = (pw) => { const salt = crypto.randomBytes(16).toString('hex'); return 's1$' + salt + '$' + crypto.scryptSync(String(pw), salt, 64).toString('hex'); };
    const mk = async (mobile) => (await db.query("INSERT INTO users(name,mobile,role,password_hash) VALUES($1,$2,'staff',$3) RETURNING id", ['Sess ' + mobile, mobile, hh('Pass@123')])).rows[0].id;
    const probe = (token) => fetch(base + '/api/admin/marksheet?subject_id=1', { headers: { Authorization: 'Bearer ' + token } }).then(r => r.status);
    const uid = await mk('9777000001'); const l1 = await (await lg('9777000001', 'Pass@123', '10.6.0.1')).json();
    assert.notEqual(await probe(l1.token), 401, 'fresh token works');
    const rs = await call('super', 'POST', 'admin/users', { action: 'reset', user_id: uid, password: 'NewPass@456' }); assert.equal(rs.status, 200, JSON.stringify(rs));
    assert.equal(await probe(l1.token), 401, 'token from before the password reset is rejected');
    const l2 = await (await lg('9777000001', 'NewPass@456', '10.6.0.2')).json(); assert.notEqual(await probe(l2.token), 401, 'new login works');
    await db.query("UPDATE users SET role='student' WHERE id=$1", [uid]); assert.equal(await probe(l2.token), 401, 'token with an outdated role is rejected');
    await db.query("UPDATE users SET role='staff' WHERE id=$1", [uid]); await db.query('DELETE FROM users WHERE id=$1', [uid]); assert.equal(await probe(l2.token), 401, 'deleted account token is rejected');
    const uid2 = await mk('9777000002'); const body = Buffer.from(JSON.stringify({ uid: uid2, role: 'staff', name: 'legacy', exp: Date.now() + 864e5 })).toString('base64url');
    const legacy = body + '.' + require('crypto').createHmac('sha256', 'test-secret').update(body).digest('base64url');
    if (Date.now() <= Date.parse('2026-11-12T00:00:00Z')) {
      assert.notEqual(await probe(legacy), 401, 'legacy token works only during the documented grace period');
    } else {
      assert.equal(await probe(legacy), 401, 'legacy token is rejected after the documented cutoff');
    }
    const unsigned = body + '.AAAA'; assert.equal(await probe(unsigned), 401, 'unsigned token rejected');
    const forged = Buffer.from(JSON.stringify({ uid: uid2, role: 'admin', name: 'f', exp: Date.now() + 864e5 })).toString('base64url') + '.' + legacy.split('.')[1]; assert.equal(await probe(forged), 401, 'payload-tampered/pv-stripped token with old MAC rejected');
  });
  await t('fees: Director/Admin/Superadmin only for ledger, create and status; student sees own fees', async () => {
    const stuId = await sid('Aarav').catch(() => ids[0]);
    const n0 = (await db.query('SELECT count(*)::int c FROM exam_fees')).rows[0].c;
    const mk = (who) => call(who, 'POST', 'admin/college', { kind: 'fee', student_id: ids[0], title: 'Gate test ' + who, amount: 10 });
    for (const who of ['staff', 'staff2', 'inch']) { let r = await mk(who); assert.equal(r.status, 403, who + ' cannot create fee'); }
    assert.equal((await db.query('SELECT count(*)::int c FROM exam_fees')).rows[0].c, n0, 'denied roles wrote nothing');
    for (const who of ['admin', 'super']) { let r = await mk(who); assert.equal(r.status, 200, who + ' can create fee'); }
    const row = (await db.query("SELECT id FROM exam_fees WHERE title='Gate test admin'")).rows[0];
    for (const who of ['staff', 'staff2', 'inch']) { let r = await call(who, 'POST', 'admin/fee-status', { id: row.id, status: 'paid' }); assert.equal(r.status, 403, who + ' cannot change fee status'); }
    assert.equal((await db.query('SELECT status FROM exam_fees WHERE id=$1', [row.id])).rows[0].status, 'due', 'status unchanged by denied roles');
    for (const who of ['admin', 'super']) { let r = await call(who, 'POST', 'admin/fee-status', { id: row.id, status: 'paid' }); assert.equal(r.status, 200, who + ' can change fee status'); }
    for (const who of ['staff', 'staff2', 'inch']) { let r = await call(who, 'GET', 'admin/college'); assert.equal(r.status, 200); assert.equal((r.fees || []).length, 0, who + ' gets no fee ledger rows'); assert(r.students && r.books, who + ' still gets library/semester data'); }
    for (const who of ['admin', 'super']) { let r = await call(who, 'GET', 'admin/college'); assert((r.fees || []).length >= 2, who + ' sees ledger'); }
    let r = await call('stu', 'GET', 'student/fees'); assert.equal(r.status, 200); assert(Array.isArray(r.fees), 'student own fees ok');
  });
  console.log(results.join('\n')); server.close(); process.exit(process.exitCode || 0);
})().catch(e => { console.log(results.join('\n')); console.error('FATAL', e); process.exit(1); });
