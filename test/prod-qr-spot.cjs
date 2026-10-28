const puppeteer = require('puppeteer-core');
const fs = require('fs');
(async () => {
  const t = fs.readFileSync('/tmp/jmc_staff_tok', 'utf8').trim();
  const user = JSON.parse(Buffer.from(t.split('.')[0], 'base64').toString()); delete user.exp;
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'], headless: 'new' });
  const p = await b.newPage();
  const ext = [];
  p.on('request', r => { const u = r.url(); if (/^https?:/.test(u) && !u.startsWith('https://edutrack-two-mauve.vercel.app') && !u.includes('favicon')) ext.push(u); });
  await p.evaluateOnNewDocument(([tt, uu]) => { localStorage.setItem('et_token', tt); localStorage.setItem('et_user', JSON.stringify(uu)); }, [t, user]);
  await p.goto('https://edutrack-two-mauve.vercel.app/#/s/home', { waitUntil: 'networkidle2', timeout: 45000 });
  await new Promise(r => setTimeout(r, 1500));
  await p.evaluate(() => { location.hash = '#/s/qr'; });
  await new Promise(r => setTimeout(r, 2000));
  let got = null;
  for (let h = 1; h <= 8 && !got; h++) {
    await p.evaluate((hour) => {
      const sels = [...document.querySelectorAll('select')].filter(e => !e.closest('nav,.nav,.menu,.hd,.bottomnav'));
      const cs = sels[0], hs = sels[1];
      const co = [...cs.options].find(o => o.value === '105'); if (co) { cs.value = '105'; cs.dispatchEvent(new Event('change', { bubbles: true })); }
      const ho = [...hs.options].find(o => o.value === String(hour)); if (ho) { hs.value = String(hour); hs.dispatchEvent(new Event('change', { bubbles: true })); }
    }, h);
    await new Promise(r => setTimeout(r, 500));
    await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /Generate code/i.test(x.innerText)); if (b) b.click(); });
    await new Promise(r => setTimeout(r, 2500));
    got = await p.evaluate(() => {
      const img = document.getElementById('qrimg');
      if (img && img.src && img.src.startsWith('data:image')) return { srcHead: img.src.slice(0, 22), w: img.width, code: (document.querySelector('.codebox') || {}).innerText ? 'shown' : 'missing' };
      return null;
    });
    if (!got) { const m = await p.evaluate(() => (document.body.innerText.match(/No subject[^\\n]*/) || [])[0] || 'other'); console.log('hour', h, '->', m); }
  }
  console.log('PROD QR LOCAL RENDER:', JSON.stringify(got));
  console.log('PROD EXTERNAL REQUESTS:', JSON.stringify(ext));
  await b.close();
  process.exit(got && ext.length === 0 ? 0 : 1);
})().catch(e => { console.log('FATAL', e.message); process.exit(1); });
