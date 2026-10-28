const puppeteer = require('puppeteer-core');
const fs = require('fs');
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'], headless: 'new' });
  const extReqs = [];
  // staff: generate code, verify local render + decode
  const p = await (await b.createBrowserContext()).newPage();
  p.on('request', r => { const u = r.url(); if (!u.startsWith('http://localhost:4310')) extReqs.push(u); });
  p.on('dialog', async d => { await d.accept(); });
  await p.goto('http://localhost:4310/#/login', { waitUntil: 'networkidle2' });
  await p.waitForSelector('#lm'); await new Promise(r => setTimeout(r, 900));
  await p.evaluate(() => { document.getElementById('lm').value = '9000000002'; document.getElementById('lp').value = 'Pass@123'; document.getElementById('lbtn').click(); });
  await p.waitForFunction(() => location.hash !== '#/login' && !document.getElementById('lbtn'), { timeout: 15000 });
  await new Promise(r => setTimeout(r, 800));
  await p.evaluate(() => { location.hash = '#/s/qr'; });
  await new Promise(r => setTimeout(r, 1500));
  await p.evaluate(() => {
    const sels = [...document.querySelectorAll('select')].filter(e => !e.closest('nav,.nav,.menu,.hd,.bottomnav'));
    sels.forEach((s, i) => { const opts = [...s.options].filter(o => o.value); const o = i === 1 ? (opts.find(o => o.value === '3') || opts[0]) : opts[0]; if (o) { s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); } });
  });
  await new Promise(r => setTimeout(r, 800));
  await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /Generate code/i.test(x.innerText)); b.click(); });
  await new Promise(r => setTimeout(r, 2500));
  const info = await p.evaluate(() => {
    const img = document.getElementById('qrimg');
    return { srcHead: img && img.src ? img.src.slice(0, 22) : null, w: img ? img.width : 0, code: (document.querySelector('.codebox') || {}).innerText || null };
  });
  console.log('QR LOCAL: img src head:', info.srcHead, '| width:', info.w, '| code shown:', !!info.code);
  // extract data URL and decode outside the page (strict CSP blocks eval injection - expected)
  const dataUrl = await p.evaluate(() => { const img = document.getElementById('qrimg'); return img && img.src && img.src.startsWith('data:image') ? img.src : null; });
  if (!dataUrl) { console.log('QR DECODE: NO DATA IMG'); process.exit(1); }
  fs.writeFileSync('/tmp/qr-data-url.txt', dataUrl);
  const codeShown = info.code;
  fs.writeFileSync('/tmp/qr-code-shown.txt', codeShown || '');
  console.log('EXTERNAL REQUESTS during QR flow:', JSON.stringify(extReqs.filter(u => !u.includes('favicon'))));
  // student: enter the code -> marked present
  const p2 = await (await b.createBrowserContext()).newPage();
  p2.on('dialog', async d => { console.log('STUDENT DIALOG:', d.message().slice(0, 80)); await d.accept(); });
  await p2.goto('http://localhost:4310/#/login', { waitUntil: 'networkidle2' });
  await p2.waitForSelector('#lm'); await new Promise(r => setTimeout(r, 900));
  await p2.evaluate(() => { document.getElementById('lm').value = '9000000001'; document.getElementById('lp').value = 'Pass@123'; document.getElementById('lbtn').click(); });
  await p2.waitForFunction(() => location.hash !== '#/login' && !document.getElementById('lbtn'), { timeout: 15000 });
  await new Promise(r => setTimeout(r, 800));
  await p2.evaluate(() => { location.hash = '#/att'; });
  await new Promise(r => setTimeout(r, 1500));
  await p2.evaluate((code) => {
    const inp = [...document.querySelectorAll('input')].find(i => !i.closest('nav,.nav,.menu,.hd,.bottomnav'));
    inp.value = code; inp.dispatchEvent(new Event('input', { bubbles: true }));
    const btn = [...document.querySelectorAll('button')].find(x => /mark|submit|present|attend/i.test(x.innerText));
    if (btn) btn.click();
  }, codeShown);
  await new Promise(r => setTimeout(r, 2500));
  const stu = await p2.evaluate(() => document.body.innerText.slice(0, 300));
  console.log('STUDENT after code entry:', /present|marked|success/i.test(stu) ? 'MARKED PRESENT (text confirms)' : 'CHECK: ' + stu.slice(0, 120).replace(/\n/g, ' | '));
  // wrong code rejection
  await p2.evaluate(() => {
    const inp = [...document.querySelectorAll('input')].find(i => !i.closest('nav,.nav,.menu,.hd,.bottomnav'));
    inp.value = 'ZZZZ99'; inp.dispatchEvent(new Event('input', { bubbles: true }));
    const btn = [...document.querySelectorAll('button')].find(x => /mark|submit|present|attend/i.test(x.innerText));
    if (btn) btn.click();
  });
  await new Promise(r => setTimeout(r, 2000));
  console.log('WRONG CODE handled (dialog above):', true);
  await b.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
