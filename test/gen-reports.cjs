// Populate configured + legacy data across two classes, then download reports.
const { init } = require('./server.cjs'); const fs = require('fs');
(async () => {
  process.env.PORT = 0; const { server, db } = await init(); const base = 'http://127.0.0.1:' + server.address().port;
  const tk = async (m) => (await (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile: m, password: 'Pass@123' }) })).json()).token;
  const adm = await tk('9000000004');
  const api = async (path, body, method) => {
    const r = await fetch(base + '/api/' + path, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adm }, body: body ? JSON.stringify(body) : undefined });
    if (!r.ok) throw new Error(path + ' -> ' + r.status + ' ' + (await r.text())); return r.json();
  };
  const ids1 = (await db.query('SELECT id FROM students WHERE class_id=1 ORDER BY id')).rows.map(r => r.id);
  const ids2 = (await db.query('SELECT id FROM students WHERE class_id=2 ORDER BY id')).rows.map(r => r.id);
  // long-named subject in class 2 (legacy flow)
  await db.query("UPDATE subjects SET name='Fundamentals of Financial Accounting and Corporate Reporting' WHERE id=4");
  const longId = 4;
  // legacy sheets for the long-named subject
  for (const [a, mx, mk] of [['Internal Assessment 1', 75, 58], ['Internal Assessment 2', 75, 64], ['Assignment 1', 3, 2], ['Assignment 2', 3, 3], ['Library', 1, 1]])
    await api('admin/marksheet', { subject_id: longId, assessment: a, action: 'lock', records: ids2.map((id, i) => ({ student_id: id, marks: Math.max(0, mk - i) })) }).catch(e => console.log('skip', a, e.message));
  await db.query("INSERT INTO attendance(student_id,subject_id,date,hour,status) SELECT id,$1,'2026-10-27',1,CASE WHEN (id % 3)=0 THEN 'absent' ELSE 'present' END FROM students WHERE class_id=2", [longId]);
  await db.query("INSERT INTO attendance(student_id,subject_id,date,hour,status) SELECT id,$1,'2026-10-28',2,'present' FROM students WHERE class_id=2", [longId]);
  // long student names + enough rows to force multipage, AFTER sheet locks so lock completeness is unaffected
  await db.query("INSERT INTO students(class_id,reg_no,roll_no,name) SELECT 2,'99SECL0'||g,'99SECL9'||g,(ARRAY['Rajalakshmi Venkatasubramanian','Krishnamurthy Ananthanarayanan','Sivagami Chandrasekaran','Muthulakshmi Ramasubbu','Dhanalakshmi Periyasamy'])[1+(g % 5)]||' '||g FROM generate_series(1,35) g");
  await db.query("INSERT INTO attendance(student_id,subject_id,date,hour,status) SELECT id,$1,'2026-10-30',3,CASE WHEN (id % 5)=0 THEN 'absent' ELSE 'present' END FROM students WHERE class_id=2", [longId]);
  // configured subject 2 (Algorithms, class 1): save sample config with convert 75, lock component sheets, submit
  const cfg = await api('admin/subject-mark-config?subject_id=2');
  const s = cfg.config || cfg.sample;
  await api('admin/subject-mark-config', { subject_id: 2, internal_total: s.total !== undefined ? s.total : s.internal_total, convert_to: 75, components: s.components.map(c => ({ id: c.id, name: c.name, max: c.max, entry_max: c.entry_max || undefined, type: c.type || 'manual' })) });
  for (const c of s.components) {
    if (c.type === 'attendance') continue;
    await api('admin/marksheet', { subject_id: 2, assessment: c.id, action: 'lock', records: ids1.map((id, i) => ({ student_id: id, marks: Math.round((c.entry_max || c.max) * (0.55 + (i % 5) * 0.1)) })) }).catch(e => console.log('skip cfg', c.id, e.message));
  }
  await db.query("INSERT INTO attendance(student_id,subject_id,date,hour,status) SELECT id,2,'2026-10-26',1,CASE WHEN (id % 4)=0 THEN 'absent' ELSE 'present' END FROM students WHERE class_id=1");
  await db.query("INSERT INTO attendance(student_id,subject_id,date,hour,status) SELECT id,2,'2026-10-29',3,'present' FROM students WHERE class_id=1");
  await api('admin/subject-submit', { subject_id: 2, action: 'submit', confirm_attendance: true });
  const dl = async (kind, format, out) => {
    const r = await fetch(base + '/api/admin/report?kind=' + kind + '&format=' + format, { headers: { Authorization: 'Bearer ' + adm } });
    if (!r.ok) throw new Error(kind + '/' + format + ' -> ' + r.status + ' ' + (await r.text()));
    fs.writeFileSync(out, Buffer.from(await r.arrayBuffer())); console.log('saved', out, fs.statSync(out).size);
  };
  await dl('marks', 'xlsx', '/tmp/r2-marks.xlsx'); await dl('marks', 'pdf', '/tmp/r3-marks-api.pdf');
  await dl('attendance', 'xlsx', '/tmp/r2-att.xlsx'); await dl('attendance', 'pdf', '/tmp/r3-att-api.pdf');
  server.close(); process.exit(0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
