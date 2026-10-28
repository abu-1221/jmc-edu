const puppeteer = require('puppeteer-core');
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox','--disable-gpu'], headless: 'new' });
  const p = await (await browser.createBrowserContext()).newPage();
  await p.setViewport({ width: 390, height: 844 });
  p.on('console', m => console.log('CONSOLE', m.type(), m.text().slice(0,120)));
  p.on('requestfailed', r => console.log('REQFAIL', r.url().slice(0,100), r.failure() && r.failure().errorText));
  const resp = await p.goto('https://edutrack-two-mauve.vercel.app/#/login', { waitUntil: 'networkidle2', timeout: 60000 });
  console.log('STATUS', resp.status());
  await new Promise(r=>setTimeout(r,4000));
  const has = await p.evaluate(()=>!!document.getElementById('lm'));
  console.log('HAS_LM', has, 'BODYLEN', await p.evaluate(()=>document.body.innerHTML.length));
  await p.screenshot({ path: 'test/shots/prod/dbg.png' });
  await browser.close();
})().catch(e=>{ console.error('FATAL', e.message); process.exit(1); });
