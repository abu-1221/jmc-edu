// Local test server: real api/index.js handler on an embedded PostgreSQL (PGlite) + the real public/ files.
const Module = require('module'); const path = require('path'); const fs = require('fs'); const http = require('http'); const crypto = require('crypto');
process.env.JWT_SECRET = 'test-secret'; process.env.DATABASE_URL = 'postgres://x';
const { PGlite } = require('@electric-sql/pglite');
const root = path.join(__dirname, '..');
let db;
function shim(strings, ...vals) { if (typeof strings === 'string') return db.query(strings, vals[0] || []).then(r => r.rows); let t = strings[0]; for (let i = 0; i < vals.length; i++) t += '$' + (i + 1) + strings[i + 1]; return db.query(t, vals).then(r => r.rows); }
const _shimOrig = shim;
const origLoad = Module._load;
Module._load = function (req, ...a) { if (req === '@neondatabase/serverless') return { neon: () => shim }; return origLoad.call(this, req, ...a); };
const hash = (pw) => { const salt = crypto.randomBytes(16).toString('hex'); return 's1$' + salt + '$' + crypto.scryptSync(String(pw), salt, 64).toString('hex'); };
async function init() {
  db = new PGlite();
  const lines = fs.readFileSync(path.join(root, 'database-schema.sql'), 'utf8').split('\n');
  const stm = []; let cur = ''; for (const l of lines) { if (l.startsWith('--')) continue; cur += l + '\n'; if (l.trim().endsWith(';')) { stm.push(cur); cur = ''; } }
  const rank = (t) => (t = t.trim(), /^CREATE TABLE/.test(t)) ? 0 : /PRIMARY KEY|UNIQUE/.test(t) ? 1 : /FOREIGN KEY/.test(t) ? 2 : 3;
  stm.sort((a, b) => rank(a) - rank(b)); for (const t of stm) await db.exec(t);
  const q = (t, p) => db.query(t, p);
  for (const [k, v] of Object.entries({ cia_weight: 15, assignment_weight: 6, attendance_weight: 3, library_weight: 1, cia_raw_max: 75, cia_pass: 35, internal_pass: 10, external_pass: 30, external_max: 75 })) await q('INSERT INTO app_settings(key,value) VALUES($1,$2)', [k, String(v)]);
  await q("INSERT INTO departments(name) VALUES ('Computer Science'),('Commerce')");
  await q("INSERT INTO classes(name,semester,department_id) VALUES ('I MSc CS',1,1),('I BCom',1,2)");
  for (let i = 1; i <= 10; i++) await q('INSERT INTO classes(name,semester,department_id) VALUES($1,1,1)', ['ImpTest ' + i]);
  const users = [['9000000001', 'student', 'Stu One'], ['9000000002', 'staff', 'Staff Ravi'], ['9000000003', 'incharge', 'Incharge Com'], ['9000000004', 'admin', 'Admin Aziz'], ['9000000005', 'superadmin', 'Super Boss'], ['9000000006', 'staff', 'Staff Meena'], ['9000000007', 'student', 'Stu Two']];
  for (const [m, r, n] of users) await q('INSERT INTO users(mobile,password_hash,role,name) VALUES($1,$2,$3,$4)', [m, hash('Pass@123'), r, n]);
  await q("INSERT INTO staff_profiles(user_id,title,department_id) VALUES (3,'HOD',2)");
  const names = ['Stu One', 'Stu Two', 'Anand', 'Bala', 'Chitra', 'Dev', 'Esha', 'Farook'];
  for (let i = 0; i < names.length; i++) await q('INSERT INTO students(user_id,class_id,reg_no,roll_no,name) VALUES($1,1,$2,$3,$4)', [i === 0 ? 1 : i === 1 ? 7 : null, '99SEED0' + (i + 1), '99SEED9' + (i + 1), names[i]]);
  for (let i = 0; i < 3; i++) await q('INSERT INTO students(class_id,reg_no,roll_no,name) VALUES(2,$1,$2,$3)', ['99SEDC0' + (i + 1), '99SEDC9' + (i + 1), 'Com ' + (i + 1)]);
  await q("INSERT INTO subjects(class_id,name,code) VALUES (1,'Data Structures','CS101'),(1,'Algorithms','CS102'),(1,'Legacy Maths','CS103'),(2,'Accounts','BC101')");
  await q("INSERT INTO subject_details(subject_id,staff_user_id,syllabus) VALUES (1,2,''),(2,2,''),(3,2,''),(4,6,'')");
  for (let w = 1; w <= 7; w++) for (let h = 1; h <= 5; h++) await q('INSERT INTO timetable(class_id,weekday,hour,subject_id) VALUES(1,$1,$2,$3)', [w, h, ((h - 1) % 3) + 1]);
  // legacy marks (before v18 exists): subject 3 complete (all core, all 8 students), subject 2 only CIA-1
  const core = [['Internal Assessment 1', 75, 60], ['Internal Assessment 2', 75, 50], ['Assignment 1', 3, 3], ['Assignment 2', 3, 2], ['Library', 1, 1]];
  for (let s = 1; s <= 8; s++) { for (const [a, mx, v] of core) await q('INSERT INTO marks(student_id,subject_id,assessment,marks_obtained,max_marks) VALUES($1,3,$2,$3,$4)', [s, a, v, mx]); await q("INSERT INTO marks(student_id,subject_id,assessment,marks_obtained,max_marks) VALUES($1,2,'Internal Assessment 1',40,75)", [s]); }
  for (let s = 1; s <= 8; s++) for (let d = 1; d <= 4; d++) await q("INSERT INTO attendance(student_id,subject_id,date,hour,status) VALUES($1,3,$2,1,$3)", [s, '2026-09-0' + d, d === 4 && s % 2 ? 'absent' : 'present']);
  const handler = require(path.join(root, 'api', 'index.js'));
  const mime = { '.html': 'text/html', '.png': 'image/png', '.apk': 'application/octet-stream', '.js': 'text/javascript', '.css': 'text/css' };
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname.startsWith('/api/')) {
      req.query = Object.fromEntries(u.searchParams); req.query.path = u.pathname.slice(5);
      Object.defineProperty(req, 'query', { value: req.query, writable: true });
      return handler(req, res).catch(e => { console.error('HANDLER ERR', e); res.statusCode = 500; res.end('{}'); });
    }
    const f = path.join(root, 'public', u.pathname === '/' ? 'index.html' : u.pathname);
    if (!f.startsWith(path.join(root, 'public')) || !fs.existsSync(f)) { res.statusCode = 404; return res.end('nf'); }
    res.setHeader('Content-Type', mime[path.extname(f)] || 'text/plain'); res.setHeader('Content-Security-Policy', CSP); res.end(fs.readFileSync(f));
  });
  return new Promise(ok => server.listen(Number(process.env.PORT || 4310), () => ok({ server, db })));
}
module.exports = { init };
if (require.main === module) init().then(() => console.log('listening ' + (process.env.PORT || 4310)));

