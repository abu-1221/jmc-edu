// CSP-safe delegated handlers (no inline event attributes)
document.addEventListener('error', function (e) { if (e.target && e.target.tagName === 'IMG') e.target.style.display = 'none'; }, true);
document.addEventListener('click', function (e) {
  const p = e.target.closest && e.target.closest('[data-print]');
  if (p) { window.print(); return; }
  const r = e.target.closest && e.target.closest('[data-retry]');
  if (r && typeof route === 'function') route();
});
const loadQr=()=>new Promise((res,rej)=>{if(window.qrcode)return res();const sc=document.createElement('script');sc.src='/vendor/qrcode.min.js';sc.onload=()=>res();sc.onerror=()=>rej(new Error('Could not load the QR generator. Check your connection and try again.'));document.head.appendChild(sc);});
/* ================= core ================= */
const $app = document.getElementById('app');
const $ovl = document.getElementById('ovl');
const $drawer = document.getElementById('drawer');
const $sheet = document.getElementById('sheet');
// Older Android WebViews parse gap but do not apply it to flex layouts.
(function(){const f=document.createElement('div');f.style.cssText='display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden';f.appendChild(document.createElement('div'));f.appendChild(document.createElement('div'));document.body.appendChild(f);document.body.classList.toggle('no-flex-gap',f.scrollHeight!==1);f.remove();})();
let TOKEN = localStorage.getItem('et_token') || '';
let USER = null;
let ATT_LIMITS = {}, ATT_LIMITS_AT = 0, ATT_LIMITS_LOADING = false;
const attRule = p => p==null ? '' : ATT_LIMITS.redo_below!=null && p<ATT_LIMITS.redo_below ? 'Redo' : ATT_LIMITS.continuation_below!=null && p<ATT_LIMITS.continuation_below ? 'Continuation' : '';
const attColor = p => p==null ? 'var(--muted)' : attRule(p)==='Redo' ? 'var(--bad)' : attRule(p) ? 'var(--warn)' : 'var(--brand)';
const attLimitsText = () => ATT_LIMITS.unavailable ? 'Attendance review limits unavailable' : [ATT_LIMITS.continuation_below!=null?'Continuation below '+ATT_LIMITS.continuation_below+'%':'',ATT_LIMITS.redo_below!=null?'Redo below '+ATT_LIMITS.redo_below+'%':''].filter(Boolean).join(' · ') || 'No attendance review limits set';
/* Render epoch: route() bumps this on every navigation, so an async page render
   that finishes after the user has moved on can abort instead of painting over
   the page that replaced it (stale-render guard). */
