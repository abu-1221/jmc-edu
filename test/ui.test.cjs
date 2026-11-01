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
  await staff.select('#msub', '1'); await new Promise(r => setTimeout(r, 900));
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
  await go(staff, '#/s/home', '.greet'); await go(staff, '#/s/marks', '.mk-list'); await staff.select('#msub', '1'); await new Promise(r => setTimeout(r, 800));
  assert((await staff.$$eval('input.mc[data-i="0"]', r => r.length)) === 8); ok('column editable again after admin access');
  await shot(staff, '07-staff-edit-access');
  const c0 = await staff.$$('input.mc[data-i="0"]'); const editSid = await c0[4].evaluate(e => e.dataset.sid); await c0[4].evaluate(e => { e.focus(); e.select(); }); await c0[4].type('56');
  await colAct(staff, 0, 'lock'); await staff.click('#shyes'); await new Promise(r => setTimeout(r, 1000));
  assert.equal(Number((await db.query("SELECT marks_obtained v FROM marks WHERE subject_id=1 AND assessment='Internal Assessment 1' AND student_id=" + editSid)).rows[0].v), 56); ok('edited value saved and column locked again');
  // fill the rest via API to reach submit stage, attendance via db
  const api = async (tok, path, body) => (await fetch(base + '/api/' + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: body ? JSON.stringify(body) : undefined })).json();
  const tk = (await (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile: '9000000002', password: 'Pass@123' }) })).json()).token;
  const ids = (await db.query('SELECT id FROM students WHERE class_id=1 ORDER BY id')).rows.map(r => r.id);
  await go(staff, '#/s/home', '.greet'); await go(staff, '#/s/marks', '.mk-list'); await staff.select('#msub', '1'); await new Promise(r => setTimeout(r, 800));
  await shot(staff, '08-staff-not-ready', true);
  for (const [a, v] of [['Internal Assessment 2', 52], ['Assignment 1', 3], ['Assignment 2', 2], ['Library', 1]]) await api(tk, 'admin/marksheet', { subject_id: 1, assessment: a, action: 'lock', records: ids.map(id => ({ student_id: id, marks: v })) });
  await api(tk, 'admin/attendance', { class_id: 1, date: '2026-09-28', hour: 1, records: ids.map((id, i) => ({ student_id: id, status: i % 3 ? 'present' : 'absent' })) });
  await go(staff, '#/s/home', '.greet'); await go(staff, '#/s/marks', '.mk-list'); await staff.select('#msub', '1'); await new Promise(r => setTimeout(r, 800));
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
  // ---------- v19 Director-update pages ----------
  const staffTk2 = (await (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile: '9000000002', password: 'Pass@123' }) })).json()).token;
  const ros = await (await fetch(base + '/api/admin/roster?class_id=1&date=2026-10-12&hour=1', { headers: { Authorization: 'Bearer ' + staffTk2 } })).json();
  const sid1 = ros.students[0].id;
  const cresp = await fetch(base + '/api/admin/attendance-corrections', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + staffTk2 }, body: JSON.stringify({ student_id: sid1, date: '2026-09-01', hour: 1, reason: 'Wrongly marked absent' }) });
  assert.equal(cresp.status, 200, 'correction request seeded for UI flow');

  await go(staff, '#/s/corrections', '#crload');
  assert((await txt(staff, '#app')).includes('Wrongly marked absent'), 'staff sees own request');
  await shot(staff, '18-staff-corrections', true); ok('staff corrections page: request form plus own request listed');

  await go(admin, '#/s/corrections', '[data-approve]');
  await shot(admin, '19-admin-corrections'); ok('admin corrections page: approve and deny visible');
  await admin.click('[data-approve]');
  await admin.waitForFunction(() => document.getElementById('app').innerText.includes('Approved'), { timeout: 8000 });
  assert((await txt(admin, '#app')).includes('Approved'), 'approved state shown');
  await shot(admin, '20-admin-correction-approved'); ok('admin approves correction request');

  await go(admin, '#/s/allot', '#alc');
  assert((await txt(admin, '#app')).includes('Choose staff to add'), 'allotment form rendered');
  await shot(admin, '21-admin-allot', true); ok('staff allotment page renders');

  await go(admin, '#/s/markcfg', '#cfs');
  await admin.select('#cfs', '2'); await admin.waitForSelector('#cftotal', { timeout: 8000 }); await new Promise(r => setTimeout(r, 400));
  assert((await txt(admin, '#app')).includes('Components add up exactly'), 'balance line shows exact sum');
  await shot(admin, '22-admin-markcfg', true); ok('marks setup page renders with live balance');

  await go(admin, '#/s/attrange', '#rggo');
  await admin.evaluate(() => { document.getElementById('rgfrom').value = '2026-09-01'; document.getElementById('rgto').value = '2026-09-04'; });
  await admin.click('#rggo');
  await admin.waitForFunction(() => document.querySelector('#rngout') && /subject-wise/i.test(document.querySelector('#rngout').innerText), { timeout: 8000 });
  assert(/of marked/i.test(await txt(admin, '#rngout')), 'denominator basis shown');
  await shot(admin, '23-admin-attrange', true); ok('attendance range search renders subject-wise and day-wise tables');

  await go(admin, '#/s/reports', '#rpgo');
  assert((await txt(admin, '#app')).includes('Download report'), 'reports page rendered');
  await shot(admin, '24-admin-reports'); ok('reports page renders (download bytes covered by API tests)');

  await go(admin, '#/more', '.titem');
  const moreTxt = await txt(admin, '#app');
  for (const m of ['Staff Allotment', 'Marks Setup', 'Attendance Corrections', 'Attendance Search', 'Reports']) assert(moreTxt.includes(m), 'menu has ' + m);
  ok('More menu lists all five new pages');

  const att = await session('9000000001', 'Pass@123'); await go(att, '#/att', '#app'); await new Promise(r => setTimeout(r, 600)); await shot(att, '17-student-attendance-grid');
  assert.deepEqual(errors, [], 'browser errors: ' + errors.join(' | ')); ok('no browser console / page errors');
  console.log(out.join('\n')); await browser.close(); server.close(); process.exit(0);
})().catch(async e => { console.log(out.join('\n')); console.error('FAIL', e.message); process.exit(1); });

