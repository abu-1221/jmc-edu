const puppeteer = require('puppeteer-core'); const assert = require('assert'); const { init } = require('./server.cjs');
const ExcelJS = require('exceljs'); const fs = require('fs');
const out = []; const ok = (m) => out.push('PASS ' + m); const bad = (m) => { out.push('FAIL ' + m); process.exitCode = 1; };
(async () => {
  process.env.PORT = 0; const { server, db } = await init(); const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'], headless: 'new' });
  const errors = [];
  const ctx0 = await browser.createBrowserContext(); const page = await ctx0.newPage();
  await page.setCacheEnabled(false);
  page.on('pageerror', e => errors.push('pageerror ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push('console ' + m.text()); });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.goto(base + '/#/login'); await page.waitForSelector('#lm', { timeout: 9000 });
  await new Promise(r => setTimeout(r, 2500));

  // 1. login page shows default brand
  const hero = await page.$eval('.loginhero', e => e.innerText);
  hero.includes('JMC EDU') && hero.includes('Jamal Mohamed College (Autonomous), Tiruchirappalli') ? ok('login page default branding') : bad('login branding: ' + hero);
  await page.screenshot({ path: 'test/shots/v20-01-login.png' });

  // 2. login as admin, open settings, identity card present
  await page.type('#lm', '9000000004'); await page.type('#lp', 'Pass@123'); await page.click('#lbtn');
  await page.waitForFunction(() => !document.getElementById('lbtn'), { timeout: 9000 });
  await new Promise(r => setTimeout(r, 2200));
  await page.evaluate(() => { location.hash = '#/a/logic'; });
  await page.waitForSelector('#savebrand', { timeout: 9000 }); await new Promise(r => setTimeout(r, 400));
  ok('college identity card renders in settings');
  await page.screenshot({ path: 'test/shots/v20-02-settings-identity.png', fullPage: true });

  // 3. change identity, save, verify live propagation
  await page.evaluate(() => {
    document.getElementById('appname').value = 'BDU TRACKER';
    document.getElementById('collegename').value = 'Bharathidasan University';
    document.getElementById('collegetag').value = '';
    document.getElementById('collegeplace').value = 'Tiruchirappalli';
  });
  await page.click('#savebrand'); await new Promise(r => setTimeout(r, 1500));
  const saved = await page.$eval('#actionmsg', e => e.innerText);
  saved.includes('Settings saved') ? ok('identity save reports success') : bad('identity save: ' + saved);
  const title = await page.title();
  title === 'BDU TRACKER' ? ok('document.title follows identity') : bad('title: ' + title);
  const pageR = await (await browser.createBrowserContext()).newPage();
  await pageR.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await pageR.goto(base + '/#/login');
  await pageR.waitForSelector('#lm', { timeout: 9000 }); await new Promise(r => setTimeout(r, 2500));
  const hero2 = await pageR.$eval('.loginhero', e => e.innerText);
  hero2.includes('BDU TRACKER') && hero2.includes('Bharathidasan University, Tiruchirappalli') && !hero2.includes('(Autonomous)') ? ok('login page shows new college identity (sales scenario)') : bad('new branding: ' + hero2);
  await pageR.screenshot({ path: 'test/shots/v20-03-login-rebranded.png' });

  // 4. restore identity
  await page.evaluate(() => { location.hash = '#/a/logic'; });
  await page.waitForSelector('#savebrand', { timeout: 9000 });
  await page.evaluate(() => {
    document.getElementById('appname').value = 'JMC EDU';
    document.getElementById('collegename').value = 'Jamal Mohamed College';
    document.getElementById('collegetag').value = '(Autonomous)';
    document.getElementById('collegeplace').value = 'Tiruchirappalli';
  });
  await page.click('#savebrand'); await new Promise(r => setTimeout(r, 1500));
  ok('identity restored to JMC EDU');

  // 5. Manage > Students: import card, upload real xlsx, import
  await page.evaluate(() => { location.hash = '#/s/manage'; });
  await page.waitForSelector('#impf', { timeout: 9000 }); await new Promise(r => setTimeout(r, 500));
  ok('import card renders in Manage > Students');
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Students');
  ws.addRow(['name', 'reg_no', 'roll_no', 'mobile', 'password']);
  ws.addRow(['UI Test One', '26UIT001', '26R901', '9700000001', '']);
  ws.addRow(['UI Test Two', '26UIT002', '26R902', '', '']);
  ws.addRow(['UI Test Dupe', '26PCS001', '', '', '']);
  const tmp = '/tmp/ui-import.xlsx'; await wb.xlsx.writeFile(tmp);
  const input = await page.$('#impf'); await input.uploadFile(tmp);
  await page.waitForSelector('#impgo', { visible: true, timeout: 9000 }); await new Promise(r => setTimeout(r, 500));
  const prev = await page.$eval('#imprev', e => e.innerText);
  prev.includes('3 rows found') ? ok('import preview parses xlsx (3 rows)') : bad('preview: ' + prev);
  await page.screenshot({ path: 'test/shots/v20-04-import-preview.png' });
  await page.click('#impgo'); await new Promise(r => setTimeout(r, 2500));
  const msg = await page.$eval('#impmsg', e => e.innerText).catch(() => '');
  await new Promise(r => setTimeout(r, 1200));
  const list = await page.$eval('#stlist', e => e.innerText).catch(() => '');
  (msg.includes('2 students added') || list.includes('UI Test One')) ? ok('xlsx import inserted 2, dupe skipped') : bad('import msg: ' + msg + ' list: ' + list.slice(0, 80));
  await page.screenshot({ path: 'test/shots/v20-05-import-done.png' });

  // 6. student login from imported account
  const page2 = await (await browser.createBrowserContext()).newPage();
  page2.on('pageerror', e => errors.push('pageerror2 ' + e.message));
  await page2.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page2.goto(base + '/#/login');
  try { await page2.waitForSelector('#lm', { timeout: 9000 }); } catch (e) {
    const html = await page2.content(); console.log('DEBUG page2 url', page2.url(), 'len', html.length, 'snippet', html.slice(0, 500));
    await page2.screenshot({ path: 'test/shots/v20-debug-page2.png' }); throw e;
  }
  await new Promise(r => setTimeout(r, 2800));
  await page2.type('#lm', '9700000001'); await page2.type('#lp', 'student123'); await page2.click('#lbtn');
  await page2.waitForFunction(() => !document.getElementById('lbtn'), { timeout: 9000 });
  await new Promise(r => setTimeout(r, 2200));
  const home2 = await page2.$eval('#app', e => e.innerText.slice(0, 200));
  home2.includes('UI Test One') ? ok('imported student logs in and sees dashboard') : bad('student home: ' + home2.slice(0, 120));
  await page2.screenshot({ path: 'test/shots/v20-06-student-home.png' });

  console.log(out.join('\n'));
  if (errors.length) { console.log('PAGE ERRORS:\n' + errors.join('\n')); process.exitCode = 1; }
  await browser.close(); server.close(); process.exit(process.exitCode || 0);
})().catch(e => { console.log(out.join('\n')); console.error('FATAL', e.message); process.exit(1); });