let RENDER_EPOCH = 0;
try { USER = JSON.parse(localStorage.getItem('et_user') || 'null'); } catch(e) { USER = null; }
/* ----- college identity (settings-driven, like the institute app) ----- */
let BRAND = { app_name: 'JMC EDU', college_name: 'Jamal Mohamed College', college_tagline: '(Autonomous)', college_place: 'Tiruchirappalli' };
try { Object.assign(BRAND, JSON.parse(localStorage.getItem('et_brand') || '{}')); } catch(e) {}
const brandFull = () => (BRAND.college_name + (BRAND.college_tagline ? ' ' + BRAND.college_tagline : '') + (BRAND.college_place ? ', ' + BRAND.college_place : ''));
const brandShort = () => (BRAND.college_name + (BRAND.college_place ? ', ' + BRAND.college_place : ''));
function applyBrand() {
  document.title = BRAND.app_name + ' - ' + BRAND.college_name + ' | Attendance & Marks App';
  const sn = document.querySelector('#splash .sname'); if (sn) sn.textContent = BRAND.app_name;
  const sc = document.querySelector('#splash .scol'); if (sc) sc.textContent = brandShort();
  const lh = document.querySelector('.loginhero h1'); if (lh) lh.textContent = BRAND.app_name;
  const lp = document.querySelector('.loginhero p'); if (lp) lp.textContent = brandFull();
  document.querySelectorAll('.footer-note').forEach(f => { f.textContent = BRAND.app_name + ' \u00b7 ' + BRAND.college_name; });
}
fetch('/api/public/branding', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(b => { if (b) { BRAND = b; localStorage.setItem('et_brand', JSON.stringify(b)); applyBrand(); } }).catch(() => {});
applyBrand();
const TT = () => (BRAND.timetable || { day_orders: 6, periods: 10, period_minutes: 75 });
const periodTime = (h) => { const t0 = TT().start, mins = Number(TT().period_minutes) || 0; if (!t0 || !mins) return ''; const [H, M] = t0.split(':').map(Number); const s = H * 60 + M + (h - 1) * mins, f = v => String(Math.floor(v / 60) % 24).padStart(2, '0') + ':' + String(v % 60).padStart(2, '0'); return f(s) + ' - ' + f(s + mins); };
const dayCount = () => Number(TT().day_orders) || 6;
const periodCount = () => Number(TT().periods) || 10;
const roleLabel = () => BRAND.admin_role_label || 'Director';
const dayTabs = (periods) => { const mx = Math.max(dayCount(), ...((periods || []).map(p => p.weekday || 0))); return Array.from({ length: mx }, (_, i) => i + 1); };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(path, opts = {}) {
  let res;
  try {
    res = await fetch('/api/' + path, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json', ...(TOKEN ? { Authorization: 'Bearer ' + TOKEN } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      ...(typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? { signal: AbortSignal.timeout(20000) } : {})
    });
  } catch (e) {
    throw new Error('Could not reach the server. Check your connection and tap Retry.');
  }
  if (res.status === 401 && path !== 'login') { logout(true); throw new Error('Please log in again'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  if(path==='admin/settings' && opts.method==='POST') ATT_LIMITS_AT=0;
  return data;
}
function logout(silent){
  TOKEN=''; USER=null; ATT_LIMITS={}; ATT_LIMITS_AT=0; drawerProfile=null; $drawer.innerHTML=''; $sheet.innerHTML='';
  localStorage.removeItem('et_token'); localStorage.removeItem('et_user');
  closeDrawer(); closeSheet();
  // A fresh document also clears role-scoped form selections and API caches.
  location.hash='#/login'; location.reload();
}
const RANK={student:0,staff:1,incharge:2,admin:3,superadmin:4};
const rank=()=>USER?(RANK[USER.role]!=null?RANK[USER.role]:0):0;
const isStaff = () => rank()>=1;
const isAdmin = () => rank()>=3;
const isSuper = () => rank()>=4;
const isAdminPlus = () => rank()>=3;
const roleName=(r)=>({student:'Student',staff:'Staff',incharge:'Department In-Charge',admin:roleLabel(),superadmin:'Super Admin',parent:'Parent'})[r]||r;
function applyDark(){document.body.classList.toggle('dark',localStorage.getItem('et_dark')==='1');}
function toggleDark(){localStorage.setItem('et_dark',localStorage.getItem('et_dark')==='1'?'0':'1');applyDark();drawerProfile=null;openDrawer();}
applyDark();
const homeHash = () => USER.role==='student' ? '#/home' : USER.role==='parent' ? '#/p/home' : '#/s/home';
const fmtDate = (iso) => { if(!iso) return ''; const d=new Date(iso.length===10?iso+'T12:00:00':iso); return d.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'}); };
const fmtD = (iso) => { const d=new Date(iso+'T12:00:00'); return d.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'}); };
const istToday = () => new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
const ACCENTS=['a0','a1','a2','a3','a4','a5'];
const acc = (i) => ACCENTS[i%ACCENTS.length];
const initial = (n) => (n||'?').trim().charAt(0).toUpperCase();

/* header, nav, drawer */
function hd(title, sub, opts={}){
  const left = opts.back ? '<button class="icbtn" data-back="1">&#8592;</button>' : '<button class="icbtn" data-menu="1">&#9776;</button>';
  return '<div class="hd"><div class="row">'+left+'<div class="ttl">'+esc(title)+'</div>'+(opts.right||'<button class="icbtn plain">&#9776;</button>')+'</div>'+(sub?'<div class="sub">'+esc(sub)+'</div>':'')+'</div>';
}
const ICONS={home:'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/></svg>',att:'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12.5 3 3 5.5-7"/></svg>',marks:'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="m12 3 2.7 5.8 6.3.7-4.7 4.3 1.3 6.2-5.6-3.2-5.6 3.2 1.3-6.2L3 9.5l6.3-.7Z"/></svg>',fees:'&#8377;',more:'&#9776;',tt:'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',res:'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M9 7h6M9 11h6M9 15h4"/></svg>',cal:'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/></svg>',lib:'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>',fac:'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>',fee:'&#8377;',prof:'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>',out:'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4"/><path d="M11 8l-4 4 4 4M7 12h10"/></svg>',set:'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5h0a1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>',col:'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M3 21h18M4 18h16M6 18v-7M10 18v-7M14 18v-7M18 18v-7M2 10 12 4l10 6Z"/></svg>',sem:'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="m2 9 10-5 10 5-10 5Z"/><path d="M6 11.5V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-4.5"/><path d="M22 9v5"/></svg>',stu:'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M17.5 14.9c2.4.7 4 2.3 4 5.1"/></svg>',mark:'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',man:'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5h0a1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>',abs:'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M12 3 2 20h20Z"/><path d="M12 10v4M12 17.5v.5"/></svg>'};
function bnav(items,active){
  return '<div class="bnav">'+items.map(i=>'<a href="#/'+i.r+'" class="'+(i.r===active?'on':'')+'"><span class="ic">'+ICONS[i.i]+'</span>'+i.n+'</a>').join('')+'</div>';
}
const BNAV_S=[{r:'home',i:'home',n:'Home'},{r:'att',i:'att',n:'Attend'},{r:'result',i:'res',n:'Result'},{r:'fees',i:'fee',n:'Fees'},{r:'more',i:'more',n:'More'}];
const BNAV_T=[{r:'s/home',i:'home',n:'Home'},{r:'s/mark',i:'mark',n:'Mark'},{r:'s/marks',i:'marks',n:'Marks'},{r:'s/manage',i:'man',n:'Manage'},{r:'more',i:'more',n:'More'}];
const BNAV_P=[{r:'p/home',i:'home',n:'Home'},{r:'profile',i:'prof',n:'Profile'}];
const bnavFor=(active)=>USER?bnav(USER.role==='student'?BNAV_S:USER.role==='parent'?BNAV_P:BNAV_T,active):'';
function drawerHTML(profile){
  const nm=profile?.name||USER.name||'';
  const roleLbl=USER.role==='student'?((profile?.class_name||'')+(profile?.reg_no?' · '+profile.reg_no:'')):roleName(USER.role);
  const photo=profile?.photo_url;
  let h='<div class="dhead"><button class="x" data-close="1">&times;</button>'+
    '<div class="av">'+(photo?'<img src="'+esc(photo)+'" alt="">':initial(nm))+'</div>'+
    '<div class="nm">'+esc(nm)+'</div><div class="rl">'+esc(roleLbl||'')+'</div></div><div class="dbody">';
  const item=(r,ic,t)=>'<a class="ditem" href="#/'+r+'"><span class="di">'+ICONS[ic]+'</span>'+esc(t)+'</a>';
  if(USER.role==='student'){
    h+='<div class="dsec">Academics</div>'+item('home','home','Home')+item('att','att','Attendance')+item('timetable','tt','Time Table')+item('result','res','Results & Marks')+item('exams','cal','Exams')+item('analytics','mark','My Analytics')+item('cgpa','sem','CGPA Calculator')+item('materials','lib','Study Materials')+item('announce','abs','Announcements')+item('quizzes','mark','Quizzes')+item('assignments','cal','Assignments')+item('progress','res','Progress Card')+item('idcard','fac','Digital ID Card');
    h+='<div class="dsec">Campus</div>'+item('faculty','fac','Faculty & Syllabus')+item('calendar','cal','College Calendar')+item('library','lib','Library')+item('absences','abs','Absence Record');
    h+='<div class="dsec">Account</div>'+item('fees','fee','Exam Fees')+item('profile','prof','My Profile');
  } else if(USER.role==='parent'){
    h+='<div class="dsec">Family</div>'+item('p/home','home','Parent View')+item('profile','prof','My Profile');
  } else {
    h+='<div class="dsec">'+(isAdmin()?'Staff area':'Work')+'</div>'+item('s/home','home','Home')+item('s/mark','mark','Mark Attendance')+item('s/marks','marks','Enter Marks')+item('s/manage','man','Students & Subjects');
    h+='<div class="dsec">College</div>'+item('s/college','col','College Records')+item('s/library','lib','Library Desk')+item('s/semester','sem','Semester Results')+(isAdmin()?item('s/fees','fee','Fee Ledger'):'')+item('materials','lib','Study Materials')+item('announce','abs','Announcements');
    if(isAdmin()){
      h+='<div class="dsec">'+roleLabel()+' only</div>'+item('a/logic','set','Marking Logic & Settings')+item('a/students','stu','View a Student');
    }
    if(isAdminPlus()){
      h+='<div class="dsec">'+(isSuper()?'Super admin':roleLabel())+'</div>'+item('x/users','set','User Management');
    }
    h+='<div class="dsec">Account</div>'+item('profile','prof','My Profile');
  }
  h+='<button class="ditem" data-dark="1"><span class="di"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M20 13A8 8 0 1 1 11 4a6.5 6.5 0 0 0 9 9Z"/></svg></span>Dark mode</button>';
  h+='<button class="ditem" data-logout="1"><span class="di"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4"/><path d="M11 8l-4 4 4 4M7 12h10"/></svg></span>Logout</button>';
  h+='</div><div class="dfoot">'+esc(BRAND.app_name)+' &middot; App version 4.0.0</div>';
  return h;
}
let drawerProfile=null;
async function openDrawer(){
  $drawer.innerHTML=drawerHTML(drawerProfile);
  $drawer.classList.add('open'); $ovl.classList.add('open');
  try{ drawerProfile=(await api('me')).profile; if($drawer.classList.contains('open')) $drawer.innerHTML=drawerHTML(drawerProfile); }catch(e){}
}
function closeDrawer(){ $drawer.classList.remove('open'); $ovl.classList.remove('open'); }
function openSheet(html){ $sheet.innerHTML='<div class="grab"></div>'+html; $sheet.classList.add('open'); $ovl.classList.add('open'); }
function closeSheet(){ $sheet.classList.remove('open'); if(!$drawer.classList.contains('open')) $ovl.classList.remove('open'); }
$ovl.onclick=()=>{ closeDrawer(); closeSheet(); };
document.addEventListener('click',e=>{
  const t=e.target.closest('[data-menu],[data-back],[data-close],[data-logout],[data-dark]');
  if(!t)return;
  if(t.hasAttribute('data-menu'))openDrawer();
  else if(t.hasAttribute('data-close'))closeDrawer();
  else if(t.hasAttribute('data-logout')){
    closeDrawer();
    openSheet('<h3>Log out of '+esc(BRAND.app_name)+'?</h3><p class="muted">You can sign in again with the same account.</p><button class="btn" id="confirmLogout">Log out</button><button class="btn ghost" id="cancelLogout">Stay signed in</button>');
    document.getElementById('confirmLogout').onclick=()=>logout();
    document.getElementById('cancelLogout').onclick=()=>closeSheet();
  }
  else if(t.hasAttribute('data-dark'))toggleDark();
  else if(t.hasAttribute('data-back'))history.back();
});
function loading(msg){ $app.innerHTML = '<div class="center"><span class="spin"></span><div class="muted" style="margin-top:10px">'+esc(msg||'Loading...')+'</div></div>'; }
function errPage(e){ return '<div class="card"><div class="err">'+esc(e.message||e)+'</div><button class="btn ghost" data-retry="1">Retry</button></div>'; }
const empty=(msg)=>'<div class="card"><div class="empty">'+esc(msg)+'</div></div>';
const srow=(a,b)=>'<div class="drow"><span>'+esc(a)+'</span><b>'+esc(b==null||b===''?'Not entered':b)+'</b></div>';
/* ================= LOGIN ================= */
function pageLogin(){
  $app.innerHTML =
  '<div class="loginhero"><img src="/jmc-logo.png" alt="" width="76" height="100" style="width:76px;height:auto;margin:0 auto 10px;display:block;filter:drop-shadow(0 6px 14px rgba(0,0,0,.25))"><h1 style="color:#fff">'+esc(BRAND.app_name)+'</h1><p>'+esc(brandFull())+'</p></div>' +
  '<div class="card"><h3 role="heading" aria-level="2">Sign in</h3>' +
  '<label for="lm">Mobile number</label><input id="lm" type="tel" inputmode="numeric" maxlength="10" placeholder="10-digit mobile number" autocomplete="username">' +
  '<label for="lp">Password</label><input id="lp" type="password" placeholder="Password" autocomplete="current-password">' +
  '<div id="lerr"></div>' +
  '<button class="btn" id="lbtn">Sign in</button>' +
  '</div>' +
  '<div class="footer-note">'+esc(BRAND.app_name)+' &middot; '+esc(BRAND.college_name)+'</div>';
  const go = async () => {
    const m = document.getElementById('lm').value.trim();
    const p = document.getElementById('lp').value;
    const err = document.getElementById('lerr');
    err.innerHTML = '';
    if(!/^\d{10}$/.test(m)){ err.innerHTML = '<div class="err">Enter a valid 10-digit mobile number</div>'; return; }
    if(!p){ err.innerHTML = '<div class="err">Enter your password</div>'; return; }
    const btn = document.getElementById('lbtn');
    btn.disabled = true; btn.textContent = 'Signing in...';
    try {
      const r = await api('login', {method:'POST', body:{mobile:m, password:p}});
      TOKEN = r.token; USER = r.user;
      localStorage.setItem('et_token', TOKEN);
      localStorage.setItem('et_user', JSON.stringify(USER));
      location.hash = homeHash();
    } catch(e){
      err.innerHTML = '<div class="err">' + esc(e.message) + '</div>';
      btn.disabled = false; btn.textContent = 'Sign in';
    }
  };
  document.getElementById('lbtn').onclick = go;
  document.getElementById('lp').addEventListener('keydown', e => { if(e.key==='Enter') go(); });
}

/* ================= STUDENT ================= */
function ringSVG(pct){
  const p=pct==null?0:Math.max(0,Math.min(100,pct));
  const r=44,c=2*Math.PI*r,off=c*(1-p/100);
  return '<div class="ring"><svg width="104" height="104"><circle cx="52" cy="52" r="'+r+'" stroke="#e9e9f4" stroke-width="9" fill="none"/><circle cx="52" cy="52" r="'+r+'" stroke="'+attColor(pct)+'" stroke-width="9" fill="none" stroke-linecap="round" stroke-dasharray="'+c+'" stroke-dashoffset="'+off+'"/></svg><div class="txt"><b>'+(pct==null?'--':pct+'%')+'</b><span>ATTEND</span></div></div>';
}
const STATUS_LETTER={present:'P',absent:'A',leave:'L',od:'O',holiday:'H'};
const STATUS_NAME={P:'Present',A:'Absent',N:'Not entered',H:'Holiday',L:'Leave',O:'On duty'};
async function pageHome(){
  loading();
  try {
    const d = await api('student/dashboard');
    let feed=null; try{ feed=await api('student/feed'); }catch(e){ feed=null; }
    const s = d.student;
    const first=esc(s.name.split(' ')[0]);
    let html = hd('Home','',{right:'<span style="width:38px"></span>'}) +
      '<div class="greet"><div class="av">'+initial(s.name)+'</div><div><b>Hey, '+esc(s.name)+'</b><span>'+esc(s.class_name)+(s.reg_no?' · '+esc(s.reg_no):'')+'</span></div></div>';
    html += '<div class="card"><div class="row"><h3 style="margin:0">Today &middot; '+fmtDate(d.today)+'</h3><span class="pill info">'+d.todayClasses.length+' hrs today</span></div></div>';
    html += '<div class="card"><div class="bigatt">'+ringSVG(d.overall.pct)+'<div><b style="font-size:15px">Overall attendance</b><div class="muted">Present '+d.overall.present+' &middot; Absent '+(d.overall.total-d.overall.present)+' of '+d.overall.total+' hrs</div><div class="muted">'+esc(attLimitsText())+'</div><a href="#/att" style="color:var(--link);font-weight:800;font-size:12.5px">View details &rsaquo;</a></div></div></div>';
    if(attRule(d.overall.pct))html+='<div class="card" style="border:1.5px solid var(--bad)"><b style="color:var(--bad)"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M12 3 2 20h20Z"/><path d="M12 10v4M12 17.5v.5"/></svg> Attendance review: '+esc(attRule(d.overall.pct))+'</b><div class="muted" style="margin-top:4px">Overall attendance is '+d.overall.pct+'%. '+esc(attLimitsText())+'. Limits are set by the '+esc(roleLabel())+'.</div></div>';
    if(feed)html+='<div class="card"><h3>Updates</h3>'+(feed.attendanceToday?'<div class="drow"><span>Attendance today</span><b>'+feed.attendanceToday+' hour'+(feed.attendanceToday>1?'s':'')+' marked</b></div>':'<div class="muted">No attendance marked yet today.</div>')+(feed.recentMarks&&feed.recentMarks.length?feed.recentMarks.map(m=>'<div class="drow"><span>'+esc(m.subject)+' &middot; '+esc(m.assessment)+'</span><b>'+m.marks_obtained+' / '+m.max_marks+'</b></div>').join(''):'')+'<a href="#/announce" style="color:var(--link);font-weight:800;font-size:12.5px;display:inline-block;margin-top:8px">Announcements &rsaquo;</a></div>';
    html += '<div class="secttl"><span>Today&rsquo;s classes</span><a href="#/timetable" style="color:var(--link);font-size:12px;font-weight:800">Full timetable</a></div>';
    html += '<div class="scards">' + (d.todayClasses.length ? d.todayClasses.map((c,i)=>{
      const st=c.status?STATUS_LETTER[c.status]||'N':'N';
      return '<div class="scard '+acc(i)+'"><div class="top"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg> '+esc(c.subject)+(c.is_elective?' &middot; Elective':'')+'</div><div class="body"><div class="row"><span class="chip">Hour '+c.hour+'</span><span class="muted">'+esc(c.code)+'</span><span class="bdg '+st+'" style="cursor:default">'+st+'</span></div></div></div>';
    }).join('') : '<div class="card"><div class="empty">No classes scheduled today.</div></div>') + '</div>';
    html += '<div class="qgrid"><a href="#/result"><span class="qi"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M9 7h6M9 11h6M9 15h4"/></svg></span>Results</a><a href="#/fees"><span class="qi">&#8377;</span>Fees</a><a href="#/faculty"><span class="qi"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg></span>Faculty</a><a href="#/calendar"><span class="qi"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/></svg></span>Calendar</a></div>';
    $app.innerHTML = html + bnavFor('home');
  } catch(e){ $app.innerHTML = hd('Home','',{right:'<span style="width:38px"></span>'}) + errPage(e) + bnavFor('home'); }
}

let attTab='sem';
async function pageAttendance(){
  loading();
  try {
    const d = await api('student/attendance');
    const h = await api('student/attendance-history');
    let html = hd('Attendance', d.summary.length ? d.summary[0] && '' : '', {}) +
      '<div class="card"><h3>Have a class code?</h3><div class="row" style="gap:8px"><input id="qrcode" maxlength="6" placeholder="6-letter code" style="text-transform:uppercase;flex:1;margin:0"><button class="btn sm" id="qrmark" style="margin:0">Mark present</button></div><div id="qrmsg"></div></div>'+
    '<div class="tabs"><div class="tab'+(attTab==='sem'?' on':'')+'" data-atab="sem">Semester</div><div class="tab'+(attTab==='day'?' on':'')+'" data-atab="day">Day-wise</div></div>';
    if(attTab==='sem'){
      const totP=d.summary.reduce((a,s)=>a+s.present,0),totT=d.summary.reduce((a,s)=>a+s.total,0);
      html+='<div class="card"><div class="row"><div><b style="font-size:15px">This semester</b><div class="muted">All subjects combined</div></div>'+ringSVG(totT?Math.round(totP/totT*1000)/10:null)+'</div>'+
        '<div class="stat3"><div><b>'+totT+'</b><span>TOTAL HRS</span></div><div><b style="color:var(--ok)">'+totP+'</b><span>PRESENT</span></div><div><b style="color:var(--bad)">'+(totT-totP)+'</b><span>ABSENT</span></div></div></div>';
      html+='<div class="scards">'+d.summary.map((s,i)=>{
        const pct=s.total?Math.round(s.present/s.total*1000)/10:null;
        return '<div class="scard '+acc(i)+'"><div class="top"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg> '+esc(s.subject)+'</div><div class="body">'+
          '<div class="stat3" style="margin-top:0"><div><b>'+s.total+'</b><span>TOTAL HRS</span></div><div><b style="color:var(--ok)">'+s.present+'</b><span>PRESENT</span></div><div><b style="color:var(--bad)">'+(s.total-s.present)+'</b><span>ABSENT</span></div></div>'+
          '<div class="row" style="margin-top:8px"><span class="muted">'+esc(s.code)+(s.is_elective?' · Elective':'')+'</span><b style="color:'+attColor(pct)+'">'+(pct==null?'--':pct+'%')+'</b></div><div class="bar"><div style="width:'+(pct||0)+'%"></div></div></div></div>';
      }).join('')+'</div>';
    } else {
      const byDate={};
      h.history.forEach(r=>{ (byDate[r.date]=byDate[r.date]||{})[r.hour]=r; });
      const dates=Object.keys(byDate).sort().reverse();
      const maxHour=Math.max(periodCount(),...h.history.map(r=>r.hour));
      html+='<div class="card"><div class="legend">'+['P','A','N','H','L','O'].map(k=>'<span class="bdg '+k+'">'+k+'</span> '+STATUS_NAME[k]).join('')+'</div></div>';
      if(!dates.length){ html+=empty('No attendance recorded yet.'); }
      else {
        html+='<div class="card" style="padding:10px 8px"><div class="gridwrap"><table class="agrid"><thead><tr><th class="dt">Date</th>'+Array.from({length:maxHour},(_,i)=>'<th>H'+(i+1)+'</th>').join('')+'</tr></thead><tbody>';
        dates.forEach(dt=>{
          html+='<tr><td class="dt">'+new Date(dt+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'})+'<br><span style="font-size:9px;color:var(--muted)">'+new Date(dt+'T12:00:00').toLocaleDateString('en-GB',{weekday:'long'})+'</span></td>';
          for(let hr=1;hr<=maxHour;hr++){
            const r=byDate[dt][hr];
            if(r){ const L=STATUS_LETTER[r.status]||'N'; html+='<td><button class="bdg '+L+'" data-cell="'+esc(dt)+'|'+hr+'">'+L+'</button></td>'; }
            else html+='<td><span class="bdg N" style="cursor:default">N</span></td>';
          }
          html+='</tr>';
        });
        html+='</tbody></table></div><div class="muted" style="margin-top:9px">Tap any hour square to see subject, staff and marking details.</div></div>';
      }
    }
    $app.innerHTML = html + bnavFor('att');
    const qbtn=document.getElementById('qrmark');
    if(qbtn)qbtn.onclick=async()=>{const m=document.getElementById('qrmsg');m.innerHTML='';try{const r=await api('student/qr-mark',{method:'POST',body:{code:document.getElementById('qrcode').value.trim()}});m.innerHTML='<div class="ok" style="margin-top:8px">Marked present: '+esc(r.subject)+' (Hour '+r.hour+')</div>';}catch(e){m.innerHTML='<div class="err" style="margin-top:8px">'+esc(e.message)+'</div>';}};
    document.querySelectorAll('[data-atab]').forEach(t=>t.onclick=()=>{attTab=t.getAttribute('data-atab');pageAttendance();});
    document.querySelectorAll('[data-cell]').forEach(b=>b.onclick=()=>{
      const [dt,hr]=b.getAttribute('data-cell').split('|');
      const r=h.history.find(x=>x.date===dt&&String(x.hour)===String(hr));
      if(!r)return;
      const L=STATUS_LETTER[r.status]||'N';
      openSheet('<div class="row"><b style="font-size:16px">'+esc(r.subject)+'</b><span class="bdg '+L+'">'+L+'</span></div>'+
        '<div style="margin-top:10px">'+srow('Status',STATUS_NAME[L])+(r.code?srow('Subject code',r.code):'')+srow('Date',new Date(dt+'T12:00:00').toLocaleDateString('en-GB',{weekday:'long'})+', '+Number(dt.slice(8,10))+'/'+Number(dt.slice(5,7))+'/'+dt.slice(0,4))+srow('Hour','Hour '+hr)+(r.reason?srow('Reason',r.reason):'')+srow('Class staff',r.scheduled_staff||'Not assigned')+srow('Marked by',r.marked_by||'Not recorded')+'</div>'+
        '<button class="btn ghost" data-sheetclose="1">Close</button>');
      $sheet.querySelector('[data-sheetclose]').onclick=closeSheet;
    });
  } catch(e){ $app.innerHTML = hd('Attendance') + errPage(e) + bnavFor('att'); }
}
/* ----- student results: tappable topics ----- */
const RES_TOPICS=[
 ['final','Final Results','Internal + external combined table','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M8 4h8v5a4 4 0 0 1-8 0Z"/><path d="M8 5H4v2a4 4 0 0 0 4 4M16 5h4v2a4 4 0 0 1-4 4M12 13v4M8 21h8M10 17h4"/></svg>'],
 ['ca1','CA-1 Test','Subject-wise CIA-1 marks out of 75','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="m12 3 2.7 5.8 6.3.7-4.7 4.3 1.3 6.2-5.6-3.2-5.6 3.2 1.3-6.2L3 9.5l6.3-.7Z"/></svg>'],
 ['ca2','CA-2 Test','Subject-wise CIA-2 marks out of 75','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="m12 3 2.7 5.8 6.3.7-4.7 4.3 1.3 6.2-5.6-3.2-5.6 3.2 1.3-6.2L3 9.5l6.3-.7Z"/></svg>'],
 ['cia','CA-1 + CA-2 Combined','Converted internal score','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M19 5 5 19"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/></svg>'],
 ['asg','Assignment Marks','Two assignments per subject, 3 each','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>'],
 ['attm','Attendance Mark','Out of 3 from your attendance','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12.5 3 3 5.5-7"/></svg>'],
 ['libm','Library Mark','Out of 1','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>'],
 ['prac','Practical Marks','Lab / practice scores','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M9 3h6M10 3v5L4 19a1.5 1.5 0 0 0 1.4 2h13.2A1.5 1.5 0 0 0 20 19L14 8V3"/></svg>'],
 ['int','Internal Total','Final internal, subject-wise totals','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M3 21h18"/><rect x="5" y="10" width="3.5" height="8"/><rect x="10.5" y="5" width="3.5" height="13"/><rect x="16" y="13" width="3.5" height="5"/></svg>'],
 ['sem','Semester Result','External marks and pass status','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="m2 9 10-5 10 5-10 5Z"/><path d="M6 11.5V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-4.5"/><path d="M22 9v5"/></svg>'],
 ['full','Full Internal Table','All components, subject-wise','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11M15 9v11"/></svg>']
];
async function pageResult(){
  loading();
  try {
    await api('student/internal'); // warm + validate
    let html=hd('Results','Marks and semester results');
    html+='<div class="card"><h3>Choose a topic</h3>'+RES_TOPICS.map(([k,t,d,ic],i)=>'<a class="titem" href="#/result/'+k+'"><span class="ti '+acc(i)+'" style="background:var(--acc)">'+ic+'</span><b>'+esc(t)+'<span>'+esc(d)+'</span></b><span class="arr">&rsaquo;</span></a>').join('')+'</div>';
    $app.innerHTML=html+bnavFor('result');
  } catch(e){ $app.innerHTML=hd('Results')+errPage(e)+bnavFor('result'); }
}
const AS_NAMES={'ca1':'Internal Assessment 1','ca2':'Internal Assessment 2','asg1':'Assignment 1','asg2':'Assignment 2','libm':'Library','prac':'Practical'};
function chipFor(state){ // 'pass'|'fail'|'pending'|'na'
  return state==='pass'?'<span class="pill ok">Pass</span>':state==='fail'?'<span class="pill bad">Below pass</span>':state==='pending'?'<span class="pill warn">Pending</span>':'<span class="pill grey">--</span>';
}
async function pageResultTopic(key){
  loading();
  try {
    const d=await api('student/internal'),c=d.settings;
    const topic=RES_TOPICS.find(t=>t[0]===key);
    let html=hd(topic?topic[1]:'Result',topic?topic[2]:'',{back:true});
    const rows=(fn)=>d.subjects.map((s,i)=>fn(s,i)).join('');
    const card=(inner)=>'<div class="card">'+inner+'</div>';
    if(key==='final'){
      const anyConv=d.subjects.some(s=>s.converted!==null&&s.converted!==undefined);
      html+=card('<h3>Final results</h3><table class="rtable"><thead><tr><th>Subject</th><th>Internal</th>'+(anyConv?'<th>Converted</th>':'')+'<th>Ext /75</th><th>Total /100</th><th>Result</th></tr></thead><tbody>'+d.subjects.map(s=>'<tr><td><b>'+esc(s.name)+'</b><br><span class="muted" style="font-size:10px">'+esc(s.code)+'</span></td><td>'+(s.internal===null?'--':s.internal.toFixed(1)+' /'+(s.mark_config?s.mark_config.total:25))+'</td>'+(anyConv?'<td>'+(s.converted===null||s.converted===undefined?'--':s.converted.toFixed(2)+(s.mark_config&&s.mark_config.convert_to?' /'+s.mark_config.convert_to:''))+'</td>':'')+'<td>'+(s.external===null?'--':s.external)+'</td><td><b>'+(s.combined===null?'--':s.combined.toFixed(1))+'</b></td><td>'+(s.pass===null?'<span class="pill warn">Pend</span>':s.pass?'<span class="pill ok">Pass</span>':'<span class="pill bad">Fail</span>')+'</td></tr>').join('')+'</tbody></table>');
      html+='<div class="card muted">Internal components and totals are set per subject by the '+esc(roleLabel())+'. External out of 75, pass '+c.external_pass+'. Total out of 100.</div>';
    } else if(key==='ca1'||key==='ca2'){
      const an=AS_NAMES[key];
      html+=card('<h3>'+esc(an)+' &middot; out of '+c.cia_raw_max+' &middot; pass '+c.cia_pass+'</h3>'+rows((s)=>{
        const m=s.marks[an];const pass=key==='ca1'?s.ciaPass1:s.ciaPass2;
        return '<div class="titem"><b>'+esc(s.name)+'<span>'+esc(s.code)+'</span></b><span style="font-weight:800">'+(m?(m.score+' / '+m.max):'--')+'</span>'+chipFor(pass===null?'pending':pass?'pass':'fail')+'</div>';
      }));
      html+='<div class="card muted">Scores convert to internal out of '+(c.cia_weight/2)+' each (mark &divide; 10).</div>';
    } else if(key==='cia'){
      html+=card('<h3>CA-1 + CA-2 combined &middot; out of '+c.cia_weight+'</h3>'+rows((s)=>'<div class="titem"><b>'+esc(s.name)+'<span>'+esc(s.code)+'</span></b><span style="font-weight:800">'+(s.ciaScore===null?'Pending':s.ciaScore.toFixed(2)+' / '+c.cia_weight)+'</span></div>'));
    } else if(key==='asg'){
      html+=card('<h3>Assignments &middot; 2 per subject &middot; 3 + 3 = '+c.assignment_weight+'</h3>'+rows((s)=>{
        const a1=s.marks['Assignment 1'],a2=s.marks['Assignment 2'];
        return '<div class="titem"><b>'+esc(s.name)+'<span>'+esc(s.code)+'</span></b><span style="font-weight:800">'+(a1?a1.score:'--')+' + '+(a2?a2.score:'--')+'</span>'+chipFor(s.assignmentScore===null?'pending':'pass')+'</div>';
      }));
    } else if(key==='attm'){
      html+=card('<h3>Attendance mark &middot; out of '+c.attendance_weight+'</h3>'+rows((s)=>'<div class="titem"><b>'+esc(s.name)+'<span>'+s.attendance.present+' / '+s.attendance.total+' hrs</span></b><span style="font-weight:800">'+(s.attendanceScore===null?'Pending':s.attendanceScore.toFixed(2)+' / '+c.attendance_weight)+'</span></div>'));
    } else if(key==='libm'){
      html+=card('<h3>Library mark &middot; out of '+c.library_weight+'</h3>'+rows((s)=>'<div class="titem"><b>'+esc(s.name)+'<span>'+esc(s.code)+'</span></b><span style="font-weight:800">'+(s.libraryScore===null?'Pending':s.libraryScore.toFixed(2)+' / '+c.library_weight)+'</span></div>'));
    } else if(key==='prac'){
      html+=card('<h3>Practical / practice marks</h3>'+rows((s)=>{const m=s.marks['Practical'];return '<div class="titem"><b>'+esc(s.name)+'<span>'+esc(s.code)+'</span></b><span style="font-weight:800">'+(m?(m.score+' / '+m.max):'--')+'</span></div>';}));
    } else if(key==='int'){
      html+=card('<h3>Internal total</h3>'+rows((s)=>{
        const tot=s.mark_config?s.mark_config.total:25;
        const conv=s.mark_config&&s.mark_config.convert_to?'<div class="muted" style="font-size:11px">Converted: '+(s.converted===null||s.converted===undefined?'Pending':s.converted.toFixed(2)+' / '+s.mark_config.convert_to)+'</div>':'';
        return '<div class="titem"><b>'+esc(s.name)+'<span>'+esc(s.code)+'</span>'+conv+'</b><span style="font-weight:800">'+(s.internal===null?'Pending':s.internal.toFixed(2)+' / '+tot)+'</span>'+(s.mark_config?'':chipFor(s.internal===null?'pending':s.internal>=c.internal_pass?'pass':'fail'))+'</div>';
      }));
      html+='<div class="card muted">Each subject total is the fixed mark set by the '+esc(roleLabel())+'. Converted value uses that subject&rsquo;s conversion scale when set.</div>';
    } else if(key==='sem'){
      const pub=d.subjects.filter(s=>s.external!==null);
      const passed=pub.filter(s=>s.pass===true).length;
      html+='<div class="card" style="border:2px solid var(--brand)"><div class="row"><b>Semester summary</b></div><div class="stat3"><div><b>'+d.subjects.length+'</b><span>SUBJECTS</span></div><div><b style="color:var(--ok)">'+passed+'</b><span>PASS</span></div><div><b style="color:var(--bad)">'+(pub.length-passed)+'</b><span>FAIL / PEND</span></div></div></div>';
      html+=card('<h3>External &middot; out of '+c.external_max+' &middot; pass '+c.external_pass+'</h3>'+(pub.length?d.subjects.filter(s=>s.external!==null).map(s=>'<div class="titem"><b>'+esc(s.name)+'<span>Internal '+(s.internal===null?'--':s.internal.toFixed(2))+'/25 &middot; Total '+(s.combined===null?'--':s.combined.toFixed(2))+'/100</span></b><span style="font-weight:800">'+s.external+' / '+c.external_max+'</span>'+chipFor(s.pass?'pass':'fail')+'</div>').join(''):'<div class="empty">Semester results are not published yet.</div>'));
    } else if(key==='full'){
      const anyLegacy=d.subjects.some(s=>!s.mark_config),anyCfg=d.subjects.some(s=>s.mark_config);
      let note='';
      if(anyLegacy)note+='Legacy subjects: CA tests convert /10 (70 &rarr; 7), two assignments 3+3, attendance '+c.attendance_weight+', library '+c.library_weight+', internal pass '+c.internal_pass+' / 25.';
      if(anyCfg)note+=(note?' ':'')+'Configured subjects follow the per-subject setup saved by the '+esc(roleLabel())+'; each card shows its own fixed total and conversion.';
      if(note)html+='<div class="card muted" style="margin-bottom:0">'+note+'</div>';
      html+=d.subjects.map((s,i)=>{
        const a1=s.marks['Assignment 1'],a2=s.marks['Assignment 2'];
        if(s.mark_config){
          const mc=s.mark_config;
          const crows=mc.components.map(cp=>{
            if(cp.type==='attendance')return '<div class="drow"><span>'+esc(cp.name)+' (attendance)</span><b>'+(mc.per&&mc.per[cp.id]!=null?mc.per[cp.id].toFixed(2)+' / '+cp.max:'Pending')+'</b></div>';
            const m=s.marks[cp.id];
            return '<div class="drow"><span>'+esc(cp.name)+'</span><b>'+(m?m.score+' / '+m.max:'Pending')+(mc.per&&mc.per[cp.id]!=null?' = '+mc.per[cp.id].toFixed(2)+' / '+cp.max:'')+'</b></div>';
          }).join('');
          return '<div class="scards" style="margin:0"><div class="scard '+acc(i)+'"><div class="top"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg> '+esc(s.name)+'</div><div class="body">'+
            crows+
            '<div class="drow" style="border-top:2px solid var(--line)"><span><b>Internal total</b></span><b style="color:var(--brand)">'+(s.internal===null?'Pending':s.internal.toFixed(2)+' / '+mc.total)+'</b></div>'+
            (mc.convert_to?'<div class="drow"><span>Converted</span><b>'+(s.converted===null||s.converted===undefined?'Pending':s.converted.toFixed(2)+' / '+mc.convert_to)+'</b></div>':'')+
            '<div class="drow"><span>External</span><b>'+(s.external===null?'Not published':s.external+' / '+c.external_max)+'</b></div>'+
            '</div></div></div>';
        }
        return '<div class="scards" style="margin:0"><div class="scard '+acc(i)+'"><div class="top"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg> '+esc(s.name)+'</div><div class="body">'+
          '<div class="drow"><span>CA-1 test</span><b>'+(s.marks['Internal Assessment 1']?s.marks['Internal Assessment 1'].score+' / '+s.marks['Internal Assessment 1'].max:'Pending')+'</b></div>'+
          '<div class="drow"><span>CA-2 test</span><b>'+(s.marks['Internal Assessment 2']?s.marks['Internal Assessment 2'].score+' / '+s.marks['Internal Assessment 2'].max:'Pending')+'</b></div>'+
          '<div class="drow"><span>CA combined</span><b>'+(s.ciaScore===null?'Pending':s.ciaScore.toFixed(2)+' / '+c.cia_weight)+'</b></div>'+
          '<div class="drow"><span>Assignments</span><b>'+(a1?a1.score:'--')+' + '+(a2?a2.score:'--')+(s.assignmentScore===null?'':' = '+s.assignmentScore.toFixed(2)+' / '+c.assignment_weight)+'</b></div>'+
          '<div class="drow"><span>Attendance</span><b>'+(s.attendanceScore===null?'Pending':s.attendanceScore.toFixed(2)+' / '+c.attendance_weight)+'</b></div>'+
          '<div class="drow"><span>Library</span><b>'+(s.libraryScore===null?'Pending':s.libraryScore.toFixed(2)+' / '+c.library_weight)+'</b></div>'+
          '<div class="drow" style="border-top:2px solid var(--line)"><span><b>Internal total</b></span><b style="color:var(--brand)">'+(s.internal===null?'Pending':s.internal.toFixed(2)+' / 25')+'</b></div>'+
          '<div class="drow"><span>External</span><b>'+(s.external===null?'Not published':s.external+' / '+c.external_max)+'</b></div>'+
          '<div class="drow"><span>Semester result</span><b>'+(s.pass===null?'Pending':(s.pass?'PASS':'NOT PASSED')+(s.combined===null?'':' · '+s.combined.toFixed(2)+'/100'))+'</b></div>'+
          '</div></div></div>';
      }).join('');
    }
    if(['final','int','full','attm','sem'].includes(key)&&d.subjects.some(x=>!x.submitted))html+='<div class="card muted"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg> '+d.subjects.filter(x=>!x.submitted).map(x=>esc(x.name)).join(', ')+': marks are still being completed by staff. Internal total and final result appear after staff submit the subject.</div>';
    $app.innerHTML=html+bnavFor('result');
  } catch(e){ $app.innerHTML=hd('Result','',{back:true})+errPage(e)+bnavFor('result'); }
}

/* ----- student fees (billing style) ----- */
async function pageFees(){
  loading();
  try {
    const d=await api('student/fees');
    const due=d.fees.filter(f=>f.status==='due');
    const dueTotal=due.reduce((a,f)=>a+f.amount_paise,0)/100;
    let html=hd('Exam Fees','Dues and payment');
    html+='<div class="fee-due"><span style="font-size:26px">&#8377;</span><div><div style="font-size:12px;font-weight:700">AMOUNT DUE</div><b>&#8377;'+dueTotal.toFixed(0)+'</b></div></div>';
    html+=d.fees.length?d.fees.map((f,i)=>'<div class="card"><div class="row"><b style="font-size:14.5px">'+esc(f.title)+'</b><span class="badge-st '+f.status+'">'+f.status.toUpperCase()+'</span></div>'+
      '<div class="drow"><span>Amount</span><b>&#8377;'+(f.amount_paise/100).toFixed(2)+'</b></div>'+
      '<div class="drow"><span>Due date</span><b>'+(f.due_date?fmtDate(f.due_date):'-')+'</b></div>'+
      (f.status==='paid'?'<button class="btn ghost" data-receipt=\''+f.id+'\'>Download receipt</button>':'')+
      (f.status==='due'&&d.payment.configured?'<a class="btn pay" href="upi://pay?pa='+encodeURIComponent(d.payment.upi_id)+'&pn='+encodeURIComponent(d.payment.payee_name)+'&am='+(f.amount_paise/100).toFixed(2)+'&cu=INR&tn='+encodeURIComponent(f.title)+'">Pay &#8377;'+(f.amount_paise/100).toFixed(0)+' via UPI app</a>':'')+
      '</div>').join(''):empty('No fee dues posted.');
    html+='<div class="card muted">'+esc(d.payment.note||(d.payment.configured?'Pay the college directly through your own UPI app. '+BRAND.app_name+' does not verify or record this payment.':'Payment instructions are not configured yet. Contact your college office.'))+'</div>';
    $app.innerHTML=html+bnavFor('fees');
    document.querySelectorAll('[data-receipt]').forEach(b=>b.onclick=()=>{
      const f=d.fees.find(x=>String(x.id)===b.getAttribute('data-receipt'));
      if(!f)return;
      openSheet('<div class="printonly" id="rcpt" style="background:#fff;color:#1c1533;border-radius:14px;padding:16px"><div style="text-align:center"><img src="/jmc-logo.png" style="width:46px" alt=""><div style="font-weight:800;font-size:15px;margin-top:4px">'+esc(BRAND.college_name.toUpperCase())+'</div><div class="muted" style="font-size:11px">'+esc((BRAND.college_tagline?BRAND.college_tagline+', ':'')+BRAND.college_place)+' &middot; '+esc(BRAND.app_name)+' fee receipt</div></div><div style="border-top:2px dashed #ccc;margin:12px 0"></div>'+srow('Student',USER.name)+srow('Register No',USER.reg_no||'')+srow('Fee',f.title)+srow('Amount','Rs. '+(f.amount_paise/100).toFixed(2))+srow('Status','PAID')+srow('Receipt date',fmtDate(new Date().toISOString().slice(0,10)))+'<div style="border-top:2px dashed #ccc;margin:12px 0"></div><div class="muted" style="font-size:10.5px;text-align:center">Computer generated receipt - '+esc(BRAND.app_name)+'</div></div><button class="btn" data-print="1">Print / save as PDF</button><button class="btn ghost" data-sheetclose="1">Close</button>');
      $sheet.querySelector('[data-sheetclose]').onclick=closeSheet;
    });
  } catch(e){ $app.innerHTML=hd('Exam Fees')+errPage(e)+bnavFor('fees'); }
}

/* ----- student exams ----- */
async function pageExams(){
  loading();
  try {
    const d=await api('student/exams');
    let html=hd('Exams','Schedule and portions');
    html+=d.exams.length?d.exams.map((e,i)=>'<div class="scards" style="margin:0"><div class="scard '+acc(i)+'"><div class="top"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/></svg> '+esc(e.title)+'</div><div class="body">'+
      srow('Subject',e.subject+' ('+e.code+')')+srow('Date',fmtDate(e.exam_date))+srow('Starts',e.start_time)+srow('Duration',e.duration_minutes+' min')+srow('Marks',e.max_marks+' (pass '+e.min_marks+')')+
      '</div></div></div>').join(''):empty('No exams scheduled.');
    $app.innerHTML=html+bnavFor('');
  } catch(e){ $app.innerHTML=hd('Exams')+errPage(e)+bnavFor(''); }
}

/* ----- student timetable (school method, day order) ----- */

async function pageTimetable(){
  loading();
  try {
    const d=await api('college/timetable');
    const dash=await api('student/dashboard');
    const todayOrder=dash.dayOrder||null;
    if(!ttDay)ttDay=todayOrder||1;
    const over=Object.fromEntries((d.dayOrders||[]).map(x=>[x.date,x.day_order]));
    let html=hd('Time Table','Day-order wise periods');
    html+='<div class="tabs daytabs">'+dayTabs(d.periods).map(n=>'<div class="tab'+(ttDay===n?' on':'')+(n===todayOrder?' today':'')+'" data-ttd="'+n+'">Day '+n+'</div>').join('')+'</div>';
    const periods=d.periods.filter(p=>p.weekday===ttDay);
    html+='<div class="scards">'+(periods.length?periods.map((p,i)=>'<div class="scard '+acc(i)+'"><div class="top"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg> '+esc(p.subject)+'</div><div class="body">'+
      '<div class="row"><span class="chip">Hour '+p.hour+'</span><span class="muted">'+esc(p.code)+'</span></div>'+
      '<div class="row" style="margin-top:9px">'+((p.photo_url&&p.photo_url.split(',')[0])?'<img class="staff-photo" src="'+esc(p.photo_url.split(',')[0])+'" alt="">':'<div class="staff-photo" style="display:flex;align-items:center;justify-content:center;font-weight:800;color:var(--brand)">'+initial(p.staff||'?')+'</div>')+'<div style="flex:1"><b style="font-size:13.5px">'+esc((p.staff||'').split(',').filter(x=>x.trim()).join(' &middot; ')||'Staff not assigned')+'</b><div class="muted">'+esc((p.staff_title||'').split(',').filter(x=>x.trim()).join(' &middot; '))+'</div></div></div>'+
      (p.syllabus?'<div class="muted" style="margin-top:9px;white-space:pre-wrap">'+esc(p.syllabus.length>140?p.syllabus.slice(0,140)+'...':p.syllabus)+'</div>':'')+
      '</div></div>').join(''):'<div class="card"><div class="empty">No periods on Day '+ttDay+'.</div></div>')+'</div>';
    const dates=Object.keys(over).sort().reverse().slice(0,10);
    if(dates.length)html+='<div class="card"><h3>Special day orders</h3>'+dates.map(dt=>srow(fmtDate(dt),'Day '+over[dt])).join('')+'</div>';
    $app.innerHTML=html+bnavFor('');
    document.querySelectorAll('[data-ttd]').forEach(t=>t.onclick=()=>{ttDay=Number(t.getAttribute('data-ttd'));pageTimetable();});
  } catch(e){ $app.innerHTML=hd('Time Table')+errPage(e)+bnavFor(''); }
}
/* ----- student faculty ----- */
async function pageFaculty(){
  loading();
  try {
    const d=await api('student/faculty');
    let html=hd('Faculty','Your subject teachers');
    html+=d.faculty.length?d.faculty.map((f,i)=>'<div class="card"><div class="frow">'+
      (f.photo_url?'<img class="staff-photo" src="'+esc(f.photo_url)+'" alt="">':'<div class="staff-photo" style="display:flex;align-items:center;justify-content:center;font-weight:800;color:var(--brand)">'+initial(f.name)+'</div>')+
      '<div style="flex:1"><b style="font-size:14.5px">'+esc(f.name)+'</b><div class="muted">'+esc(f.designation||'')+(f.department?' · '+esc(f.department):'')+'</div>'+
      '<div class="row" style="margin-top:8px"><span class="pill info">'+esc(f.subject)+'</span><span class="muted">'+esc(f.code)+'</span></div></div></div></div>').join(''):empty('No faculty mapped yet.');
    $app.innerHTML=html+bnavFor('');
  } catch(e){ $app.innerHTML=hd('Faculty')+errPage(e)+bnavFor(''); }
}

/* ----- student calendar ----- */
async function pageCalendar(){
  loading();
  try {
    const d=await api('student/calendar');
    let html=hd('College Calendar','Holidays and events');
    html+=d.events.length?d.events.map(e=>{const isHol=e.kind==='holiday';return '<div class="card"><div class="frow"><div class="cal-ic '+e.kind+'"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/></svg></div><div style="flex:1"><b style="font-size:14.5px">'+esc(e.title)+'</b><div class="muted">'+fmtDate(e.event_date)+' &middot; '+(isHol?'Holiday':'Event')+'</div>'+(e.description?'<div class="muted" style="margin-top:5px">'+esc(e.description)+'</div>':'')+'</div><span class="badge-st '+(isHol?'holiday':'event')+'">'+(isHol?'HOLIDAY':'EVENT')+'</span></div></div>';}).join(''):empty('No calendar entries.');
    $app.innerHTML=html+bnavFor('');
  } catch(e){ $app.innerHTML=hd('College Calendar')+errPage(e)+bnavFor(''); }
}

/* ----- student library ----- */
async function pageLibrary(){
  loading();
  try {
    const d=await api('student/library');
    let html=hd('Library','Borrowed books');
    html+=d.books.length?d.books.map(b=>{const overdue=b.status==='overdue';return '<div class="card"><div class="frow"><div class="lib-ic"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg></div><div style="flex:1"><b style="font-size:14.5px">'+esc(b.title)+'</b><div class="muted">'+esc(b.author)+'</div><div class="muted" style="margin-top:4px">Due '+fmtDate(b.due_date)+'</div></div><span class="badge-st '+(overdue?'overdue':'ok')+'">'+(overdue?'OVERDUE':'BORROWED')+'</span></div></div>';}).join(''):empty('No books borrowed.');
    html+='<div class="card muted">Please return books before the due date. Your library mark (1 mark) is awarded by staff.</div>';
    $app.innerHTML=html+bnavFor('');
  } catch(e){ $app.innerHTML=hd('Library')+errPage(e)+bnavFor(''); }
}

/* ----- student absences ----- */
async function pageAbsences(){
  loading();
  try {
    const d=await api('student/absences');
    let html=hd('Absent Hours','Which staff, hour and date you missed');
    const total=d.absences.length;
    html+='<div class="card"><div class="stat3"><div><b style="color:var(--bad)">'+total+'</b><span>HOURS MISSED</span></div><div><b>'+new Set(d.absences.map(a=>a.date)).size+'</b><span>DAYS</span></div><div><b>'+new Set(d.absences.map(a=>a.subject)).size+'</b><span>SUBJECTS</span></div></div></div>';
    html+=total?d.absences.map(a=>'<div class="card"><div class="frow"><div class="cal-ic holiday">A</div><div style="flex:1"><b style="font-size:14.5px">'+esc(a.subject)+'</b><div class="muted">'+fmtDate(a.date)+' &middot; Hour '+a.hour+'</div><div class="muted">Staff: '+esc(a.staff||'Not assigned')+'</div></div><span class="bdg A">A</span></div></div>').join(''):'<div class="card"><div class="empty">No absences. Full attendance so far - keep it up.</div></div>';
    $app.innerHTML=html+bnavFor('');
  } catch(e){ $app.innerHTML=hd('Absent Hours')+errPage(e)+bnavFor(''); }
}

/* ----- student profile ----- */
async function pageProfile(){
  loading();
  try {
    const d=await api('student/dashboard');
    const s=d.student;
    let html=hd('Profile');
    html+='<div class="card" style="text-align:center"><div class="av" style="width:72px;height:72px;font-size:26px;margin:6px auto 12px">'+initial(s.name)+'</div><b style="font-size:17px">'+esc(s.name)+'</b><div class="muted">'+esc(s.class_name)+(s.reg_no?' · '+esc(s.reg_no):'')+'</div></div>';
    html+='<div class="card"><h3>Details</h3>'+srow('Mobile',s.mobile)+srow('Class',s.class_name)+(s.reg_no?srow('Register no',s.reg_no):'')+srow('Attendance',(d.overall.pct==null?'--':d.overall.pct+'%')+' ('+d.overall.present+'/'+d.overall.total+' hrs)')+srow('Current day order','Day '+(d.dayOrder||'-'))+'</div>';
    html+='<button class="btn ghost" style="color:var(--bad)" data-logout="1">Logout</button>';
    $app.innerHTML=html+bnavFor('profile');
  } catch(e){ $app.innerHTML=hd('Profile')+errPage(e)+bnavFor('profile'); }
}

/* ----- student more ----- */
function pageMore(){
  const menu=[
    ['#/att','Attendance','Subject-wise and day-wise view','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12.5 3 3 5.5-7"/></svg>'],
    ['#/result','Results','CA tests, internal, semester','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M9 7h6M9 11h6M9 15h4"/></svg>'],
    ['#/fees','Exam Fees','Dues and UPI payment','&#8377;'],
    ['#/exams','Exams','Dates and portions','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>'],
    ['#/timetable','Time Table','Day-order wise periods','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="5" y="4" width="14" height="18" rx="2"/><path d="M9 4V2h6v2M9 10h6M9 14h6"/></svg>'],
    ['#/faculty','Faculty','Teachers and subject mapping','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>'],
    ['#/calendar','Calendar','Holidays and events','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/></svg>'],
    ['#/library','Library','Borrowed books and dues','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>'],
    ['#/absences','Absent Hours','Dates, hours and staff missed','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M12 3 2 20h20Z"/><path d="M12 10v4M12 17.5v.5"/></svg>'],
    ['#/analytics','My Analytics','Weak areas and pass prediction','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M3 21h18"/><rect x="5" y="10" width="3.5" height="8"/><rect x="10.5" y="5" width="3.5" height="13"/><rect x="16" y="13" width="3.5" height="5"/></svg>'],
    ['#/cgpa','CGPA Calculator','Grade points and CGPA','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="m2 9 10-5 10 5-10 5Z"/><path d="M6 11.5V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-4.5"/><path d="M22 9v5"/></svg>'],
    ['#/materials','Study Materials','Subject PDFs from staff','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>'],
    ['#/announce','Announcements','College and department updates','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M3 10v4l4 1v-6Z"/><path d="M7 10 19 4v16L7 14"/></svg>'],
    ['#/quizzes','Quizzes','Practice MCQ tests','&#10067;'],
    ['#/assignments','Assignments','Submit and view grades','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>'],
    ['#/progress','Progress Card','Printable full report','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M9 7h6M9 11h6M9 15h4"/></svg>'],
    ['#/idcard','Digital ID Card','Photo ID with college crest','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M3 21h18M4 18h16M6 18v-7M10 18v-7M14 18v-7M18 18v-7M2 10 12 4l10 6Z"/></svg>'],
    ['#/profile','My Profile','Details and logout','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>']
  ];
  let html=hd('More','Everything else');
  html+='<div class="card">'+menu.map(([h,t,d,ic],i)=>'<a class="titem" href="'+h+'"><span class="ti" style="background:var(--acc)">'+ic+'</span><b>'+t+'<span>'+d+'</span></b><span class="arr">&rsaquo;</span></a>').join('')+'</div>';
  html+='<button class="btn ghost" style="color:var(--bad)" data-logout="1">Logout</button><div class="footer-note">'+esc(BRAND.app_name)+' v4.0</div>';
  $app.innerHTML=html+bnavFor('more');
}
/* ================= extra styles (injected) ================= */
(function(){const st=document.createElement('style');st.textContent=
'.frow{display:flex;align-items:center;gap:12px}'+
'.patoggle{display:flex;gap:6px}'+
'.patoggle button{width:38px;height:38px;border-radius:11px;border:1.5px solid var(--line);background:#f7f7fd;font-weight:800;font-size:13.5px;cursor:pointer;color:var(--muted)}'+
'.patoggle button.p.on{background:#22c55e;color:#fff;border-color:#22c55e}'+
'.patoggle button.a.on{background:#ef4444;color:#fff;border-color:#ef4444}'+
'.iconbtn{border:none;background:#fdecec;color:#b91c1c;width:34px;height:34px;border-radius:10px;font-size:14px;cursor:pointer;flex:none}'+
'.examdate{width:48px;flex:none;text-align:center;background:#eef0fb;border-radius:12px;padding:8px 2px}'+
'.examdate b{display:block;font-size:16px;color:var(--brand)}'+
'.examdate span{font-size:10px;color:var(--muted);font-weight:700}'+
'.badge-st.holiday{background:#fef3c7;color:#b45309}.badge-st.event{background:#e0e7ff;color:#4338ca}.badge-st.overdue{background:#fee2e2;color:#b91c1c}'+
'.badge-st.okb{background:#dcfce7;color:#15803d}'+
'.cal-ic,.lib-ic{width:42px;height:42px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:17px;flex:none;color:#fff}'+
'.cal-ic.holiday{background:#b45309}.cal-ic.event{background:#4338ca}.lib-ic{background:#047857}';
document.head.appendChild(st);})();

/* ================= shared form helpers ================= */
const opt=(xs,key,label)=>xs.map(x=>'<option value="'+esc(x[key])+'">'+esc(x[label])+(x.reg_no?' ('+esc(x.reg_no)+')':'')+'</option>').join('');
const field=(id,label,type='text',extra='')=>'<label for="'+id+'">'+esc(label)+'</label><input id="'+id+'" type="'+type+'" '+extra+'>';
const selectF=(id,label,options)=>'<label for="'+id+'">'+esc(label)+'</label><select id="'+id+'">'+options+'</select>';
const val=id=>document.getElementById(id).value;
async function saveCollege(kind,body,message){const el=document.getElementById('actionmsg');if(!el)return;el.innerHTML='Saving...';try{await api('admin/college',{method:'POST',body:{kind,...body}});el.innerHTML='<div class="ok">'+esc(message||'Saved')+'</div>'}catch(e){el.innerHTML='<div class="err">'+esc(e.message)+'</div>'}}
async function openPrivateFile(id){try{const res=await fetch('/api/college/attachment?id='+encodeURIComponent(id),{headers:{Authorization:'Bearer '+TOKEN}});if(!res.ok)throw new Error((await res.json()).error||'Could not open document');const blob=await res.blob(),url=URL.createObjectURL(blob);window.open(url,'_blank');setTimeout(()=>URL.revokeObjectURL(url),60000)}catch(e){alert(e.message)}}
function bindFiles(){document.querySelectorAll('[data-file]').forEach(a=>a.onclick=e=>{e.preventDefault();openPrivateFile(a.dataset.file)})}
async function uploadFile(kind,subject_id,class_id){const input=document.getElementById(kind+'file'),f=input&&input.files[0],msg=document.getElementById('actionmsg');if(!f){msg.innerHTML='<div class="err">Choose a file first</div>';return}if(f.size>900000){msg.innerHTML='<div class="err">File must be smaller than 900 KB</div>';return}if(!['application/pdf','image/png','image/jpeg','image/webp'].includes(f.type)){msg.innerHTML='<div class="err">PDF, PNG, JPG or WebP only</div>';return}try{msg.textContent='Uploading...';const base64=await new Promise((ok,bad)=>{const r=new FileReader();r.onload=()=>ok(String(r.result).split(',')[1]);r.onerror=bad;r.readAsDataURL(f)});await api('admin/upload',{method:'POST',body:{kind,subject_id,class_id,title:f.name,filename:f.name,mime:f.type,base64}});msg.innerHTML='<div class="ok">Document uploaded</div>'}catch(e){msg.innerHTML='<div class="err">'+esc(e.message)+'</div>'}}

/* ================= corrected student pages ================= */
async function pageFaculty(){
  loading();
  try {
    const d=await api('college/staff');
    let html=hd('Faculty & Syllabus','Subject-wise teachers');
    html+=d.staff.length?d.staff.map((f,i)=>{
      const files=(d.files||[]).filter(x=>x.subject_id===f.subject_id);
      return '<div class="scards" style="margin:0"><div class="scard '+acc(i)+'"><div class="top"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg> '+esc(f.subject)+'</div><div class="body">'+
        '<div class="frow">'+(f.photo_url?'<img class="staff-photo" src="'+esc(f.photo_url)+'" alt="" referrerpolicy="no-referrer">':'<div class="staff-photo" style="display:flex;align-items:center;justify-content:center;font-weight:800;color:var(--brand)">'+initial(f.staff||'?')+'</div>')+
        '<div style="flex:1"><b style="font-size:14px">'+esc(f.staff||'Staff not assigned')+'</b><div class="muted">'+esc(f.staff_title||'')+'</div></div><span class="chip">'+esc(f.code)+'</span></div>'+
        '<div class="muted" style="margin-top:10px;white-space:pre-wrap">'+esc(f.syllabus||'Syllabus not entered yet.')+'</div>'+
        files.map(x=>'<a class="btn ghost sm" href="#" data-file="'+x.id+'">Open syllabus file: '+esc(x.filename)+'</a>').join('')+
      '</div></div></div>';
    }).join(''):empty('No faculty mapped yet.');
    $app.innerHTML=html+bnavFor('');
    bindFiles();
  } catch(e){ $app.innerHTML=hd('Faculty & Syllabus')+errPage(e)+bnavFor(''); }
}
async function pageCalendar(){
  loading();
  try {
    const d=await api('college/calendar'),l=d.leaders||{};
    let html=hd('College Calendar','Events and important dates');
    if(l.principal_name||l.vice_principal_name||l.college_calendar_info)
      html+='<div class="card"><h3>College</h3>'+(l.principal_name?srow('Principal',l.principal_name):'')+(l.vice_principal_name?srow('Vice-principal',l.vice_principal_name):'')+(l.college_calendar_info?'<div class="muted" style="margin-top:8px">'+esc(l.college_calendar_info)+'</div>':'')+'</div>';
    html+=(d.files||[]).map(f=>'<div class="card"><div class="frow"><div class="cal-ic event"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M9 7h6M9 11h6M9 15h4"/></svg></div><div style="flex:1"><b style="font-size:14px">'+esc(f.title||'Calendar document')+'</b></div></div><a class="btn ghost sm" href="#" data-file="'+f.id+'">Open '+esc(f.filename)+'</a></div>').join('');
    html+=d.events.length?d.events.map(e=>{
      const isHol=/holiday|leave|vacation/i.test(e.title||'');
      return '<div class="card"><div class="frow"><div class="cal-ic '+(isHol?'holiday':'event')+'"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/></svg></div><div style="flex:1"><b style="font-size:14.5px">'+esc(e.title)+'</b><div class="muted">'+fmtDate(e.date)+'</div>'+(e.details?'<div class="muted" style="margin-top:5px">'+esc(e.details)+'</div>':'')+'</div><span class="badge-st '+(isHol?'holiday':'event')+'">'+(isHol?'HOLIDAY':'EVENT')+'</span></div></div>';
    }).join(''):empty('No college events published.');
    $app.innerHTML=html+bnavFor('');
    bindFiles();
  } catch(e){ $app.innerHTML=hd('College Calendar')+errPage(e)+bnavFor(''); }
}
async function pageLibrary(){
  loading();
  try {
    const d=await api('student/library');
    let html=hd('Library','Your loans and catalog');
    html+='<div class="card"><h3>My loans</h3>'+(d.loans.length?d.loans.map(l=>{
      const ret=!!l.returned_at,overdue=!ret&&l.due_at&&l.due_at<istToday();
      return '<div class="frow" style="padding:9px 0;border-top:1px solid var(--line)"><div class="lib-ic"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg></div><div style="flex:1"><b style="font-size:14px">'+esc(l.title)+'</b><div class="muted">'+(ret?'Returned '+fmtDate(l.returned_at):'Due '+(l.due_at?fmtDate(l.due_at):'not set'))+'</div></div><span class="badge-st '+(ret?'paid':overdue?'overdue':'okb')+'">'+(ret?'RETURNED':overdue?'OVERDUE':'BORROWED')+'</span></div>';
    }).join(''):'<div class="muted">No borrowed books.</div>')+'</div>';
    html+='<div class="card"><h3>Catalog</h3>'+(d.books.length?d.books.map(b=>srow(b.title,b.author+' · '+b.copies+' copies')).join(''):'<div class="muted">No books entered yet.</div>')+'</div>';
    html+='<div class="card muted">Return books before the due date. Your library mark (out of 1) is awarded by staff.</div>';
    $app.innerHTML=html+bnavFor('');
  } catch(e){ $app.innerHTML=hd('Library')+errPage(e)+bnavFor(''); }
}
async function pageAbsences(){
  loading();
  try {
    const d=await api('student/absences');
    let html=hd('Absent Hours','Which staff, hour and date you missed');
    const total=d.absences.length;
    html+='<div class="card"><div class="stat3"><div><b style="color:var(--bad)">'+total+'</b><span>HOURS MISSED</span></div><div><b>'+new Set(d.absences.map(a=>a.date)).size+'</b><span>DAYS</span></div><div><b>'+new Set(d.absences.map(a=>a.subject)).size+'</b><span>SUBJECTS</span></div></div></div>';
    html+=total?d.absences.map(a=>'<div class="card"><div class="frow"><div class="cal-ic holiday">A</div><div style="flex:1"><b style="font-size:14.5px">'+esc(a.subject)+'</b><div class="muted">'+fmtDate(a.date)+' &middot; Hour '+a.hour+'</div><div class="muted">Staff: '+esc(a.scheduled_staff||'Not assigned')+'</div></div><span class="bdg A">A</span></div></div>').join(''):'<div class="card"><div class="empty">No absences. Full attendance so far - keep it up.</div></div>';
    $app.innerHTML=html+bnavFor('');
  } catch(e){ $app.innerHTML=hd('Absent Hours')+errPage(e)+bnavFor(''); }
}
let ttDay=0;
async function pageTimetable(){
  loading();
  try {
    const d=await api('college/timetable');
    const att=await api('student/attendance');
    const todayOrder=att.dayOrder||null;
    const dlab=n=>{const iso=(d.dayDates||{})[n];if(!iso)return '';const dd=new Date(iso+'T12:00:00');return dd.getDate()+' '+dd.toLocaleDateString('en-GB',{month:'short'});};
    const days=dayTabs(d.periods);
    const maxHour=Math.max(periodCount(),...d.periods.map(p=>p.hour),0);
    const mins=Number(TT().period_minutes)||0;
    const cell=(n,h)=>d.periods.find(p=>p.weekday===n&&p.hour===h);
    let html=hd('Time Table','Day-order x hour'+(mins?' · '+mins+' min per period':''));
    html+='<div class="card" style="padding:10px 8px"><div class="tblwrap"><table class="mg" style="min-width:'+(120+days.length*96)+'px"><thead><tr><th class="nm">Hour</th>'+days.map(n=>'<th'+(n===todayOrder?' style="background:#e0e7ff"':'')+'>Day '+n+'<br><span class="mx">'+[dlab(n),n===todayOrder?'today':null].filter(Boolean).join(' · ')+'</span></th>').join('')+'</tr></thead><tbody>'+
      Array.from({length:maxHour},(_,i)=>i+1).map(h=>'<tr><td class="nm"><b>Hour '+h+'</b>'+(periodTime(h)?'<br><span class="muted" style="font-size:10.5px">'+periodTime(h)+'</span>':'')+'</td>'+days.map(n=>{const p=cell(n,h);return '<td>'+(p?'<b style="font-size:12px">'+esc(p.subject)+'</b><br><span class="muted" style="font-size:10.5px">'+esc(p.code)+(p.staff?' &middot; '+esc(p.staff):'')+'</span>':'<span class="muted">-</span>')+'</td>'}).join('')+'</tr>').join('')+
      '</tbody></table></div><div class="muted" style="margin-top:6px;font-size:11px">Swipe sideways for all day orders.</div></div>';
    const dates=(d.dayOrders||[]).slice(0,10);
    if(dates.length)html+='<div class="card"><h3>Special day orders</h3>'+dates.map(x=>srow(fmtDate(x.date),'Day '+x.day_order)).join('')+'</div>';
    $app.innerHTML=html+bnavFor('');
  } catch(e){ $app.innerHTML=hd('Time Table')+errPage(e)+bnavFor(''); }
}

/* ================= STAFF ================= */
let CLASSES=[];
async function ensureClasses(){ if(!CLASSES.length){ CLASSES=(await api('admin/classes')).classes; } return CLASSES; }

async function pageSHome(){
  loading();
  try {
    const d=await api('admin/summary');
    let pend=0;if(isAdmin()){try{pend=(await api('admin/approvals')).pending.length;}catch(e){}}
    const p=d.overall.pct;
    let html=hd('Staff Home',fmtDate(d.today))+
      '<div class="greet"><div class="av">'+initial(USER.name)+'</div><div><b>Hey, '+esc(USER.name)+'</b><span>'+roleName(USER.role)+'</span></div></div>';
    html+='<div class="card"><div class="stat3">'+
      '<div><b>'+d.students+'</b><span>STUDENTS</span></div>'+
      '<div><b>'+d.subjects+'</b><span>SUBJECTS</span></div>'+
      '<div><b style="color:'+attColor(p)+'">'+(p===null?'--':p+'%')+'</b><span>ATTENDANCE</span></div></div></div>';
    html+='<div class="card"><h3>Today\'s hours marked</h3>'+(d.markedHours.length?d.markedHours.map(h=>'<div class="drow"><span>Hour '+h.hour+'</span><b>'+h.n+' marked</b></div>').join(''):'<div class="empty">No attendance marked yet today.</div>')+'</div>';
    html+='<div class="card"><a class="btn" href="#/s/mark">Mark attendance now</a></div>';
    if(pend)html+='<div class="card" style="border:2px solid var(--warn)"><div class="row"><b>'+pend+' marks edit request'+(pend>1?'s':'')+' waiting</b><a class="btn sm" style="margin-top:0" href="#/s/approvals">Review</a></div></div>';
    html+='<div class="qgrid"><a href="#/s/marks"><span class="qi"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="m12 3 2.7 5.8 6.3.7-4.7 4.3 1.3 6.2-5.6-3.2-5.6 3.2 1.3-6.2L3 9.5l6.3-.7Z"/></svg></span>Marks</a><a href="#/s/manage"><span class="qi"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5h0a1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg></span>Manage</a><a href="#/s/college"><span class="qi"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M3 21h18M4 18h16M6 18v-7M10 18v-7M14 18v-7M18 18v-7M2 10 12 4l10 6Z"/></svg></span>College</a>'+(isAdmin()?'<a href="#/s/fees"><span class="qi">&#8377;</span>Fees</a>':'')+(rank()>=2?'<a href="#/s/consol"><span class="qi"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M3 21h18"/><rect x="5" y="10" width="3.5" height="8"/><rect x="10.5" y="5" width="3.5" height="13"/><rect x="16" y="13" width="3.5" height="5"/></svg></span>All marks</a>':'')+(isAdmin()?'<a href="#/s/approvals"><span class="qi"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="8" cy="15" r="4"/><path d="m10.9 12.1 8.6-8.6M17 5l2.5 2.5M14 8l2 2"/></svg></span>Requests'+(pend?' ('+pend+')':'')+'</a>':'')+'</div>';
    $app.innerHTML=html+bnavFor('s/home');
  } catch(e){ $app.innerHTML=hd('Staff Home')+errPage(e)+bnavFor('s/home'); }
}

let markSel={date:null,hour:0,class_id:0},markState={},markReason={};
async function pageSMark(){
  loading();
  try {
    const classes=await ensureClasses();
    if(!markSel.date)markSel.date=istToday();
    if(!markSel.class_id&&classes.length)markSel.class_id=classes[0].id;
    if(!markSel.hour){
      const istH=new Date(new Date().toLocaleString('en-US',{timeZone:'Asia/Kolkata'})).getHours();
      markSel.hour=Math.min(Math.max(istH-8,1),periodCount());
    }
    const d=await api('admin/roster?class_id='+markSel.class_id+'&date='+markSel.date+'&hour='+markSel.hour);
    markState={};markReason={};
    d.students.forEach(s=>{markState[s.id]=s.status||'present';markReason[s.id]=s.reason||'';});
    let html=hd('Mark Attendance',d.subject?'Hour '+d.hour+' · '+d.subject.name+' ('+d.subject.code+')':'No subject in this slot');
    html+='<div class="card"><div class="row" style="gap:8px;align-items:flex-end">'+
      '<div style="flex:1"><label style="margin-top:0">Date</label><input type="date" id="md" value="'+d.date+'"></div>'+
      '<div style="width:104px"><label style="margin-top:0">Hour</label><select id="mh">'+Array.from({length:periodCount()},(_,i)=>i+1).map(h=>'<option value="'+h+'"'+(h===d.hour?' selected':'')+'>Hour '+h+'</option>').join('')+'</select></div></div>'+
      (classes.length>1?'<label>Class</label><select id="mc">'+classes.map(c=>'<option value="'+c.id+'"'+(c.id===markSel.class_id?' selected':'')+'>'+esc(c.name)+'</option>').join('')+'</select>':'')+
      '<div class="muted" style="margin-top:8px">Day order: '+(d.dayOrder?'Day '+d.dayOrder:'Not scheduled')+'</div></div>';
    if(!d.subject){
      html+='<div class="card"><div class="empty">No class scheduled for '+fmtDate(d.date)+', Hour '+d.hour+(d.weekday===0?' (Sunday)':'')+'.<br>Pick another date or hour.</div></div>';
    } else {
      html+='<div class="card"><div class="row"><h3 style="margin:0">'+d.students.length+' students</h3><button class="btn sm ghost" id="allp" style="margin-top:0">All present</button></div></div>'+
      '<div class="card">'+d.students.map(s=>'<div class="rosteritem"><div class="rinfo"><div class="rname">'+esc(s.name)+'</div><div class="rmeta">'+esc(s.reg_no)+(s.roll_no?' &middot; Roll '+s.roll_no:'')+'</div></div>'+
        '<div class="patoggle" data-sid="'+s.id+'"><button class="p'+(markState[s.id]==='present'?' on':'')+'" data-v="present">P</button><button class="a'+(markState[s.id]==='absent'?' on':'')+'" data-v="absent">A</button><button class="o'+(markState[s.id]==='od'?' on':'')+'" data-v="od">O</button></div></div>').join('')+'</div>'+
      '<div class="card"><button class="btn" id="saveatt">Save attendance</button><div id="savemsg"></div></div>';
    }
    $app.innerHTML=html+bnavFor('s/mark');
    document.getElementById('md').onchange=e=>{markSel.date=e.target.value;pageSMark();};
    document.getElementById('mh').onchange=e=>{markSel.hour=parseInt(e.target.value);pageSMark();};
    const mc=document.getElementById('mc'); if(mc)mc.onchange=e=>{markSel.class_id=parseInt(e.target.value);pageSMark();};
    if(d.subject){
      document.querySelectorAll('.patoggle button').forEach(b=>b.onclick=()=>{
        const wrap=b.parentElement,sid=wrap.getAttribute('data-sid');
        markState[sid]=b.getAttribute('data-v');
        if(markState[sid]==='od'){const rs=window.prompt('OD reason (sports, NCC, medical camp...):',markReason[sid]||'');markReason[sid]=(rs||'').trim();if(!markReason[sid]){markState[sid]='present';wrap.querySelectorAll('button').forEach(x=>x.classList.remove('on'));wrap.querySelector('.p').classList.add('on');return;}}
        wrap.querySelectorAll('button').forEach(x=>x.classList.remove('on'));
        b.classList.add('on');
      });
      document.getElementById('allp').onclick=()=>{
        Object.keys(markState).forEach(k=>markState[k]='present');
        document.querySelectorAll('.patoggle').forEach(w=>{w.querySelectorAll('button').forEach(x=>x.classList.remove('on'));w.querySelector('.p').classList.add('on');});
      };
      document.getElementById('saveatt').onclick=async e=>{
        const btn=e.target;btn.disabled=true;btn.textContent='Saving...';
        const msg=document.getElementById('savemsg');
        try {
          const records=Object.keys(markState).map(sid=>({student_id:parseInt(sid),status:markState[sid],reason:markReason[sid]||''}));
          const r=await api('admin/attendance',{method:'POST',body:{class_id:markSel.class_id,date:d.date,hour:d.hour,records}});
          msg.innerHTML='<div class="ok" style="margin-top:10px">Saved - '+r.saved+' students marked for Hour '+d.hour+' ('+esc(d.subject.name)+')</div>';
          btn.textContent='Update attendance';btn.disabled=false;
        } catch(err){ msg.innerHTML='<div class="err" style="margin-top:10px">'+esc(err.message)+'</div>';btn.textContent='Save attendance';btn.disabled=false; }
      };
    }
  } catch(e){ $app.innerHTML=hd('Mark Attendance')+errPage(e)+bnavFor('s/mark'); }
}

/* ===== v4.1 marks sheet: table entry, per-column Save & Lock, admin unlock, submit ===== */
let msState={cls:0,subject:0,q:'',extra:false,edits:{}};
const fmtDT=(iso)=>{if(!iso)return '';const d=new Date(iso);return d.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Kolkata'})+', '+d.toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit',hour12:true,timeZone:'Asia/Kolkata'});};
const nz=(v)=>v===null||v===undefined||v==='';
const msPill=(st,req)=>st==='locked'?(req?'<span class="pill warn"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg> Edit requested</span>':'<span class="pill ok"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg> Locked</span>'):st==='unlocked'?'<span class="pill info"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.8-1.3"/></svg> Edit access</span>':'<span class="pill grey"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg> Open</span>';
function msVal(D,k,s){const e=msState.edits[k];if(e&&e[s.student_id]!==undefined)return e[s.student_id];const v=s.marks[k];return v===undefined?'':v;}
async function pageSMarks(){
  const ep=RENDER_EPOCH;const alive=()=>ep===RENDER_EPOCH;
  const y0=window._msKeep||0;window._msKeep=0;
  loading();$app.classList.add('wide');
  try {
    const classes=await ensureClasses();
    if(!alive())return;
    if(!msState.cls)msState.cls=markSel.class_id||manageCls||(classes.length?classes[0].id:0);
    const subs=(await api('admin/subjects?class_id='+msState.cls)).subjects;
    if(!alive())return;
    const clsSel=classes.length>1?'<label style="margin-top:0">Class</label><select id="mcl">'+classes.map(x=>'<option value="'+x.id+'"'+(x.id===msState.cls?' selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select>':'';
    if(!subs.length){ $app.innerHTML=hd('Marks Sheet')+'<div class="card">'+clsSel+'</div>'+empty('No subjects in this class yet. Add subjects under Manage.')+bnavFor('s/marks');const m=document.getElementById('mcl');if(m)m.onchange=e=>{msState.cls=parseInt(e.target.value);msState.subject=0;msState.edits={};pageSMarks();};return; }
    if(!subs.some(s=>s.id===msState.subject))msState.subject=subs[0].id;
    const D=await api('admin/marksheet?subject_id='+msState.subject);
    if(!alive())return;
    const admin=isAdmin();
    const sub=D.subject, A=D.assessments, S=D.sheets;
    const shown=A.filter(a=>a.core||msState.extra);
    const q=msState.q.trim().toLowerCase();
    const rows=D.students.filter(s=>!q||s.name.toLowerCase().includes(q)||String(s.reg_no).toLowerCase().includes(q)||String(s.roll_no||'').toLowerCase().includes(q));
    const maxOf=(a)=>a.max!==null?a.max:(S[a.key].max||50);
    /* progress chips */
    const coreA=A.filter(a=>a.core);
    const doneN=coreA.filter(a=>S[a.key].status==='locked').length;
    let html=hd('Marks Sheet',sub.name+' · '+sub.class_name);
    const lockN=(k)=>S[k].status;
    const filled=(a)=>D.students.filter(x=>!nz(msVal(D,a.key,x))).length;
    html+='<div class="card">'+clsSel+'<label'+(clsSel?'':' style="margin-top:0"')+'>Subject</label><select id="msub">'+subs.map(s=>'<option value="'+s.id+'"'+(s.id===msState.subject?' selected':'')+'>'+esc(s.name)+'</option>').join('')+'</select>'+
      '<div class="row" style="gap:8px;margin-top:10px"><input id="msq" type="search" placeholder="Search name, reg no or roll no" value="'+esc(msState.q)+'" style="flex:1;margin:0"><button class="btn sm ghost" id="msx" style="margin-top:0">'+(msState.extra?'Hide':'Show')+' Practical / Model</button></div>'+
      (shown.some(a=>a.max===null)?'<div class="mk-mxrow">'+shown.filter(a=>a.max===null).map(a=>'<span>'+a.short+' out of <input class="mxin" id="mx_'+a.key.replace(/\W/g,'')+'" type="number" min="1" max="200" value="'+maxOf(a)+'"'+(S[a.key].status==='locked'?' disabled':'')+'></span>').join('')+'</div>':'')+
      '<div class="muted" style="margin-top:8px">'+doneN+' of '+coreA.length+' columns locked. Tap a column below to save a draft, lock it or ask for edit access. Type each mark in its box, Enter moves to the next student.</div></div>';
    html+='<div class="mk-bar" id="mkbar"><div class="mk-chips">'+shown.map(a=>{const i=A.indexOf(a),st=S[a.key].status,req=!!S[a.key].request&&st==='locked',n=filled(a),tot=D.students.length||1;
      return '<button class="mk-chip st-'+st+(req?' req':'')+'" data-chip="'+i+'" id="chip'+i+'"><b>'+a.short+'</b><small>'+(st==='locked'?(req?'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg> ':'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg> '):st==='unlocked'?'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.8-1.3"/></svg> ':'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg> ')+'<span class="cn">'+n+'</span>/'+D.students.length+'</small><i><u style="width:'+Math.round(n/tot*100)+'%"></u></i></button>';}).join('')+'</div><div id="msmsg"></div></div>';
    html+='<div class="mk-list mk" style="--n:'+shown.length+';--c:'+(shown.length<=5?shown.length:Math.ceil(shown.length/2))+'"><div class="mk-head"><span></span><span>Student</span><span class="g">'+shown.map(a=>'<span>'+a.short+'<br>/ '+maxOf(a)+'</span>').join('')+'</span><span style="text-align:center">Att % &middot; Internal</span></div>'+
      rows.map((s,ri)=>'<div class="mk-card"><div class="mk-top"><span class="mk-no">'+(ri+1)+'</span><div class="mk-who"><b>'+esc(s.name)+'</b><small>'+esc(s.reg_no)+(s.roll_no?' &middot; Roll '+esc(s.roll_no):'')+'</small></div>'+
        '<div class="mk-tot"><span>Att<b>'+(s.att.total?Math.round(s.att.present/s.att.total*1000)/10+'%':'-')+'</b></span><span>Internal<b>'+(s.internal===null?'-':s.internal.toFixed(2))+'</b></span></div></div>'+
        '<div class="mk-grid">'+shown.map(a=>{const i=A.indexOf(a),st=S[a.key].status,v=msVal(D,a.key,s),lab='<span>'+a.short+' /'+maxOf(a)+'</span>';
          if(st==='locked')return '<div class="mk-f">'+lab+'<b class="mk-v'+(a.key.startsWith('Internal')&&v!==''&&v<D.cfg.cia_pass?' failc':'')+'">'+(v===''?'-':esc(v))+'</b></div>';
          return '<label class="mk-f">'+lab+'<input class="mc" inputmode="decimal" data-i="'+i+'" data-sid="'+s.student_id+'" data-r="'+ri+'" value="'+esc(v)+'" placeholder="-" aria-label="'+esc(s.name+' '+a.short)+'"></label>';}).join('')+'</div></div>').join('')+
      (rows.length?'':'<div class="empty">No student matches your search.</div>')+'</div>'+
      '<div class="card"><h3>Class summary</h3><table class="mk-sumt"><thead><tr><th>Column</th><th>Average</th><th>Highest</th><th>Lowest</th><th>Pass</th></tr></thead><tbody id="msfoot"></tbody></table></div>'+
      '<button class="mk-fab" id="mkfab"></button>';
    /* submit panel */
    const R=D.readiness,sb=D.submission;
    const ck=(ok,t)=>'<div class="chk '+(ok?'ok':'no')+'"><span>'+(ok?'&#10004;':'&#10006;')+'</span>'+t+'</div>';
    html+='<div class="card"><h3>Final result</h3>';
    if(sb.status==='submitted'){
      html+='<div class="ok">Final result generated'+(sb.at?' on '+esc(fmtDT(sb.at)):'')+(sb.by?' by '+esc(sb.by):'')+'. Students can see it now.</div>'+(admin?'<button class="btn danger" id="msreopen">Reopen (admin)</button>':'<div class="muted" style="margin-top:8px">To change anything, request edit access on a column. The admin approves, and you submit again.</div>');
    } else {
      html+=ck(!R.notLocked.length,'CIA-1, CIA-2, Assignments and Library columns saved &amp; locked'+(R.notLocked.length?' (pending: '+R.notLocked.map(k=>A.find(a=>a.key===k).short).join(', ')+')':''))+
        ck(!R.incomplete.length,'Every student has a mark in each column')+ck(!R.studentsWithoutAttendance,'Attendance recorded for every student'+(R.studentsWithoutAttendance?' ('+R.studentsWithoutAttendance+' missing)':''))+
        '<label class="tick"><input type="checkbox" id="msatt"> I confirm attendance for this subject is complete</label>'+
        '<button class="btn" id="mssubmit"'+(R.ready?'':' disabled')+'>Submit &amp; generate final result</button>'+
        '<div class="muted" style="margin-top:8px">Students see the internal total and final result only after you submit. Attendance is frozen at this moment.</div><div id="mssm"></div>';
    }
    html+='</div>';
    $app.innerHTML=html+bnavFor('s/marks');
    /* ---- wiring ---- */
    const msg=(h)=>{const m=document.getElementById('msmsg');if(m){m.innerHTML=h;m.scrollIntoView({block:'nearest'});}};
    const errm=(t)=>msg('<div class="err">'+esc(t)+'</div>'),okm=(t)=>msg('<div class="ok">'+esc(t)+'</div>');
    const guard=()=>{const dirty=Object.values(msState.edits).some(c=>Object.keys(c).length);return !dirty||confirm('You have unsaved typing on this sheet. Leave and lose it?');};
    const mcl=document.getElementById('mcl');if(mcl)mcl.onchange=e=>{if(!guard()){e.target.value=msState.cls;return;}msState.cls=parseInt(e.target.value);msState.subject=0;msState.edits={};pageSMarks();};
    const msubE=document.getElementById('msub');if(msubE)msubE.onchange=e=>{if(!guard()){e.target.value=msState.subject;return;}msState.subject=parseInt(e.target.value);msState.edits={};pageSMarks();};
    const msxE=document.getElementById('msx');if(msxE)msxE.onclick=()=>{msState.extra=!msState.extra;pageSMarks();};
    const sq=document.getElementById('msq');if(sq)sq.oninput=()=>{msState.q=sq.value;clearTimeout(window._msqt);window._msqt=setTimeout(()=>{pageSMarks().then(()=>{const n=document.getElementById('msq');if(n){n.focus();n.setSelectionRange(n.value.length,n.value.length);}});},350);};
    const inputs=[...document.querySelectorAll('.mk input.mc')];
    const stats=()=>{
      const foot=document.getElementById('msfoot');
      shown.forEach(a=>{const i=A.indexOf(a),c=document.getElementById('chip'+i);if(!c)return;const n=filled(a),tot=D.students.length||1;c.querySelector('.cn').textContent=n;c.querySelector('u').style.width=Math.round(n/tot*100)+'%';});
      const nd=A.reduce((t,a)=>t+(S[a.key].status!=='locked'?Object.keys(msState.edits[a.key]||{}).length:0),0);
      const fab=document.getElementById('mkfab');if(fab){fab.textContent='Save draft ('+nd+')';fab.classList.toggle('show',nd>0);}
      if(!foot)return;
      foot.innerHTML=shown.map(a=>{let vals=D.students.map(s=>{const v=msVal(D,a.key,s);return nz(v)?null:Number(v);}).filter(v=>v!==null&&!isNaN(v));
        if(!vals.length)return '<tr><td>'+a.short+'</td><td>-</td><td>-</td><td>-</td><td>-</td></tr>';const avg=vals.reduce((x,y)=>x+y,0)/vals.length;const pass=a.key.startsWith('Internal')?Math.round(vals.filter(v=>v>=D.cfg.cia_pass).length/vals.length*100)+'%':'-';
        return '<tr><td>'+a.short+'</td><td>'+(Math.round(avg*10)/10)+'</td><td>'+Math.max(...vals)+'</td><td>'+Math.min(...vals)+'</td><td>'+pass+'</td></tr>';}).join('');
    };
    const paint=(inp)=>{const a=A[+inp.dataset.i];const mx=a.max!==null?a.max:(Number((document.getElementById('mx_'+a.key.replace(/\W/g,''))||{}).value)||200);const v=inp.value;inp.classList.toggle('bad',v!==''&&(isNaN(Number(v))||Number(v)<0||Number(v)>mx));inp.classList.toggle('dirty',(msState.edits[a.key]||{})[inp.dataset.sid]!==undefined);};
    const setv=(inp,v)=>{const a=A[+inp.dataset.i];if(inp.value!==v)inp.value=v;(msState.edits[a.key]=msState.edits[a.key]||{})[inp.dataset.sid]=v;paint(inp);};
    inputs.forEach(inp=>{paint(inp);inp.onfocus=()=>{try{inp.select();}catch(e){}};
      inp.oninput=()=>{setv(inp,inp.value.replace(/[^0-9.]/g,''));stats();};
      inp.onkeydown=e=>{if(e.key==='Enter'||e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const same=inputs.filter(x=>x.dataset.i===inp.dataset.i);const p=same.indexOf(inp);const n=same[p+(e.key==='ArrowUp'?-1:1)];if(n){n.focus();n.select();}}};
      inp.onpaste=e=>{const t=(e.clipboardData||window.clipboardData).getData('text');if(/[\n\t]/.test(t.trim())){e.preventDefault();const same=inputs.filter(x=>x.dataset.i===inp.dataset.i);let p=same.indexOf(inp);t.trim().split(/\r?\n/).forEach(line=>{const v=line.split('\t')[0].trim().replace(/[^0-9.]/g,'');if(same[p]){setv(same[p],v);p++;}});stats();}};
    });
    stats();
    const hdE=document.querySelector('.hd'),brE=document.getElementById('mkbar');if(hdE)$app.style.setProperty('--hdh',hdE.offsetHeight+'px');if(brE)$app.style.setProperty('--barh',brE.offsetHeight+'px');
    if(y0)requestAnimationFrame(()=>window.scrollTo(0,y0));
    const doSave=async(i,action)=>{
      const a=A[i];const body={subject_id:msState.subject,assessment:a.key,action,records:D.students.map(s=>({student_id:s.student_id,marks:msVal(D,a.key,s)}))};
      if(a.max===null)body.max_marks=Number((document.getElementById('mx_'+a.key.replace(/\W/g,''))||{}).value);
      try{const r=await api('admin/marksheet',{method:'POST',body});delete msState.edits[a.key];closeSheet();await pageSMarks();okm(action==='lock'?a.short+' saved and locked ('+r.saved+' marks)':a.short+' draft saved ('+r.saved+' marks)');}
      catch(e){closeSheet();errm(e.message);}
    };
    const onAct=async(b)=>{
      window._msKeep=window.scrollY;
      const i=+b.dataset.i,a=A[i],act=b.dataset.act;
      if(act==='draft')return doSave(i,'draft');
      if(act==='lock'){
        const blanks=D.students.filter(s=>nz(msVal(D,a.key,s))).length;
        if(blanks)return errm(blanks+' row'+(blanks>1?'s are':' is')+' empty in '+a.short+'. Fill every row (0 for absent), then lock.');
        const bad=inputs.filter(x=>x.dataset.i==String(i)&&x.classList.contains('bad')).length;if(bad)return errm('Fix the red boxes first. Marks must be between 0 and the maximum.');
        openSheet('<h3 style="margin:4px 0 8px">Lock '+esc(a.short)+'?</h3><div class="muted">All '+D.students.length+' marks in <b>'+esc(a.short)+'</b> for '+esc(sub.name)+' will be saved. After this nobody can change them unless the admin gives edit access.</div><div class="row" style="gap:10px;margin-top:12px"><button class="btn ghost" id="shno">Cancel</button><button class="btn" id="shyes">Save &amp; Lock</button></div>');
        document.getElementById('shno').onclick=closeSheet;document.getElementById('shyes').onclick=function(){this.disabled=true;doSave(i,'lock');};return;
      }
      if(act==='request'){
        openSheet('<h3 style="margin:4px 0 8px">Ask admin to unlock '+esc(a.short)+'</h3><label style="margin-top:0">Reason</label><textarea id="shreason" rows="3" maxlength="300" placeholder="Example: one mark was typed wrong"></textarea><div id="sherr"></div><div class="row" style="gap:10px;margin-top:12px"><button class="btn ghost" id="shno">Cancel</button><button class="btn" id="shyes">Send request</button></div>');
        document.getElementById('shno').onclick=closeSheet;
        document.getElementById('shyes').onclick=async()=>{try{await api('admin/sheet-access',{method:'POST',body:{subject_id:msState.subject,assessment:a.key,action:'request',reason:document.getElementById('shreason').value}});closeSheet();await pageSMarks();okm('Request sent to the admin for '+a.short);}catch(e){document.getElementById('sherr').innerHTML='<div class="err" style="margin-top:8px">'+esc(e.message)+'</div>';}};return;
      }
      try{const r=await api('admin/sheet-access',{method:'POST',body:{subject_id:msState.subject,assessment:a.key,action:act==='grant'?'grant':'relock'}});await pageSMarks();okm(act==='grant'?a.short+' unlocked for editing.'+(r.reopened?' The final result was withdrawn until staff submit again.':''):a.short+' locked again');}catch(e){errm(e.message);}
    };
    const colSheet=(i)=>{const a=A[i],st=S[a.key].status,req=!!S[a.key].request;const n=filled(a),tot=D.students.length;
      let b='';if(st==='open')b='<button class="btn sact" data-act="draft" data-i="'+i+'">Save draft</button><button class="btn sact" data-act="lock" data-i="'+i+'">Lock column</button>';
      else if(st==='unlocked')b='<button class="btn sact" data-act="lock" data-i="'+i+'">Save &amp; Lock</button>'+(admin?'<button class="btn ghost sact" data-act="relock" data-i="'+i+'">Cancel edit access</button>':'');
      else b=admin?'<button class="btn sact" data-act="grant" data-i="'+i+'">Unlock for editing</button>':(req?'<div class="muted">Edit request already sent. Waiting for the admin.</div>':'<button class="btn sact" data-act="request" data-i="'+i+'">Request edit access</button>');
      openSheet('<h3 style="margin:4px 0 4px">'+esc(a.short)+' &middot; '+esc(sub.name)+'</h3><div>'+msPill(st,req)+' <span class="muted">'+n+' of '+tot+' marks filled</span></div><div class="mk-sheetbtns">'+b+'<button class="btn ghost" id="shcl">Close</button></div>');
      $sheet.querySelectorAll('.sact').forEach(x=>x.onclick=()=>onAct(x));document.getElementById('shcl').onclick=closeSheet;};
    document.querySelectorAll('[data-chip]').forEach(c=>c.onclick=()=>colSheet(+c.dataset.chip));
    const fabE=document.getElementById('mkfab');if(fabE)fabE.onclick=async()=>{window._msKeep=window.scrollY;const cols=A.map((a,i)=>i).filter(i=>S[A[i].key].status==='open'&&Object.keys(msState.edits[A[i].key]||{}).length);if(!cols.length)return errm('Only open columns can be saved as a draft. For an unlocked column use Save & Lock.');fabE.disabled=true;let tot=0;try{for(const i of cols){const a=A[i];const body={subject_id:msState.subject,assessment:a.key,action:'draft',records:D.students.map(s=>({student_id:s.student_id,marks:msVal(D,a.key,s)}))};if(a.max===null)body.max_marks=Number((document.getElementById('mx_'+a.key.replace(/\W/g,''))||{}).value);const r=await api('admin/marksheet',{method:'POST',body});delete msState.edits[a.key];tot+=r.saved||0;}await pageSMarks();okm('Draft saved ('+tot+' marks).');}catch(e){fabE.disabled=false;errm(e.message);}};
    const sbn=document.getElementById('mssubmit');
    if(sbn)sbn.onclick=async()=>{const m=document.getElementById('mssm');try{sbn.disabled=true;await api('admin/subject-submit',{method:'POST',body:{subject_id:msState.subject,action:'submit',confirm_attendance:document.getElementById('msatt').checked}});await pageSMarks();okm('Submitted. Final result generated for '+sub.name+'.');}catch(e){sbn.disabled=!R.ready;m.innerHTML='<div class="err" style="margin-top:8px">'+esc(e.message)+'</div>';}};
    const rb=document.getElementById('msreopen');
    if(rb)rb.onclick=async()=>{try{await api('admin/subject-submit',{method:'POST',body:{subject_id:msState.subject,action:'reopen'}});await pageSMarks();okm('Reopened. Staff can submit again.');}catch(e){errm(e.message);}};
  } catch(e){ if(alive())$app.innerHTML=hd('Marks Sheet')+errPage(e)+bnavFor('s/marks'); }
}
/* ===== consolidated view (admin) ===== */
let csState={cls:0,tab:'status',subject:0};
function mkResp(){
  const hdE=document.querySelector('.hd');if(hdE)$app.style.setProperty('--hdh',hdE.offsetHeight+'px');
  document.querySelectorAll('table.rt').forEach(t=>{const hs=[...t.querySelectorAll('thead th')].map(h=>((h.childNodes[0]&&h.childNodes[0].textContent)||'').replace(/\s+/g,' ').trim());
    t.querySelectorAll('tbody tr').forEach(r=>[...r.children].forEach((td,i)=>{if(!td.classList.contains('nm')&&!td.hasAttribute('data-label'))td.setAttribute('data-label',hs[i]||'');}));});
}
async function pageConsol(){
  loading();$app.classList.add('wide');
  try{
    const classes=await ensureClasses();
    if(!csState.cls)csState.cls=markSel.class_id||manageCls||(classes.length?classes[0].id:0);
    const D=await api('admin/consolidated?class_id='+csState.cls);
    if(!D.subjects.some(s=>s.id===csState.subject))csState.subject=D.subjects.length?D.subjects[0].id:0;
    const A=D.assessments,cfg=D.cfg;
    const tabs=[['status','Status'],['marks','Marks'],['att','Attendance'],['final','Final']];
    let html=hd('Consolidated',D.class.name);
    html+='<div class="card"><label style="margin-top:0">Class</label><select id="ccl">'+classes.map(x=>'<option value="'+x.id+'"'+(x.id===csState.cls?' selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select>'+
      '<div class="seg">'+tabs.map(t=>'<button data-tab="'+t[0]+'" class="'+(csState.tab===t[0]?'on':'')+'">'+t[1]+'</button>').join('')+'</div>'+
      '<button class="btn ghost sm" id="cxl" style="margin-top:10px">Download Excel (.xlsx)</button><span id="cxm" class="muted" style="margin-left:8px"></span></div>';
    const pct=(a)=>a.total?Math.round(a.present/a.total*1000)/10:null;
    const cellP=(p)=>p===null?'-':'<span class="'+(attRule(p)?'failc':'')+'">'+p+'%</span>';
    let tbl='';
    if(!D.subjects.length)tbl='<div class="empty">No subjects in this class.</div>';
    else if(csState.tab==='status'){
      tbl='<div class="tblwrap rt"><table class="mg rt"><thead><tr><th class="nm">Subject</th>'+A.map(a=>'<th>'+a.short+'</th>').join('')+'<th>Result</th></tr></thead><tbody>'+D.subjects.map(s=>'<tr><td class="nm"><b>'+esc(s.name)+'</b><br><span class="muted" style="font-size:11px">'+esc(s.code)+'</span></td>'+A.map(a=>'<td>'+(s.sheets[a.key].requested?'<span class="pill warn">Requested</span>':s.sheets[a.key].status==='locked'?'<span class="pill ok">Locked</span>':s.sheets[a.key].status==='unlocked'?'<span class="pill info">Edit access</span>':'<span class="pill grey">Open</span>')+'</td>').join('')+'<td>'+(s.submitted?'<span class="pill ok">Generated</span>':'<span class="pill grey">Waiting</span>')+'</td></tr>').join('')+'</tbody></table></div>';
    } else if(csState.tab==='marks'){
      const s=D.subjects.find(x=>x.id===csState.subject);
      tbl='<label style="margin-top:0">Subject</label><select id="csub">'+D.subjects.map(x=>'<option value="'+x.id+'"'+(x.id===csState.subject?' selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select><div class="tblwrap rt" style="margin-top:10px"><table class="mg rt"><thead><tr><th class="nm">Student</th>'+A.filter(a=>a.core).map(a=>'<th>'+a.short+'<br><span class="mx">'+(s.sheets[a.key].status==='locked'?'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>':s.sheets[a.key].status==='unlocked'?'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.8-1.3"/></svg>':'<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>')+' / '+a.max+'</span></th>').join('')+'<th>Att %</th><th>Internal<br><span class="mx">/ 25</span></th><th>Result</th></tr></thead><tbody>'+
        D.students.map(st=>{const p=st.per[s.id];return '<tr><td class="nm"><b>'+esc(st.name)+'</b><br><span class="muted" style="font-size:11px">'+esc(st.reg_no)+'</span></td>'+A.filter(a=>a.core).map(a=>{const v=p.marks[a.key];return '<td class="'+(a.key.startsWith('Internal')&&v!==undefined&&v<cfg.cia_pass?'failc':'')+'">'+(v===undefined?'-':v)+'</td>';}).join('')+'<td>'+cellP(pct(p.att))+'</td><td><b>'+(p.internal===null?'-':p.internal.toFixed(2))+'</b></td><td>'+(s.submitted?(p.final!==null&&p.final>=cfg.internal_pass?'<span class="pill ok">Internal pass</span>':'<span class="pill bad">Below pass</span>'):'<span class="pill grey">Waiting</span>')+'</td></tr>';}).join('')+'</tbody></table></div>';
    } else if(csState.tab==='att'){
      tbl='<div class="tblwrap rt"><table class="mg rt"><thead><tr><th class="nm">Student</th>'+D.subjects.map(s=>'<th>'+esc(s.code)+'<br><span class="mx">'+esc(s.name.slice(0,14))+'</span></th>').join('')+'<th>Overall</th></tr></thead><tbody>'+D.students.map(st=>'<tr><td class="nm"><b>'+esc(st.name)+'</b><br><span class="muted" style="font-size:11px">'+esc(st.reg_no)+'</span></td>'+D.subjects.map(s=>'<td>'+cellP(pct(st.per[s.id].att))+'</td>').join('')+'<td><b>'+cellP(st.attPct)+'</b></td></tr>').join('')+'</tbody></table></div><div class="muted" style="margin-top:8px">'+esc(attLimitsText())+'.</div>';
    } else {
      tbl='<div class="tblwrap rt"><table class="mg rt"><thead><tr><th class="nm">Student</th>'+D.subjects.map(s=>'<th>'+esc(s.code)+'<br><span class="mx">'+(s.submitted?'/ 25':'waiting')+'</span></th>').join('')+'</tr></thead><tbody>'+D.students.map(st=>'<tr><td class="nm"><b>'+esc(st.name)+'</b><br><span class="muted" style="font-size:11px">'+esc(st.reg_no)+'</span></td>'+D.subjects.map(s=>{const f=st.per[s.id].final;return '<td>'+(f===null?'-':'<span class="'+(f<cfg.internal_pass?'failc':'')+'">'+f.toFixed(2)+'</span>')+'</td>';}).join('')+'</tr>').join('')+'</tbody></table></div><div class="muted" style="margin-top:8px">Internal total out of 25. A subject shows numbers only after staff submit it.</div>';
    }
    html+='<div class="card">'+tbl+'</div>';
    $app.innerHTML=html+bnavFor('more');mkResp();
    document.getElementById('ccl').onchange=e=>{csState.cls=parseInt(e.target.value);csState.subject=0;pageConsol();};
    document.querySelectorAll('.seg button').forEach(b=>b.onclick=()=>{csState.tab=b.dataset.tab;pageConsol();});
    const cs=document.getElementById('csub');if(cs)cs.onchange=e=>{csState.subject=parseInt(e.target.value);pageConsol();};
    document.getElementById('cxl').onclick=()=>downloadXlsx(csState.cls,'consolidated','cxm');
  }catch(e){$app.innerHTML=hd('Consolidated')+errPage(e)+bnavFor('more');}
}
async function downloadXlsx(cid,kind,msgId){
  const m=msgId&&document.getElementById(msgId);
  try{const res=await fetch('/api/admin/export?class_id='+cid+'&kind='+kind,{headers:{Authorization:'Bearer '+TOKEN}});if(!res.ok)throw new Error((await res.json().catch(()=>({}))).error||'Export failed');const blob=await res.blob();const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=kind+'-class-'+cid+'.xlsx';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);if(m)m.textContent='Downloaded';}
  catch(e){if(m)m.textContent=e.message;else alert(e.message);}
}
/* ===== admin approvals ===== */
async function pageApprovals(){
  loading();$app.classList.add('wide');
  try{
    const d=await api('admin/approvals');
    let html=hd('Edit Requests','Marks columns waiting for you');
    html+='<div id="apmsg"></div>';
    const T=(head,body)=>'<div class="tblwrap rt"><table class="mg rt"><thead><tr>'+head.map((h,k)=>'<th'+(k===0?' class="nm"':'')+'>'+h+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>';
    html+='<div class="card"><h3>Waiting for approval ('+d.pending.length+')</h3>'+(d.pending.length?T(['Subject / Column','Class','Requested by','Requested on','Reason',''],d.pending.map((p,i)=>'<tr><td class="nm"><b>'+esc(p.subject)+'</b><br><span class="muted" style="font-size:12px">'+esc(p.assessment)+'</span></td><td>'+esc(p.class_name)+'</td><td>'+esc(p.requested_by||'Staff')+'</td><td>'+esc(fmtDT(p.at))+'</td><td class="long" style="text-align:left">&ldquo;'+esc(p.reason)+'&rdquo;</td><td class="act"><button class="btn sm" data-ap="grant" data-i="'+i+'">Give access</button> <button class="btn sm ghost" data-ap="deny" data-i="'+i+'">Deny</button></td></tr>').join('')):'<div class="empty">No pending requests.</div>')+'</div>';
    html+='<div class="card"><h3>Open for editing now ('+d.unlocked.length+')</h3>'+(d.unlocked.length?T(['Subject / Column','Class','Open since',''],d.unlocked.map((p,i)=>'<tr><td class="nm"><b>'+esc(p.subject)+'</b><br><span class="muted" style="font-size:12px">'+esc(p.assessment)+'</span></td><td>'+esc(p.class_name)+'</td><td>'+esc(fmtDT(p.at))+'</td><td class="act"><button class="btn sm ghost" data-ap="relock" data-j="'+i+'">Lock again</button></td></tr>').join('')):'<div class="empty">Nothing is open.</div>')+'</div>';
    html+='<div class="card"><h3>Recent activity</h3>'+(d.log.length?T(['Action','Subject / Column','By','When','Note'],d.log.map(l=>'<tr><td class="nm"><b>'+esc(l.action)+'</b></td><td>'+esc(l.subject||'-')+(l.assessment&&l.assessment!=='-'?' &middot; '+esc(l.assessment):'')+'</td><td>'+esc(l.by_name||'-')+'</td><td>'+esc(fmtDT(l.at))+'</td><td>'+esc(l.note||'-')+'</td></tr>').join('')):'<div class="empty">No activity yet.</div>')+'</div>';
    $app.innerHTML=html+bnavFor('more');mkResp();
    document.querySelectorAll('[data-ap]').forEach(b=>b.onclick=async()=>{
      const ap=b.dataset.ap,row=ap==='relock'?d.unlocked[+b.dataset.j]:d.pending[+b.dataset.i];b.disabled=true;
      try{const r=await api('admin/sheet-access',{method:'POST',body:{subject_id:row.subject_id,assessment:row.assessment,action:ap}});await pageApprovals();document.getElementById('apmsg').innerHTML='<div class="ok" style="margin:12px 14px">'+(ap==='grant'?'Access given for '+esc(row.assessment)+'.'+(r.reopened?' Final result withdrawn until staff submit again.':''):ap==='deny'?'Request denied.':'Locked again.')+'</div>';}
      catch(e){b.disabled=false;document.getElementById('apmsg').innerHTML='<div class="err" style="margin:12px 14px">'+esc(e.message)+'</div>';}
    });
  }catch(e){$app.innerHTML=hd('Edit Requests')+errPage(e)+bnavFor('more');}
}

/* ----- staff manage (students / subjects / exams) ----- */
let manageTab='students',manageCls=0;
async function pageSManage(){
  const ep=RENDER_EPOCH;const alive=()=>ep===RENDER_EPOCH;
  loading();
  try {
    const classes=await ensureClasses();
    if(!alive())return;
    if(!manageCls&&classes.length)manageCls=classes[0].id;
    const cid=manageCls;
    let html=hd('Manage','Students, subjects and exams')+
      (classes.length>1?'<div class="card" style="padding:10px 12px"><label style="margin-top:0">Class</label><select id="mgc" style="margin:0">'+classes.map(c=>'<option value="'+c.id+'"'+(c.id===cid?' selected':'')+'>'+esc(c.name)+'</option>').join('')+'</select></div>':'')+
      '<div class="tabs"><div class="tab'+(manageTab==='students'?' on':'')+'" data-t="students">Students</div><div class="tab'+(manageTab==='subjects'?' on':'')+'" data-t="subjects">Subjects</div><div class="tab'+(manageTab==='exams'?' on':'')+'" data-t="exams">Exams</div></div><div id="tabbody"></div>';
    $app.innerHTML=html+bnavFor('s/manage');
    document.querySelectorAll('[data-t]').forEach(t=>t.onclick=()=>{manageTab=t.getAttribute('data-t');pageSManage();});
    const mgc=document.getElementById('mgc'); if(mgc)mgc.onchange=e=>{manageCls=parseInt(e.target.value);pageSManage();};
    const body=document.getElementById('tabbody');
    if(manageTab==='students'){
      const d=await api('admin/students?class_id='+cid);
      if(!alive())return;
      body.innerHTML=
      '<div class="card"><h3>Add student</h3>'+
      field('sn','Name','text','placeholder="Full name"')+field('sr','Register number','text','placeholder="e.g. 21CS016"')+
      field('sm','Mobile number (login)','tel','inputmode="numeric" maxlength="10" placeholder="10-digit mobile"')+
      field('sp','Password','text','placeholder="Optional initial password"')+
      '<div id="smsg"></div><button class="btn" id="sadd">Add student</button></div>'+
      '<div class="card"><h3>Import students from Excel</h3><p class="muted">Upload an .xlsx or .csv file with these column headings: <b>name</b>, <b>reg_no</b> (register number), <b>roll_no</b> (optional), <b>mobile</b> (optional, 10-digit - creates a student login), <b>password</b> (optional; if blank, a standard initial password is set - share it privately with the student and ask them to change it). Every row goes into the class selected above.</p>'+
      '<button class="btn ghost sm" id="imptpl" style="margin-bottom:10px">Download sample Excel</button><br>'+
      '<input type="file" id="impf" accept=".xlsx,.xls,.csv" style="margin-top:4px">'+
      '<div id="imprev"></div><div id="impmsg"></div>'+
      '<button class="btn" id="impgo" style="display:none;margin-top:10px">Import students</button></div>'+
      '<div class="card"><h3>'+d.students.length+' students'+(d.students[0]?' &middot; '+esc(d.students[0].class_name):'')+'</h3><input id="stq" placeholder="Search name, roll or register number" style="margin-top:0"><div id="stlist">'+
      d.students.map(s=>'<div class="rosteritem"><div class="rinfo"><div class="rname">'+esc(s.name)+'</div><div class="rmeta">'+esc(s.reg_no)+(s.roll_no?' &middot; Roll '+esc(s.roll_no):'')+' &middot; '+esc(s.mobile)+'</div></div><button class="iconbtn" data-del="'+s.id+'" title="Remove"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6"/></svg></button></div>').join('')+'</div></div>';
      const stqE=document.getElementById('stq');if(stqE)stqE.oninput=e=>{const qq=e.target.value.toLowerCase();document.querySelectorAll('#stlist .rosteritem').forEach(x=>{x.style.display=x.textContent.toLowerCase().includes(qq)?'':'none';});};
      document.getElementById('sadd').onclick=async()=>{
        const msg=document.getElementById('smsg');
        const b={name:val('sn'),reg_no:val('sr'),mobile:val('sm'),password:val('sp'),class_id:cid};
        if(!b.name||!b.reg_no||!/^\d{10}$/.test(b.mobile)){msg.innerHTML='<div class="err">Fill name, register number and a valid 10-digit mobile</div>';return;}
        try{await api('admin/students',{method:'POST',body:b});msg.innerHTML='<div class="ok">Student added</div>';setTimeout(pageSManage,600);}catch(e){msg.innerHTML='<div class="err">'+esc(e.message)+'</div>';}
      };
      /* ----- Excel import ----- */
      let impRows=[];
      const loadXlsx=()=>new Promise((res,rej)=>{if(window.XLSX)return res();const sc=document.createElement('script');sc.src='/vendor/xlsx.full.min.js';sc.onload=()=>res();sc.onerror=()=>rej(new Error('Could not load the Excel reader. Check your connection and try again.'));document.head.appendChild(sc);});
      const normKey=k=>String(k||'').trim().toLowerCase().replace(/[\s\-]+/g,'_');
      const parseRows=(json)=>json.map(r=>{const o={};for(const k of Object.keys(r))o[normKey(k)]=r[k];return{name:o.name||o.student_name||o.student||'',reg_no:o.reg_no||o.register_number||o.register_no||o.regno||o.reg||'',roll_no:o.roll_no||o.roll_number||o.roll||'',mobile:o.mobile||o.mobile_number||o.phone||'',password:o.password||''};});
      document.getElementById('imptpl').onclick=async()=>{
        try{await loadXlsx();const ws=XLSX.utils.aoa_to_sheet([['name','reg_no','roll_no','mobile','password'],['Aarav Kumar','26PCS101','26PS9101','9876500001',''],['Diya Lakshmi','26PCS102','26PS9102','','']]);const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Students');XLSX.writeFile(wb,'student-import-sample.xlsx');}catch(e){alert(e.message);}
      };
      document.getElementById('impf').onchange=async(e)=>{
        const f=e.target.files[0],pv=document.getElementById('imprev'),mg=document.getElementById('impmsg'),go=document.getElementById('impgo');
        impRows=[];go.style.display='none';pv.innerHTML='';mg.innerHTML='';
        if(!f)return;
        try{
          await loadXlsx();
          const wb=XLSX.read(await f.arrayBuffer());
          const ws=wb.Sheets[wb.SheetNames[0]];
          impRows=parseRows(XLSX.utils.sheet_to_json(ws,{defval:''}));
          if(!impRows.length){mg.innerHTML='<div class="err">No rows found in the first sheet</div>';return;}
          const valid=impRows.filter(r=>String(r.name).trim()&&String(r.reg_no).trim()).length;
          pv.innerHTML='<div style="overflow-x:auto;margin-top:10px"><table class="tbl"><thead><tr><th>#</th><th>Name</th><th>Reg no</th><th>Roll</th><th>Mobile</th></tr></thead><tbody>'+
            impRows.slice(0,8).map((r,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(r.name)+'</td><td>'+esc(r.reg_no)+'</td><td>'+esc(r.roll_no)+'</td><td>'+esc(r.mobile)+'</td></tr>').join('')+'</tbody></table></div>'+
            '<div class="muted" style="margin-top:6px">'+impRows.length+' rows found &middot; '+valid+' with name + register number'+(impRows.length>8?' (showing first 8)':'')+'</div>';
          go.style.display='';
          go.textContent='Import '+valid+' students into this class';
        }catch(err){mg.innerHTML='<div class="err">'+esc(err.message||'Could not read this file')+'</div>';}
      };
      document.getElementById('impgo').onclick=async()=>{
        const mg=document.getElementById('impmsg'),go=document.getElementById('impgo');
        go.disabled=true;mg.innerHTML='<div class="muted">Importing...</div>';
        try{
          const r=await api('admin/import-students',{method:'POST',body:{class_id:cid,rows:impRows}});
          let h='<div class="ok">'+r.inserted+' students added to this class</div>';
          if(r.skipped&&r.skipped.length)h+='<div class="err" style="margin-top:6px">'+r.skipped.length+' skipped:<br>'+r.skipped.slice(0,15).map(x=>'Row '+x.row+(x.reg_no?' ('+esc(x.reg_no)+')':'')+': '+esc(x.reason)).join('<br>')+(r.skipped.length>15?'<br>...and '+(r.skipped.length-15)+' more':'')+'</div>';
          mg.innerHTML=h;go.style.display='none';document.getElementById('impf').value='';
          setTimeout(pageSManage,1800);
        }catch(e){mg.innerHTML='<div class="err">'+esc(e.message)+'</div>';go.disabled=false;}
      };
      body.querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{
        if(!confirm('Remove this student and their login?'))return;
        try{await api('admin/students?id='+b.getAttribute('data-del'),{method:'DELETE'});pageSManage();}catch(e){alert(e.message);}
      });
    }
    if(manageTab==='subjects'){
      const d=await api('admin/subjects?class_id='+cid);
      if(!alive())return;
      body.innerHTML=
      '<div class="card"><h3>Add subject</h3>'+
      field('bn','Subject name','text','placeholder="e.g. Machine Learning"')+field('bc','Subject code','text','placeholder="e.g. CS3456"')+
      '<div class="row" style="gap:10px"><div style="flex:1"><label>Credits</label><input id="bcr" type="number" value="3" min="1" max="6"></div><div style="flex:1"><label>Type</label><select id="be"><option value="">Core</option><option value="1">Elective</option></select></div></div>'+
      '<div id="bmsg"></div><button class="btn" id="badd">Add subject</button></div>'+
      '<div class="card"><h3>'+d.subjects.length+' subjects</h3>'+
      d.subjects.map(s=>'<div class="rosteritem"><div class="rinfo"><div class="rname">'+esc(s.name)+(s.is_elective?' <span class="pill info">Elective</span>':'')+'</div><div class="rmeta">'+esc(s.code)+' &middot; '+s.credits+' credits</div></div><button class="iconbtn" data-del="'+s.id+'"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6"/></svg></button></div>').join('')+'</div>';
      document.getElementById('badd').onclick=async()=>{
        const msg=document.getElementById('bmsg');
        const b={name:val('bn'),code:val('bc'),credits:val('bcr'),is_elective:!!val('be'),class_id:cid};
        if(!b.name||!b.code){msg.innerHTML='<div class="err">Enter subject name and code</div>';return;}
        try{await api('admin/subjects',{method:'POST',body:b});msg.innerHTML='<div class="ok">Subject added</div>';setTimeout(pageSManage,900);}catch(e){msg.innerHTML='<div class="err">'+esc(e.message)+'</div>';}
      };
      body.querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{
        if(!confirm('Delete this subject? Its attendance and marks records will also be removed.'))return;
        try{await api('admin/subjects?id='+b.getAttribute('data-del'),{method:'DELETE'});pageSManage();}catch(e){alert(e.message);}
      });
    }
    if(manageTab==='exams'){
      const [ex,subs]=await Promise.all([api('admin/exams?class_id='+cid),api('admin/subjects?class_id='+cid)]);
      if(!alive())return;
      const today=istToday();
      body.innerHTML=
      '<div class="card"><h3>Schedule exam</h3>'+
      field('et','Exam title','text','placeholder="e.g. End Semester Examination"')+
      selectF('es','Subject',subs.subjects.map(s=>'<option value="'+s.id+'">'+esc(s.name)+' ('+esc(s.code)+')</option>').join(''))+
      '<div class="row" style="gap:10px"><div style="flex:1"><label>Date</label><input id="ed" type="date" min="'+today+'"></div><div style="flex:1"><label>Start time</label><input id="eti" type="time" value="09:30"></div></div>'+
      '<div class="row" style="gap:10px"><div style="flex:1;min-width:0"><label style="font-size:10.5px;white-space:nowrap">Duration (min)</label><input id="edu" type="number" value="180"></div><div style="flex:1;min-width:0"><label style="font-size:10.5px;white-space:nowrap">Max marks</label><input id="ema" type="number" value="100"></div><div style="flex:1;min-width:0"><label style="font-size:10.5px;white-space:nowrap">Min marks</label><input id="emi" type="number" value="35"></div></div>'+
      '<div id="emsg"></div><button class="btn" id="eadd">Add exam</button></div>'+
      '<div class="card"><h3>'+ex.exams.length+' exams</h3>'+
      (ex.exams.length?ex.exams.map(e=>{
        const dt=new Date(e.exam_date+'T00:00:00+05:30');
        return '<div class="rosteritem"><div class="examdate"><b>'+dt.getDate()+'</b><span>'+dt.toLocaleDateString('en-IN',{month:'short'})+'</span></div>'+
        '<div class="rinfo"><div class="rname">'+esc(e.subject)+'</div><div class="rmeta">'+esc(e.title)+' &middot; '+esc(e.start_time.slice(0,5))+' &middot; '+e.duration_minutes+' min &middot; min '+e.min_marks+'/'+e.max_marks+'</div></div>'+
        '<button class="iconbtn" data-del="'+e.id+'"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6"/></svg></button></div>';
      }).join(''):'<div class="empty">No exams scheduled</div>')+'</div>';
      document.getElementById('eadd').onclick=async()=>{
        const msg=document.getElementById('emsg');
        const b={title:val('et'),subject_id:parseInt(val('es')),exam_date:val('ed'),start_time:val('eti'),duration_minutes:val('edu'),max_marks:val('ema'),min_marks:val('emi')};
        if(!b.title||!b.exam_date||!b.start_time){msg.innerHTML='<div class="err">Enter title, date and time</div>';return;}
        try{await api('admin/exams',{method:'POST',body:b});msg.innerHTML='<div class="ok">Exam scheduled</div>';setTimeout(pageSManage,600);}catch(e){msg.innerHTML='<div class="err">'+esc(e.message)+'</div>';}
      };
      body.querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{
        if(!confirm('Delete this exam?'))return;
        try{await api('admin/exams?id='+b.getAttribute('data-del'),{method:'DELETE'});pageSManage();}catch(e){alert(e.message);}
      });
    }
  } catch(e){ if(alive())$app.innerHTML=hd('Manage')+errPage(e)+bnavFor('s/manage'); }
}

/* ----- staff college records (with fixed syllabus upload) ----- */
async function pageSCollege(){
  loading();
  try {
    const classes=await ensureClasses();
    const college=await api('admin/college');
    const cid=classes.length?classes[0].id:0;
    const sub=cid?(await api('admin/subjects?class_id='+cid)).subjects:[];
    const c=classes.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join('');
    const ss=sub.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join('');
    const staff=college.staff.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join('');
    let html=hd('College Records','Timetable, day order, staff and syllabus');
    html+='<div class="card"><h3>Timetable period</h3>'+selectF('tc','Class',c)+selectF('weekday','Day order',Array.from({length:dayCount()},(_,i)=>'<option value="'+(i+1)+'">Day '+(i+1)+'</option>').join(''))+field('hour','Hour 1-'+periodCount(),'number','min="1" max="'+periodCount()+'" value="1"')+selectF('ts','Subject',ss)+'<button class="btn" id="saveperiod">Save period</button></div>';
    html+='<div class="card"><h3>Date day order</h3>'+selectF('dc','Class',c)+field('dd','Date','date')+field('do','Day order 1-'+dayCount(),'number','min="1" max="'+dayCount()+'" value="1"')+'<button class="btn" id="saveday">Save day order</button></div>';
    html+='<div class="card"><h3>My staff profile</h3>'+field('stitle','Designation','text','placeholder="Assistant Professor"')+field('photo','Staff photo HTTPS URL','url','placeholder="https://..."')+'<button class="btn" id="savestaff">Save my staff profile</button></div>';
    html+='<div class="card"><h3>Subject and syllabus</h3>'+selectF('ss','Subject',ss)+selectF('teach','Staff','<option value="">Not assigned</option>'+staff)+'<label for="syllabus">Syllabus</label><textarea id="syllabus" rows="5"></textarea><button class="btn" id="savesubject">Save subject details</button><label for="syllabusfile">Syllabus file (PDF/image, max 900 KB)</label><input id="syllabusfile" type="file" accept="application/pdf,image/png,image/jpeg,image/webp"><button class="btn ghost" id="uploadsyllabus">Upload syllabus file</button></div>';
    html+='<div class="card"><h3>College calendar</h3>'+selectF('cc','Class',c)+field('cd','Date','date')+field('ct','Event title')+field('cdesc','Details')+'<button class="btn" id="saveevent">Add event</button><label for="calendarfile">Calendar file (PDF/image, max 900 KB)</label><input id="calendarfile" type="file" accept="application/pdf,image/png,image/jpeg,image/webp"><button class="btn ghost" id="uploadcalendar">Upload calendar</button></div>';
    html+='<div class="card"><h3>Data export (Excel)</h3><div class="muted" style="margin-bottom:8px">Downloads open in Excel (.xlsx).</div><button class="btn ghost" id="expatt">Export attendance (.xlsx)</button><button class="btn ghost" id="expmarks">Export marks (.xlsx)</button></div><div class="card" id="actionmsg"></div>';
    $app.innerHTML=html+bnavFor('');
    document.getElementById('saveperiod').onclick=()=>saveCollege('timetable',{class_id:val('tc'),weekday:val('weekday'),hour:val('hour'),subject_id:val('ts')},'Period saved');
    document.getElementById('saveday').onclick=()=>saveCollege('day_order',{class_id:val('dc'),date:val('dd'),day_order:val('do')},'Day order saved');
    document.getElementById('savestaff').onclick=()=>saveCollege('staff',{title:val('stitle'),photo_url:val('photo')},'Staff profile saved');
    document.getElementById('savesubject').onclick=()=>saveCollege('subject',{subject_id:val('ss'),staff_user_id:val('teach'),syllabus:val('syllabus')},'Syllabus saved');
    const dlCsv=(kind)=>downloadXlsx(cid,kind,null);
    document.getElementById('expatt').onclick=()=>dlCsv('attendance');
    document.getElementById('expmarks').onclick=()=>dlCsv('marks');
    document.getElementById('uploadsyllabus').onclick=()=>uploadFile('syllabus',Number(val('ss')),null);
    document.getElementById('uploadcalendar').onclick=()=>uploadFile('calendar',null,Number(val('cc')));
    document.getElementById('saveevent').onclick=()=>saveCollege('calendar',{class_id:val('cc'),date:val('cd'),title:val('ct'),details:val('cdesc')},'Event added');
  } catch(e){ $app.innerHTML=hd('College Records')+errPage(e)+bnavFor(''); }
}
/* ----- staff library / semester / fees ----- */
async function pageSLibrary(){
  loading();
  try {
    const d=await api('admin/college');
    const books=d.books.map(x=>'<option value="'+x.id+'">'+esc(x.title)+'</option>').join('');
    const st=d.students.map(x=>'<option value="'+x.id+'">'+esc(x.name)+' ('+esc(x.reg_no)+')</option>').join('');
    let html=hd('Library Desk','Catalog and loans');
    html+='<div class="card"><h3>Add book</h3>'+field('bt','Title')+field('ba','Author')+field('bc','Copies','number','min="0" value="1"')+'<button class="btn" id="addbook">Add book</button></div>';
    html+='<div class="card"><h3>Lend book</h3>'+selectF('bs','Book',books)+selectF('student','Student',st)+field('due','Due date','date')+'<button class="btn" id="addloan">Record loan</button></div>';
    html+='<div class="card"><h3>Recent loans</h3>'+(d.loans.length?d.loans.map(l=>'<div class="rosteritem"><div class="rinfo"><div class="rname">'+esc(l.title)+'</div><div class="rmeta">'+esc(l.student)+' &middot; '+(l.returned_at?'Returned '+fmtDate(l.returned_at):'Due '+(l.due_at?fmtDate(l.due_at):'not set'))+'</div></div>'+(l.returned_at?'<span class="badge-st paid">DONE</span>':'<button class="btn sm ghost" style="margin-top:0" data-return="'+l.id+'">Mark returned</button>')+'</div>').join(''):'<div class="empty">No loans yet.</div>')+'</div>';
    html+='<div class="card" id="actionmsg"></div>';
    $app.innerHTML=html+bnavFor('');
    document.getElementById('addbook').onclick=()=>saveCollege('book',{title:val('bt'),author:val('ba'),copies:val('bc')},'Book added');
    document.getElementById('addloan').onclick=()=>saveCollege('loan',{book_id:val('bs'),student_id:val('student'),due_at:val('due')},'Loan recorded');
    document.querySelectorAll('[data-return]').forEach(x=>x.onclick=async()=>{try{await api('admin/library-return',{method:'POST',body:{id:Number(x.dataset.return)}});pageSLibrary();}catch(e){document.getElementById('actionmsg').innerHTML='<div class="err">'+esc(e.message)+'</div>';}});
  } catch(e){ $app.innerHTML=hd('Library Desk')+errPage(e)+bnavFor(''); }
}
let semCls=0,semesterRenderGeneration=0;
async function pageSSemester(){
  const ep=RENDER_EPOCH,gen=++semesterRenderGeneration;
  const alive=()=>ep===RENDER_EPOCH&&gen===semesterRenderGeneration;
  loading();
  try {
    const classes=await ensureClasses();
    if(!alive())return;
    if(!classes.some(c=>Number(c.id)===Number(semCls)))semCls=classes.some(c=>Number(c.id)===Number(markSel.class_id))?Number(markSel.class_id):(classes.length?classes[0].id:0);
    const cid=semCls;
    const [roster,subjects]=cid?await Promise.all([api('admin/students?class_id='+cid),api('admin/subjects?class_id='+cid)]):[{students:[]},{subjects:[]}];
    if(!alive())return;
    const students=roster.students,subs=subjects.subjects;
    let html=hd('Semester Results','Enter and publish external marks')+
      (classes.length>1?'<div class="card" style="padding:10px 12px"><label style="margin-top:0">Class</label><select id="scl" style="margin:0">'+classes.map(x=>'<option value="'+x.id+'"'+(x.id===cid?' selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select></div>':'');
    html+='<div class="card"><h3>External marks</h3>'+selectF('student','Student',students.map(x=>'<option value="'+x.id+'">'+esc(x.name)+' ('+esc(x.reg_no)+')</option>').join(''))+selectF('subject','Subject',subs.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join(''))+field('score','External marks /75','number','min="0" max="75" step="0.5"')+'<label style="text-transform:none;letter-spacing:0"><input type="checkbox" id="publish" style="width:auto"> Publish to student</label><button class="btn" id="saveext">Save external result</button></div>';
    html+='<div class="card" id="actionmsg"></div>';
    $app.innerHTML=html+bnavFor('');
    const scl=document.getElementById('scl'); if(scl)scl.onchange=e=>{semCls=parseInt(e.target.value);pageSSemester();};
    document.getElementById('saveext').onclick=()=>saveCollege('external',{student_id:val('student'),subject_id:val('subject'),external_marks:val('score'),published:document.getElementById('publish').checked},'Result saved');
  } catch(e){ if(!alive())return; $app.innerHTML=hd('Semester Results')+errPage(e)+bnavFor(''); }
}
async function pageSFees(){
  if(!isAdmin()){ $app.innerHTML=hd('Fee Ledger')+'<div class="card"><p class="muted">The fee ledger is available to the Director and Admin only.</p></div>'+bnavFor('more'); return; }
  loading();
  try {
    const d=await api('admin/college');
    let html=hd('Fee Ledger','Create a due; payments are verified offline');
    html+='<div class="card"><h3>Post a fee</h3>'+selectF('student','Student',d.students.map(x=>'<option value="'+x.id+'">'+esc(x.name)+' ('+esc(x.reg_no)+')</option>').join(''))+field('title','Fee title')+field('amount','Amount in INR','number','min="0" step="0.01"')+field('due','Due date','date')+'<button class="btn" id="postfee">Post due</button></div>';
    html+='<div class="card"><h3>Recent dues</h3>'+(d.fees.length?d.fees.map(f=>'<div class="rosteritem"><div class="rinfo"><div class="rname">'+esc(f.title)+'</div><div class="rmeta">'+esc(f.student)+' &middot; &#8377;'+(f.amount_paise/100).toFixed(2)+'</div></div><select data-fee="'+f.id+'" style="width:110px;padding:8px"><option value="due"'+(f.status==='due'?' selected':'')+'>Due</option><option value="paid"'+(f.status==='paid'?' selected':'')+'>Paid</option><option value="waived"'+(f.status==='waived'?' selected':'')+'>Waived</option></select></div>').join(''):'<div class="empty">No fees posted.</div>')+'</div>';
    html+='<div class="card" id="actionmsg"></div>';
    $app.innerHTML=html+bnavFor('');
    document.getElementById('postfee').onclick=()=>saveCollege('fee',{student_id:val('student'),title:val('title'),amount:val('amount'),due_date:val('due')},'Fee due posted');
    document.querySelectorAll('[data-fee]').forEach(x=>x.onchange=async()=>{
      if(!confirm('Confirm the fee status changed to '+x.value+' after checking the college payment record?')){pageSFees();return;}
      try{await api('admin/fee-status',{method:'POST',body:{id:Number(x.dataset.fee),status:x.value}});pageSFees();}catch(e){document.getElementById('actionmsg').innerHTML='<div class="err">'+esc(e.message)+'</div>';}
    });
  } catch(e){ $app.innerHTML=hd('Fee Ledger')+errPage(e)+bnavFor(''); }
}

/* ----- shared profile ----- */
async function profileDetails(){
  loading();
  try {
    const d=await api('me'),p=d.profile||{};
    const keys=USER.role==='student'?[['Name',p.name],['Mobile',p.mobile],['Register number',p.reg_no],['Roll number',p.roll_no],['Class',p.class_name],['Semester',p.semester]]:[['Name',p.name],['Mobile',p.mobile],['Role',p.title||roleName(USER.role)]];
    let html=hd('Profile',p.name||'');
    html+='<div class="card" style="text-align:center"><div class="av" style="width:72px;height:72px;font-size:26px;margin:6px auto 12px;overflow:hidden">'+(p.photo_url?'<img src="'+esc(p.photo_url)+'" style="width:100%;height:100%;object-fit:cover" alt="">':initial(p.name))+'</div><b style="font-size:17px">'+esc(p.name||'')+'</b><div class="muted">'+(USER.role==='student'?esc(p.class_name||''):esc(p.title||roleName(USER.role)))+'</div></div>';
    html+='<div class="card"><h3>Account</h3>'+keys.map(([a,b])=>srow(a,b)).join('')+'</div>';
    html+='<button class="btn ghost" style="color:var(--bad)" data-logout="1">Logout</button>';
    $app.innerHTML=html+bnavFor('profile');
  } catch(e){ $app.innerHTML=hd('Profile')+errPage(e)+bnavFor('profile'); }
}

/* ----- staff more ----- */
function pageSMore(){
  const menu=[
    ['#/s/mark','Mark Attendance','Hour-wise present / absent','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>'],
    ['#/s/marks','Marks Sheet','Table entry: save and lock CIA-1, CIA-2, internals','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="m12 3 2.7 5.8 6.3.7-4.7 4.3 1.3 6.2-5.6-3.2-5.6 3.2 1.3-6.2L3 9.5l6.3-.7Z"/></svg>'],
    ['#/s/manage','Students & Subjects','Add students, subjects, exams','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5h0a1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>'],
    ['#/s/college','College Records','Timetable, day order, syllabus','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M3 21h18M4 18h16M6 18v-7M10 18v-7M14 18v-7M18 18v-7M2 10 12 4l10 6Z"/></svg>'],
    ['#/s/library','Library Desk','Catalog, loans and returns','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>'],
    ['#/s/semester','Semester Results','External marks and publish','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="m2 9 10-5 10 5-10 5Z"/><path d="M6 11.5V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-4.5"/><path d="M22 9v5"/></svg>'],
    ...(isAdmin()?[['#/s/fees','Fee Ledger','Post dues and update status','&#8377;']]:[]),
    ['#/materials','Study Materials','Upload subject PDFs','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>'],
    ['#/announce','Announcements','Post and read updates','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M3 10v4l4 1v-6Z"/><path d="M7 10 19 4v16L7 14"/></svg>'],
    ['#/s/day','My Day','Your periods today','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'],
    ['#/s/qr','QR Attendance','Show code, students mark','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14h1v1h-1zM14 20h1v1h-1zM18 18h3v3h-3z"/></svg>'],
    ['#/s/quizzes','Quizzes & Bank','MCQ tests and question bank','&#10067;'],
    ['#/s/assignments','Assignments','Create and grade','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>'],
    ['#/s/ranklist','Rank List','Class toppers','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M8 4h8v5a4 4 0 0 1-8 0Z"/><path d="M8 5H4v2a4 4 0 0 0 4 4M16 5h4v2a4 4 0 0 1-4 4M12 13v4M8 21h8M10 17h4"/></svg>'],
    ['#/s/seating','Seating Plan','Exam hall arrangement','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/></svg>'],
    ['#/profile','My Profile','Details and logout','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>']
  ];
  if(rank()>=2)menu.splice(2,0,['#/s/consol','Consolidated View','All marks and attendance in tables, Excel download','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M3 21h18"/><rect x="5" y="10" width="3.5" height="8"/><rect x="10.5" y="5" width="3.5" height="13"/><rect x="16" y="13" width="3.5" height="5"/></svg>']);
  if(rank()>=2)menu.splice(3,0,['#/s/allot','Staff Allotment','Allot teachers to subjects','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M17.5 14.9c2.4.7 4 2.3 4 5.1"/></svg>'],['#/s/markcfg','Marks Setup','Fixed totals, components and conversion','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M4 8h10M18 8h2M4 16h4M12 16h8"/><circle cx="16" cy="8" r="2"/><circle cx="10" cy="16" r="2"/></svg>']);
  { const ri=menu.findIndex(m=>m[0]==='#/materials'); menu.splice(ri<0?menu.length-1:ri,0,['#/s/corrections','Attendance Corrections','Request and approve fixes to marked entries','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>'],['#/s/attrange','Attendance Search','Date-range view for one student','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>'],['#/s/reports','Reports','Filtered Excel and PDF downloads','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M9 7h6M9 11h6M9 15h4"/></svg>']); }
  if(isAdmin())menu.splice(3,0,['#/s/approvals','Edit Requests','Approve staff requests to change locked marks','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="8" cy="15" r="4"/><path d="m10.9 12.1 8.6-8.6M17 5l2.5 2.5M14 8l2 2"/></svg>']);
  if(isAdmin()){
    menu.push(['#/a/logic','Marking Logic & Settings','Weights, pass marks, UPI (admin)','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5h0a1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>']);
    menu.push(['#/a/students','View a Student','Full record of any student (admin)','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M17.5 14.9c2.4.7 4 2.3 4 5.1"/></svg>']);
  }
  if(isAdminPlus())menu.push(['#/x/users','User Management','Create and manage all accounts','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M17.5 14.9c2.4.7 4 2.3 4 5.1"/></svg>']);
  let html=hd('More',isAdmin()?'Staff tools + admin extras':'Staff tools');
  html+='<div class="card">'+menu.map(([h,t,d,ic],i)=>'<a class="titem" href="'+h+'"><span class="ti '+acc(i)+'" style="background:var(--acc)">'+ic+'</span><b>'+t+'<span>'+d+'</span></b><span class="arr">&rsaquo;</span></a>').join('')+'</div>';
  html+='<button class="btn ghost" style="color:var(--bad)" data-logout="1">Logout</button><div class="footer-note">'+esc(BRAND.app_name)+' v4.0</div>';
  $app.innerHTML=html+bnavFor('more');
}
/* ================= ADMIN ONLY ================= */
async function pageALogic(){
  loading();
  try {
    const d=await api('admin/settings'),s=d.settings;
    let html=hd('Marking Logic','Internal weights and pass marks');
    html+='<div class="card"><h3>Internal /25 weights</h3><p class="muted">Each CIA is /'+esc(s.cia_raw_max)+', passing from '+esc(s.cia_pass)+'; a score of 70 converts to 7 when CIA weight is 15. Assignments 3+3, attendance '+esc(s.attendance_weight)+', library '+esc(s.library_weight)+'. Weights must total 25.</p>'+
      field('cw','CIA weight','number','min="0" max="25" step="0.5" value="'+esc(s.cia_weight)+'"')+
      field('aw','Assignment weight','number','min="0" max="25" value="'+esc(s.assignment_weight)+'"')+
      field('tw','Attendance weight','number','min="0" max="25" value="'+esc(s.attendance_weight)+'"')+
      field('lw','Library weight','number','min="0" max="25" step="0.5" value="'+esc(s.library_weight)+'"')+
      field('raw','CIA test raw max','number','min="1" max="75" value="'+esc(s.cia_raw_max)+'"')+
      field('pass','CIA pass mark','number','min="0" max="75" value="'+esc(s.cia_pass)+'"')+
      field('ip','Internal pass mark /25','number','min="0" max="25" value="'+esc(s.internal_pass)+'"')+
      field('ep','External pass mark /'+esc(s.external_max||75),'number','min="0" max="75" value="'+esc(s.external_pass)+'"')+
      '<button class="btn" id="savepolicy">Save marking policy</button></div>';
    html+='<div class="card"><h3>Day order &amp; periods</h3><p class="muted">Timetable structure for every class. Existing entries outside new limits stay visible. Start time adds clock times to timetables.</p>'+
      field('dcount','Day orders per week','number','min="1" max="7" value="'+esc(s.day_order_count||'')+'" placeholder="e.g. 6"')+
      field('pday','Periods per day','number','min="1" max="10" value="'+esc(s.periods_per_day||'')+'" placeholder="e.g. 8"')+
      field('pmins','Minutes per period','number','min="15" max="240" value="'+esc(s.period_minutes||'')+'" placeholder="e.g. 75"')+
      field('dstart','First period start time (optional)','text','value="'+esc(s.day_start_time||'')+'" placeholder="e.g. 08:45"')+
      '<button class="btn" id="saveday">Save day setup</button></div>';
    html+='<div class="card"><h3>Attendance review limits</h3><p class="muted">Optional. Below the continuation limit a student is flagged Continuation; below the redo limit, Redo. Empty means no flag.</p>'+
      field('contb','Continuation below %','number','min="1" max="100" step="0.5" value="'+esc(s.attendance_continuation_below||'')+'" placeholder="Empty - no flag"')+
      field('redob','Redo below %','number','min="1" max="100" step="0.5" value="'+esc(s.attendance_redo_below||'')+'" placeholder="Empty - no flag"')+
      '<div class="row" style="gap:8px"><button class="btn" id="savelimits" style="margin:0;flex:1;white-space:nowrap">Save limits</button><button class="btn ghost" id="clearlimits" style="margin:0;flex:1;color:var(--bad)">Clear</button></div></div>';
    html+='<div class="card"><h3>College identity</h3><p class="muted">Shown on the sign-in page, splash screen, receipts, ID cards and reports - for this college or any college you sell this app to. Changes apply to web and the app together.</p>'+
      field('appname','App name','text','value="'+esc(s.app_name||BRAND.app_name)+'" placeholder="e.g. JMC EDU"')+
      field('collegename','College name','text','value="'+esc(s.college_name||BRAND.college_name)+'" placeholder="e.g. Jamal Mohamed College"')+
      field('collegetag','Tagline (optional)','text','value="'+esc(s.college_tagline!==undefined?s.college_tagline:BRAND.college_tagline)+'" placeholder="e.g. (Autonomous)"')+
      field('collegeplace','Place / location','text','value="'+esc(s.college_place||BRAND.college_place)+'" placeholder="e.g. Tiruchirappalli"')+
      '<button class="btn" id="savebrand">Save college identity</button></div>';
    html+='<div class="card"><h3>College calendar details</h3>'+field('principal','Principal name','text','value="'+esc(s.principal_name||'')+'"')+field('vice','Vice-principal name','text','value="'+esc(s.vice_principal_name||'')+'"')+field('collegeInfo','Other calendar details','text','value="'+esc(s.college_calendar_info||'')+'"')+'<button class="btn" id="saveleaders">Save details</button></div>';
    html+='<div class="card"><h3>Exam fee UPI (optional)</h3><p class="muted">Only enter a college-verified UPI ID. Students see a direct payment link. This app does not verify transfers or mark fees as paid.</p>'+field('upi','UPI ID','text','value="'+esc(s.upi_id||'')+'" placeholder="college@bank"')+field('payee','Payee','text','value="'+esc(s.payee_name||'')+'"')+field('note','Payment note','text','value="'+esc(s.exam_fee_note||'')+'"')+'<button class="btn" id="savepay">Save payment instructions</button></div>';
    html+='<div class="card" id="actionmsg"></div>';
    $app.innerHTML=html+bnavFor('');
    const save=async b=>{const el=document.getElementById('actionmsg');try{await api('admin/settings',{method:'POST',body:b});el.innerHTML='<div class="ok">Settings saved</div>';}catch(e){el.innerHTML='<div class="err">'+esc(e.message)+'</div>';}};
    document.getElementById('savepolicy').onclick=()=>save({cia_weight:val('cw'),assignment_weight:val('aw'),attendance_weight:val('tw'),library_weight:val('lw'),cia_raw_max:val('raw'),cia_pass:val('pass'),internal_pass:val('ip'),external_pass:val('ep')});
    document.getElementById('saveleaders').onclick=()=>save({principal_name:val('principal'),vice_principal_name:val('vice'),college_calendar_info:val('collegeInfo')});
    document.getElementById('savebrand').onclick=async()=>{await save({app_name:val('appname'),college_name:val('collegename'),college_tagline:val('collegetag'),college_place:val('collegeplace')});const b=await fetch('/api/public/branding',{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null);if(b){BRAND=b;localStorage.setItem('et_brand',JSON.stringify(b));applyBrand();}};
    document.getElementById('savepay').onclick=()=>save({upi_id:val('upi'),payee_name:val('payee'),exam_fee_note:val('note')});
    document.getElementById('saveday').onclick=async()=>{await save({day_order_count:val('dcount'),periods_per_day:val('pday'),period_minutes:val('pmins'),day_start_time:val('dstart')});const b=await fetch('/api/public/branding',{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null);if(b){BRAND=b;localStorage.setItem('et_brand',JSON.stringify(b));applyBrand();}};
    document.getElementById('savelimits').onclick=()=>save({attendance_continuation_below:val('contb'),attendance_redo_below:val('redob')});
    document.getElementById('clearlimits').onclick=()=>save({attendance_continuation_below:'',attendance_redo_below:''});
  } catch(e){ $app.innerHTML=hd('Marking Logic')+errPage(e)+bnavFor(''); }
}
async function pageAStudents(){
  loading();
  try {
    const d=await api('admin/students');
    let html=hd('View a Student','Full record, attendance and marks');
    html+='<div class="card">'+selectF('svs','Student',d.students.map(x=>'<option value="'+x.id+'">'+esc(x.name)+' ('+esc(x.reg_no)+', '+esc(x.class_name)+')</option>').join(''))+'<button class="btn" id="svgo">View record</button></div><div id="svout"></div>';
    $app.innerHTML=html+bnavFor('');
    document.getElementById('svgo').onclick=async()=>{
      const out=document.getElementById('svout');
      out.innerHTML='<div class="center"><span class="spin"></span></div>';
      try {
        const v=await api('admin/student-view?student_id='+val('svs'));
        const s=v.student,c=v.internal.settings;
        let h='<div class="card"><div class="frow"><div class="av" style="width:52px;height:52px;font-size:20px;background:var(--brand);color:#fff">'+initial(s.name)+'</div><div><b style="font-size:15.5px">'+esc(s.name)+'</b><div class="muted">'+esc(s.class_name)+(s.reg_no?' · '+esc(s.reg_no):'')+' · Sem '+esc(s.semester||'-')+'</div></div></div>'+
          '<div class="row" style="margin-top:10px"><div><b style="font-size:14px">Overall attendance</b><div class="muted">'+v.overall.present+' / '+v.overall.total+' hrs</div></div>'+ringSVG(v.overall.pct)+'</div></div>';
        h+='<div class="card"><h3>Subject-wise attendance</h3>'+v.attendance.map(a=>{const pct=a.total?Math.round(a.present/a.total*1000)/10:null;return '<div class="drow"><span>'+esc(a.subject)+'</span><b>'+a.present+'/'+a.total+(pct===null?'':' · '+pct+'%')+'</b></div>';}).join('')+'</div>';
        h+='<div class="card"><h3>Internal marks</h3>'+v.internal.subjects.map(x=>'<div class="drow"><span>'+esc(x.name)+'</span><b>'+(x.internal===null?'Pending':x.internal.toFixed(2)+' / 25'+(x.pass===null?'':x.pass?' · PASS':' · FAIL'))+'</b></div>').join('')+'<div class="muted" style="margin-top:8px">Internal pass: '+c.internal_pass+' / 25</div></div>';
        const byDate={};v.history.forEach(r=>{(byDate[r.date]=byDate[r.date]||{})[r.hour]=r;});
        const dates=Object.keys(byDate).sort().reverse().slice(0,14);
        if(dates.length){
          const maxHour=Math.max(5,...v.history.map(r=>r.hour));
          h+='<div class="card"><h3>Recent day-wise attendance</h3><div class="gridwrap"><table class="agrid"><thead><tr><th class="dt">Date</th>'+Array.from({length:maxHour},(_,i)=>'<th>H'+(i+1)+'</th>').join('')+'</tr></thead><tbody>';
          dates.forEach(dt=>{h+='<tr><td class="dt">'+new Date(dt+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'})+'<br><span style="font-size:9px;color:var(--muted)">'+new Date(dt+'T12:00:00').toLocaleDateString('en-GB',{weekday:'long'})+'</span></td>';for(let hr=1;hr<=maxHour;hr++){const r=byDate[dt][hr];h+='<td><span class="bdg '+(r?(STATUS_LETTER[r.status]||'N'):'N')+'" style="cursor:default">'+(r?(STATUS_LETTER[r.status]||'N'):'N')+'</span></td>';}h+='</tr>';});
          h+='</tbody></table></div></div>';
        }
        out.innerHTML=h;
      } catch(e){ out.innerHTML='<div class="card"><div class="err">'+esc(e.message)+'</div></div>'; }
    };
  } catch(e){ $app.innerHTML=hd('View a Student')+errPage(e)+bnavFor(''); }
}

/* ================= ROUTER ================= */
let pollTimer=null;
/* ================= JMC EDU v4 pages ================= */
async function pageAnnounce(){
  loading();
  try{
    const d=await api('announcements');
    let html=hd('Announcements','College and department updates');
    if(rank()>=2){
      html+='<div class="card"><h3>Post an announcement</h3>'+field('ant','Title','text','maxlength="160"')+'<label for="anb">Message</label><textarea id="anb" rows="3" maxlength="2000"></textarea>'+
        (rank()>=3?selectF('ansc','Audience','<option value="all">Everyone</option><option value="dept">My department only</option>'):'')+
        (rank()===2?'<div class="muted" style="margin-top:6px">Visible to your department only.</div>':'')+
        '<button class="btn" id="anpost">Post announcement</button><div id="anmsg"></div></div>';
    }
    html+=d.announcements.length?d.announcements.map(a=>'<div class="card"><div class="row"><b style="font-size:14.5px">'+esc(a.title)+'</b><span class="pill '+(a.scope==='all'?'info':'warn')+'">'+(a.scope==='all'?'Everyone':esc(a.dept||'Dept'))+'</span></div>'+(a.body?'<div class="muted" style="margin-top:6px">'+esc(a.body)+'</div>':'')+'<div class="muted" style="margin-top:8px;font-size:11px">'+esc(a.by_name||'College')+' &middot; '+fmtDate(a.created_at)+'</div></div>').join(''):empty('No announcements yet.');
    $app.innerHTML=html+bnavFor('');
    const btn=document.getElementById('anpost');
    if(btn)btn.onclick=async()=>{
      const msg=document.getElementById('anmsg');msg.innerHTML='';
      const sc=document.getElementById('ansc');
      try{ await api('announcements',{method:'POST',body:{title:val('ant'),body:val('anb'),scope:sc?sc.value:'dept'}}); pageAnnounce(); }catch(e){ msg.innerHTML='<div class="err">'+esc(e.message)+'</div>'; }
    };
  }catch(e){ $app.innerHTML=hd('Announcements')+errPage(e)+bnavFor(''); }
}

let matSel={class_id:0,subjects:[]};
async function pageMaterials(){
  loading();
  try{
    let html=hd('Study Materials','Subject-wise notes and PDFs');
    if(USER.role==='student'){
      const d=await api('student/materials');
      html+=d.materials.length?'<div class="card">'+d.materials.map(m=>'<a class="titem" href="#" data-file="'+m.id+'"><span class="ti" style="background:var(--acc)"><svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><rect x="5" y="2" width="14" height="20" rx="2"/><path d="M9 7h6M9 11h6M9 15h4"/></svg></span><b>'+esc(m.title||m.filename)+'<span>'+esc(m.subject)+' &middot; '+fmtDate(m.uploaded_at)+'</span></b><span class="arr">&rsaquo;</span></a>').join('')+'</div>':empty('No study materials uploaded yet.');
      $app.innerHTML=html+bnavFor('');
      bindFiles();
    } else {
      const classes=await ensureClasses();
      if(!matSel.class_id&&classes.length)matSel.class_id=classes[0].id;
      if(matSel.class_id)matSel.subjects=(await api('admin/subjects?class_id='+matSel.class_id)).subjects;
      html+='<div class="card"><h3>Upload study material</h3>'+
        selectF('mcls','Class',classes.map(c=>'<option value="'+c.id+'"'+(c.id===matSel.class_id?' selected':'')+'>'+esc(c.name)+'</option>').join(''))+
        selectF('msub','Subject',matSel.subjects.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join(''))+
        '<label for="materialfile">PDF or image (max 900 KB)</label><input id="materialfile" type="file" accept="application/pdf,image/png,image/jpeg,image/webp">'+
        '<button class="btn" id="upmat">Upload material</button><div id="actionmsg"></div></div>';
      html+='<div class="card muted">Students of the selected class see the file under Study Materials.</div>';
      $app.innerHTML=html+bnavFor('');
      document.getElementById('mcls').onchange=async e=>{matSel.class_id=parseInt(e.target.value);pageMaterials();};
      document.getElementById('upmat').onclick=()=>uploadFile('material',Number(val('msub')),null);
    }
  }catch(e){ $app.innerHTML=hd('Study Materials')+errPage(e)+bnavFor(''); }
}

function gradePoint(t){ if(t==null)return null; if(t>=90)return['O',10]; if(t>=80)return['A+',9]; if(t>=70)return['A',8]; if(t>=60)return['B+',7]; if(t>=50)return['B',6]; return['F',0]; }
async function pageCGPA(){
  loading();
  try{
    const d=await api('student/internal');
    const pub=d.subjects.filter(s=>s.combined!==null);
    const pts=pub.map(s=>gradePoint(s.combined)[1]);
    const cgpa=pts.length?(pts.reduce((a,b)=>a+b,0)/pts.length):null;
    let html=hd('CGPA Calculator','Grade points from published results');
    html+='<div class="card" style="text-align:center"><div class="muted">YOUR CGPA</div><div style="font-size:40px;font-weight:800;color:var(--brand)">'+(cgpa===null?'--':cgpa.toFixed(2))+'</div><div class="muted">'+(pub.length?'Based on '+pub.length+' published subject'+(pub.length>1?'s':''):'No published results yet')+'</div></div>';
    if(pub.length)html+='<div class="card"><table class="rtable"><thead><tr><th>Subject</th><th>Total /100</th><th>Grade</th><th>Point</th></tr></thead><tbody>'+pub.map(s=>{const g=gradePoint(s.combined);return '<tr><td><b>'+esc(s.name)+'</b><br><span class="muted" style="font-size:10px">'+esc(s.code)+'</span></td><td>'+s.combined.toFixed(1)+'</td><td>'+g[0]+'</td><td><b>'+g[1]+'</b></td></tr>';}).join('')+'</tbody></table></div>';
    html+='<div class="card muted">Grades: O = 90+ (10 pts), A+ = 80+ (9), A = 70+ (8), B+ = 60+ (7), B = 50+ (6), F = below 50 (0). CGPA is the average of subject grade points.</div>';
    $app.innerHTML=html+bnavFor('');
  }catch(e){ $app.innerHTML=hd('CGPA Calculator')+errPage(e)+bnavFor(''); }
}

async function pageAnalytics(){
  loading();
  try{
    const d=await api('student/internal'),c=d.settings;
    let html=hd('My Analytics','Weak areas and pass prediction');
    const risk=d.subjects.filter(s=>s.internal!==null&&s.internal<c.internal_pass);
    const attLow=d.subjects.filter(s=>s.attendance&&s.attendance.total&&Boolean(attRule(s.attendance.present/s.attendance.total*100)));
    html+='<div class="card"><div class="stat3"><div><b>'+d.subjects.length+'</b><span>SUBJECTS</span></div><div><b style="color:var(--bad)">'+risk.length+'</b><span>LOW INTERNAL</span></div><div><b style="color:var(--warn)">'+attLow.length+'</b><span>LOW ATTEND</span></div></div></div>';
    html+='<div class="card"><h3>Pass prediction &middot; subject-wise</h3><table class="rtable"><thead><tr><th>Subject</th><th>Int /25</th><th>Need /75</th><th>Status</th></tr></thead><tbody>'+d.subjects.map(s=>{
      const att=s.attendance&&s.attendance.total?Math.round(s.attendance.present/s.attendance.total*1000)/10:null;
      let need='--',chip;
      if(s.internal===null){chip='<span class="pill grey">Pending</span>';}
      else{ const n=Math.max(c.external_pass,Math.ceil(50-s.internal)); need=n; chip=s.internal<c.internal_pass?'<span class="pill bad">At risk</span>':n<=60?'<span class="pill ok">On track</span>':'<span class="pill warn">Tough</span>'; }
      return '<tr><td><b>'+esc(s.name)+'</b>'+(att!==null?'<br><span class="muted" style="font-size:10px">Att '+att+'%</span>':'')+'</td><td>'+(s.internal===null?'--':s.internal.toFixed(1))+'</td><td>'+need+'</td><td>'+chip+'</td></tr>';
    }).join('')+'</tbody></table></div>';
    if(risk.length||attLow.length)html+='<div class="card" style="border:1.5px solid var(--warn)"><b style="color:var(--warn)">Focus areas</b>'+risk.map(s=>'<div class="muted" style="margin-top:4px">&#8226; '+esc(s.name)+': internal '+s.internal.toFixed(1)+'/25 is below the '+c.internal_pass+' pass mark.</div>').join('')+attLow.map(s=>'<div class="muted" style="margin-top:4px">&#8226; '+esc(s.name)+': attendance flagged '+esc(attRule(s.attendance.present/s.attendance.total*100))+'.</div>').join('')+'</div>';
    html+='<div class="card muted">"Need" is the external score (out of 75) required to reach 50/100 total, never below the external pass mark of '+c.external_pass+'.</div>';
    $app.innerHTML=html+bnavFor('');
  }catch(e){ $app.innerHTML=hd('My Analytics')+errPage(e)+bnavFor(''); }
}

async function pageXUsers(){
  loading();
  try{
    const d=await api('admin/users');
    const deps=d.departments.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join('');
    const cls=d.classes.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join('');
    let html=hd('User Management','Create and manage every account');
    html+='<div class="card"><h3>Create account</h3>'+field('un','Full name')+field('um','Mobile number','tel','maxlength="10" inputmode="numeric"')+field('up','Password','text','placeholder="min 6 characters"')+
      selectF('ur','Role','<option value="student">Student</option><option value="staff">Staff</option><option value="incharge">Department In-Charge</option><option value="admin">'+roleLabel()+'</option><option value="superadmin">Super Admin</option>')+
      selectF('udep','Department (staff / in-charge)','<option value="">Not set</option>'+deps)+
      selectF('ucls','Class (students)','<option value="">Not set</option>'+cls)+
      field('ureg','Register number (students)')+
      '<button class="btn" id="ucreate">Create account</button><div id="umsg"></div></div>';
    html+='<div class="card"><h3>All accounts ('+d.users.length+')</h3>'+d.users.map(u=>'<div class="titem"><b>'+esc(u.name)+'<span>'+esc(u.mobile)+(u.dept?' &middot; '+esc(u.dept):'')+(u.class_name?' &middot; '+esc(u.class_name):'')+(u.reg_no?' &middot; '+esc(u.reg_no):'')+'</span></b><span class="pill '+(u.role==='superadmin'?'bad':u.role==='admin'?'warn':u.role==='incharge'?'info':'grey')+'">'+roleName(u.role)+'</span><button class="btn sm ghost" data-rst="'+u.id+'" style="margin:0 4px">Reset</button>'+(u.role==='superadmin'?'':'<button class="btn sm danger" data-udel="'+u.id+'" style="margin-top:0">Remove</button>')+'</div>').join('')+'</div>';
    $app.innerHTML=html+bnavFor('');
    document.getElementById('ucreate').onclick=async()=>{
      const msg=document.getElementById('umsg');msg.innerHTML='';
      try{ await api('admin/users',{method:'POST',body:{name:val('un'),mobile:val('um'),password:val('up'),role:val('ur'),department_id:val('udep')||null,class_id:val('ucls')||null,reg_no:val('ureg')}}); pageXUsers(); }catch(e){ msg.innerHTML='<div class="err">'+esc(e.message)+'</div>'; }
    };
    document.querySelectorAll('[data-rst]').forEach(b=>b.onclick=async()=>{
      const pw=prompt('New password (min 6 characters):');if(!pw)return;
      try{ await api('admin/users',{method:'POST',body:{action:'reset',user_id:Number(b.getAttribute('data-rst')),password:pw}}); alert('Password reset'); }catch(e){ alert(e.message); }
    });
    document.querySelectorAll('[data-udel]').forEach(b=>b.onclick=async()=>{
      if(!confirm('Remove this account? The user will no longer be able to sign in.'))return;
      try{ await api('admin/users?id='+b.getAttribute('data-udel'),{method:'DELETE'}); pageXUsers(); }catch(e){ alert(e.message); }
    });
  }catch(e){ $app.innerHTML=hd('User Management')+errPage(e)+bnavFor(''); }
}

/* ================= wave 2+3 pages ================= */
async function pageProgress(){
  loading();
  try{
    const d=await api('student/internal'),c=d.settings;
    const pub=d.subjects.filter(x=>x.combined!==null);
    const pts=pub.map(x=>gradePoint(x.combined)[1]);
    const cgpa=pts.length?(pts.reduce((a,b)=>a+b,0)/pts.length):null;
    let html=hd('Progress Card','Printable academic report',{back:true});
    html+='<div class="card printonly"><div style="text-align:center"><img src="/jmc-logo.png" style="width:50px" alt=""><div style="font-weight:800;font-size:15px;margin-top:4px">'+esc(BRAND.college_name.toUpperCase())+'</div><div class="muted" style="font-size:11px">'+esc((BRAND.college_tagline?BRAND.college_tagline+', ':'')+BRAND.college_place)+' &middot; Student progress card</div></div><div style="border-top:2px dashed var(--line);margin:12px 0"></div>'+
      srow('Student',USER.name)+srow('Register No',USER.reg_no||'')+srow('CGPA',cgpa===null?'--':cgpa.toFixed(2))+
      '<div style="border-top:2px dashed var(--line);margin:12px 0"></div>'+
      '<table class="rtable"><thead><tr><th>Subject</th><th>Int /25</th><th>Ext /75</th><th>Total</th><th>Result</th></tr></thead><tbody>'+d.subjects.map(x=>'<tr><td><b>'+esc(x.name)+'</b><br><span class="muted" style="font-size:10px">'+esc(x.code)+'</span></td><td>'+(x.internal===null?'--':x.internal.toFixed(1))+'</td><td>'+(x.external===null?'--':x.external)+'</td><td><b>'+(x.combined===null?'--':x.combined.toFixed(1))+'</b></td><td>'+(x.pass===null?'Pending':x.pass?'Pass':'Fail')+'</td></tr>').join('')+'</tbody></table>'+
      '<div class="muted" style="font-size:10.5px;text-align:center;margin-top:12px">Generated by '+esc(BRAND.app_name)+' on '+fmtDate(new Date().toISOString().slice(0,10))+'</div></div>';
    html+='<div class="card"><button class="btn" data-print="1">Print / save as PDF</button></div>';
    $app.innerHTML=html+bnavFor('');
  }catch(e){ $app.innerHTML=hd('Progress Card','',{back:true})+errPage(e)+bnavFor(''); }
}

async function pageIDCard(){
  loading();
  try{
    const d=await api('student/idcard'),k=d.card;
    let html=hd('Digital ID Card','Your college identity',{back:true});
    html+='<div class="idcard printonly"><img class="crest" src="/jmc-logo.png" alt=""><div style="font-weight:800;letter-spacing:1px">'+esc(BRAND.college_name.toUpperCase())+'</div><div style="font-size:10.5px;opacity:.85">'+esc((BRAND.college_tagline?BRAND.college_tagline+', ':'')+BRAND.college_place)+'</div>'+
      '<div class="photo">'+(k.has_photo?'<img src="/api/student/my-photo" alt="">':initial(k.name))+'</div>'+
      '<div style="font-weight:800;font-size:17px">'+esc(k.name)+'</div>'+
      '<div style="font-size:12px;opacity:.9;margin-top:2px">'+esc(k.reg_no)+(k.roll_no?' &middot; Roll '+k.roll_no:'')+'</div>'+
      '<div style="font-size:12px;opacity:.9">'+esc(k.class_name)+' &middot; Sem '+(k.semester||'-')+'</div>'+
      '<div style="font-size:11px;opacity:.8;margin-top:4px">'+esc(k.dept||'')+'</div></div>';
    html+='<div class="card"><h3>ID photo</h3><input id="idphoto" type="file" accept="image/png,image/jpeg,image/webp"><button class="btn" id="uphoto">Upload photo</button><div id="pmsg"></div><div class="muted" style="margin-top:8px">PNG / JPG / WebP under 900 KB. Shows on this ID card.</div></div>';
    html+='<div class="card"><button class="btn ghost" data-print="1">Print ID card</button></div>';
    $app.innerHTML=html+bnavFor('');
    document.getElementById('uphoto').onclick=async()=>{
      const f=document.getElementById('idphoto').files[0],msg=document.getElementById('pmsg');
      if(!f){msg.innerHTML='<div class="err">Choose a photo first</div>';return;}
      if(f.size>900000){msg.innerHTML='<div class="err">Photo must be smaller than 900 KB</div>';return;}
      try{msg.textContent='Uploading...';const base64=await new Promise((ok,bad)=>{const r=new FileReader();r.onload=()=>ok(String(r.result).split(',')[1]);r.onerror=bad;r.readAsDataURL(f)});await api('student/photo',{method:'POST',body:{mime:f.type,base64}});pageIDCard();}catch(e){msg.innerHTML='<div class="err">'+esc(e.message)+'</div>';}
    };
  }catch(e){ $app.innerHTML=hd('Digital ID Card','',{back:true})+errPage(e)+bnavFor(''); }
}

async function pageQuizzes(){
  loading();
  try{
    const d=await api('student/quizzes');
    let html=hd('Quizzes','Practice MCQ tests',{back:true});
    html+=d.quizzes.length?d.quizzes.map(q=>'<div class="card"><div class="row"><b>'+esc(q.title)+'</b>'+(q.best!==null&&q.best!==undefined?'<span class="pill ok">Best '+q.best+'/'+q.questions+'</span>':'<span class="pill grey">New</span>')+'</div><div class="muted" style="margin-top:4px">'+esc(q.subject)+' &middot; '+q.questions+' questions'+(q.tries?' &middot; '+q.tries+' attempt'+(q.tries>1?'s':''):'')+'</div><button class="btn" data-quiz="'+q.id+'">'+(q.tries?'Retake quiz':'Start quiz')+'</button></div>').join(''):empty('No quizzes posted yet.');
    $app.innerHTML=html+bnavFor('');
    document.querySelectorAll('[data-quiz]').forEach(b=>b.onclick=()=>takeQuiz(Number(b.getAttribute('data-quiz'))));
  }catch(e){ $app.innerHTML=hd('Quizzes','',{back:true})+errPage(e)+bnavFor(''); }
}
async function takeQuiz(id){
  loading();
  try{
    const d=await api('student/quiz?id='+id);
    const answers=new Array(d.questions.length).fill(null);
    let html=hd(d.quiz.title,d.quiz.subject+' · '+d.questions.length+' questions',{back:true});
    html+=d.questions.map((qu,i)=>'<div class="card"><b style="font-size:14px">Q'+(i+1)+'. '+esc(qu.q)+'</b>'+[qu.o1,qu.o2,qu.o3,qu.o4].map((o,oi)=>'<button class="qopt" data-q="'+i+'" data-o="'+oi+'">'+String.fromCharCode(65+oi)+'. '+esc(o)+'</button>').join('')+'</div>').join('');
    html+='<div class="card"><button class="btn" id="qsub">Submit answers</button><div id="qmsg"></div></div>';
    $app.innerHTML=html+bnavFor('');
    document.querySelectorAll('.qopt').forEach(b=>b.onclick=()=>{
      const qi=Number(b.getAttribute('data-q')),oi=Number(b.getAttribute('data-o'));
      answers[qi]=oi;
      document.querySelectorAll('.qopt[data-q="'+qi+'"]').forEach(x=>x.classList.remove('on'));
      b.classList.add('on');
    });
    document.getElementById('qsub').onclick=async()=>{
      const msg=document.getElementById('qmsg');
      if(answers.includes(null)){msg.innerHTML='<div class="err">Answer every question first</div>';return;}
      try{const r=await api('student/quiz-submit',{method:'POST',body:{quiz_id:id,answers}});openSheet('<div style="text-align:center;padding:10px"><div style="font-size:42px;font-weight:800;color:var(--brand)">'+r.score+' / '+r.total+'</div><div class="muted">Score saved</div></div><button class="btn" data-sheetclose="1">Done</button>');$sheet.querySelector('[data-sheetclose]').onclick=()=>{closeSheet();pageQuizzes();};}catch(e){msg.innerHTML='<div class="err">'+esc(e.message)+'</div>';}
    };
  }catch(e){ $app.innerHTML=hd('Quiz','',{back:true})+errPage(e)+bnavFor(''); }
}

async function pageAssignments(){
  loading();
  try{
    const d=await api('student/assignments');
    let html=hd('Assignments','Submit work and view grades',{back:true});
    html+=d.assignments.length?d.assignments.map(a=>'<div class="card"><div class="row"><b>'+esc(a.title)+'</b>'+(a.grade!==null&&a.grade!==undefined?'<span class="pill ok">'+a.grade+' / 100</span>':a.submitted?'<span class="pill info">Submitted</span>':'<span class="pill warn">Open</span>')+'</div><div class="muted" style="margin-top:4px">'+esc(a.subject)+(a.due_date?' &middot; Due '+fmtDate(a.due_date):'')+'</div>'+(a.details?'<div class="muted" style="margin-top:4px">'+esc(a.details)+'</div>':'')+(a.feedback?'<div class="ok" style="margin-top:8px">Staff feedback: '+esc(a.feedback)+'</div>':'')+'<button class="btn ghost" data-asg="'+a.id+'">'+(a.submitted?'Update submission':'Submit')+'</button></div>').join(''):empty('No assignments posted yet.');
    $app.innerHTML=html+bnavFor('');
    document.querySelectorAll('[data-asg]').forEach(b=>b.onclick=()=>{
      const aid=Number(b.getAttribute('data-asg'));
      openSheet('<h3>Submit assignment</h3><label for="asans">Your answer</label><textarea id="asans" rows="5" placeholder="Write your answer or notes here"></textarea><label for="asfile">Attachment (optional, PDF/image under 900 KB)</label><input id="asfile" type="file" accept="application/pdf,image/png,image/jpeg,image/webp"><button class="btn" id="assub">Submit</button><div id="asmsg"></div><button class="btn ghost" data-sheetclose="1">Cancel</button>');
      $sheet.querySelector('[data-sheetclose]').onclick=closeSheet;
      $sheet.querySelector('#assub').onclick=async()=>{
        const msg=$sheet.querySelector('#asmsg');msg.innerHTML='';
        const f=$sheet.querySelector('#asfile').files[0];
        try{
          const body={assignment_id:aid,answer:$sheet.querySelector('#asans').value};
          if(f){ if(f.size>900000)throw new Error('File must be smaller than 900 KB'); body.filename=f.name; body.mime=f.type; body.base64=await new Promise((ok,bad)=>{const r=new FileReader();r.onload=()=>ok(String(r.result).split(',')[1]);r.onerror=bad;r.readAsDataURL(f)}); }
          msg.textContent='Submitting...';
          await api('student/submit',{method:'POST',body});
          closeSheet();pageAssignments();
        }catch(e){msg.innerHTML='<div class="err">'+esc(e.message)+'</div>';}
      };
    });
  }catch(e){ $app.innerHTML=hd('Assignments','',{back:true})+errPage(e)+bnavFor(''); }
}

async function pagePHome(){
  loading();
  try{
    const d=await api('parent/home');
    let html=hd('Parent View',d.student?esc(d.student.name)+' · '+esc(d.student.reg_no):'');
    html+='<div class="card"><div class="bigatt">'+ringSVG(d.overall.pct)+'<div><b style="font-size:15px">Attendance</b><div class="muted">Present '+d.overall.present+' of '+d.overall.total+' hrs</div></div></div></div>';
    html+='<div class="card"><h3>Subject-wise attendance</h3>'+d.attendance.map(a=>{const pct=a.total?Math.round(a.present/a.total*1000)/10:null;return '<div class="drow"><span>'+esc(a.subject)+'</span><b style="color:'+attColor(pct)+'">'+(pct===null?'--':pct+'%')+'</b></div>';}).join('')+'</div>';
    html+='<div class="card"><h3>Marks</h3><table class="rtable"><thead><tr><th>Subject</th><th>Int /25</th><th>Ext /75</th><th>Result</th></tr></thead><tbody>'+d.subjects.map(x=>'<tr><td><b>'+esc(x.name)+'</b></td><td>'+(x.internal===null?'--':x.internal.toFixed(1))+'</td><td>'+(x.external===null?'--':x.external)+'</td><td>'+(x.pass===null?'Pending':x.pass?'Pass':'Fail')+'</td></tr>').join('')+'</tbody></table></div>';
    html+='<button class="btn ghost" style="color:var(--bad);margin:12px 14px;width:calc(100% - 28px)" data-logout="1">Logout</button>';
    $app.innerHTML=html+bnavFor('p/home');
  }catch(e){ $app.innerHTML=hd('Parent View')+errPage(e)+bnavFor('p/home'); }
}

/* ================= wave 2+3 staff pages ================= */
async function pageSDay(){
  loading();
  try{
    const d=await api('staff/today');
    let html=hd('My Day',fmtDate(d.today),{back:true});
    html+=d.periods.length?'<div class="card">'+d.periods.map(p=>'<div class="titem"><span class="ti" style="background:var(--acc)">H'+p.hour+'</span><b>'+esc(p.subject)+'<span>'+esc(p.class_name)+' &middot; '+esc(p.code)+'</span></b></div>').join('')+'</div>':empty('No periods assigned to you today.');
    $app.innerHTML=html+bnavFor('');
  }catch(e){ $app.innerHTML=hd('My Day','',{back:true})+errPage(e)+bnavFor(''); }
}

async function pageSQR(){
  loading();
  try{
    const classes=await ensureClasses();
    let html=hd('QR Attendance','Students mark with this code',{back:true});
    html+='<div class="card">'+selectF('qcls','Class',classes.map(c=>'<option value="'+c.id+'">'+esc(c.name)+'</option>').join(''))+selectF('qhour','Hour',Array.from({length:periodCount()},(_,i)=>'<option value="'+(i+1)+'">Hour '+(i+1)+'</option>').join(''))+'<button class="btn" id="qrgen">Generate code</button><div id="qrmsg"></div></div><div id="qrshow"></div>';
    $app.innerHTML=html+bnavFor('');
    document.getElementById('qrgen').onclick=async()=>{
      const msg=document.getElementById('qrmsg'),show=document.getElementById('qrshow');msg.innerHTML='';show.innerHTML='';
      try{
        const r=await api('admin/qr-token',{method:'POST',body:{class_id:Number(val('qcls')),hour:Number(val('qhour'))}});
        show.innerHTML='<div class="card" style="text-align:center"><div class="muted">Show this to the class - valid 15 minutes</div><div class="codebox">'+r.code+'</div><img id="qrimg" style="width:200px;height:200px" alt="QR"><div class="muted" style="margin-top:8px">Students open Attendance and enter the code.</div></div>';
        loadQr().then(()=>{const q=qrcode(0,'M');q.addData(r.code);q.make();const im=document.getElementById('qrimg');if(im)im.src=q.createDataURL(7,4);}).catch(()=>{const im=document.getElementById('qrimg');if(im)im.style.display='none';});
      }catch(e){ msg.innerHTML='<div class="err">'+esc(e.message)+'</div>'; }
    };
  }catch(e){ $app.innerHTML=hd('QR Attendance','',{back:true})+errPage(e)+bnavFor(''); }
}

const parseQLines=(txt)=>String(txt).split('\n').map(l=>l.trim()).filter(Boolean).map(l=>{
  const p=l.split('|').map(x=>x.trim());
  if(p.length!==6)throw new Error('Each line needs: question | option A | option B | option C | option D | correct letter (A-D)');
  const ci='ABCD'.indexOf(p[5].toUpperCase().charAt(0));
  if(ci<0)throw new Error('Correct answer must be A, B, C or D');
  return {q:p[0],o:[p[1],p[2],p[3],p[4]],correct:ci};
});
const qFormatHelp='<div class="muted" style="margin-top:6px">One question per line: Question | Option A | Option B | Option C | Option D | Correct letter<br>Example: What is 2+2? | 3 | 4 | 5 | 6 | B</div>';
async function pageSQuizzes(){
  loading();
  try{
    const classes=await ensureClasses();
    if(!matSel.class_id&&classes.length)matSel.class_id=classes[0].id;
    const subs=matSel.class_id?(await api('admin/subjects?class_id='+matSel.class_id)).subjects:[];
    const d=matSel.class_id?await api('admin/quizzes?class_id='+matSel.class_id):{quizzes:[]};
    let html=hd('Quizzes & Bank','MCQ tests for your class',{back:true});
    html+='<div class="card">'+selectF('qzcls','Class',classes.map(c=>'<option value="'+c.id+'"'+(c.id===matSel.class_id?' selected':'')+'>'+esc(c.name)+'</option>').join(''))+'</div>';
    html+='<div class="card"><h3>Quizzes</h3>'+(d.quizzes.length?d.quizzes.map(q=>'<div class="titem"><b>'+esc(q.title)+'<span>'+esc(q.subject)+' &middot; '+q.questions+' questions &middot; '+q.attempts+' attempts</span></b><button class="btn sm ghost" data-qres="'+q.id+'" style="margin:0 4px">Results</button><button class="btn sm danger" data-qdel="'+q.id+'" style="margin-top:0">Delete</button></div>').join(''):'<div class="empty">No quizzes yet.</div>')+'</div>';
    html+='<div class="card"><h3>Create quiz</h3>'+selectF('qzsub','Subject',subs.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join(''))+field('qztitle','Quiz title')+'<label for="qzqs">Questions</label><textarea id="qzqs" rows="5"></textarea>'+qFormatHelp+'<button class="btn" id="qzmake">Create quiz</button><div id="qzmsg"></div></div>';
    html+='<div class="card"><h3>Question bank</h3>'+selectF('qbsub','Subject',subs.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join(''))+'<label for="qbqs">Add questions</label><textarea id="qbqs" rows="4"></textarea>'+qFormatHelp+'<button class="btn ghost" id="qbadd">Add to bank</button><div class="row" style="margin-top:10px;gap:8px;align-items:flex-end"><div style="flex:1"><label style="margin-top:0">Auto quiz size</label><input id="qbn" type="number" value="5" min="1" max="25"></div><button class="btn sm" id="qbgen" style="margin:0">Generate quiz from bank</button></div><div id="qbmsg"></div></div>';
    $app.innerHTML=html+bnavFor('');
    document.getElementById('qzcls').onchange=e=>{matSel.class_id=parseInt(e.target.value);pageSQuizzes();};
    document.getElementById('qzmake').onclick=async()=>{
      const msg=document.getElementById('qzmsg');msg.innerHTML='';
      try{const qs=parseQLines(val('qzqs'));const r=await api('admin/quiz',{method:'POST',body:{subject_id:Number(val('qzsub')),title:val('qztitle'),questions:qs}});msg.innerHTML='<div class="ok">Quiz created with '+r.questions+' questions</div>';setTimeout(pageSQuizzes,800);}catch(e){msg.innerHTML='<div class="err">'+esc(e.message)+'</div>';}
    };
    document.getElementById('qbadd').onclick=async()=>{
      const msg=document.getElementById('qbmsg');msg.innerHTML='';
      try{const qs=parseQLines(val('qbqs'));const r=await api('admin/question-bank',{method:'POST',body:{subject_id:Number(val('qbsub')),questions:qs}});msg.innerHTML='<div class="ok">Added '+r.added+' questions to the bank</div>';}catch(e){msg.innerHTML='<div class="err">'+esc(e.message)+'</div>';}
    };
    document.getElementById('qbgen').onclick=async()=>{
      const msg=document.getElementById('qbmsg');msg.innerHTML='';
      try{const r=await api('admin/quiz-from-bank',{method:'POST',body:{subject_id:Number(val('qbsub')),title:'Auto quiz - '+new Date().toLocaleDateString('en-GB'),count:Number(val('qbn'))}});msg.innerHTML='<div class="ok">Quiz generated with '+r.questions+' random questions</div>';setTimeout(pageSQuizzes,800);}catch(e){msg.innerHTML='<div class="err">'+esc(e.message)+'</div>';}
    };
    document.querySelectorAll('[data-qdel]').forEach(b=>b.onclick=async()=>{ if(!confirm('Delete this quiz and its attempts?'))return; try{await api('admin/quiz?id='+b.getAttribute('data-qdel'),{method:'DELETE'});pageSQuizzes();}catch(e){alert(e.message);} });
    document.querySelectorAll('[data-qres]').forEach(b=>b.onclick=async()=>{
      try{
        const r=await api('admin/quiz-results?quiz_id='+b.getAttribute('data-qres'));
        openSheet('<h3>Results</h3>'+(r.attempts.length?r.attempts.map(a=>'<div class="drow"><span>'+esc(a.name)+' ('+esc(a.reg_no)+')</span><b>'+a.score+' / '+a.total+'</b></div>').join(''):'<div class="empty">No attempts yet.</div>')+'<button class="btn ghost" data-sheetclose="1">Close</button>');
        $sheet.querySelector('[data-sheetclose]').onclick=closeSheet;
      }catch(e){alert(e.message);}
    });
  }catch(e){ $app.innerHTML=hd('Quizzes & Bank','',{back:true})+errPage(e)+bnavFor(''); }
}

async function pageSAssignments(){
  loading();
  try{
    const classes=await ensureClasses();
    if(!matSel.class_id&&classes.length)matSel.class_id=classes[0].id;
    const subs=matSel.class_id?(await api('admin/subjects?class_id='+matSel.class_id)).subjects:[];
    const d=matSel.class_id?await api('admin/assignments?class_id='+matSel.class_id):{assignments:[]};
    let html=hd('Assignments','Create and grade',{back:true});
    html+='<div class="card">'+selectF('ascls','Class',classes.map(c=>'<option value="'+c.id+'"'+(c.id===matSel.class_id?' selected':'')+'>'+esc(c.name)+'</option>').join(''))+'</div>';
    html+='<div class="card"><h3>New assignment</h3>'+selectF('assub','Subject',subs.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join(''))+field('astitle','Title')+'<label for="asdet">Details</label><textarea id="asdet" rows="2"></textarea>'+field('asdue','Due date','date')+'<button class="btn" id="asmake">Post assignment</button><div id="asmsg"></div></div>';
    html+=d.assignments.length?d.assignments.map(a=>'<div class="card"><div class="row"><b>'+esc(a.title)+'</b><span class="pill info">'+a.submissions+' submitted</span></div><div class="muted" style="margin-top:4px">'+esc(a.subject)+(a.due_date?' &middot; Due '+fmtDate(a.due_date):'')+'</div><div class="row" style="margin-top:8px;gap:8px"><button class="btn sm ghost" data-asub="'+a.id+'" style="margin:0">Submissions</button><button class="btn sm danger" data-adel="'+a.id+'" style="margin:0">Delete</button></div></div>').join(''):'<div class="card"><div class="empty">No assignments yet.</div></div>';
    $app.innerHTML=html+bnavFor('');
    document.getElementById('ascls').onchange=e=>{matSel.class_id=parseInt(e.target.value);pageSAssignments();};
    document.getElementById('asmake').onclick=async()=>{
      const msg=document.getElementById('asmsg');msg.innerHTML='';
      try{await api('admin/assignments',{method:'POST',body:{subject_id:Number(val('assub')),title:val('astitle'),details:val('asdet'),due_date:val('asdue')}});pageSAssignments();}catch(e){msg.innerHTML='<div class="err">'+esc(e.message)+'</div>';}
    };
    document.querySelectorAll('[data-adel]').forEach(b=>b.onclick=async()=>{ if(!confirm('Delete this assignment and its submissions?'))return; try{await api('admin/assignments?id='+b.getAttribute('data-adel'),{method:'DELETE'});pageSAssignments();}catch(e){alert(e.message);} });
    document.querySelectorAll('[data-asub]').forEach(b=>b.onclick=async()=>{
      try{
        const r=await api('admin/submissions?assignment_id='+b.getAttribute('data-asub'));
        openSheet('<h3>Submissions</h3>'+(r.submissions.length?r.submissions.map(sub=>'<div style="border-top:1px solid var(--line);padding:10px 0"><b>'+esc(sub.name)+'</b> <span class="muted">'+esc(sub.reg_no)+'</span><div class="muted" style="margin-top:4px">'+esc(sub.answer||'(file attached)')+'</div>'+(sub.grade!==null&&sub.grade!==undefined?'<div class="ok" style="margin-top:6px">Graded '+sub.grade+'/100'+(sub.feedback?' - '+esc(sub.feedback):'')+'</div>':'<div class="row" style="gap:8px;margin-top:6px"><input type="number" min="0" max="100" placeholder="Grade /100" id="g'+sub.id+'" style="flex:1;margin:0"><button class="btn sm" data-grade="'+sub.id+'" style="margin:0">Save</button></div>')+'</div>').join(''):'<div class="empty">No submissions yet.</div>')+'<button class="btn ghost" data-sheetclose="1">Close</button>');
        $sheet.querySelector('[data-sheetclose]').onclick=closeSheet;
        $sheet.querySelectorAll('[data-grade]').forEach(g=>g.onclick=async()=>{
          const id=g.getAttribute('data-grade');
          try{await api('admin/grade',{method:'POST',body:{submission_id:Number(id),grade:Number($sheet.querySelector('#g'+id).value)}});g.textContent='Saved';}catch(e){alert(e.message);}
        });
      }catch(e){alert(e.message);}
    });
  }catch(e){ $app.innerHTML=hd('Assignments','',{back:true})+errPage(e)+bnavFor(''); }
}

async function pageSRanklist(){
  loading();
  try{
    const classes=await ensureClasses();
    if(!matSel.class_id&&classes.length)matSel.class_id=classes[0].id;
    const d=matSel.class_id?await api('admin/ranklist?class_id='+matSel.class_id):{ranklist:[]};
    let html=hd('Rank List','Class toppers by published results',{back:true});
    html+='<div class="card">'+selectF('rkcls','Class',classes.map(c=>'<option value="'+c.id+'"'+(c.id===matSel.class_id?' selected':'')+'>'+esc(c.name)+'</option>').join(''))+'</div>';
    const ranked=d.ranklist.filter(r=>r.avg!==null);
    html+=ranked.length?'<div class="card"><table class="rtable"><thead><tr><th>Rank</th><th>Student</th><th>Avg /100</th><th>Passed</th></tr></thead><tbody>'+ranked.map(r=>'<tr><td><b>'+(r.rank<=3?['<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="12" cy="15" r="5"/><path d="m8.5 11-3-7h5l1.5 3 1.5-3h5l-3 7"/></svg>','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="12" cy="15" r="5"/><path d="m8.5 11-3-7h5l1.5 3 1.5-3h5l-3 7"/></svg>','<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-0.15em"><circle cx="12" cy="15" r="5"/><path d="m8.5 11-3-7h5l1.5 3 1.5-3h5l-3 7"/></svg>'][r.rank-1]:r.rank)+'</b></td><td><b>'+esc(r.name)+'</b><br><span class="muted" style="font-size:10px">'+esc(r.reg_no)+'</span></td><td><b>'+r.avg+'</b></td><td>'+r.passed+' / '+r.subjects+'</td></tr>').join('')+'</tbody></table></div>':'<div class="card"><div class="empty">No published results yet for this class.</div></div>';
    $app.innerHTML=html+bnavFor('');
    document.getElementById('rkcls').onchange=e=>{matSel.class_id=parseInt(e.target.value);pageSRanklist();};
  }catch(e){ $app.innerHTML=hd('Rank List','',{back:true})+errPage(e)+bnavFor(''); }
}

async function pageSSeating(){
  loading();
  try{
    const classes=await ensureClasses();
    if(!matSel.class_id&&classes.length)matSel.class_id=classes[0].id;
    let html=hd('Seating Plan','Auto exam hall arrangement',{back:true});
    html+='<div class="card">'+selectF('stcls','Class',classes.map(c=>'<option value="'+c.id+'"'+(c.id===matSel.class_id?' selected':'')+'>'+esc(c.name)+'</option>').join(''))+field('stper','Students per bench','number','min="1" max="4" value="2"')+'<button class="btn" id="stgen">Generate seating</button></div><div id="stout"></div>';
    $app.innerHTML=html+bnavFor('');
    document.getElementById('stcls').onchange=e=>{matSel.class_id=parseInt(e.target.value);pageSSeating();};
    document.getElementById('stgen').onclick=async()=>{
      const out=document.getElementById('stout');out.innerHTML='';
      try{
        const d=await api('admin/students?class_id='+matSel.class_id);
        const per=Math.max(1,Number(val('stper'))||2);
        const studs=[...d.students].sort((a,b)=>String(a.reg_no).localeCompare(String(b.reg_no)));
        if(!studs.length){out.innerHTML='<div class="card"><div class="empty">No students in this class.</div></div>';return;}
        let h='<div class="card printonly"><h3>Seating plan &middot; '+studs.length+' students &middot; '+Math.ceil(studs.length/per)+' benches</h3>';
        for(let i=0;i<studs.length;i+=per){
          const bench=studs.slice(i,i+per);
          h+='<div class="drow"><span><b>Bench '+(i/per+1)+'</b></span><b>'+bench.map(x=>esc(x.reg_no)).join(' &middot; ')+'</b></div><div class="muted" style="font-size:11.5px;margin:-4px 0 6px">'+bench.map(x=>esc(x.name)).join(', ')+'</div>';
        }
        h+='</div><div class="card"><button class="btn" data-print="1">Print / save as PDF</button></div>';
        out.innerHTML=h;
      }catch(e){ out.innerHTML='<div class="card"><div class="err">'+esc(e.message)+'</div></div>'; }
    };
  }catch(e){ $app.innerHTML=hd('Seating Plan','',{back:true})+errPage(e)+bnavFor(''); }
}

function route(){
  RENDER_EPOCH++;
  window.scrollTo(0,0);
  $app.classList.remove('wide');
  if(pollTimer){clearInterval(pollTimer);pollTimer=null;}
  closeDrawer();closeSheet();
  const h=(location.hash||'#/login').slice(2);
  if(!TOKEN||!USER){ if(h!=='login'){location.hash='#/login';return;} return pageLogin(); }
  if(h==='login'){ location.hash=homeHash(); return; }
  if(Date.now()-ATT_LIMITS_AT>60000){
    loading();
    if(!ATT_LIMITS_LOADING){ATT_LIMITS_LOADING=true;api('attendance/limits').then(d=>{ATT_LIMITS=d;}).catch(()=>{ATT_LIMITS={unavailable:true};}).finally(()=>{ATT_LIMITS_AT=Date.now();ATT_LIMITS_LOADING=false;route();});}
    return;
  }
  // Parent access is read-only. Guard before generic menus and staff routes.
  if(USER.role==='parent'){
    if(h==='profile')return profileDetails();
    if(h==='p/home')return pagePHome();
    location.hash='#/p/home'; return;
  }
  /* back-compat: old staff routes */
  const legacy={'a/home':'s/home','a/mark':'s/mark','a/marks':'s/marks','a/manage':'s/manage','a/college':'s/college','a/library':'s/library','a/semester':'s/semester','a/fees':'s/fees','a/config':'a/logic','attendance':'att','marks':'result','schedule':'timetable','staff':'faculty','internal':'result'};
  if(legacy[h]){ location.hash='#/'+legacy[h]; return; }
  if(h==='more')return USER.role==='student'?pageMore():pageSMore();
  if(h==='profile')return profileDetails();
  /* student-only routes */
  const studentRoutes=['home','att','fees','exams','timetable','faculty','calendar','library','absences'];
  if(h==='result'||h.startsWith('result/')||studentRoutes.includes(h)){
    if(USER.role!=='student'){ location.hash='#/s/home'; return; }
    if(h==='home'){ pageHome(); pollTimer=setInterval(()=>{if(location.hash==='#/home')pageHome();},30000); return; }
    if(h==='att')return pageAttendance();
    if(h==='result')return pageResult();
    if(h.startsWith('result/'))return pageResultTopic(h.slice(7));
    if(h==='fees')return pageFees();
    if(h==='exams')return pageExams();
    if(h==='timetable')return pageTimetable();
    if(h==='faculty')return pageFaculty();
    if(h==='calendar')return pageCalendar();
    if(h==='library')return pageLibrary();
    if(h==='absences')return pageAbsences();
  }
  /* staff+admin routes */
  if(h==='s/consol'){ if(rank()<2){ location.hash=homeHash(); return; } return pageConsol(); }
  if(h==='s/approvals'){ if(rank()<3){ location.hash=homeHash(); return; } return pageApprovals(); }
  const staffRoutes=['s/home','s/mark','s/marks','s/manage','s/college','s/library','s/semester','s/fees'];
  if(staffRoutes.includes(h)){
    if(rank()<1){ location.hash='#/home'; return; }
    if(h==='s/home')return pageSHome();
    if(h==='s/mark')return pageSMark();
    if(h==='s/marks')return pageSMarks();
    if(h==='s/manage')return pageSManage();
    if(h==='s/college')return pageSCollege();
    if(h==='s/library')return pageSLibrary();
    if(h==='s/semester')return pageSSemester();
    if(h==='s/fees')return pageSFees();
  }
  const v19Routes={'s/allot':2,'s/markcfg':2,'s/corrections':1,'s/attrange':1,'s/reports':1};
  if(v19Routes[h]!==undefined){
    if(rank()<v19Routes[h]){ location.hash=rank()<1?'#/home':'#/s/home'; return; }
    if(h==='s/allot')return pageSAllot();
    if(h==='s/markcfg')return pageSMarkCfg();
    if(h==='s/corrections')return pageSCorrections();
    if(h==='s/attrange')return pageSAttRange();
    if(h==='s/reports')return pageSReports();
  }
  if(USER.role==='parent'){ if(h!=='p/home'&&h!=='profile'){location.hash='#/p/home';return;} if(h==='p/home')return pagePHome(); }
  if(h==='announce')return pageAnnounce();
  if(h==='progress'){ if(USER.role!=='student'){location.hash=homeHash();return;} return pageProgress(); }
  if(h==='idcard'){ if(USER.role!=='student'){location.hash=homeHash();return;} return pageIDCard(); }
  if(h==='quizzes')return USER.role==='student'?pageQuizzes():pageSQuizzes();
  if(h==='assignments')return USER.role==='student'?pageAssignments():pageSAssignments();
  if(['s/day','s/qr','s/quizzes','s/assignments','s/ranklist','s/seating'].includes(h)){
    if(rank()<1){ location.hash='#/home'; return; }
    if(h==='s/day')return pageSDay();
    if(h==='s/qr')return pageSQR();
    if(h==='s/quizzes')return pageSQuizzes();
    if(h==='s/assignments')return pageSAssignments();
    if(h==='s/ranklist')return pageSRanklist();
    if(h==='s/seating')return pageSSeating();
  }
  if(h==='materials')return pageMaterials();
  if(h==='cgpa'){ if(USER.role!=='student'){location.hash=homeHash();return;} return pageCGPA(); }
  if(h==='analytics'){ if(USER.role!=='student'){location.hash=homeHash();return;} return pageAnalytics(); }
  if(h==='x/users'){ if(!isAdminPlus()){location.hash=homeHash();return;} return pageXUsers(); }
  /* admin-only routes */
  if(h==='a/logic'||h==='a/students'){
    if(!isAdmin()){ location.hash=USER.role==='student'?'#/home':'#/s/home'; return; }
    if(h==='a/logic')return pageALogic();
    if(h==='a/students')return pageAStudents();
  }
  location.hash=homeHash();
}

/* ================= v19: Director update pages ================= */
let allotCls = 0;
async function pageSAllot() {
  loading();
  try {
    const classes = await ensureClasses();
    if (!allotCls && classes.length) allotCls = classes[0].id;
    const [subs, col] = await Promise.all([api('admin/subjects?class_id=' + allotCls), api('admin/college')]);
    const lists = await Promise.all(subs.subjects.map(s => api('admin/subject-staff?subject_id=' + s.id).catch(() => ({ staff: [] }))));
    let html = hd('Staff Allotment', 'Allot teachers to subjects - they can mark and see only their subjects');
    html += '<div class="card" style="padding:10px 12px"><label style="margin-top:0">Class</label><select id="alc" style="margin:0">' + classes.map(c => '<option value="' + c.id + '"' + (c.id === allotCls ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select></div>';
    html += subs.subjects.map((s, i) => {
      const cur = lists[i].staff;
      const opts = col.staff.filter(u => !cur.some(x => x.id === u.id)).map(u => '<option value="' + u.id + '">' + esc(u.name) + (u.title ? ' (' + esc(u.title) + ')' : '') + '</option>').join('');
      return '<div class="card"><h3 style="margin-top:0">' + esc(s.name) + ' <span class="muted" style="font-weight:400">' + esc(s.code) + '</span></h3>' +
        (cur.length ? cur.map(u => '<div class="rosteritem"><div class="rinfo"><div class="rname">' + esc(u.name) + '</div><div class="rmeta">' + esc(u.title || '') + '</div></div><button class="iconbtn" data-rm="' + s.id + '|' + u.id + '" title="Remove">&#10006;</button></div>').join('') : '<div class="muted" style="margin-bottom:8px">No staff allotted yet.</div>') +
        '<div class="row" style="gap:8px;align-items:flex-end;margin-top:6px"><div style="flex:1"><select id="aladd' + s.id + '" style="margin:0"><option value="">Choose staff to add</option>' + opts + '</select></div><button class="btn sm" data-add="' + s.id + '" style="margin:0">Add</button></div><div id="almsg' + s.id + '"></div></div>';
    }).join('');
    if (!subs.subjects.length) html += '<div class="card"><div class="empty">Add subjects first in Students &amp; Subjects.</div></div>';
    $app.innerHTML = html + bnavFor('');
    document.getElementById('alc').onchange = e => { allotCls = parseInt(e.target.value); pageSAllot(); };
    document.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => { const [sid, uid] = b.dataset.rm.split('|'); try { await api('admin/subject-staff', { method: 'POST', body: { subject_id: Number(sid), staff_user_id: Number(uid), action: 'remove' } }); pageSAllot(); } catch (e) { alert(e.message); } });
    document.querySelectorAll('[data-add]').forEach(b => b.onclick = async () => { const sid = b.dataset.add, uid = Number(val('aladd' + sid)), m = document.getElementById('almsg' + sid); if (!uid) return; try { await api('admin/subject-staff', { method: 'POST', body: { subject_id: Number(sid), staff_user_id: uid } }); pageSAllot(); } catch (e) { m.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; } });
  } catch (e) { $app.innerHTML = hd('Staff Allotment') + errPage(e) + bnavFor(''); }
}

let cfgCls = 0, cfgSub = 0, cfgRows = null, cfgRender = 0;
async function pageSMarkCfg() {
  const ep=RENDER_EPOCH, run=++cfgRender, alive=()=>ep===RENDER_EPOCH && run===cfgRender;
  loading();
  try {
    const classes = await ensureClasses(); if(!alive())return;
    if (!cfgCls && classes.length) cfgCls = classes[0].id;
    const subs = await api('admin/subjects?class_id=' + cfgCls); if(!alive())return;
    if (!subs.subjects.some(s => s.id === cfgSub)) cfgSub = subs.subjects.length ? subs.subjects[0].id : 0;
    let html = hd('Marks Setup', 'Fixed total, components and conversion - per subject');
    html += '<div class="card" style="padding:10px 12px"><label style="margin-top:0">Class</label><select id="cfc" style="margin:0">' + classes.map(c => '<option value="' + c.id + '"' + (c.id === cfgCls ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select>' +
      '<label>Subject</label><select id="cfs">' + subs.subjects.map(s => '<option value="' + s.id + '"' + (s.id === cfgSub ? ' selected' : '') + '>' + esc(s.name) + ' (' + esc(s.code) + ')</option>').join('') + '</select></div><div id="cfgbody"></div>';
    $app.innerHTML = html + bnavFor('');
    document.getElementById('cfc').onchange = e => { cfgCls = parseInt(e.target.value); cfgSub = 0; cfgRows = null; pageSMarkCfg(); };
    document.getElementById('cfs').onchange = e => { cfgSub = parseInt(e.target.value); cfgRows = null; pageSMarkCfg(); };
    const body = document.getElementById('cfgbody');
    if (!cfgSub) { body.innerHTML = '<div class="card"><div class="empty">Add a subject first in Students &amp; Subjects.</div></div>'; return; }
    const d = await api('admin/subject-mark-config?subject_id=' + cfgSub); if(!alive() || !body.isConnected)return;
    if (!cfgRows) { const src = d.config || d.sample; cfgRows = { total: src.total !== undefined ? src.total : src.internal_total, convert_to: src.convert_to || null, components: src.components.map(c => ({ id: c.id || '', name: c.name, max: c.max, entry_max: c.entry_max || '', type: c.type || 'manual' })) }; }
    renderCfg(body, d);
  } catch (e) { if(!alive())return; $app.innerHTML = hd('Marks Setup') + errPage(e) + bnavFor(''); }
}
function cfgBalance() { const r = cfgRows; return Math.round(((Number(r.total) || 0) - r.components.reduce((a, c) => a + (Number(c.max) || 0), 0)) * 100) / 100; }
function renderCfg(body, d) {
  const has = !!d.config, r = cfgRows, bal = cfgBalance();
  body.innerHTML = '<div class="card"><h3 style="margin-top:0">' + (has ? 'Current setup' : 'Sample setup - adjust and save to apply') + '</h3>' +
    '<div class="row" style="gap:10px"><div style="flex:1"><label>Fixed total (out of)</label><input id="cftotal" type="number" step="0.5" min="1" value="' + r.total + '"></div><div style="flex:1"><label>Convert to (e.g. 75)</label><input id="cfconv" type="number" step="0.5" min="1" value="' + (r.convert_to || '') + '" placeholder="No conversion"></div></div>' +
    '<div class="row" style="gap:8px;align-items:flex-end;margin-top:6px"><div style="width:130px"><label style="margin-top:0">Components</label><input id="cfcount" type="number" min="1" max="12" value="' + r.components.length + '" style="margin:0"></div><button class="btn ghost sm" id="cfsplit" style="margin:0">Split total equally</button><span class="muted" style="font-size:11px">or set each weight yourself</span></div>' +
    r.components.map((c, i) => '<div style="border:1px solid var(--line);border-radius:14px;padding:10px 12px;margin-top:10px">' +
      '<div class="row" style="gap:8px;align-items:center"><input data-cf="name|' + i + '" value="' + esc(c.name) + '" placeholder="Component name" style="margin:0;flex:1"><button class="iconbtn" data-cfrm="' + i + '" title="Remove component">&#10006;</button></div>' +
      '<div class="row" style="gap:8px;margin-top:8px">' +
      '<div style="flex:1"><label style="margin-top:0">Weight</label><input data-cf="max|' + i + '" type="number" step="0.5" min="0" value="' + c.max + '" style="margin:0"></div>' +
      '<div style="flex:1"><label style="margin-top:0">Entry max</label><input data-cf="entry_max|' + i + '" type="number" min="1" value="' + (c.entry_max || '') + '" placeholder="' + (c.type === 'attendance' ? 'auto' : c.max) + '" style="margin:0"></div>' +
      '<div style="flex:1"><label style="margin-top:0">Type</label><select data-cf="type|' + i + '" style="margin:0"><option value="manual"' + (c.type !== 'attendance' ? ' selected' : '') + '>Manual</option><option value="attendance"' + (c.type === 'attendance' ? ' selected' : '') + '>Attendance</option></select></div>' +
      '</div></div>').join('') +
    '<button class="btn ghost sm" id="cfadd" style="margin-top:8px">+ Add component</button>' +
    '<div id="cfbal" style="margin-top:10px;font-weight:700;color:' + (Math.abs(bal) < 0.001 ? 'var(--ok)' : 'var(--bad)') + '">' + (Math.abs(bal) < 0.001 ? 'Components add up exactly to ' + (Number(r.total) || 0) + '.' : 'Balance remaining: ' + bal + ' - components must add up to the fixed total') + '</div>' +
    '<div id="cfmsg"></div><div class="row" style="gap:8px;margin-top:10px"><button class="btn" id="cfsave" style="margin:0">Save setup</button>' + (has ? '<button class="btn ghost" id="cfdel" style="margin:0;color:var(--bad)">Remove setup</button>' : '') + '</div>' +
    '<div class="muted" style="margin-top:10px">Weight is the share of the fixed total. Entry max is what staff type in; it converts to the weight. Attendance type fills from marked hours. Saved marks and generated results are never changed by editing this setup.</div></div>';
  body.querySelectorAll('[data-cf]').forEach(inp => inp.oninput = () => { const [k, i] = inp.dataset.cf.split('|'); const c = cfgRows.components[Number(i)]; if (k === 'name') c.name = inp.value; else if (k === 'max') c.max = inp.value; else if (k === 'entry_max') c.entry_max = inp.value; else c.type = inp.value; refreshCfgBal(); });
  document.getElementById('cftotal').oninput = e => { cfgRows.total = e.target.value; refreshCfgBal(); };
  document.getElementById('cfcount').onchange = e => { let n = Math.max(1, Math.min(12, parseInt(e.target.value) || 1)); while (cfgRows.components.length < n) cfgRows.components.push({ id: '', name: 'Component ' + (cfgRows.components.length + 1), max: 0, entry_max: '', type: 'manual' }); if (cfgRows.components.length > n) cfgRows.components.length = n; renderCfg(body, d); };
  document.getElementById('cfsplit').onclick = () => { const n = cfgRows.components.length; if (!n) return; const total = Number(cfgRows.total) || 0; const base = Math.floor((total / n) * 100) / 100; cfgRows.components.forEach(c => c.max = base); cfgRows.components[n - 1].max = Math.round((total - base * (n - 1)) * 100) / 100; renderCfg(body, d); };
  document.getElementById('cfconv').oninput = e => { cfgRows.convert_to = e.target.value === '' ? null : Number(e.target.value); };
  document.getElementById('cfadd').onclick = () => { cfgRows.components.push({ id: '', name: 'Component ' + (cfgRows.components.length + 1), max: 0, entry_max: '', type: 'manual' }); renderCfg(body, d); };
  body.querySelectorAll('[data-cfrm]').forEach(b => b.onclick = () => { cfgRows.components.splice(Number(b.dataset.cfrm), 1); renderCfg(body, d); });
  document.getElementById('cfsave').onclick = async () => {
    const msg = document.getElementById('cfmsg');
    const comps = cfgRows.components.map(c => ({ ...(c.id ? { id: c.id } : {}), name: String(c.name).trim(), max: Number(c.max) || 0, ...(c.entry_max ? { entry_max: Number(c.entry_max) } : {}), type: c.type === 'attendance' ? 'attendance' : 'manual' }));
    try { await api('admin/subject-mark-config', { method: 'POST', body: { subject_id: cfgSub, internal_total: Number(cfgRows.total), convert_to: cfgRows.convert_to, components: comps } }); cfgRows = null; msg.innerHTML = '<div class="ok">Saved. Existing marks stay as they are.</div>'; setTimeout(pageSMarkCfg, 700); } catch (e) { msg.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }
  };
  const del = document.getElementById('cfdel');
  if (del) del.onclick = async () => { if (!confirm('Remove this setup? The subject goes back to the default CIA / Assignment columns. Saved marks stay as they are.')) return; try { await api('admin/subject-mark-config?subject_id=' + cfgSub, { method: 'DELETE' }); cfgRows = null; pageSMarkCfg(); } catch (e) { document.getElementById('cfmsg').innerHTML = '<div class="err">' + esc(e.message) + '</div>'; } };
}
function refreshCfgBal() { const el = document.getElementById('cfbal'); if (!el) return; const bal = cfgBalance(); el.style.color = Math.abs(bal) < 0.001 ? 'var(--ok)' : 'var(--bad)'; el.textContent = Math.abs(bal) < 0.001 ? 'Components add up exactly to ' + (Number(cfgRows.total) || 0) + '.' : 'Balance remaining: ' + bal + ' - components must add up to the fixed total'; }

let corrCls = 0;
async function pageSCorrections() {
  loading();
  try {
    const classes = await ensureClasses();
    if (!corrCls && classes.length) corrCls = classes[0].id;
    const list = await api('admin/attendance-corrections');
    const canDecide = rank() >= 3, isStaffRole = USER.role === 'staff';
    let html = hd('Attendance Corrections', canDecide ? 'Review and decide staff requests' : 'Ask the ' + roleLabel() + ' to approve a change');
    if (isStaffRole) {
      html += '<div class="card"><h3 style="margin-top:0">New request</h3><p class="muted" style="margin-top:0">For one entry already marked. After the ' + esc(roleLabel()) + ' approves, you can change that one entry.</p>' +
        '<label>Class</label><select id="crcl">' + classes.map(c => '<option value="' + c.id + '"' + (c.id === corrCls ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select>' +
        '<div class="row" style="gap:10px"><div style="flex:1"><label>Date</label><input id="crd" type="date" value="' + istToday() + '"></div><div style="width:110px"><label>Hour</label><select id="crh">' + Array.from({ length: Math.max(periodCount(), 8) }, (_, i) => i + 1).map(h => '<option value="' + h + '">Hour ' + h + '</option>').join('') + '</select></div></div>' +
        '<button class="btn ghost sm" id="crload">Load marked students</button><div id="crpick"></div></div>';
    }
    html += '<h3 style="margin:14px 4px 8px">' + (canDecide ? 'All requests' : 'My requests') + '</h3><div id="crlist">' + corrListHtml(list.corrections, canDecide) + '</div>';
    $app.innerHTML = html + bnavFor('');
    wireCorrList(canDecide);
    if (isStaffRole) {
      document.getElementById('crcl').onchange = e => { corrCls = parseInt(e.target.value); };
      document.getElementById('crload').onclick = async () => {
        const pick = document.getElementById('crpick');
        pick.innerHTML = '<div class="muted" style="margin-top:8px">Loading...</div>';
        try {
          const r = await api('admin/roster?class_id=' + val('crcl') + '&date=' + val('crd') + '&hour=' + val('crh'));
          const marked = r.students.filter(s => s.status);
          pick.innerHTML = !r.subject ? '<div class="err" style="margin-top:8px">No subject in this slot.</div>' :
            (!marked.length ? '<div class="muted" style="margin-top:8px">Nothing marked for this date and hour yet.</div>' :
              '<label>Student</label><select id="crstu">' + marked.map(s => '<option value="' + s.id + '">' + esc(s.name) + ' (' + esc(s.reg_no) + ') - ' + esc(s.status) + '</option>').join('') + '</select>' +
              field('crwhy', 'Reason', 'text', 'placeholder="Why should this entry change?"') +
              '<div id="crmsg"></div><button class="btn" id="crsend">Send request</button>');
          const send = document.getElementById('crsend');
          if (send) send.onclick = async () => {
            const m = document.getElementById('crmsg');
            try { await api('admin/attendance-corrections', { method: 'POST', body: { student_id: Number(val('crstu')), date: val('crd'), hour: Number(val('crh')), reason: val('crwhy') } }); m.innerHTML = '<div class="ok">Request sent to the ' + esc(roleLabel()) + '.</div>'; setTimeout(pageSCorrections, 800); } catch (e) { m.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }
          };
        } catch (e) { pick.innerHTML = '<div class="err" style="margin-top:8px">' + esc(e.message) + '</div>'; }
      };
    }
  } catch (e) { $app.innerHTML = hd('Attendance Corrections') + errPage(e) + bnavFor(''); }
}
function corrListHtml(rows, canDecide) {
  if (!rows.length) return '<div class="card"><div class="empty">No requests yet.</div></div>';
  const pill = s => s === 'pending' ? '<span class="pill warn">Pending</span>' : s === 'approved' ? '<span class="pill ok">Approved</span>' : s === 'denied' ? '<span class="pill bad">Denied</span>' : '<span class="pill info">Applied</span>';
  return rows.map(c => '<div class="card"><div class="row" style="align-items:flex-start"><div style="flex:1"><b>' + esc(c.student) + '</b> <span class="muted">' + esc(c.reg_no) + ' &middot; ' + esc(c.class_name) + '</span>' +
    '<div class="muted" style="margin-top:4px">' + fmtDate(c.date) + ' &middot; Hour ' + c.hour + (c.subject ? ' &middot; ' + esc(c.subject) : '') + '</div>' +
    (c.reason ? '<div style="margin-top:4px;font-size:13px">' + esc(c.reason) + '</div>' : '') +
    '<div class="muted" style="margin-top:4px">by ' + esc(c.requested_by_name || '') + (c.decided_by_name ? ' &middot; decided by ' + esc(c.decided_by_name) : '') + '</div></div>' + pill(c.status) + '</div>' +
    '<div class="row" style="gap:8px;margin-top:8px" data-row="' + c.id + '">' +
    (canDecide && c.status === 'pending' ? '<button class="btn sm" data-approve="' + c.id + '" style="margin:0">Approve</button><button class="btn ghost sm" data-deny="' + c.id + '" style="margin:0;color:var(--bad)">Deny</button>' : '') +
    ((c.status === 'approved' || (canDecide && c.status !== 'applied')) ? '<select data-newst="' + c.id + '" style="margin:0;flex:1"><option value="present">Present</option><option value="absent">Absent</option><option value="od">On duty</option><option value="leave">Leave</option></select><button class="btn sm" data-apply="' + c.id + '" style="margin:0">Change entry</button>' : '') +
    '</div></div>').join('');
}
function wireCorrList(canDecide) {
  document.querySelectorAll('[data-approve]').forEach(b => b.onclick = async () => { try { await api('admin/attendance-correction-decide', { method: 'POST', body: { id: Number(b.dataset.approve), action: 'approve' } }); pageSCorrections(); } catch (e) { alert(e.message); } });
  document.querySelectorAll('[data-deny]').forEach(b => b.onclick = async () => { try { await api('admin/attendance-correction-decide', { method: 'POST', body: { id: Number(b.dataset.deny), action: 'deny' } }); pageSCorrections(); } catch (e) { alert(e.message); } });
  document.querySelectorAll('[data-apply]').forEach(b => b.onclick = async () => { const st = document.querySelector('[data-newst="' + b.dataset.apply + '"]').value; try { await api('admin/attendance-correct', { method: 'POST', body: { id: Number(b.dataset.apply), status: st } }); pageSCorrections(); } catch (e) { alert(e.message); } });
}

let rangeCls = 0, rangeStu = 0;
async function pageSAttRange() {
  loading();
  try {
    const classes = await ensureClasses();
    if (!rangeCls && classes.length) rangeCls = classes[0].id;
    const studs = await api('admin/students?class_id=' + rangeCls);
    if (!studs.students.some(s => s.id === rangeStu)) rangeStu = studs.students.length ? studs.students[0].id : 0;
    let html = hd('Attendance Search', 'Date-range attendance for one student');
    html += '<div class="card"><label>Class</label><select id="rgcl">' + classes.map(c => '<option value="' + c.id + '"' + (c.id === rangeCls ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select>' +
      '<label>Student</label><select id="rgstu">' + studs.students.map(s => '<option value="' + s.id + '"' + (s.id === rangeStu ? ' selected' : '') + '>' + esc(s.name) + ' (' + esc(s.reg_no) + ')</option>').join('') + '</select>' +
      '<div class="row" style="gap:10px"><div style="flex:1"><label>From</label><input id="rgfrom" type="date" value="' + istToday().slice(0, 8) + '01"></div><div style="flex:1"><label>To</label><input id="rgto" type="date" value="' + istToday() + '"></div></div>' +
      '<button class="btn" id="rggo">Search</button></div><div id="rngout"></div>';
    $app.innerHTML = html + bnavFor('');
    document.getElementById('rgcl').onchange = e => { rangeCls = parseInt(e.target.value); rangeStu = 0; pageSAttRange(); };
    document.getElementById('rgstu').onchange = e => { rangeStu = parseInt(e.target.value); };
    document.getElementById('rggo').onclick = async () => {
      const out = document.getElementById('rngout');
      out.innerHTML = '<div class="muted">Loading...</div>';
      try {
        const r = await api('admin/attendance-range?student_id=' + val('rgstu') + '&from=' + val('rgfrom') + '&to=' + val('rgto'));
        const rulePill = r.rule ? (r.rule === 'Redo' ? '<span class="pill bad">Redo</span>' : '<span class="pill warn">Continuation</span>') : '';
        out.innerHTML = '<div class="card"><h3 style="margin-top:0">' + esc(r.student.name) + ' <span class="muted" style="font-weight:400">' + esc(r.student.class_name) + '</span> ' + rulePill + '</h3>' +
          '<div class="stat3"><div><b>' + (r.pct === null ? '--' : r.pct + '%') + '</b><span>ATTENDANCE</span></div><div><b>' + r.present + '</b><span>PRESENT HRS</span></div><div><b>' + r.total + '</b><span>MARKED HRS</span></div></div>' +
          '<div class="muted">' + esc(r.basis) + (r.thresholds.continuation_below ? ' &middot; limits set by ' + esc(roleLabel()) + ': below ' + r.thresholds.continuation_below + '% continuation' + (r.thresholds.redo_below ? ', below ' + r.thresholds.redo_below + '% redo' : '') : '') + '</div></div>' +
          (r.subjects.length ? '<div class="card"><h3>Subject-wise (hours)</h3><div class="tblwrap rt"><table class="mg rt"><thead><tr><th class="nm">Subject</th><th>Present</th><th>Marked</th><th>% of marked</th></tr></thead><tbody>' + r.subjects.map(x => '<tr><td class="nm"><b>' + esc(x.subject) + '</b> <span class="muted">' + esc(x.code) + '</span></td><td data-label="Present">' + x.present + '</td><td data-label="Marked">' + x.total + '</td><td data-label="% of marked"><b>' + (x.pct === null ? '--' : x.pct + '%') + '</b></td></tr>').join('') + '</tbody></table></div></div>' : '<div class="card"><div class="empty">No marked attendance in this range.</div></div>') +
          (r.days.length ? '<div class="card"><h3>Day-wise (same hours, grouped by date)</h3><div class="tblwrap rt"><table class="mg rt"><thead><tr><th class="nm">Date</th><th>Present</th><th>Marked</th><th>% of marked</th></tr></thead><tbody>' + r.days.map(x => '<tr><td class="nm">' + fmtDate(x.date) + '</td><td data-label="Present">' + x.present + '</td><td data-label="Marked">' + x.total + '</td><td data-label="% of marked"><b>' + (x.pct === null ? '--' : x.pct + '%') + '</b></td></tr>').join('') + '</tbody></table></div></div>' : '');
      } catch (e) { out.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }
    };
  } catch (e) { $app.innerHTML = hd('Attendance Search') + errPage(e) + bnavFor(''); }
}

let repCls = 0;
async function pageSReports() {
  loading();
  try {
    const classes = await ensureClasses();
    if (!repCls && classes.length) repCls = classes[0].id;
    let html = hd('Reports', 'Print-ready Excel and PDF with filters');
    html += '<div class="card"><div class="row" style="gap:10px"><div style="flex:1"><label>Report</label><select id="rpkind"><option value="attendance">Attendance</option><option value="marks">Marks</option></select></div>' +
      '<div style="flex:1"><label>Format</label><select id="rpfmt"><option value="xlsx">Excel (.xlsx)</option><option value="pdf">PDF</option></select></div></div>' +
      '<label>Class</label><select id="rpcl"><option value="">All my classes</option>' + classes.map(c => '<option value="' + c.id + '"' + (c.id === repCls ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select>' +
      '<div class="row" style="gap:10px"><div style="flex:1"><label>Semester</label><input id="rpsem" type="number" min="1" max="12" placeholder="Any"></div><div style="flex:1"><label>Year</label><input id="rpyr" type="number" min="1" max="6" placeholder="Any"></div></div>' +
      field('rpcode', 'Subject code', 'text', 'placeholder="e.g. CS101 (optional)"') +
      field('rpreg', 'Register number', 'text', 'placeholder="Optional"') +
      field('rpname', 'Student name', 'text', 'placeholder="Optional"') +
      '<div id="rpmsg"></div><button class="btn" id="rpgo">Download report</button></div>' +
      '<div class="card muted">Attendance report: one sheet per class with subject-wise and overall percentages of marked hours. Marks report: one section per subject with each component column and the internal total. Percentages count marked hours only; unmarked entries stay separate.</div>';
    $app.innerHTML = html + bnavFor('');
    document.getElementById('rpcl').onchange = e => { repCls = parseInt(e.target.value) || 0; };
    document.getElementById('rpgo').onclick = async () => {
      const m = document.getElementById('rpmsg'); m.innerHTML = '<div class="muted">Preparing...</div>';
      const qs = ['kind=' + val('rpkind'), 'format=' + val('rpfmt')];
      if (val('rpcl')) qs.push('class_id=' + val('rpcl'));
      if (val('rpsem')) qs.push('semester=' + val('rpsem'));
      if (val('rpyr')) qs.push('year=' + val('rpyr'));
      if (val('rpcode')) qs.push('code=' + encodeURIComponent(val('rpcode')));
      if (val('rpreg')) qs.push('reg_no=' + encodeURIComponent(val('rpreg')));
      if (val('rpname')) qs.push('name=' + encodeURIComponent(val('rpname')));
      try {
        const res = await fetch('/api/admin/report?' + qs.join('&'), { headers: { Authorization: 'Bearer ' + TOKEN } });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Report failed');
        const blob = await res.blob(), url = URL.createObjectURL(blob), a = document.createElement('a');
        a.href = url; a.download = 'report-' + val('rpkind') + '.' + val('rpfmt'); document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000); m.innerHTML = '<div class="ok">Downloaded.</div>';
      } catch (e) { m.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }
    };
  } catch (e) { $app.innerHTML = hd('Reports') + errPage(e) + bnavFor(''); }
}

window.addEventListener('hashchange',route);
setTimeout(()=>{const sp=document.getElementById('splash');if(sp){sp.style.pointerEvents='none';sp.style.opacity='0';setTimeout(()=>sp.remove(),550);}},1600);
route();


/* Accessibility pass: give form fields their visible label as an accessible name, and make scrollable tables keyboard-reachable.
   Runs after every re-render (throttled to one frame) and only touches elements that still have no name. */
(function () {
  var pending = false;
  function nameFields(root) {
    var els = root.querySelectorAll('select,input:not([type=hidden]):not([type=checkbox]):not([type=radio]),textarea,.tblwrap');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.classList.contains('tblwrap')) {
        if (!el.hasAttribute('tabindex')) { el.setAttribute('tabindex', '0'); el.setAttribute('role', 'region'); el.setAttribute('aria-label', 'Scrollable table'); }
        continue;
      }
      if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.closest('label')) continue;
      if (el.id && root.querySelector('label[for="' + el.id.replace(/"/g, '') + '"]')) continue;
      var p = el.previousElementSibling, txt = '';
      if (p && p.tagName === 'LABEL') txt = (p.textContent || '').trim();
      if (!txt) txt = (el.getAttribute('placeholder') || el.getAttribute('title') || '').trim();
      if (txt) el.setAttribute('aria-label', txt);
    }
  }
  function schedule() { if (pending) return; pending = true; requestAnimationFrame(function () { pending = false; nameFields(document); }); }
  if (window.MutationObserver) new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
  schedule();
})();
