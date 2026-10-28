const puppeteer = require('puppeteer-core');
const BASE = 'https://edutrack-two-mauve.vercel.app';
const DIR = 'test/shots/prod/';
const TOKEN = 'eyJ1aWQiOjE4LCJyb2xlIjoiYWRtaW4iLCJuYW1lIjoiQ29sbGVnZSBBZG1pbiIsImV4cCI6MTc5NTc3MTA1ODkzMX0.y0_bJ4td1xEGtU3jXjm-oHK4pEUuLHb4MI7IlalyhPY';
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox','--disable-gpu'], headless: 'new' });
  const errors = [];
  async function newPage() {
    const p = await (await browser.createBrowserContext()).newPage();
    await p.setCacheEnabled(false);
    p.on('pageerror', e => errors.push('pageerror ' + e.message));
    await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await p.evaluateOnNewDocument((t) => {
      localStorage.setItem('et_token', t);
      localStorage.setItem('et_user', JSON.stringify({name:'College Admin', role:'admin'}));
    }, TOKEN);
    return p;
  }
  let p = await newPage();
  await p.goto(BASE + '/#/s/manage', {waitUntil:'networkidle2', timeout:60000});
  await new Promise(r=>setTimeout(r,4000));
  const has = await p.evaluate(()=>document.body.innerHTML.includes('Import students from Excel'));
  console.log('MANAGE-HAS-IMPORT', has);
  await p.screenshot({ path: DIR+'06-manage-students-import.png', fullPage:true });
  await browser.close();
  console.log('JS-ERRORS', errors.length, errors.slice(0,4));
})().catch(e=>{ console.error('FATAL', e.message); process.exit(1); });
