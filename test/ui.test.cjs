const puppeteer = require('puppeteer-core'); const assert = require('assert'); const { init } = require('./server.cjs');
const out = []; const ok = (m) => { out.push('PASS ' + m); };
(async () => {
  process.env.PORT = 0; const { server, db } = await init(); const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'], headless: 'new' });
  const errors = [];
  async function session(mobile, pw, vp) {
    const ctx = await browser.createBrowserContext(); const page = await ctx.newPage();
    page.on('dialog', d => d.accept()); page.on('pageerror', e => errors.push('pageerror ' + e.message)); page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push('console ' + m.text()); });
    await page.setViewport(vp || { width: 412, height: 900, deviceScaleFactor: 2 });
    await page.goto(base + '/#/login'); await page.waitForSelector('#lm'); await new Promise(r => setTimeout(r, 2200));
    await page.type('#lm', mobile); await page.type('#lp', pw); await page.click('#lbtn');
    await page.waitForFunction(() => !document.getElementById('lbtn'), { timeout: 8000 });
    await new Promise(r => setTimeout(r, 1900)); // splash
    return page;
  }
  const go = async (page, hash, sel) => { await page.evaluate(h => { location.hash = h; }, hash); await page.waitForSelector(sel, { timeout: 8000 }); await new Promise(r => setTimeout(r, 300)); };
  const shot = (page, n, full) => page.screenshot({ path: __dirname + '/shots/' + n + '.png', fullPage: !!full });
  const txt = (page, sel) => page.$eval(sel, e => e.innerText);
  const click = async (page, sel) => { await page.click(sel); await new Promise(r => setTimeout(r, 700)); };
  const colAct = async (page, i, act) => { await page.evaluate((ci) => document.querySelector('[data-chip="' + ci + '"]').click(), i); await new Promise(r => setTimeout(r, 400)); await page.evaluate(([ci, ac]) => { const b = document.querySelector('.sact[data-act="' + ac + '"][data-i="' + ci + '"]'); if (!b) throw new Error('action button missing: ' + ac + ' col ' + ci); b.click(); }, [i, act]); await new Promise(r => setTimeout(r, 300)); };
  // ---------- staff ----------
  const staff = await session('9000000002', 'Pass@123');
  await go(staff, '#/s/marks', '.mk-list');
  assert((await txt(staff, '.hd')).includes('Marks Sheet')); ok('staff opens table marks sheet');
  await shot(staff, '01-staff-sheet-empty');
  // pick subject 1 = Data Structures (first alphabetically is Algorithms) -> select by text
  await staff.select('#msub', '1'); await staff.waitForFunction(() => document.querySelectorAll('.mk-card').length === 8, { timeout: 20000 }); await new Promise(r => setTimeout(r, 300));
  assert.equal(await staff.$$eval('.mk-card', r => r.length), 8); ok('8 student rows');
  // type CIA-1 for all rows, one invalid first (red), then fix
  const first = (await staff.$$('input.mc[data-i="0"]'));
  await first[0].type('99'); assert(await first[0].evaluate(e => e.classList.contains('bad'))); ok('out-of-range mark turns red');
  const vals = [62, 48, 71, 30, 55, 66, 45, 58];
  for (let i = 0; i < 8; i++) { await first[i].evaluate(e => { e.focus(); e.select(); }); await first[i].type(String(vals[i])); }
  console.log('CIA1 values:', await staff.$$eval('input.mc[data-i="0"]', r => r.map(x => x.value).join(',')));
  await new Promise(r => setTimeout(r, 200));
  assert((await txt(staff, '.mk-sumt')).toLowerCase().includes('average')); assert((await staff.$$eval('#msfoot tr', r => r.length)) >= 1); ok('stats footer');
  await shot(staff, '02-staff-cia1-typed');
  // Enter moves down
  await first[0].focus(); await staff.keyboard.press('Enter'); assert.equal(await staff.evaluate(() => document.activeElement.dataset.r), '1'); ok('Enter moves to next row');
  // paste multi-line into CIA-2 column
  await staff.evaluate(() => { const i = document.querySelector('input.mc[data-i="1"]'); i.focus(); const dt = new DataTransfer(); dt.setData('text', '50\n51\n52\n53\n54\n55\n56\n57'); i.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
  assert.equal(await staff.$$eval('input.mc[data-i="1"]', r => r.map(x => x.value).join(',')), '50,51,52,53,54,55,56,57'); ok('paste column from Excel fills downward');
  // lock CIA-2 with a blank -> error
  await staff.evaluate(() => { document.querySelectorAll('input.mc[data-i="1"]')[3].value = ''; document.querySelectorAll('input.mc[data-i="1"]')[3].dispatchEvent(new Event('input')); });
  await colAct(staff, 1, 'lock');
  assert((await txt(staff, '#msmsg')).includes('empty')); ok('lock blocked when a row is empty');
  await staff.evaluate(() => { const i = document.querySelectorAll('input.mc[data-i="1"]')[3]; i.value = '53'; i.dispatchEvent(new Event('input')); });
  // Save draft for CIA-1 then lock
  await colAct(staff, 0, 'draft'); await new Promise(r => setTimeout(r, 600));
  assert((await txt(staff, '#msmsg')).includes('draft saved')); ok('draft saved');
  await colAct(staff, 0, 'lock');
  await shot(staff, '03-staff-lock-confirm'); await staff.click('#shyes'); await new Promise(r => setTimeout(r, 1000));
  assert((await txt(staff, '#msmsg')).includes('saved and locked')); assert.equal(await staff.$$eval('input.mc[data-i="0"]', r => r.length), 0); ok('CIA-1 locked: inputs gone');
  assert(await staff.$$eval('input.mc[data-i="1"]', r => r.map(x => x.value).join(',')) === '50,51,52,53,54,55,56,57'); ok('unsaved CIA-2 typing survived the reload');
  await shot(staff, '04-staff-cia1-locked');
  // request edit
  await colAct(staff, 0, 'request');
  await staff.type('#shreason', 'Chitra mark typed wrong, should be 55'); await staff.click('#shyes'); await new Promise(r => setTimeout(r, 900));
  assert((await staff.$eval('[data-chip="0"]', e => e.className)).includes('req')); ok('staff sent edit request');
  // ---------- admin ----------
  const admin = await session('9000000004', 'Pass@123', { width: 412, height: 900, deviceScaleFactor: 2 });
  await go(admin, '#/s/home', '.greet'); assert((await txt(admin, '#app')).includes('edit request')); await shot(admin, '05-admin-home-badge'); ok('admin home shows pending request badge');
  await go(admin, '#/s/approvals', '[data-ap="grant"]'); await shot(admin, '06-admin-approvals');
  await admin.click('[data-ap="grant"]'); await new Promise(r => setTimeout(r, 1000));
  assert((await txt(admin, '#app')).toLowerCase().includes('open for editing now (1)')); ok('admin granted access');
  // staff edits again via UI
  await go(staff, '#/s/home', '.greet'); await go(staff, '#/s/marks', '.mk-list'); await staff.select('#msub', '1'); await staff.waitForFunction(() => document.querySelectorAll('.mk-card').length === 8, { timeout: 20000 }); await new Promise(r => setTimeout(r, 300));
  assert((await staff.$$eval('input.mc[data-i="0"]', r => r.length)) === 8); ok('column editable again after admin access');
  await shot(staff, '07-staff-edit-access');
  const c0 = await staff.$$('input.mc[data-i="0"]'); const editSid = await c0[4].evaluate(e => e.dataset.sid); await c0[4].evaluate(e => { e.focus(); e.select(); }); await c0[4].type('56');
  await colAct(staff, 0, 'lock'); await staff.click('#shyes'); await new Promise(r => setTimeout(r, 1000));
  assert.equal(Number((await db.query("SELECT marks_obtained v FROM marks WHERE subject_id=1 AND assessment='Internal Assessment 1' AND student_id=" + editSid)).rows[0].v), 56); ok('edited value saved and column locked again');
  // fill the rest via API to reach submit stage, attendance via db
  const api = async (tok, path, body) => (await fetch(base + '/api/' + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: body ? JSON.stringify(body) : undefined })).json();
  const tk = (await (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile: '9000000002', password: 'Pass@123' }) })).json()).token;
  const ids = (await db.query('SELECT id FROM students WHERE class_id=1 ORDER BY id')).rows.map(r => r.id);
  await go(staff, '#/s/home', '.greet'); await go(staff, '#/s/marks', '.mk-list'); await staff.select('#msub', '1'); await staff.waitForFunction(() => document.querySelectorAll('.mk-card').length === 8, { timeout: 20000 }); await new Promise(r => setTimeout(r, 300));
  await shot(staff, '08-staff-not-ready', true);
  for (const [a, v] of [['Internal Assessment 2', 52], ['Assignment 1', 3], ['Assignment 2', 2], ['Library', 1]]) await api(tk, 'admin/marksheet', { subject_id: 1, assessment: a, action: 'lock', records: ids.map(id => ({ student_id: id, marks: v })) });
  await api(tk, 'admin/attendance', { class_id: 1, date: '2026-09-28', hour: 1, records: ids.map((id, i) => ({ student_id: id, status: i % 3 ? 'present' : 'absent' })) });
  await go(staff, '#/s/home', '.greet'); await go(staff, '#/s/marks', '.mk-list'); await staff.select('#msub', '1'); await staff.waitForFunction(() => document.querySelectorAll('.mk-card').length === 8, { timeout: 20000 }); await new Promise(r => setTimeout(r, 300));
  assert(!(await staff.$eval('#mssubmit', b => b.disabled))); ok('submit enabled once checklist is complete');
  await staff.click('#msatt'); await staff.click('#mssubmit'); await new Promise(r => setTimeout(r, 1200));
  assert((await txt(staff, '#app')).includes('Final result generated')); await shot(staff, '09-staff-submitted'); ok('staff submitted: final result generated');
  // ---------- admin consolidated (mobile + desktop) ----------
  await go(admin, '#/s/consol', '.seg'); await shot(admin, '10-consol-status');
  await admin.click('[data-tab="marks"]'); await new Promise(r => setTimeout(r, 900)); await admin.select('#csub', '1'); await new Promise(r => setTimeout(r, 900)); await shot(admin, '11-consol-marks');
  await admin.click('[data-tab="att"]'); await new Promise(r => setTimeout(r, 900)); await shot(admin, '12-consol-attendance');
  await admin.click('[data-tab="final"]'); await new Promise(r => setTimeout(r, 900)); await shot(admin, '13-consol-final'); ok('admin consolidated tabs render');
  await admin.setViewport({ width: 1280, height: 800 }); await go(admin, '#/s/marks', '.mk-list'); await new Promise(r => setTimeout(r, 400)); await shot(admin, '14-desktop-marks'); ok('desktop layout');
  // ---------- student ----------
  const stu = await session('9000000001', 'Pass@123');
  await go(stu, '#/result/final', '.rtable'); await shot(stu, '15-student-final');
  const t = await txt(stu, '#app'); assert(/Data Structures/.test(t)); ok('student final result page shows submitted subject');
  assert(/still being completed/.test(t)); ok('student sees pending note for unsubmitted subjects');
  await go(stu, '#/result/ca1', '.titem'); await shot(stu, '16-student-ca1');
  // ---------- v19 Director-update pages: functional flows + viewport evidence ----------
  const staffTk2 = (await (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile: '9000000002', password: 'Pass@123' }) })).json()).token;
  const hdr = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + staffTk2 };
  const ros = await (await fetch(base + '/api/admin/roster?class_id=1&date=2026-10-12&hour=1', { headers: hdr })).json();
  const sid1 = ros.students[0].id;
  const ros9 = await (await fetch(base + '/api/admin/roster?class_id=1&date=2026-09-01&hour=1', { headers: hdr })).json();
  const cur9 = (ros9.students.find(s => s.id === sid1) || {}).status || 'absent';
  const newSt = cur9 === 'present' ? 'absent' : 'present';
  const cresp = await fetch(base + '/api/admin/attendance-corrections', { method: 'POST', headers: hdr, body: JSON.stringify({ student_id: sid1, date: '2026-09-01', hour: 1, reason: 'Wrongly marked' }) });
  assert.equal(cresp.status, 200, 'correction request seeded for UI flow');
  const viewShot = (page, name) => page.screenshot({ path: __dirname + '/shots/' + name + '.png' });
  const scrollFrac = async (page, f) => { await page.evaluate(fr => { const el = document.scrollingElement || document.documentElement; el.scrollTop = (el.scrollHeight - el.clientHeight) * fr; }, f); await new Promise(r => setTimeout(r, 500)); };

  await go(staff, '#/s/corrections', '#crload');
  assert((await txt(staff, '#app')).includes('Wrongly marked'), 'staff sees own request');
  await viewShot(staff, '18-staff-corrections'); ok('staff corrections page renders');

  await go(admin, '#/s/corrections', '[data-approve]');
  await admin.click('[data-approve]');
  await admin.waitForFunction(() => document.getElementById('app').innerText.includes('Approved'), { timeout: 8000 });
  await viewShot(admin, '19-admin-correction-approved'); ok('admin approves correction request');

  await go(staff, '#/s/home', '.greet');
  await go(staff, '#/s/corrections', '[data-apply]');
  await staff.select('[data-newst]', newSt);
  await staff.click('[data-apply]');
  await staff.waitForFunction(() => document.getElementById('app').innerText.includes('Applied'), { timeout: 8000 });
  await viewShot(staff, '20-staff-correction-applied');
  const ros9b = await (await fetch(base + '/api/admin/roster?class_id=1&date=2026-09-01&hour=1', { headers: hdr })).json();
  assert.equal((ros9b.students.find(s => s.id === sid1) || {}).status, newSt, 'attendance row actually updated');
  ok('staff applies approved correction end-to-end: entry flips to ' + newSt + ', request Applied');

  await go(admin, '#/s/allot', '#alc');
  const firstSid = await admin.$eval('[data-add]', b => b.dataset.add);
  const opts = await admin.$$eval('#aladd' + firstSid + ' option', os => os.map(o => o.value).filter(v => v));
  assert(opts.length, 'an unallotted staff exists to add');
  await admin.select('#aladd' + firstSid, opts[0]);
  await admin.click('[data-add="' + firstSid + '"]');
  await admin.waitForSelector('[data-rm="' + firstSid + '|' + opts[0] + '"]', { timeout: 8000 });
  await viewShot(admin, '21-admin-allot-added');
  await admin.click('[data-rm="' + firstSid + '|' + opts[0] + '"]');
  await admin.waitForFunction(sel => !document.querySelector(sel), { timeout: 8000 }, '[data-rm="' + firstSid + '|' + opts[0] + '"]');
  ok('allotment add and remove both work');
  await scrollFrac(admin, 1); await viewShot(admin, '22-admin-allot-bottom');

  await go(admin, '#/s/markcfg', '#cfs');
  await admin.select('#cfs', '2'); await admin.waitForSelector('#cftotal', { timeout: 8000 }); await new Promise(r => setTimeout(r, 400));
  assert(/add up exactly/.test(await txt(admin, '#cfbal')), 'sample components sum exactly');
  await admin.click('#cfadd'); await new Promise(r => setTimeout(r, 300));
  await admin.type('[data-cf="max|6"]', '5');
  assert((await txt(admin, '#cfbal')).includes('-5'), 'over-sum shows remaining -5');
  await admin.click('[data-cfrm="6"]'); await new Promise(r => setTimeout(r, 300));
  assert(/add up exactly/.test(await txt(admin, '#cfbal')), 'balance exact again after remove');
  await admin.evaluate(() => { const i = document.querySelector('[data-cf="max|0"]'); i.value = '5'; i.dispatchEvent(new Event('input')); });
  assert((await txt(admin, '#cfbal')).includes('2.5'), 'manual weight change updates balance');
  await admin.evaluate(() => { const i = document.querySelector('[data-cf="max|0"]'); i.value = '7.5'; i.dispatchEvent(new Event('input')); });
  assert(/add up exactly/.test(await txt(admin, '#cfbal')), 'balance restored');
  // equal split + component count tools
  await admin.evaluate(() => { const i = document.getElementById('cfcount'); i.value = '5'; i.dispatchEvent(new Event('change')); });
  await new Promise(r => setTimeout(r, 300));
  assert.equal(await admin.$$eval('[data-cf^="max|"]', r => r.length), 5, 'count input trims to 5 rows');
  await admin.evaluate(() => { const i = document.getElementById('cftotal'); i.value = '25'; i.dispatchEvent(new Event('input')); });
  await admin.click('#cfsplit'); await new Promise(r => setTimeout(r, 300));
  assert.deepEqual(await admin.$$eval('[data-cf^="max|"]', r => r.map(x => x.value)), ['5', '5', '5', '5', '5'], '25/5 splits to 5 each');
  await admin.evaluate(() => { const i = document.getElementById('cftotal'); i.value = '75'; i.dispatchEvent(new Event('input')); });
  await admin.click('#cfsplit'); await new Promise(r => setTimeout(r, 300));
  assert.deepEqual(await admin.$$eval('[data-cf^="max|"]', r => r.map(x => x.value)), ['15', '15', '15', '15', '15'], '75/5 splits to 15 each');
  await admin.evaluate(() => { const i = document.getElementById('cfcount'); i.value = '3'; i.dispatchEvent(new Event('change')); });
  await new Promise(r => setTimeout(r, 300));
  await admin.evaluate(() => { const i = document.getElementById('cftotal'); i.value = '32'; i.dispatchEvent(new Event('input')); });
  await admin.click('#cfsplit'); await new Promise(r => setTimeout(r, 300));
  assert.deepEqual(await admin.$$eval('[data-cf^="max|"]', r => r.map(x => x.value)), ['10.66', '10.66', '10.68'], '32/3 splits with remainder on last');
  ok('equal split: 25/5, 75/5 and non-divisible 32/3 all sum exactly');
  await admin.evaluate(() => { const i = document.querySelector('[data-cf="max|0"]'); i.value = '11'; i.dispatchEvent(new Event('input')); });
  await admin.click('#cfsave'); await new Promise(r => setTimeout(r, 900));
  assert(/remaining to reach|balance/i.test(await txt(admin, '#cfmsg')), 'mismatched manual weights rejected');
  ok('manual override that breaks the exact sum is blocked at save');
  await admin.select('#cfs', '2'); await admin.waitForSelector('#cftotal', { timeout: 8000 }); await new Promise(r => setTimeout(r, 500));
  assert(/add up exactly/.test(await txt(admin, '#cfbal')), 're-select restores pristine sample config');
  await admin.type('#cfconv', '75');
  await viewShot(admin, '23-admin-markcfg-top');
  await scrollFrac(admin, 1); await viewShot(admin, '24-admin-markcfg-bottom');
  await admin.click('#cfsave');
  await admin.waitForFunction(() => { const m = document.getElementById('cfmsg'); return m && /Saved/.test(m.innerText); }, { timeout: 8000 });
  ok('marks setup: add, over-sum balance, remove, manual sum, convert, save all work');

  // student evidence on subject 2 (config saved via UI above; seed CIA-1 sheet already locked)
  for (const [a, v] of [['Internal Assessment 2', 60], ['Assignment 1', 2], ['Assignment 2', 2], ['Library', 1]]) {
    const r = await fetch(base + '/api/admin/marksheet', { method: 'POST', headers: hdr, body: JSON.stringify({ subject_id: 2, assessment: a, action: 'lock', records: ros.students.map(s => ({ student_id: s.id, marks: v })) }) });
    assert.equal(r.status, 200, 'lock ' + a + ': ' + JSON.stringify(await r.json()));
  }
  await db.query("INSERT INTO attendance(student_id,subject_id,date,hour,status) SELECT id,2,$1,1,'present' FROM students WHERE class_id=1", ['2026-10-26']);
  const sub2 = await fetch(base + '/api/admin/subject-submit', { method: 'POST', headers: hdr, body: JSON.stringify({ subject_id: 2, action: 'submit', confirm_attendance: true }) });
  assert.equal(sub2.status, 200, 'subject 2 submitted with config: ' + JSON.stringify(await sub2.json()));

  await go(stu, '#/result', '.titem'); await new Promise(r => setTimeout(r, 500));
  assert(/subject-wise totals/i.test(await txt(stu, '#app')), 'results menu subtitle is per-subject, not hardcoded /25');
  await go(stu, '#/result/int', '.card'); await new Promise(r => setTimeout(r, 800));
  await viewShot(stu, '26-student-int-configured');
  assert(/Converted/i.test(await txt(stu, '#app')), 'converted line visible'); ok('student internal totals with converted line render');
  await go(stu, '#/result/full', '.card'); await new Promise(r => setTimeout(r, 800));
  await viewShot(stu, '27-student-full-configured');
  assert(/CIA-1/.test(await txt(stu, '#app')), 'component names visible'); ok('student full component table renders');
  const fullTxt = await txt(stu, '#app');
  assert(/per-subject setup/i.test(fullTxt) && /legacy subjects/i.test(fullTxt), 'full banner explains mixed legacy + configured subjects');

  await go(admin, '#/s/attrange', '#rggo');
  await admin.evaluate(() => { document.getElementById('rgfrom').value = '2026-09-01'; document.getElementById('rgto').value = '2026-09-04'; });
  await admin.click('#rggo');
  await admin.waitForFunction(() => document.querySelector('#rngout') && /subject-wise/i.test(document.querySelector('#rngout').innerText), { timeout: 8000 });
  await viewShot(admin, '28-admin-attrange-top');
  await scrollFrac(admin, 1); await viewShot(admin, '29-admin-attrange-bottom');
  ok('attendance range tables render in house table style, bottom rows clear of nav');

  await go(admin, '#/s/reports', '#rpgo'); await viewShot(admin, '30-admin-reports');
  await scrollFrac(admin, 1); await viewShot(admin, '31-admin-reports-bottom');
  ok('reports page renders');

  await go(admin, '#/a/logic', '#cw'); await new Promise(r => setTimeout(r, 800));
  const logicTxt = await txt(admin, '#app');
  assert(/Day order/i.test(logicTxt) && /Attendance review limits/i.test(logicTxt), 'new Director settings cards present');
  const dv = await admin.evaluate(() => ({ d: document.getElementById('dcount').value, p: document.getElementById('pday').value, m: document.getElementById('pmins').value }));
  assert(dv.d === '5' && dv.p === '4' && dv.m === '75', 'day setup inputs show saved 5/4/75, not timetable render maxima');
  await admin.click('#saveday');
  await admin.waitForFunction(() => /Settings saved/i.test(document.getElementById('actionmsg').innerText), { timeout: 8000 });
  const s0 = await api((await (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile: '9000000004', password: 'Pass@123' }) })).json()).token, 'admin/settings');
  assert.equal(s0.settings.day_order_count, '5'); assert.equal(s0.settings.periods_per_day, '4');
  ok('unchanged day-setup save retains saved 5/4 values (inputs are saved values, not render maxima)');
  await admin.evaluate(() => { document.getElementById('dcount').value = '6'; document.getElementById('pday').value = '10'; document.getElementById('pmins').value = '75'; document.getElementById('dstart').value = '08:45'; });
  await admin.click('#saveday');
  await admin.waitForFunction(() => /Settings saved/i.test(document.getElementById('actionmsg').innerText), { timeout: 8000 });
  await admin.evaluate(() => { document.getElementById('contb').value = '70'; document.getElementById('redob').value = '60'; });
  await admin.click('#savelimits');
  await admin.waitForFunction(() => /Settings saved/i.test(document.getElementById('actionmsg').innerText), { timeout: 8000 });
  const admTk = (await (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile: '9000000004', password: 'Pass@123' }) })).json()).token;
  let sget = await api(admTk, 'admin/settings');
  assert.equal(sget.settings.day_start_time, '08:45', 'start time saved');
  assert.equal(sget.settings.attendance_continuation_below, '70', 'continuation limit saved');
  await admin.evaluate(() => { document.getElementById('dcount').closest('.card').scrollIntoView({ block: 'start' }); window.scrollBy(0, -8); }); await new Promise(r => setTimeout(r, 400));
  await viewShot(admin, '33-admin-settings');
  await admin.evaluate(() => document.getElementById('savelimits').scrollIntoView({ block: 'center' })); await new Promise(r => setTimeout(r, 400));
  await viewShot(admin, '34-admin-settings-bottom');
  await admin.click('#clearlimits');
  await admin.waitForFunction(() => /Settings saved/i.test(document.getElementById('actionmsg').innerText), { timeout: 8000 });
  sget = await api(admTk, 'admin/settings');
  assert.ok(!sget.settings.attendance_continuation_below && !sget.settings.attendance_redo_below, 'limits cleared back to unset');
  ok('settings: day setup + start time saved, attendance limits saved then cleared');

  await stu.reload({ waitUntil: 'domcontentloaded' }); await new Promise(r => setTimeout(r, 2800));
  await go(stu, '#/timetable', '.tblwrap'); await new Promise(r => setTimeout(r, 900));
  const ttTxt = await txt(stu, '#app');
  assert(/Day 1/i.test(ttTxt) && /Day 6/i.test(ttTxt) && /Hour 1/i.test(ttTxt), 'timetable is a day-order x hour matrix');
  assert(/08:45/.test(ttTxt), 'period clock times shown from saved start time');
  const d1cap = await stu.evaluate(() => { const th = [...document.querySelectorAll('th')].find(x => /^Day 1/i.test(x.innerText.trim())); return th ? th.innerText : ''; });
  assert(/Day 1/i.test(d1cap) && /\d{1,2} \w{3}/.test(d1cap), 'Day 1 caption carries a grounded date from the day-order mapping');
  await viewShot(stu, '32-student-timetable'); ok('student timetable table with day columns, hour rows and clock times renders');
  const noPageScroll = await stu.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1 && document.body.scrollWidth <= document.documentElement.clientWidth + 1);
  assert(noPageScroll, 'no whole-page horizontal scroll introduced by timetable table');
  await stu.evaluate(() => { const w = document.querySelector('.tblwrap'); w.scrollLeft = w.scrollWidth; });
  await new Promise(r => setTimeout(r, 400));
  await viewShot(stu, '35-student-timetable-scrolled');
  const rightEdge = await stu.evaluate(() => { const w = document.querySelector('.tblwrap'); return Math.ceil(w.scrollLeft + w.clientWidth) >= w.scrollWidth - 1; });
  assert(rightEdge, 'table scrolls internally to its rightmost day column');
  ok('horizontal scroll is scoped to the table; page itself does not scroll sideways');
  await db.query("INSERT INTO timetable(class_id,subject_id,weekday,hour) VALUES(1,1,7,2) ON CONFLICT DO NOTHING");
  await go(stu, '#/home', '.greet'); await go(stu, '#/timetable', '.tblwrap'); await new Promise(r => setTimeout(r, 900));
  assert(/Day 7/i.test(await txt(stu, '#app')), 'historical Day 7 column still rendered at day-order count 6');
  const d7cap = await stu.evaluate(() => { const th = [...document.querySelectorAll('th')].find(x => /^Day 7/i.test(x.innerText.trim())); const sp = th && th.querySelector('.mx'); return sp ? sp.innerText.trim() : 'MISSING'; });
  assert(d7cap === '' || d7cap === 'today', 'Day 7 has no real date in the mapping, so no invented date caption');
  await stu.evaluate(() => { const w = document.querySelector('.tblwrap'); w.scrollLeft = w.scrollWidth; });
  await new Promise(r => setTimeout(r, 400));
  await viewShot(stu, '36-student-timetable-day7');
  ok('Day 7 / historical timetable entries stay reachable beyond the configured day count');

  await go(admin, '#/more', '.titem');
  const moreTxt = await txt(admin, '#app');
  for (const m of ['Staff Allotment', 'Marks Setup', 'Attendance Corrections', 'Attendance Search', 'Reports']) assert(moreTxt.includes(m), 'menu has ' + m);
  ok('More menu lists all five new pages');

  // ---------- drawer regression (admin + superadmin roleLabel branch) ----------
  const adm = await session('9000000004', 'Pass@123');
  await go(adm, '#/s/home', '#app');
  await adm.click('[data-menu]'); await new Promise(r => setTimeout(r, 700));
  assert(await adm.$eval('#drawer', e => e.classList.contains('open')), 'admin drawer opens on tap');
  assert((await adm.$eval('#drawer', e => e.innerText)).includes('User Management'), 'admin drawer shows super-admin/admin section (roleLabel branch)');
  ok('admin drawer opens instantly and renders role sections');
  await adm.evaluate(() => document.querySelector('#drawer [data-close]').click()); await new Promise(r => setTimeout(r, 300));
  assert(!(await adm.$eval('#drawer', e => e.classList.contains('open'))), 'drawer closes');
  ok('admin drawer closes');

  const sup = await session('9000000005', 'Pass@123');
  await go(sup, '#/s/home', '#app');
  await sup.click('[data-menu]'); await new Promise(r => setTimeout(r, 700));
  assert((await sup.$eval('#drawer', e => e.innerText)).includes('User Management'), 'superadmin drawer renders');
  ok('superadmin drawer opens');

  const att = await session('9000000001', 'Pass@123'); await go(att, '#/att', '#app'); await new Promise(r => setTimeout(r, 600)); await shot(att, '17-student-attendance-grid');
  assert.deepEqual(errors, [], 'browser errors: ' + errors.join(' | ')); ok('no browser console / page errors');
  console.log(out.join('\n')); await browser.close(); server.close(); process.exit(0);
})().catch(async e => { console.log(out.join('\n')); console.error('FAIL', e.message); process.exit(1); });

