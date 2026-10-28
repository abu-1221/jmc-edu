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
    p.on('console', m => { if (m.type()==='error' && !/favicon|Failed to load resource/.test(m.text())) errors.push('console '+m.text()); });
    await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    return p;
  }
  async function login(p, mobile, pw) {
    await p.goto(BASE + '/#/login', {waitUntil:'networkidle2', timeout:60000}); await p.waitForSelector('#lm', {timeout: 40000});
    await new Promise(r=>setTimeout(r,1800));
    await p.type('#lm', mobile); await p.type('#lp', pw); await p.click('#lbtn');
    await p.waitForFunction(() => !document.getElementById('lbtn'), {timeout: 40000});
    await new Promise(r=>setTimeout(r,2200));
  }
  // 1. login page (public branding)
  let p = await newPage();
  await p.goto(BASE + '/#/login', {waitUntil:'networkidle2', timeout:60000}); await p.waitForSelector('#lm', {timeout:40000});
  await new Promise(r=>setTimeout(r,2000));
  await p.screenshot({ path: DIR+'01-login.png' });
  // 2. admin: home, settings identity, import card, class list
  p = await newPage(); await login(p,'9000000002','admin123');
  await p.screenshot({ path: DIR+'02-admin-home.png' });
  await p.evaluate(()=>{ location.hash='#/a/logic'; });
  await p.waitForSelector('#savebrand',{timeout:40000}); await new Promise(r=>setTimeout(r,600));
  await p.screenshot({ path: DIR+'03-settings-identity.png', fullPage:true });
  // import card: find nav to students manage
  const importHash = await p.evaluate(()=>{
    const links=[...document.querySelectorAll('a')].map(a=>a.getAttribute('href')).filter(h=>h&&h.includes('student'));
    return links[0]||null;
  });
  if (importHash) { await p.goto(BASE+'/'+importHash.replace(/^#?/,'#'), {waitUntil:'networkidle2', timeout:60000}); await new Promise(r=>setTimeout(r,2000)); }
  else { await p.evaluate(()=>{ location.hash='#/a/students'; }); await new Promise(r=>setTimeout(r,2000)); }
  await p.screenshot({ path: DIR+'04-import-students.png', fullPage:true });
  // class list showing seeded class
  await p.evaluate(()=>{ location.hash='#/a/classes'; }); await new Promise(r=>setTimeout(r,2500));
  await p.screenshot({ path: DIR+'05-classes.png', fullPage:true });
  // 3-5. other roles
  for (const [mob, name] of [['9000000001','role-9000000001'],['9000000003','role-9000000003'],['9000000004','role-9000000004']]) {
    try {
      p = await newPage(); await login(p, mob, 'admin123');
      const who = await p.evaluate(()=>document.body.innerText.slice(0,400));
      console.log('LOGIN-OK', mob, JSON.stringify(who.slice(0,160)));
      await p.screenshot({ path: DIR+name+'.png' });
    } catch(e) { console.log('LOGIN-FAIL', mob, e.message.slice(0,120)); }
  }
  await browser.close();
  console.log('JS-ERRORS', errors.length, errors.slice(0,5));
})().catch(e=>{ console.error('FATAL', e.message); process.exit(1); });
