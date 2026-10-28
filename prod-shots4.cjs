const puppeteer = require('puppeteer-core');
const BASE = 'https://edutrack-two-mauve.vercel.app';
const DIR = 'test/shots/prod/';
const TOKEN = 'eyJ1aWQiOjIsInJvbGUiOiJzdHVkZW50IiwibmFtZSI6Ik0gQWJ1YmFja2VyIFNpZGRpcSIsInNpZCI6NDMsImNpZCI6MTA1LCJyZWdfbm8iOiIyNlBDUzAwMiIsImV4cCI6MTc5NTc3MTMyNTQ4NH0.xwyBxRYnofXiIz6w7J19cqovH12rnAwbu3JtDpFC_m4';
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox','--disable-gpu'], headless: 'new' });
  const p = await (await browser.createBrowserContext()).newPage();
  await p.setCacheEnabled(false);
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await p.evaluateOnNewDocument((t) => {
    localStorage.setItem('et_token', t);
    localStorage.setItem('et_user', JSON.stringify({name:'Student', role:'student'}));
  }, TOKEN);
  await p.goto(BASE + '/#/home', {waitUntil:'networkidle2', timeout:60000});
  await new Promise(r=>setTimeout(r,4000));
  console.log('STUDENT', JSON.stringify((await p.evaluate(()=>document.body.innerText.slice(0,220)))));
  await p.screenshot({ path: DIR+'07-student-home.png' });
  await browser.close();
})().catch(e=>{ console.error('FATAL', e.message); process.exit(1); });
