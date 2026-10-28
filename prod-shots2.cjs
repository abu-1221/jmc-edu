const puppeteer = require('puppeteer-core');
const BASE = 'https://edutrack-two-mauve.vercel.app';
const DIR = 'test/shots/prod/';
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox','--disable-gpu'], headless: 'new' });
  const errors = [];
  async function newPage() {
    const p = await (await browser.createBrowserContext()).newPage();
    await p.setCacheEnabled(false);
    p.on('pageerror', e => errors.push('pageerror ' + e.message));
    await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    return p;
  }
  async function login(p, mobile, pw) {
    await p.goto(BASE + '/#/login', {waitUntil:'networkidle2', timeout:60000});
    await p.waitForSelector('#lm', {timeout:40000});
    await new Promise(r=>setTimeout(r,1200));
    await p.type('#lm', mobile); await p.type('#lp', pw); await p.click('#lbtn');
    await p.waitForFunction(() => !document.getElementById('lbtn'), {timeout:40000});
    await new Promise(r=>setTimeout(r,2200));
  }
  // admin -> Students & Subjects manage page (import card)
  let p = await newPage(); await login(p,'9000000002','admin123');
  await p.evaluate(()=>{ location.hash='#/s/manage'; });
  await new Promise(r=>setTimeout(r,3500));
  await p.screenshot({ path: DIR+'06-manage-students-import.png', fullPage:true });
  const txt = await p.evaluate(()=>document.body.innerText.slice(0,500));
  console.log('MANAGE-HAS-IMPORT', txt.includes('Import') || (await p.evaluate(()=>document.body.innerHTML.includes('Import students from Excel'))));
  // student role
  p = await newPage(); await login(p,'9876543210','student123');
  await new Promise(r=>setTimeout(r,1500));
  await p.screenshot({ path: DIR+'07-student-home.png' });
  console.log('STUDENT', JSON.stringify((await p.evaluate(()=>document.body.innerText.slice(0,200)))));
  await browser.close();
  console.log('JS-ERRORS', errors.length, errors.slice(0,4));
})().catch(e=>{ console.error('FATAL', e.message); process.exit(1); });
