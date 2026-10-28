// Regression test: async page renders must not paint over a page the user already
// navigated away to (the on-device "Cannot set properties of null (setting 'oninput')"
// error on #/s/manage). Drives the real app + real API handler on PGlite, with
// artificially slowed API responses to force the race window open.
const puppeteer = require('puppeteer-core'); const assert = require('assert'); const { init } = require('./server.cjs');
const out = []; const ok = (m) => { out.push('PASS ' + m); console.log('PASS ' + m); };
(async () => {
  process.env.PORT = 0; const { server } = await init(); const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'], headless: 'new' });
  const page = await browser.newPage();
  const pageerrors = [];
  page.on('pageerror', e => pageerrors.push(String(e.message)));
  page.on('dialog', d => d.accept());
  await page.setViewport({ width: 412, height: 900, deviceScaleFactor: 2 });
  await page.goto(base + '/#/login'); await page.waitForSelector('#lm'); await new Promise(r => setTimeout(r, 2200));
  await page.type('#lm', '9000000002'); await page.type('#lp', 'Pass@123'); await page.click('#lbtn');
  await page.waitForFunction(() => !document.getElementById('lbtn'), { timeout: 8000 });
  await new Promise(r => setTimeout(r, 1900));
  await page.setRequestInterception(true);
  let rules = [];
  page.on('request', (req) => {
    const rule = rules.find(r => r.match.test(req.url()));
    if (!rule) return req.continue();
    if (rule.status) return req.respond({ status: rule.status, contentType: 'application/json', body: rule.body || '{"error":"forced test failure"}' });
    setTimeout(() => req.continue(), rule.delay);
  });
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const appText = () => page.evaluate(() => document.getElementById('app').innerText);
  const hash = () => page.evaluate(() => location.hash);
  const waitText = (t) => page.waitForFunction((x) => document.getElementById('app') && document.getElementById('app').innerText.includes(x), { timeout: 12000 }, t);
  const assertClean = async (label) => {
    const t = await appText();
    assert(!/Cannot set properties|Cannot read properties/.test(t), label + ': no TypeError card on page');
    assert(!/\bRetry\b/.test(t), label + ': no error Retry card on page');
  };
  // ---- Test A: Manage render racing a fast navigate-away to s/home ----
  rules = [{ match: /\/api\/admin\/students\?/, delay: 1200 }];
  await page.evaluate(() => { location.hash = '#/s/manage'; });
  await sleep(200);
  await page.evaluate(() => { location.hash = '#/s/home'; });
  await waitText('Staff Home');
  await sleep(2600); // let the delayed students response land and any stale render misbehave
  assert.equal(await hash(), '#/s/home', 'A: still on s/home');
  assert((await appText()).includes('Staff Home'), 'A: s/home content intact (not clobbered by stale Manage render)');
  await assertClean('A manage->home race');
  ok('A: slow Manage render aborted cleanly after navigate-away to s/home');
  // ---- Test B: Marks render racing a fast navigate-away to s/manage ----
  rules = [{ match: /\/api\/admin\/marksheet\?/, delay: 1200 }];
  await page.evaluate(() => { location.hash = '#/s/marks'; });
  await sleep(250);
  await page.evaluate(() => { location.hash = '#/s/manage'; });
  await waitText('Add student');
  await sleep(2600);
  assert.equal(await hash(), '#/s/manage', 'B: still on s/manage');
  const tb = await appText();
  assert(tb.includes('Add student'), 'B: Manage content intact');
  assert(!tb.includes('Marks Sheet'), 'B: stale Marks render did not clobber Manage');
  await assertClean('B marks->manage race');
  ok('B: slow Marks render aborted cleanly after navigate-away to s/manage');
  // ---- Test C: normal (undelayed) renders still work after the guard ----
  rules = [];
  await page.evaluate(() => { location.hash = '#/s/home'; }); await waitText('Staff Home');
  await page.evaluate(() => { location.hash = '#/s/manage'; }); await waitText('Add student');
  await page.evaluate(() => { location.hash = '#/s/marks'; }); await waitText('Marks Sheet');
  await page.waitForSelector('.mk-list', { timeout: 12000 });
  await assertClean('C normal renders');
  ok('C: Manage and Marks render normally (guard does not break the happy path)');
  // ---- Test D: a REAL api failure still surfaces the error card (guard is not suppression) ----
  rules = [{ match: /\/api\/admin\/students\?/, status: 500, body: '{"error":"forced test failure"}' }];
  await page.evaluate(() => { location.hash = '#/s/manage'; });
  await waitText('forced test failure');
  assert(/\bRetry\b/.test(await appText()), 'D: Retry shown for a genuine error while staying on the page');
  ok('D: genuine API failure still renders the error card with Retry (no suppression)');
  rules = [];
  assert.deepEqual(pageerrors, [], 'no uncaught page errors: ' + pageerrors.join(' | '));
  ok('E: no uncaught page errors across all scenarios');
  await browser.close(); server.close();
  console.log('\nROUTE-RACE SUITE: ' + out.length + '/' + out.length + ' PASS');
  process.exit(0);
})().catch(e => { console.error('ROUTE-RACE SUITE FAIL:', e.message); process.exit(1); });
