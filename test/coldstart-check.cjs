// Cold-start simulation: fresh fixture instance; first action after login is the bulk attendance POST.
const BASE = 'http://localhost:4310';
(async () => {
  const login = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile: '9000000004', password: 'Pass@123' }) });
  const lj = await login.json();
  if (!lj.token) { console.log('COLD START: login failed'); process.exit(1); }
  const H = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + lj.token };
  const stu = await (await fetch(BASE + '/api/admin/students?class_id=1', { headers: H })).json();
  const rows = Array.isArray(stu) ? stu : stu.students;
  // hour 1 of weekday matching today's fixture day order; fixture seeds all weekdays, hour 1 exists
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const t0 = Date.now();
  const res = await fetch(BASE + '/api/admin/attendance', { method: 'POST', headers: H, body: JSON.stringify({ class_id: 1, date: today, hour: 1, records: rows.map(r => ({ student_id: r.id, status: 'present' })) }) });
  const j = await res.json();
  console.log('COLD START bulk POST (first write on fresh instance):', res.status, JSON.stringify(j), 'in', Date.now() - t0, 'ms');
  process.exit(res.status === 200 && j.saved === rows.length ? 0 : 1);
})().catch(e => { console.log('FATAL', e.message); process.exit(1); });
