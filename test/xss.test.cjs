/* Stored-XSS probe on the isolated PGlite fixture: hostile names/subjects must render as text, never as markup. */
const puppeteer = require('puppeteer-core'); const assert = require('assert'); const { init } = require('./server.cjs');
(async () => {
  process.env.PORT = 0; const { server, db } = await init(); const base = 'http://127.0.0.1:' + server.address().port;
  const P = '<img src=x onerror="window.__xss=1"><svg onload="window.__xss=1">';
  await db.query("UPDATE students SET name=$1 WHERE id=(SELECT min(id) FROM students WHERE class_id=1)", [P]);
  await db.query("UPDATE subjects SET name=$1 WHERE id=1", [P]);
  await db.query("UPDATE users SET name=$1 WHERE mobile='9000000002'", [P]);
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'], headless: 'new' });
  const out = []; let fails = 0;
  async function session(mobile) {
    const ctx = await browser.createBrowserContext(); const page = await ctx.newPage(); page.on('dialog', d => { fails++; out.push('DIALOG ' + d.message()); d.dismiss(); });
    await page.setViewport({ width: 1100, height: 900 });
    await page.goto(base + '/#/login'); await page.waitForSelector('#lm'); await new Promise(r => setTimeout(r, 2200));
    await page.type('#lm', mobile); await page.type('#lp', 'Pass@123'); await page.click('#lbtn');
    await page.waitForFunction(() => !document.getElementById('lbtn'), { timeout: 8000 }); await new Promise(r => setTimeout(r, 1900)); return page;
  }
  const visit = async (page, who, routes) => { for (const h of routes) { await page.evaluate(x => { location.hash = x; }, h); await new Promise(r => setTimeout(r, 900));
    const r = await page.evaluate(() => ({ xss: window.__xss === 1, inj: !!document.querySelector('#app img[src="x"], #app svg[onload]'), txt: document.body.innerText.includes('<img src=x') }));
    out.push(`${r.xss || r.inj ? 'FAIL' : 'PASS'} ${who} ${h} xss=${r.xss} injectedNode=${r.inj} shownAsText=${r.txt}`); if (r.xss || r.inj) fails++; } };
  const adm = await session('9000000004'); await visit(adm, 'admin', ['#/s/home', '#/s/marks', '#/s/consol', '#/s/students', '#/s/approvals']);
  const staff = await session('9000000002'); await visit(staff, 'staff', ['#/s/home', '#/s/marks', '#/s/attendance']);
  const stu = await session('9000000001'); await visit(stu, 'student', ['#/home', '#/result/final', '#/timetable']);
  console.log(out.join('\n')); console.log('XSS PROBE failures:', fails); await browser.close(); server.close(); process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
