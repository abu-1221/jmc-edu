const crypto = require('crypto');
const { neon } = require('@neondatabase/serverless');

const SECRET = process.env.JWT_SECRET;
if (!SECRET) throw new Error('JWT_SECRET is required');
let _sql = null;
function db() {
  if (!_sql) _sql = neon(process.env.DATABASE_URL);
  return _sql;
}

/* One bounded retry for transient Neon proxy/driver failures (e.g. "Database request failed"
   from the Neon HTTP proxy). Only safe for idempotent statements; applied to v16's required
   ALTER and the attendance write path, whose inserts are ON CONFLICT upserts. */
function isTransientDbError(e) {
  const m = String((e && e.message) || e || '');
  return /database request failed|fetch failed|error connecting to database|connection terminated|connection reset|socket hang up|etimedout|econnreset|statement timeout/i.test(m);
}
async function dbRetry(fn) {
  try { return await fn(); } catch (e) {
    if (!isTransientDbError(e)) throw e;
    await new Promise(r => setTimeout(r, 400));
    return await fn();
  }
}

/* ---------- auth helpers ---------- */
function signToken(payload) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + 1000 * 60 * 60 * 24 * 30 })).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return body + '.' + sig;
}
function verifyToken(t) {
  if (!t) return null;
  const i = t.lastIndexOf('.');
  if (i < 0) return null;
  const body = t.slice(0, i), sig = t.slice(i + 1);
  const expect = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  if (sig.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!p.exp || p.exp < Date.now()) return null;
    return p;
  } catch (e) { return null; }
}
function auth(req) {
  const h = req.headers['authorization'] || req.headers['Authorization'] || '';
  return verifyToken(h.replace(/^Bearer\s+/i, ''));
}
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return 's1$' + salt + '$' + crypto.scryptSync(String(pw), salt, 64).toString('hex');
}
function verifyPassword(pw, stored) {
  try {
    const parts = String(stored).split('$');
    if (parts.length !== 3 || parts[0] !== 's1') return false;
    const cand = crypto.scryptSync(String(pw), parts[1], 64).toString('hex');
    return crypto.timingSafeEqual(Buffer.from(parts[2], 'hex'), Buffer.from(cand, 'hex'));
  } catch (e) { return false; }
}

/* ---------- http helpers ---------- */
function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1600000) req.destroy(); });
    req.on('end', () => {
      try { resolve(data ? JSON.parse(data) : {}); } catch (e) { resolve({}); }
    });
    req.on('error', () => resolve({}));
  });
}
/* ---------- v18: marks workflow (lock / unlock / submit) ---------- */
const ASSESS = [
  { key: 'Internal Assessment 1', short: 'CIA-1', max: 75, core: true },
  { key: 'Internal Assessment 2', short: 'CIA-2', max: 75, core: true },
  { key: 'Assignment 1', short: 'Assign-1', max: 3, core: true },
  { key: 'Assignment 2', short: 'Assign-2', max: 3, core: true },
  { key: 'Library', short: 'Library', max: 1, core: true },
  { key: 'Practical', short: 'Practical', max: null, core: false },
  { key: 'Model Exam', short: 'Model', max: null, core: false }
];
const ASSESS_KEYS = ASSESS.map(a => a.key);
const CORE_KEYS = ASSESS.filter(a => a.core).map(a => a.key);
async function v18(sql) {
  if (global._v18) return global._v18;
  global._v18 = (async () => {
    await sql`CREATE TABLE IF NOT EXISTS mark_sheets (subject_id INT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE, assessment VARCHAR(40) NOT NULL, status TEXT NOT NULL DEFAULT 'open', max_marks INT, locked_by INT, locked_at TIMESTAMPTZ, request_reason TEXT, requested_by INT, requested_at TIMESTAMPTZ, granted_by INT, granted_at TIMESTAMPTZ, note TEXT, PRIMARY KEY (subject_id, assessment))`;
    await sql`CREATE TABLE IF NOT EXISTS mark_sheet_log (id SERIAL PRIMARY KEY, subject_id INT, assessment VARCHAR(40), action TEXT NOT NULL, by_user INT, note TEXT, at TIMESTAMPTZ NOT NULL DEFAULT now())`;
    await sql`CREATE TABLE IF NOT EXISTS subject_submissions (subject_id INT PRIMARY KEY REFERENCES subjects(id) ON DELETE CASCADE, status TEXT NOT NULL DEFAULT 'open', submitted_by INT, submitted_at TIMESTAMPTZ, att_snapshot JSONB, note TEXT)`;
    await sql`CREATE TABLE IF NOT EXISTS app_meta (k TEXT PRIMARY KEY, v TEXT)`;
    await sql`CREATE INDEX IF NOT EXISTS idx_msl_subject ON mark_sheet_log(subject_id, at DESC)`;
    const done = await sql`SELECT 1 FROM app_meta WHERE k='v18_backfill'`;
    if (!done.length) {
      /* keep every mark that already exists visible: existing sheets become locked, complete subjects become submitted */
      await sql`INSERT INTO mark_sheets(subject_id,assessment,status,max_marks,locked_at,note) SELECT subject_id,assessment,'locked',MAX(max_marks),now(),'Existing marks locked when the new marks workflow started' FROM marks WHERE subject_id IS NOT NULL GROUP BY subject_id,assessment ON CONFLICT (subject_id,assessment) DO NOTHING`;
      await sql`INSERT INTO subject_submissions(subject_id,status,submitted_at,note) SELECT sb.id,'submitted',now(),'Existing complete subject marked submitted when the new marks workflow started' FROM subjects sb WHERE (SELECT COUNT(*) FROM students st WHERE st.class_id=sb.class_id) > 0 AND NOT EXISTS (SELECT 1 FROM (VALUES ('Internal Assessment 1'),('Internal Assessment 2'),('Assignment 1'),('Assignment 2'),('Library')) AS k(a) WHERE (SELECT COUNT(*) FROM marks m JOIN students st ON st.id=m.student_id WHERE m.subject_id=sb.id AND m.assessment=k.a AND st.class_id=sb.class_id) < (SELECT COUNT(*) FROM students st2 WHERE st2.class_id=sb.class_id)) ON CONFLICT (subject_id) DO NOTHING`;
      await sql`INSERT INTO app_meta(k,v) VALUES('v18_backfill',now()::text) ON CONFLICT (k) DO NOTHING`;
    }
  })().catch(e => { global._v18 = null; throw e; });
  return global._v18;
}
function r2(x) { return Math.round(x * 100) / 100; }
/* one place for the internal-mark maths (used by student results, staff preview, consolidated view) */
function scoreSubject(cfg, mm, aa) {
  const cia1 = mm['Internal Assessment 1'], cia2 = mm['Internal Assessment 2'];
  const ciaComplete = !!(cia1 && cia2 && cia1.max === cfg.cia_raw_max && cia2.max === cfg.cia_raw_max);
  const ciaScore = ciaComplete ? r2((cia1.score / cia1.max + cia2.score / cia2.max) * (cfg.cia_weight / 2)) : null;
  const ciaPass1 = cia1 ? (cia1.max === cfg.cia_raw_max ? cia1.score >= cfg.cia_pass : null) : null;
  const ciaPass2 = cia2 ? (cia2.max === cfg.cia_raw_max ? cia2.score >= cfg.cia_pass : null) : null;
  const as1 = mm['Assignment 1'], as2 = mm['Assignment 2'];
  const assignmentsComplete = !!(as1 && as2 && as1.max === 3 && as2.max === 3);
  const assignmentScore = assignmentsComplete ? ((as1.score / as1.max + as2.score / as2.max) / 2) * cfg.assignment_weight : null;
  const attendanceScore = aa && aa.total ? r2((aa.present / aa.total) * cfg.attendance_weight) : null;
  const lib = mm['Library'];
  const libraryScore = lib && lib.max === 1 ? r2((lib.score / lib.max) * cfg.library_weight) : null;
  const internal = ciaScore !== null && assignmentScore !== null && attendanceScore !== null && libraryScore !== null ? r2(ciaScore + assignmentScore + attendanceScore + libraryScore) : null;
  return { ciaScore, ciaPass1, ciaPass2, assignmentScore, attendanceScore, libraryScore, internal };
}
/* ---------- minimal .xlsx writer (no extra package, free) ---------- */
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC_T[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zipFiles(files) {
  const zlib = require('zlib'); const parts = [], central = []; let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.name), raw = Buffer.from(f.data), comp = zlib.deflateRawSync(raw), crc = crc32(raw);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8); h.writeUInt16LE(0, 10); h.writeUInt16LE(0x21, 12);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(name.length, 26); h.writeUInt16LE(0, 28);
    parts.push(h, name, comp);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10); c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(off, 42);
    central.push(c, name); off += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}
const xe = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function colName(i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
/* sheets: [{name, rows:[[cell,...]], widths:[..], headerRow:n(0-based, styled), titleRows:[0..]}] */
function makeXlsx(sheets) {
  const used = new Set();
  const names = sheets.map((s, i) => { let n = String(s.name || 'Sheet' + (i + 1)).replace(/[\[\]:*?\/\\]/g, ' ').trim().slice(0, 31) || 'Sheet' + (i + 1); while (used.has(n.toLowerCase())) n = n.slice(0, 28) + '_' + i; used.add(n.toLowerCase()); return n; });
  const sheetXml = sheets.map(s => {
    const cols = (s.widths || []).map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>').join('');
    const rows = s.rows.map((row, r) => {
      const style = (s.titleRows || []).includes(r) ? 2 : r === s.headerRow ? 1 : 0;
      const cells = row.map((v, c) => {
        if (v === null || v === undefined || v === '') return style ? '<c r="' + colName(c) + (r + 1) + '" s="' + style + '"/>' : '';
        const ref = colName(c) + (r + 1);
        if (typeof v === 'number' && isFinite(v)) return '<c r="' + ref + '"' + (style ? ' s="' + style + '"' : '') + '><v>' + v + '</v></c>';
        return '<c r="' + ref + '" t="inlineStr"' + (style ? ' s="' + style + '"' : '') + '><is><t xml:space="preserve">' + xe(v) + '</t></is></c>';
      }).join('');
      return '<row r="' + (r + 1) + '">' + cells + '</row>';
    }).join('');
    const pane = s.headerRow !== undefined && s.headerRow !== null ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="' + (s.headerRow + 1) + '" topLeftCell="A' + (s.headerRow + 2) + '" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '';
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' + pane + (cols ? '<cols>' + cols + '</cols>' : '') + '<sheetData>' + rows + '</sheetData></worksheet>';
  });
  const files = [
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + sheets.map((s, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + names.map((n, i) => '<sheet name="' + xe(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map((s, i) => '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') + '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
    { name: 'xl/styles.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF5B5BD6"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>' }
  ];
  sheetXml.forEach((x, i) => files.push({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: x }));
  return zipFiles(files);
}
const FULL_DATE = (d) => new Date(d).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
async function computeInternal(sql,sid,cid){
  const [subs,marks,att,results,cfgRows,sheets,subm]=await Promise.all([
    sql`SELECT id,name,code FROM subjects WHERE class_id=${cid} ORDER BY name`,
    sql`SELECT subject_id,assessment,marks_obtained,max_marks FROM marks WHERE student_id=${sid}`,
    sql`SELECT subject_id,COUNT(*) FILTER(WHERE status='present')::int AS present,COUNT(*)::int AS total FROM attendance WHERE student_id=${sid} GROUP BY subject_id`,
    sql`SELECT subject_id,external_marks,published FROM semester_results WHERE student_id=${sid}`,
    sql`SELECT key,value FROM app_settings WHERE key IN ('cia_weight','assignment_weight','attendance_weight','library_weight','cia_raw_max','cia_pass','internal_pass','external_pass','external_max')`,
    sql`SELECT subject_id,assessment,status FROM mark_sheets WHERE subject_id IN (SELECT id FROM subjects WHERE class_id=${cid})`,
    sql`SELECT subject_id,status,att_snapshot FROM subject_submissions WHERE subject_id IN (SELECT id FROM subjects WHERE class_id=${cid})`
  ]);
  const cfg=Object.fromEntries(cfgRows.map(r=>[r.key,Number(r.value)]));
  const bySub=subs.map(s=>{
    /* a student only sees marks from sheets staff have saved and locked */
    const visible=new Set(sheets.filter(x=>x.subject_id===s.id&&(x.status==='locked'||x.status==='unlocked')).map(x=>x.assessment));
    const mm=Object.fromEntries(marks.filter(m=>m.subject_id===s.id&&visible.has(m.assessment)).map(m=>[m.assessment,{score:Number(m.marks_obtained),max:m.max_marks}]));
    const sm=subm.find(x=>x.subject_id===s.id);
    const submitted=!!(sm&&sm.status==='submitted');
    let aa=att.find(a=>a.subject_id===s.id)||{present:0,total:0};
    if(submitted&&sm.att_snapshot&&sm.att_snapshot[String(sid)])aa=sm.att_snapshot[String(sid)];
    const rr=results.find(r=>r.subject_id===s.id);
    const sc=scoreSubject(cfg,mm,aa);
    /* final result is generated only after staff submit the subject */
    const attendanceScore=submitted?sc.attendanceScore:null;
    const internal=submitted?sc.internal:null;
    const external=rr&&rr.published&&rr.external_marks!==null?Number(rr.external_marks):null;
    return {...s,marks:mm,attendance:aa,ciaScore:sc.ciaScore,ciaPass1:sc.ciaPass1,ciaPass2:sc.ciaPass2,assignmentScore:sc.assignmentScore,attendanceScore,libraryScore:sc.libraryScore,internal,external,submitted,
      combined:internal===null||external===null?null:Math.round((internal+external)*100)/100,
      pass:internal===null||external===null?null:internal>=cfg.internal_pass&&external>=cfg.external_pass};
  });return {subjects:bySub,settings:cfg};
}

async function buildConsolidated(sql, cid) {
  const [cls, subjects, students, marks, att, shRows, subm] = await Promise.all([
    sql`SELECT c.id,c.name,c.semester,d.name AS department FROM classes c LEFT JOIN departments d ON d.id=c.department_id WHERE c.id=${cid}`,
    sql`SELECT id,name,code FROM subjects WHERE class_id=${cid} ORDER BY name`,
    sql`SELECT id,name,reg_no,roll_no FROM students WHERE class_id=${cid} ORDER BY roll_no NULLS LAST,name`,
    sql`SELECT m.student_id,m.subject_id,m.assessment,m.marks_obtained,m.max_marks FROM marks m JOIN subjects sb ON sb.id=m.subject_id WHERE sb.class_id=${cid}`,
    sql`SELECT a.student_id,a.subject_id,COUNT(*) FILTER (WHERE a.status='present')::int AS present,COUNT(*)::int AS total FROM attendance a JOIN subjects sb ON sb.id=a.subject_id WHERE sb.class_id=${cid} GROUP BY a.student_id,a.subject_id`,
    sql`SELECT ms.subject_id,ms.assessment,ms.status,ms.request_reason FROM mark_sheets ms JOIN subjects sb ON sb.id=ms.subject_id WHERE sb.class_id=${cid}`,
    sql`SELECT ss.subject_id,ss.status,ss.submitted_at,ss.att_snapshot FROM subject_submissions ss JOIN subjects sb ON sb.id=ss.subject_id WHERE sb.class_id=${cid}`
  ]);
  if (!cls.length) return null;
  const cfgRows = await sql`SELECT key,value FROM app_settings WHERE key IN ('cia_weight','assignment_weight','attendance_weight','library_weight','cia_raw_max','cia_pass','internal_pass','external_pass','external_max')`;
  const cfg = Object.fromEntries(cfgRows.map(r => [r.key, Number(r.value)]));
  const subjOut = subjects.map(s => {
    const sheets = {}; ASSESS_KEYS.forEach(k => { const r = shRows.find(x => x.subject_id === s.id && x.assessment === k); sheets[k] = r ? { status: r.status, requested: !!r.request_reason } : { status: 'open', requested: false }; });
    const sm = subm.find(x => x.subject_id === s.id);
    return { ...s, sheets, submitted: !!(sm && sm.status === 'submitted'), submitted_at: sm ? sm.submitted_at : null };
  });
  const stuOut = students.map(st => {
    const per = {}; let pr = 0, tt = 0;
    subjOut.forEach(s => {
      const mm = {}, raw = {};
      marks.filter(m => m.student_id === st.id && m.subject_id === s.id).forEach(m => { mm[m.assessment] = { score: Number(m.marks_obtained), max: m.max_marks }; raw[m.assessment] = Number(m.marks_obtained); });
      const sm = subm.find(x => x.subject_id === s.id);
      let aa = att.find(a => a.student_id === st.id && a.subject_id === s.id) || { present: 0, total: 0 };
      const live = aa;
      if (s.submitted && sm && sm.att_snapshot && sm.att_snapshot[String(st.id)]) aa = sm.att_snapshot[String(st.id)];
      const sc = scoreSubject(cfg, mm, aa);
      pr += live.present; tt += live.total;
      per[s.id] = { marks: raw, att: { present: aa.present, total: aa.total }, internal: sc.internal, final: s.submitted ? sc.internal : null };
    });
    return { id: st.id, name: st.name, reg_no: st.reg_no, roll_no: st.roll_no, per, attPct: tt ? Math.round(pr / tt * 1000) / 10 : null };
  });
  return { class: cls[0], subjects: subjOut, students: stuOut, cfg, assessments: ASSESS };
}
function consolidatedSheets(d, kind) {
  const today = FULL_DATE(new Date());
  const cn = d.class.name;
  const pct = (a) => a.total ? Math.round(a.present / a.total * 1000) / 10 : '';
  const out = [];
  const stLabel = (s) => (s.submitted ? 'Submitted' : 'Pending');
  if (kind === 'attendance' || kind === 'consolidated') {
    const head = ['Roll No', 'Reg No', 'Student', ...d.subjects.map(s => s.name + ' %'), 'Overall %'];
    const rows = [['Attendance - ' + cn], ['Generated ' + today], [], head];
    d.students.forEach(s => rows.push([s.roll_no || '', s.reg_no, s.name, ...d.subjects.map(x => pct(s.per[x.id].att)), s.attPct === null ? '' : s.attPct]));
    out.push({ name: 'Attendance', rows, widths: [10, 14, 26, ...d.subjects.map(() => 16), 11], headerRow: 3, titleRows: [0] });
  }
  if (kind === 'marks' || kind === 'consolidated') {
    const head = ['Roll No', 'Reg No', 'Student', 'Subject', ...ASSESS.map(a => a.short + (a.max ? ' /' + a.max : '')), 'Attendance %', 'Internal /25', 'Final result'];
    const rows = [['Marks - ' + cn], ['Generated ' + today], [], head];
    d.students.forEach(s => d.subjects.forEach(x => { const p = s.per[x.id]; rows.push([s.roll_no || '', s.reg_no, s.name, x.name, ...ASSESS.map(a => p.marks[a.key] === undefined ? '' : p.marks[a.key]), pct(p.att), p.internal === null ? '' : p.internal, x.submitted ? 'Generated' : 'Pending']); }));
    out.push({ name: 'Marks', rows, widths: [10, 14, 26, 24, ...ASSESS.map(() => 11), 13, 13, 14], headerRow: 3, titleRows: [0] });
  }
  if (kind === 'consolidated') {
    const head = ['Subject', ...ASSESS.map(a => a.short), 'Submission'];
    const rows = [['Status board - ' + cn], ['Generated ' + today], [], head];
    d.subjects.forEach(x => rows.push([x.name, ...ASSESS.map(a => ({ open: 'Open', locked: 'Locked', unlocked: 'Edit access given' }[x.sheets[a.key].status])), stLabel(x)]));
    out.push({ name: 'Status', rows, widths: [28, ...ASSESS.map(() => 16), 14], headerRow: 3, titleRows: [0] });
  }
  return out;
}

const RANK={parent:-1,student:0,staff:1,incharge:2,admin:3,superadmin:4};
async function v16(sql){ if(global._v16) return; await dbRetry(() => sql`ALTER TABLE attendance ADD COLUMN IF NOT EXISTS reason TEXT`); try{ await sql`ALTER TABLE students ALTER COLUMN roll_no TYPE TEXT`; }catch(e){} try{ await sql`ALTER TABLE attendance DROP CONSTRAINT IF EXISTS attendance_status_check`; await sql`ALTER TABLE attendance ADD CONSTRAINT attendance_status_check CHECK (status IN ('present','absent','od','leave','holiday'))`; }catch(e){} try{ await sql`ALTER TABLE exam_fees DROP CONSTRAINT IF EXISTS exam_fees_status_check`; await sql`ALTER TABLE exam_fees ADD CONSTRAINT exam_fees_status_check CHECK (status IN ('paid','due','unpaid'))`; }catch(e){} try{ await sql`ALTER TABLE college_attachments DROP CONSTRAINT IF EXISTS college_attachments_check`; await sql`ALTER TABLE college_attachments ADD CONSTRAINT college_attachments_check CHECK ((kind='calendar' AND class_id IS NOT NULL AND subject_id IS NULL) OR ((kind='syllabus' OR kind='material') AND subject_id IS NOT NULL AND class_id IS NULL))`; }catch(e){} global._v16=1; }
async function v17(sql){ if(global._v17) return;
try{ await sql`CREATE INDEX IF NOT EXISTS idx_att_student_subject ON attendance(student_id,subject_id)`; }catch(e){}
try{ await sql`CREATE INDEX IF NOT EXISTS idx_att_class_date_hour ON attendance(class_id,date,hour)`; }catch(e){}
try{ await sql`CREATE INDEX IF NOT EXISTS idx_att_date ON attendance(date)`; }catch(e){}
try{ await sql`CREATE INDEX IF NOT EXISTS idx_marks_student_subject ON marks(student_id,subject_id)`; }catch(e){}
try{ await sql`CREATE INDEX IF NOT EXISTS idx_marks_subject ON marks(subject_id)`; }catch(e){}
try{ await sql`CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id)`; }catch(e){}
try{ await sql`CREATE INDEX IF NOT EXISTS idx_semres_student ON semester_results(student_id)`; }catch(e){}
try{ await sql`CREATE INDEX IF NOT EXISTS idx_fees_student ON exam_fees(student_id)`; }catch(e){}
try{ await sql`CREATE INDEX IF NOT EXISTS idx_tt_class_day_hour ON timetable(class_id,weekday,hour)`; }catch(e){}
try{ await sql`CREATE INDEX IF NOT EXISTS idx_ann_dept ON announcements(department_id)`; }catch(e){}
try{ await sql`CREATE INDEX IF NOT EXISTS idx_plinks_student ON parent_links(student_id)`; }catch(e){}
try{ await sql`CREATE INDEX IF NOT EXISTS idx_asub_assignment ON assignment_submissions(assignment_id)`; }catch(e){}
try{ await sql`CREATE INDEX IF NOT EXISTS idx_qatt_quiz ON quiz_attempts(quiz_id)`; }catch(e){}
try{ await sql`CREATE INDEX IF NOT EXISTS idx_loans_student ON library_loans(student_id)`; }catch(e){}
global._v17=1; }
function pdfEsc(t){ return String(t).replace(/[\\()]/g, c => '\\' + c); }
function makePdf(title, lines){
  let content='BT /F1 18 Tf 56 770 Td ('+pdfEsc(title)+') Tj ET\n'; let y=736;
  for (const l of lines){ content+='BT /F1 11 Tf 56 '+y+' Td ('+pdfEsc(l)+') Tj ET\n'; y-=18; if(y<60) break; }
  const parts=[]; const obj=(x)=>{ parts.push(x); return parts.length; };
  const font=obj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const cont=obj('<< /Length '+Buffer.byteLength(content)+' >>\nstream\n'+content+'\nendstream');
  const page=obj('<< /Type /Page /Parent 4 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 '+font+' 0 R >> >> /Contents '+cont+' 0 R >>');
  const pages=obj('<< /Type /Pages /Kids ['+page+' 0 R] /Count 1 >>');
  const cat=obj('<< /Type /Catalog /Pages '+pages+' 0 R >>');
  let out='%PDF-1.4\n'; const offs=[];
  parts.forEach((p,i)=>{ offs.push(Buffer.byteLength(out)); out+=(i+1)+' 0 obj\n'+p+'\nendobj\n'; });
  const xref=Buffer.byteLength(out);
  out+='xref\n0 '+(parts.length+1)+'\n0000000000 65535 f \n';
  offs.forEach(x=>{ out+=String(x).padStart(10,'0')+' 00000 n \n'; });
  out+='trailer\n<< /Size '+(parts.length+1)+' /Root '+cat+' 0 R >>\nstartxref\n'+xref+'\n%%EOF';
  return Buffer.from(out,'binary');
}
const cleanMobile = (m) => String(m || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');

/* ---------- handler ---------- */
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }

  const segs = Array.isArray(req.query.path) ? req.query.path : [req.query.path].filter(Boolean);
  const route = segs.join('/') || decodeURIComponent((req.url||'').split('?')[0].replace(/^\/api\/?/,''));
  const q = req.query;
  const sql = db();

  try {
    /* ----- auth ----- */
    if (route === 'login' && req.method === 'POST') {
      const ip = String(req.headers['x-forwarded-for'] || 'na').split(',')[0];
      global._rl = global._rl || new Map();
      const rl = global._rl.get(ip) || { n: 0, t: Date.now() };
      if (Date.now() - rl.t > 600000) { rl.n = 0; rl.t = Date.now(); }
      if (rl.n >= 10) return json(res, 429, { error: 'Too many attempts. Try again in a few minutes.' });
      rl.n++; global._rl.set(ip, rl);
      const b = await readBody(req);
      const mobile = cleanMobile(b.mobile);
      if (!mobile || !b.password) return json(res, 400, { error: 'Mobile number and password are required' });
      const rows = await sql`SELECT id, name, role, password_hash FROM users WHERE mobile = ${mobile}`;
      if (!rows.length || !verifyPassword(b.password, rows[0].password_hash))
        return json(res, 401, { error: 'Invalid mobile number or password' });
      const u = rows[0];
      const payload = { uid: u.id, role: u.role, name: u.name };
      if (u.role === 'student') {
        const st = await sql`SELECT id, class_id, reg_no FROM students WHERE user_id = ${u.id}`;
        if (st.length) { payload.sid = st[0].id; payload.cid = st[0].class_id; payload.reg_no = st[0].reg_no; }
      }
      if (u.role === 'parent') {
        let lk = []; try { lk = await sql`SELECT st.id, st.class_id, st.reg_no, st.name FROM parent_links pl JOIN students st ON st.id=pl.student_id WHERE pl.user_id = ${u.id} LIMIT 1`; } catch (e) { lk = []; }
        if (lk.length) { payload.sid = lk[0].id; payload.cid = lk[0].class_id; payload.reg_no = lk[0].reg_no; payload.child = lk[0].name; }
      }
      return json(res, 200, { token: signToken(payload), user: { name: u.name, role: u.role, reg_no: payload.reg_no || null, child: payload.child || null } });
    }

    /* ----- public: college identity / branding (no login needed) ----- */
    if (route === 'public/branding' && req.method === 'GET') {
      const rows = await sql`SELECT key,value FROM app_settings WHERE key IN ('app_name','college_name','college_tagline','college_place')`;
      const m = Object.fromEntries(rows.map(r => [r.key, r.value]));
      res.setHeader('Cache-Control', 'public, max-age=60');
      return json(res, 200, {
        app_name: m.app_name || 'JMC EDU',
        college_name: m.college_name || 'Jamal Mohamed College',
        college_tagline: m.college_tagline !== undefined ? m.college_tagline : '(Autonomous)',
        college_place: m.college_place || 'Tiruchirappalli'
      });
    }

    const me = auth(req);
    if (!me) return json(res, 401, { error: 'Please log in again' });
    if (me.role === 'student') {
      // The user_id -> student link lives in the DB, not the token. Re-resolve on every
      // request so sid-less or stale-sid sessions (old tokens, link created after login)
      // recover automatically. Identity still comes from the signed token; this only
      // restores the same association login itself uses. Genuinely unlinked accounts
      // still get Student not found.
      try {
        const stl = await sql`SELECT id, class_id, reg_no FROM students WHERE user_id = ${me.uid} LIMIT 1`;
        if (stl.length) { me.sid = stl[0].id; me.cid = stl[0].class_id; me.reg_no = stl[0].reg_no; }
        else { me.sid = null; me.cid = null; me.reg_no = null; }
      } catch (e) { /* on lookup failure keep token values unchanged */ }
    }
    await v18(sql);
    const rank = RANK[me.role] === undefined ? -1 : RANK[me.role];
    let myDept = null;
    if (rank >= 1) { try { const dp = await sql`SELECT department_id FROM staff_profiles WHERE user_id=${me.uid}`; myDept = dp.length && dp[0].department_id ? Number(dp[0].department_id) : null; } catch (e) { myDept = null; } }
    let myDept2 = null;
    /* ----- wave-2 tables (lazy, once per instance) ----- */
    const ensureV15 = async () => {
      await sql`CREATE TABLE IF NOT EXISTS quizzes (id SERIAL PRIMARY KEY, subject_id INT REFERENCES subjects(id) ON DELETE CASCADE, title TEXT NOT NULL, created_by INT, created_at TIMESTAMPTZ DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS quiz_questions (id SERIAL PRIMARY KEY, quiz_id INT REFERENCES quizzes(id) ON DELETE CASCADE, q TEXT NOT NULL, o1 TEXT, o2 TEXT, o3 TEXT, o4 TEXT, correct INT)`;
      await sql`CREATE TABLE IF NOT EXISTS quiz_attempts (id SERIAL PRIMARY KEY, quiz_id INT REFERENCES quizzes(id) ON DELETE CASCADE, student_id INT REFERENCES students(id) ON DELETE CASCADE, score INT, total INT, created_at TIMESTAMPTZ DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS assignments (id SERIAL PRIMARY KEY, subject_id INT REFERENCES subjects(id) ON DELETE CASCADE, title TEXT NOT NULL, details TEXT DEFAULT '', due_date DATE, created_by INT, created_at TIMESTAMPTZ DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS assignment_submissions (id SERIAL PRIMARY KEY, assignment_id INT REFERENCES assignments(id) ON DELETE CASCADE, student_id INT REFERENCES students(id) ON DELETE CASCADE, answer TEXT DEFAULT '', filename TEXT, mime TEXT, bytes BYTEA, grade NUMERIC, feedback TEXT, submitted_at TIMESTAMPTZ DEFAULT now(), graded_at TIMESTAMPTZ, UNIQUE(assignment_id, student_id))`;
      await sql`CREATE TABLE IF NOT EXISTS parent_links (user_id INT REFERENCES users(id) ON DELETE CASCADE, student_id INT REFERENCES students(id) ON DELETE CASCADE, PRIMARY KEY(user_id, student_id))`;
      await sql`CREATE TABLE IF NOT EXISTS qr_tokens (code TEXT PRIMARY KEY, class_id INT, subject_id INT, date TEXT, hour INT, expires_at TIMESTAMPTZ)`;
      await sql`CREATE TABLE IF NOT EXISTS question_bank (id SERIAL PRIMARY KEY, subject_id INT REFERENCES subjects(id) ON DELETE CASCADE, q TEXT NOT NULL, o1 TEXT, o2 TEXT, o3 TEXT, o4 TEXT, correct INT, created_by INT)`;
      await sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS photo_mime TEXT`;
      await sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS photo BYTEA`;
      await sql`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check`;
      await sql`ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('student','staff','incharge','admin','superadmin','parent'))`;
    };
    global._v15 = global._v15 || null;
    const v15 = async () => { if (!global._v15) global._v15 = ensureV15(); await global._v15; };

    const inMyDept = async (cid) => { if (me.role !== 'incharge') return true; if (!myDept) return false; const r = await sql`SELECT 1 FROM classes WHERE id=${Number(cid)} AND department_id=${myDept}`; return r.length > 0; };

    /* ----- shared: announcements (all roles) ----- */
    // v17 indexes are permanent DDL; created once, no per-request re-run
    if (route === 'announcements' && req.method === 'GET') {
      let deptId = myDept;
      if (me.role === 'student') { const cd = await sql`SELECT c.department_id FROM students st JOIN classes c ON c.id=st.class_id WHERE st.id=${me.sid}`; deptId = cd.length ? cd[0].department_id : null; }
      const rows = deptId
        ? await sql`SELECT a.id,a.title,a.body,a.scope,a.created_at::text AS created_at,u.name AS by_name,d.name AS dept FROM announcements a LEFT JOIN users u ON u.id=a.created_by LEFT JOIN departments d ON d.id=a.department_id WHERE a.scope='all' OR a.department_id=${deptId} ORDER BY a.id DESC LIMIT 50`
        : await sql`SELECT a.id,a.title,a.body,a.scope,a.created_at::text AS created_at,u.name AS by_name,d.name AS dept FROM announcements a LEFT JOIN users u ON u.id=a.created_by LEFT JOIN departments d ON d.id=a.department_id WHERE a.scope='all' ORDER BY a.id DESC LIMIT 50`;
      return json(res, 200, { announcements: rows, canPost: rank >= 2 });
    }
    if (route === 'announcements' && req.method === 'POST') {
      if (rank < 2) return json(res, 403, { error: 'Not permitted' });
      const b = await readBody(req);
      const title = String(b.title || '').trim().slice(0, 160), bodyText = String(b.body || '').slice(0, 2000);
      if (!title) return json(res, 400, { error: 'Title required' });
      let scope = 'all', deptId = null;
      if (me.role === 'incharge') { scope = 'dept'; deptId = myDept; if (!deptId) return json(res, 400, { error: 'No department assigned' }); }
      else if (b.scope === 'dept') { scope = 'dept'; deptId = Number(b.department_id) || myDept; if (!deptId) return json(res, 400, { error: 'Department required' }); }
      const r = await sql`INSERT INTO announcements (title,body,scope,department_id,created_by) VALUES (${title},${bodyText},${scope},${deptId},${me.uid}) RETURNING id`;
      return json(res, 200, { ok: true, id: r[0].id });
    }
    if (route === 'announcements' && req.method === 'DELETE') {
      if (rank < 3) return json(res, 403, { error: 'Admin access only' });
      const id = Number(q.id);
      if (!id) return json(res, 400, { error: 'id required' });
      const rows = await sql`DELETE FROM announcements WHERE id=${id} RETURNING id`;
      return rows.length ? json(res, 200, { ok: true }) : json(res, 404, { error: 'Announcement not found' });
    }

    if(route==='me' && req.method==='GET'){
      const rows=me.role==='student'?
        await sql`SELECT u.name,u.mobile,u.role,s.reg_no,s.roll_no,c.name AS class_name,c.semester FROM users u JOIN students s ON s.user_id=u.id JOIN classes c ON c.id=s.class_id WHERE u.id=${me.uid}`:
        await sql`SELECT u.name,u.mobile,u.role,p.title,p.photo_url FROM users u LEFT JOIN staff_profiles p ON p.user_id=u.id WHERE u.id=${me.uid}`;
      return json(res,200,{profile:rows[0]||null});
    }
    /* ----- shared college timetable and calendar ----- */
    if (route === 'college/timetable' && req.method === 'GET') {
      const cid = me.role === 'student' ? me.cid : Number(q.class_id);
      if (!cid) return json(res,400,{error:'Choose a class'});
      const [periods,days] = await Promise.all([
        sql`SELECT t.weekday,t.hour,s.id AS subject_id,s.name AS subject,s.code,d.syllabus,u.name AS staff,p.title AS staff_title,p.photo_url
          FROM timetable t JOIN subjects s ON s.id=t.subject_id LEFT JOIN subject_details d ON d.subject_id=s.id
          LEFT JOIN users u ON u.id=d.staff_user_id LEFT JOIN staff_profiles p ON p.user_id=u.id WHERE t.class_id=${cid} ORDER BY t.weekday,t.hour`,
        sql`SELECT date::text AS date,day_order FROM date_day_orders WHERE class_id=${cid} ORDER BY date DESC LIMIT 60`
      ]);
      return json(res,200,{periods,dayOrders:days});
    }
    if (route === 'college/attachment' && req.method === 'GET') {
      const id=Number(q.id);
      if(!Number.isSafeInteger(id)||id<1)return json(res,400,{error:'Attachment ID required'});
      const rows=await sql`SELECT a.id,a.kind,a.class_id,a.subject_id,a.filename,a.mime,a.bytes FROM college_attachments a WHERE a.id=${id}`;
      if(!rows.length)return json(res,404,{error:'Attachment not found'});
      const f=rows[0];
      if(me.role==='student' && ((f.kind==='calendar'&&Number(f.class_id)!==Number(me.cid))||((f.kind==='syllabus'||f.kind==='material')&&!(await sql`SELECT 1 FROM subjects WHERE id=${f.subject_id} AND class_id=${me.cid}`).length)))return json(res,403,{error:'Not for your class'});
      if(rank<1)return json(res,403,{error:'Not permitted'});
      res.statusCode=200;res.setHeader('Content-Type',f.mime);
      res.setHeader('Content-Disposition','inline; filename="'+f.filename.replace(/[^a-zA-Z0-9._-]/g,'_')+'"');
      res.setHeader('Cache-Control','private, no-store');return res.end(Buffer.from(f.bytes));
    }
    if (route === 'college/calendar' && req.method === 'GET') {
      const cid = me.role === 'student' ? me.cid : Number(q.class_id);
      if (!cid) return json(res,400,{error:'Choose a class'});
      const events=await sql`SELECT id,date::text AS date,title,details FROM calendar_items WHERE class_id=${cid} ORDER BY date DESC LIMIT 100`;
      const [files,leaders]=await Promise.all([
        sql`SELECT id,class_id,filename,mime,title FROM college_attachments WHERE kind='calendar' AND class_id=${cid} ORDER BY id DESC LIMIT 25`,
        sql`SELECT key,value FROM app_settings WHERE key IN ('principal_name','vice_principal_name','college_calendar_info')`]);
      return json(res,200,{events,files,leaders:Object.fromEntries(leaders.map(r=>[r.key,r.value]))});
    }
    if (route === 'college/staff' && req.method === 'GET') {
      const cid = me.role === 'student' ? me.cid : Number(q.class_id);
      if (!cid) return json(res,400,{error:'Choose a class'});
      const staff=await sql`SELECT s.id AS subject_id,s.name AS subject,s.code,d.syllabus,u.id AS staff_id,u.name AS staff,p.title AS staff_title,p.photo_url
        FROM subjects s LEFT JOIN subject_details d ON d.subject_id=s.id LEFT JOIN users u ON u.id=d.staff_user_id
        LEFT JOIN staff_profiles p ON p.user_id=u.id WHERE s.class_id=${cid} ORDER BY s.name`;
      const files=await sql`SELECT a.id,a.subject_id,a.filename,a.mime,a.title FROM college_attachments a JOIN subjects s ON s.id=a.subject_id WHERE a.kind='syllabus' AND s.class_id=${cid} ORDER BY a.id DESC LIMIT 100`;
      return json(res,200,{staff,files});
    }
    if (route === 'student/attendance-history' && req.method === 'GET' && me.role === 'student') {
      const rows=await sql`SELECT a.date::text AS date,a.hour,a.status,a.reason,s.name AS subject,s.code,u.name AS marked_by,
          teacher.name AS scheduled_staff
        FROM attendance a JOIN subjects s ON s.id=a.subject_id LEFT JOIN users u ON u.id=a.marked_by
        LEFT JOIN subject_details d ON d.subject_id=s.id LEFT JOIN users teacher ON teacher.id=d.staff_user_id
        WHERE a.student_id=${me.sid} ORDER BY a.date DESC,a.hour LIMIT 1000`;
      return json(res,200,{history:rows});
    }
    if (route === 'student/absences' && req.method === 'GET' && me.role === 'student') {
      const rows=await sql`SELECT a.date::text AS date,a.hour,a.status,a.reason,s.name AS subject,s.code,u.name AS marked_by,
          teacher.name AS scheduled_staff,p.title AS staff_title
        FROM attendance a JOIN subjects s ON s.id=a.subject_id LEFT JOIN users u ON u.id=a.marked_by
        LEFT JOIN subject_details d ON d.subject_id=s.id LEFT JOIN users teacher ON teacher.id=d.staff_user_id
        LEFT JOIN staff_profiles p ON p.user_id=teacher.id
        WHERE a.student_id=${me.sid} AND a.status='absent' ORDER BY a.date DESC,a.hour DESC LIMIT 200`;
      return json(res,200,{absences:rows});
    }
    if (route === 'student/library' && req.method === 'GET' && me.role === 'student') {
      const [books,loans]=await Promise.all([
        sql`SELECT id,title,author,copies FROM library_books ORDER BY title LIMIT 100`,
        sql`SELECT l.id,b.title,l.borrowed_at::text AS borrowed_at,l.due_at::text AS due_at,l.returned_at::text AS returned_at FROM library_loans l JOIN library_books b ON b.id=l.book_id WHERE l.student_id=${me.sid} ORDER BY l.borrowed_at DESC LIMIT 50`
      ]);return json(res,200,{books,loans});
    }
    if (route === 'student/fees' && req.method === 'GET' && me.role === 'student') {
      const [fees,settings]=await Promise.all([
        sql`SELECT id,title,amount_paise,due_date::text AS due_date,status FROM exam_fees WHERE student_id=${me.sid} ORDER BY due_date NULLS LAST,id DESC`,
        sql`SELECT key,value FROM app_settings WHERE key IN ('upi_id','payee_name','exam_fee_note')`
      ]);
      const cfg=Object.fromEntries(settings.map(r=>[r.key,r.value]));
      return json(res,200,{fees,payment:{configured:!!(cfg.upi_id&&cfg.payee_name),note:cfg.exam_fee_note,upi_id:cfg.upi_id,payee_name:cfg.payee_name}});
    }
    if (route === 'student/internal' && req.method === 'GET' && me.role === 'student') {
      const r=await computeInternal(sql,me.sid,me.cid);
      return json(res,200,r);
    }
    if(route==='admin/attachment' && rank>=1 && req.method==='DELETE'){
      const id=Number(q.id);if(!Number.isSafeInteger(id)||id<1)return json(res,400,{error:'Attachment ID required'});
      const rows=await sql`DELETE FROM college_attachments WHERE id=${id} RETURNING id`;
      return rows.length?json(res,200,{ok:true}):json(res,404,{error:'Attachment not found'});
    }
    if(route==='admin/upload' && rank>=1 && req.method==='POST'){
      const b=await readBody(req),kind=String(b.kind||''),subject=Number(b.subject_id),cid=Number(b.class_id);
      if(!['calendar','syllabus','material'].includes(kind))return json(res,400,{error:'Choose calendar, syllabus or material'});
      if((kind==='syllabus'||kind==='material')&&!(await sql`SELECT 1 FROM subjects WHERE id=${subject}`).length)return json(res,404,{error:'Subject not found'});
      if(kind==='material'){const mc=await sql`SELECT class_id FROM subjects WHERE id=${subject}`;if(mc.length&&!(await inMyDept(mc[0].class_id)))return json(res,403,{error:'Outside your department'});}
      if(kind==='calendar'){if(!(await sql`SELECT 1 FROM classes WHERE id=${cid}`).length)return json(res,404,{error:'Class not found'});if(!(await inMyDept(cid)))return json(res,403,{error:'Outside your department'});}
      const filename=String(b.filename||'').slice(0,160),mime=String(b.mime||'');
      const allowed={'application/pdf':'pdf','image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
      if(!allowed[mime]||(!filename.toLowerCase().endsWith('.'+allowed[mime])&&!(mime==='image/jpeg'&&filename.toLowerCase().endsWith('.jpeg'))))return json(res,400,{error:'PDF, PNG, JPG or WebP only'});
      const raw=String(b.base64||'');if(!raw||raw.length>1250000||!/^[A-Za-z0-9+/]*={0,2}$/.test(raw)||raw.length%4)return json(res,400,{error:'File must be smaller than 900 KB'});
      const bytes=Buffer.from(raw,'base64');if(bytes.length>900000||bytes.length<8)return json(res,400,{error:'Invalid file size'});
      const valid=mime==='application/pdf'?bytes.subarray(0,5).toString()==='%PDF-':mime==='image/png'?bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')):mime==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP';
      if(!valid)return json(res,400,{error:'File content does not match type'});
      if(kind==='syllabus'){const assigned=await sql`SELECT staff_user_id FROM subject_details WHERE subject_id=${subject}`;if(assigned.length&&assigned[0].staff_user_id&&Number(assigned[0].staff_user_id)!==Number(me.uid))return json(res,403,{error:'Only the assigned staff can upload this syllabus'});}
      const rows=await sql`INSERT INTO college_attachments(kind,class_id,subject_id,title,filename,mime,bytes,uploaded_by) VALUES(${kind},${kind==='calendar'?cid:null},${(kind==='syllabus'||kind==='material')?subject:null},${String(b.title||'').slice(0,160)},${filename},${mime},decode(${bytes.toString('hex')},'hex'),${me.uid}) RETURNING id`;
      return json(res,200,{ok:true,id:rows[0].id});
    }
    if (route === 'admin/college' && rank>=1 && req.method==='POST'){
      const b=await readBody(req),kind=String(b.kind||'');
      const cid=Number(b.class_id),sid=Number(b.subject_id);
      if((kind==='day_order'||kind==='timetable'||kind==='calendar')&&cid&&!(await inMyDept(cid)))return json(res,403,{error:'Outside your department'});
      if(kind==='subject'&&sid){const sc=await sql`SELECT class_id FROM subjects WHERE id=${sid}`;if(sc.length&&!(await inMyDept(sc[0].class_id)))return json(res,403,{error:'Outside your department'});}
      if(kind==='day_order'){
        if(!cid||!/^\d{4}-\d{2}-\d{2}$/.test(b.date||'')||!Number.isInteger(Number(b.day_order))||Number(b.day_order)<1||Number(b.day_order)>6)return json(res,400,{error:'Invalid class, date or day order'});
        await sql`INSERT INTO date_day_orders(class_id,date,day_order) VALUES(${cid},${b.date},${Number(b.day_order)}) ON CONFLICT(class_id,date) DO UPDATE SET day_order=EXCLUDED.day_order`;
      }else if(kind==='timetable'){
        const weekday=Number(b.weekday),hour=Number(b.hour);
        if(!cid||!sid||weekday<1||weekday>7||hour<1||hour>10)return json(res,400,{error:'Invalid timetable slot'});
        const subj=await sql`SELECT id FROM subjects WHERE id=${sid} AND class_id=${cid}`;if(!subj.length)return json(res,400,{error:'Subject not in class'});
        const teach=await sql`SELECT staff_user_id FROM subject_details WHERE subject_id=${sid}`;
        if(teach.length&&teach[0].staff_user_id){const clash=await sql`SELECT c.name AS class_name,t.hour FROM timetable t JOIN subjects s2 ON s2.id=t.subject_id JOIN subject_details d2 ON d2.subject_id=s2.id JOIN classes c ON c.id=t.class_id WHERE d2.staff_user_id=${teach[0].staff_user_id} AND t.weekday=${weekday} AND t.hour=${hour} AND NOT (t.class_id=${cid} AND t.weekday=${weekday} AND t.hour=${hour})`;if(clash.length)return json(res,409,{error:'Clash: this staff already takes '+clash[0].class_name+' at Day '+weekday+' Hour '+clash[0].hour});}
        await sql`INSERT INTO timetable(class_id,weekday,hour,subject_id) VALUES(${cid},${weekday},${hour},${sid}) ON CONFLICT(class_id,weekday,hour) DO UPDATE SET subject_id=EXCLUDED.subject_id`;
      }else if(kind==='subject'){
        if(!sid)return json(res,400,{error:'Subject required'});
        const belongs=await sql`SELECT id FROM subjects WHERE id=${sid}`;if(!belongs.length)return json(res,404,{error:'Subject not found'});
        const staffId=b.staff_user_id?Number(b.staff_user_id):null;
        if(staffId){const staff=await sql`SELECT id FROM users WHERE id=${staffId} AND role IN ('staff','admin','incharge')`;if(!staff.length)return json(res,400,{error:'Staff member not found'});}
        await sql`INSERT INTO subject_details(subject_id,staff_user_id,syllabus) VALUES(${sid},${staffId},${String(b.syllabus||'').slice(0,10000)}) ON CONFLICT(subject_id) DO UPDATE SET staff_user_id=EXCLUDED.staff_user_id,syllabus=EXCLUDED.syllabus`;
      }else if(kind==='calendar'){
        if(!cid||!/^\d{4}-\d{2}-\d{2}$/.test(b.date||'')||!String(b.title||'').trim())return json(res,400,{error:'Invalid calendar entry'});
        await sql`INSERT INTO calendar_items(class_id,date,title,details) VALUES(${cid},${b.date},${String(b.title).slice(0,160)},${String(b.details||'').slice(0,2000)})`;
      }else if(kind==='staff'){
        const url=String(b.photo_url||'').trim();if(url&&!/^https:\/\/[^\s]+$/i.test(url))return json(res,400,{error:'Staff photo needs a secure HTTPS URL'});
        await sql`INSERT INTO staff_profiles(user_id,title,photo_url) VALUES(${me.uid},${String(b.title||'Staff').slice(0,100)},${url}) ON CONFLICT(user_id) DO UPDATE SET title=EXCLUDED.title,photo_url=EXCLUDED.photo_url`;
      }else if(kind==='book'){
        if(!String(b.title||'').trim())return json(res,400,{error:'Book title required'});
        await sql`INSERT INTO library_books(title,author,copies) VALUES(${String(b.title).slice(0,200)},${String(b.author||'').slice(0,200)},${Math.max(0,Number(b.copies)||0)})`;
      }else if(kind==='loan'){
        const student=Number(b.student_id),book=Number(b.book_id);
        if(!student||!book)return json(res,400,{error:'Student and book required'});
        const valid=await sql`SELECT id FROM library_books WHERE id=${book}`;if(!valid.length)return json(res,404,{error:'Book not found'});
        const borrower=await sql`SELECT id FROM students WHERE id=${student}`;if(!borrower.length)return json(res,404,{error:'Student not found'});
        await sql`INSERT INTO library_loans(student_id,book_id,due_at) VALUES(${student},${book},${b.due_at||null})`;
      }else if(kind==='external'){
        const student=Number(b.student_id),ext=Number(b.external_marks);
        if(!student||!sid||!Number.isFinite(ext)||ext<0||ext>75)return json(res,400,{error:'Student, subject and external score 0-75 required'});
        const belongs=await sql`SELECT s.id FROM students s JOIN subjects sub ON sub.class_id=s.class_id WHERE s.id=${student} AND sub.id=${sid}`;if(!belongs.length)return json(res,400,{error:'Student and subject belong to different classes'});
        await sql`INSERT INTO semester_results(student_id,subject_id,external_marks,published) VALUES(${student},${sid},${ext},${!!b.published}) ON CONFLICT(student_id,subject_id) DO UPDATE SET external_marks=EXCLUDED.external_marks,published=EXCLUDED.published`;
      }else if(kind==='fee'){
        const student=Number(b.student_id),amount=Math.round(Number(b.amount)*100);
        if(!student||!String(b.title||'').trim()||!Number.isSafeInteger(amount)||amount<0)return json(res,400,{error:'Student, title and valid amount required'});
        const payer=await sql`SELECT id FROM students WHERE id=${student}`;if(!payer.length)return json(res,404,{error:'Student not found'});
        await sql`INSERT INTO exam_fees(student_id,title,amount_paise,due_date) VALUES(${student},${String(b.title).slice(0,160)},${amount},${b.due_date||null})`;
      }else return json(res,400,{error:'Unknown college record'});
      return json(res,200,{ok:true});
    }
    if(route==='admin/fee-status' && rank>=1 && req.method==='POST'){
      const b=await readBody(req),id=Number(b.id),status=String(b.status);
      if(!id||!['paid','due','waived'].includes(status))return json(res,400,{error:'Valid fee and status required'});
      const rows=await sql`UPDATE exam_fees SET status=${status},updated_at=now() WHERE id=${id} RETURNING id`;
      return rows.length?json(res,200,{ok:true}):json(res,404,{error:'Fee not found'});
    }
    if(route==='admin/library-return' && rank>=1 && req.method==='POST'){
      const b=await readBody(req),id=Number(b.id);if(!id)return json(res,400,{error:'Loan ID required'});
      const rows=await sql`UPDATE library_loans SET returned_at=CURRENT_DATE WHERE id=${id} AND returned_at IS NULL RETURNING id`;
      return rows.length?json(res,200,{ok:true}):json(res,404,{error:'Active loan not found'});
    }
    if (route === 'admin/college' && rank>=1 && req.method==='GET'){
      const [students,staff,books,fees,loans]=await Promise.all([
        sql`SELECT id,name,reg_no,class_id FROM students ORDER BY name`,sql`SELECT u.id,u.name,p.title,p.photo_url FROM users u LEFT JOIN staff_profiles p ON p.user_id=u.id WHERE u.role IN ('staff','admin','incharge')`,
        sql`SELECT id,title,author,copies FROM library_books ORDER BY title`,
        sql`SELECT f.id,f.student_id,s.name AS student,f.title,f.amount_paise,f.due_date::text AS due_date,f.status FROM exam_fees f JOIN students s ON s.id=f.student_id ORDER BY f.id DESC LIMIT 100`,
        sql`SELECT l.id,l.student_id,s.name AS student,b.title,l.borrowed_at::text AS borrowed_at,l.due_at::text AS due_at,l.returned_at::text AS returned_at FROM library_loans l JOIN students s ON s.id=l.student_id JOIN library_books b ON b.id=l.book_id ORDER BY l.id DESC LIMIT 100`
      ]);return json(res,200,{students,staff,books,fees,loans});
    }

    /* ----- shared: timetable for a weekday ----- */
    if (route === 'timetable' && req.method === 'GET') {
      const cid = me.role === 'student' ? me.cid : parseInt(q.class_id || '0');
      if (!cid) return json(res, 400, { error: 'class_id required' });
      const rows = await sql`
        SELECT t.weekday, t.hour, s.id AS subject_id, s.name, s.code, s.is_elective
        FROM timetable t JOIN subjects s ON s.id = t.subject_id
        WHERE t.class_id = ${cid} ORDER BY t.weekday, t.hour`;
      return json(res, 200, { timetable: rows });
    }

    /* ================= PARENT (read-only) ================= */
    if (me.role === 'parent') {
      if (route === 'parent/home' && req.method === 'GET') {
        if (!me.sid) return json(res, 404, { error: 'No linked student. Ask the college office to link your account.' });
        const st = await sql`SELECT st.name,st.reg_no,c.name AS class_name FROM students st JOIN classes c ON c.id=st.class_id WHERE st.id=${me.sid}`;
        const att = await sql`SELECT status, COUNT(*)::int AS n FROM attendance WHERE student_id=${me.sid} GROUP BY status`;
        let present = 0, total = 0; att.forEach(r => { total += r.n; if (r.status === 'present') present = r.n; });
        const perSub = await sql`SELECT s.name AS subject,s.code,COUNT(*) FILTER (WHERE a.status='present')::int AS present,COUNT(a.id)::int AS total FROM subjects s LEFT JOIN attendance a ON a.subject_id=s.id AND a.student_id=${me.sid} WHERE s.class_id=${me.cid} GROUP BY s.id,s.name,s.code ORDER BY s.name`;
        const internal = await computeInternal(sql, me.sid, me.cid);
        return json(res, 200, { student: st[0], overall: { present, total, pct: total ? Math.round(present / total * 1000) / 10 : null }, attendance: perSub, subjects: internal.subjects.map(x => ({ name: x.name, code: x.code, internal: x.internal, external: x.external, pass: x.pass })) });
      }
      return json(res, 404, { error: 'Not found' });
    }

    /* ================= STUDENT ================= */
    if (me.role === 'student') {

      if (route === 'student/dashboard') {
        const st = await sql`SELECT s.id, s.name, s.reg_no, s.roll_no, c.name AS class_name, c.id AS class_id FROM students s JOIN classes c ON c.id = s.class_id WHERE s.id = ${me.sid}`;
        if (!st.length) return json(res, 404, { error: 'Student not found' });
        const att = await sql`SELECT status, COUNT(*)::int AS n FROM attendance WHERE student_id = ${me.sid} GROUP BY status`;
        let present = 0, total = 0;
        att.forEach((r) => { total += r.n; if (r.status === 'present') present = r.n; });
        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        const weekday = new Date(today + 'T12:00:00Z').getUTCDay();
        const over = await sql`SELECT day_order FROM date_day_orders WHERE class_id=${st[0].class_id} AND date=${today}`;
        const dayOrder=over.length?over[0].day_order:(weekday===0?7:weekday);
        const todayRows = await sql`
          SELECT t.hour, s.name AS subject, s.code, s.is_elective, a.status
          FROM timetable t JOIN subjects s ON s.id = t.subject_id
          LEFT JOIN attendance a ON a.subject_id = t.subject_id AND a.student_id = ${me.sid} AND a.date = ${today} AND a.hour = t.hour
          WHERE t.class_id = ${st[0].class_id} AND t.weekday = ${dayOrder}
          ORDER BY t.hour`;
        return json(res, 200, {
          student: st[0],
          overall: { present, total, pct: total ? Math.round((present / total) * 1000) / 10 : null },
          today, todayClasses: todayRows
        });
      }

      if (route === 'student/attendance') {
        const date = /^\d{4}-\d{2}-\d{2}$/.test(q.date || '') ? q.date : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        const wd = new Date(date + 'T12:00:00Z').getUTCDay();
        const override = await sql`SELECT day_order FROM date_day_orders WHERE class_id = ${me.cid} AND date = ${date}`;
        const dayOrder = override.length ? override[0].day_order : (wd === 0 ? 7 : wd);
        const st = await sql`SELECT class_id FROM students WHERE id = ${me.sid}`;
        if (!st.length) return json(res, 404, { error: 'Student not found' });
        const rows = await sql`
          SELECT t.hour, s.name AS subject, s.code, s.is_elective, a.status, a.reason, a.marked_at, mu.name AS marked_by
          FROM timetable t JOIN subjects s ON s.id = t.subject_id
          LEFT JOIN attendance a ON a.subject_id = t.subject_id AND a.student_id = ${me.sid} AND a.date = ${date} AND a.hour = t.hour
          LEFT JOIN users mu ON mu.id = a.marked_by
          WHERE t.class_id = ${st[0].class_id} AND t.weekday = ${dayOrder}
          ORDER BY t.hour`;
        const summary = await sql`
          SELECT s.name AS subject, s.code, s.is_elective,
                 COUNT(*) FILTER (WHERE a.status = 'present')::int AS present,
                 COUNT(a.id)::int AS total
          FROM subjects s
          LEFT JOIN attendance a ON a.subject_id = s.id AND a.student_id = ${me.sid}
          WHERE s.class_id = ${st[0].class_id}
          GROUP BY s.id, s.name, s.code, s.is_elective ORDER BY s.is_elective, s.name`;
        return json(res, 200, { date, weekday: wd, dayOrder, hours: rows, summary });
      }

      if (route === 'student/marks') {
        const st = await sql`SELECT class_id FROM students WHERE id = ${me.sid}`;
        if (!st.length) return json(res, 404, { error: 'Student not found' });
        const subs = await sql`SELECT id, name, code, is_elective FROM subjects WHERE class_id = ${st[0].class_id} ORDER BY is_elective, name`;
        const marks = await sql`SELECT m.subject_id, m.assessment, m.marks_obtained, m.max_marks FROM marks m JOIN mark_sheets ms ON ms.subject_id=m.subject_id AND ms.assessment=m.assessment AND ms.status IN ('locked','unlocked') WHERE m.student_id = ${me.sid} ORDER BY m.assessment`;
        return json(res, 200, { subjects: subs, marks });
      }

      if (route === 'student/exams') {
        const st = await sql`SELECT class_id FROM students WHERE id = ${me.sid}`;
        if (!st.length) return json(res, 404, { error: 'Student not found' });
        const rows = await sql`
          SELECT e.id, e.title, e.exam_date::text AS exam_date, e.start_time::text AS start_time,
                 e.duration_minutes, e.max_marks, e.min_marks, s.name AS subject, s.code, s.is_elective
          FROM exams e JOIN subjects s ON s.id = e.subject_id
          WHERE e.class_id = ${st[0].class_id} ORDER BY e.exam_date, e.start_time`;
        return json(res, 200, { exams: rows });
      }

      if (route === 'student/materials' && req.method === 'GET') {
        const rows = await sql`SELECT a.id,a.title,a.filename,a.mime,a.created_at AS uploaded_at,sb.name AS subject,sb.code FROM college_attachments a JOIN subjects sb ON sb.id=a.subject_id WHERE a.kind='material' AND sb.class_id=${me.cid} ORDER BY a.id DESC LIMIT 100`;
        return json(res, 200, { materials: rows });
      }
      if (route === 'student/feed' && req.method === 'GET') {
        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        const [attToday, newMarks] = await Promise.all([
          sql`SELECT COUNT(*)::int AS n FROM attendance WHERE student_id=${me.sid} AND date=${today}`,
          sql`SELECT m.assessment,m.marks_obtained,m.max_marks,sb.name AS subject FROM marks m JOIN subjects sb ON sb.id=m.subject_id JOIN mark_sheets ms ON ms.subject_id=m.subject_id AND ms.assessment=m.assessment AND ms.status IN ('locked','unlocked') WHERE m.student_id=${me.sid} ORDER BY ms.locked_at DESC NULLS LAST LIMIT 5`
        ]);
        return json(res, 200, { attendanceToday: attToday[0].n, recentMarks: newMarks });
      }
      /* ----- wave 2 student: quizzes, assignments, photo, id card ----- */
      if (route === 'student/quizzes' && req.method === 'GET') {
        await v15();
        const rows = await sql`SELECT qz.id,qz.title,sb.name AS subject,sb.code,(SELECT COUNT(*)::int FROM quiz_questions qq WHERE qq.quiz_id=qz.id) AS questions,(SELECT MAX(score) FROM quiz_attempts qa WHERE qa.quiz_id=qz.id AND qa.student_id=${me.sid}) AS best,(SELECT COUNT(*)::int FROM quiz_attempts qa WHERE qa.quiz_id=qz.id AND qa.student_id=${me.sid}) AS tries FROM quizzes qz JOIN subjects sb ON sb.id=qz.subject_id WHERE sb.class_id=${me.cid} ORDER BY qz.id DESC LIMIT 100`;
        return json(res, 200, { quizzes: rows });
      }
      if (route === 'student/quiz' && req.method === 'GET') {
        const id = Number(q.id); if (!id) return json(res, 400, { error: 'id required' });
        await v15();
        const qz = await sql`SELECT qz.id,qz.title,sb.name AS subject,sb.class_id FROM quizzes qz JOIN subjects sb ON sb.id=qz.subject_id WHERE qz.id=${id}`;
        if (!qz.length || Number(qz[0].class_id) !== Number(me.cid)) return json(res, 404, { error: 'Quiz not found' });
        const qs = await sql`SELECT id,q,o1,o2,o3,o4 FROM quiz_questions WHERE quiz_id=${id} ORDER BY id`;
        return json(res, 200, { quiz: qz[0], questions: qs });
      }
      if (route === 'student/quiz-submit' && req.method === 'POST') {
        const b = await readBody(req); await v15();
        const id = Number(b.quiz_id); const answers = Array.isArray(b.answers) ? b.answers : [];
        const qz = await sql`SELECT sb.class_id FROM quizzes qz JOIN subjects sb ON sb.id=qz.subject_id WHERE qz.id=${id}`;
        if (!qz.length || Number(qz[0].class_id) !== Number(me.cid)) return json(res, 404, { error: 'Quiz not found' });
        const qs = await sql`SELECT id,correct FROM quiz_questions WHERE quiz_id=${id} ORDER BY id`;
        if (!qs.length) return json(res, 404, { error: 'Quiz has no questions' });
        let score = 0;
        qs.forEach((question, i) => { if (Number(answers[i]) === question.correct) score++; });
        await sql`INSERT INTO quiz_attempts (quiz_id,student_id,score,total) VALUES (${id},${me.sid},${score},${qs.length})`;
        return json(res, 200, { ok: true, score, total: qs.length });
      }
      if (route === 'student/assignments' && req.method === 'GET') {
        await v15();
        const rows = await sql`SELECT a.id,a.title,a.details,a.due_date::text AS due_date,sb.name AS subject,sub.answer IS NOT NULL OR sub.filename IS NOT NULL AS submitted,sub.grade,sub.feedback,sub.submitted_at::text FROM assignments a JOIN subjects sb ON sb.id=a.subject_id LEFT JOIN assignment_submissions sub ON sub.assignment_id=a.id AND sub.student_id=${me.sid} WHERE sb.class_id=${me.cid} ORDER BY a.due_date NULLS LAST, a.id DESC LIMIT 100`;
        return json(res, 200, { assignments: rows });
      }
      if (route === 'student/submit' && req.method === 'POST') {
        const b = await readBody(req); await v15();
        const id = Number(b.assignment_id); const answer = String(b.answer || '').slice(0, 5000);
        const a = await sql`SELECT sb.class_id FROM assignments a JOIN subjects sb ON sb.id=a.subject_id WHERE a.id=${id}`;
        if (!a.length || Number(a[0].class_id) !== Number(me.cid)) return json(res, 404, { error: 'Assignment not found' });
        let filename = null, mime = null, bytes = null;
        if (b.base64) {
          const allowed = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
          mime = String(b.mime || ''); filename = String(b.filename || '').slice(0, 160);
          if (!allowed[mime] || !filename.toLowerCase().endsWith('.' + allowed[mime])) return json(res, 400, { error: 'PDF, PNG, JPG or WebP only' });
          const raw = String(b.base64 || '');
          if (!raw || raw.length > 1250000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(raw) || raw.length % 4) return json(res, 400, { error: 'File must be smaller than 900 KB' });
          bytes = Buffer.from(raw, 'base64');
          if (bytes.length > 900000 || bytes.length < 8) return json(res, 400, { error: 'Invalid file size' });
        }
        if (!answer && !bytes) return json(res, 400, { error: 'Write an answer or attach a file' });
        await sql`INSERT INTO assignment_submissions (assignment_id,student_id,answer,filename,mime,bytes) VALUES (${id},${me.sid},${answer},${filename},${mime},${bytes}) ON CONFLICT (assignment_id,student_id) DO UPDATE SET answer=EXCLUDED.answer,filename=EXCLUDED.filename,mime=EXCLUDED.mime,bytes=EXCLUDED.bytes,submitted_at=now(),grade=NULL,feedback=NULL,graded_at=NULL`;
        return json(res, 200, { ok: true });
      }
      if (route === 'student/photo' && req.method === 'POST') {
        const b = await readBody(req); await v15();
        const allowed = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
        const mime = String(b.mime || '');
        if (!allowed[mime]) return json(res, 400, { error: 'PNG, JPG or WebP image only' });
        const raw = String(b.base64 || '');
        if (!raw || raw.length > 1250000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(raw) || raw.length % 4) return json(res, 400, { error: 'Image must be smaller than 900 KB' });
        const bytes = Buffer.from(raw, 'base64');
        if (bytes.length > 900000 || bytes.length < 100) return json(res, 400, { error: 'Invalid image' });
        await sql`UPDATE students SET photo=${bytes}, photo_mime=${mime} WHERE id=${me.sid}`;
        return json(res, 200, { ok: true });
      }
      if (route === 'student/idcard' && req.method === 'GET') {
        await v15();
        const rows = await sql`SELECT st.name,st.reg_no,st.roll_no,c.name AS class_name,c.semester,d.name AS dept,(st.photo IS NOT NULL) AS has_photo FROM students st JOIN classes c ON c.id=st.class_id LEFT JOIN departments d ON d.id=c.department_id WHERE st.id=${me.sid}`;
        if (!rows.length) return json(res, 404, { error: 'Student not found' });
        return json(res, 200, { card: rows[0] });
      }
      if (route === 'student/my-photo' && req.method === 'GET') {
        const rows = await sql`SELECT photo,photo_mime FROM students WHERE id=${me.sid}`;
        if (!rows.length || !rows[0].photo) return json(res, 404, { error: 'No photo' });
        res.statusCode = 200; res.setHeader('Content-Type', rows[0].photo_mime || 'image/jpeg'); res.setHeader('Cache-Control', 'private, no-store');
        return res.end(Buffer.from(rows[0].photo));
      }
      if (route === 'student/qr-mark' && req.method === 'POST') {
        const b = await readBody(req); await v15();
        const code = String(b.code || '').trim().toUpperCase();
        if (!/^[A-Z0-9]{6}$/.test(code)) return json(res, 400, { error: 'Enter the 6-character class code' });
        const rows = await sql`SELECT * FROM qr_tokens WHERE code=${code}`;
        if (!rows.length) return json(res, 404, { error: 'Code not found. Check with your staff.' });
        const t = rows[0];
        if (new Date(t.expires_at) < new Date()) { await sql`DELETE FROM qr_tokens WHERE code=${code}`; return json(res, 410, { error: 'Code expired. Ask staff for the new one.' }); }
        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        if (t.date !== today || Number(t.class_id) !== Number(me.cid)) return json(res, 403, { error: 'This code is not for your class today' });
        await sql`INSERT INTO attendance (student_id,subject_id,date,hour,status,marked_by) VALUES (${me.sid},${t.subject_id},${today},${t.hour},'present',${me.uid}) ON CONFLICT (student_id,date,hour) DO UPDATE SET status='present', subject_id=EXCLUDED.subject_id, marked_by=EXCLUDED.marked_by, marked_at=now()`;
        const sub = await sql`SELECT name FROM subjects WHERE id=${t.subject_id}`;
        return json(res, 200, { ok: true, subject: sub.length ? sub[0].name : 'Class', hour: t.hour });
      }
      return json(res, 404, { error: 'Not found' });
    }

    /* ================= ADMIN ONLY (rank >= 3) ================= */
    if (rank >= 3) {
      if (route === 'admin/student-view' && req.method === 'GET') {
        const sid=parseInt(q.student_id||'0');
        if(!sid)return json(res,400,{error:'student_id required'});
        const st=await sql`SELECT s.id,s.name,s.reg_no,s.roll_no,s.class_id,c.name AS class_name,c.semester FROM students s JOIN classes c ON c.id=s.class_id WHERE s.id=${sid}`;
        if(!st.length)return json(res,404,{error:'Student not found'});
        const cid=st[0].class_id;
        const att=await sql`SELECT status,COUNT(*)::int AS n FROM attendance WHERE student_id=${sid} GROUP BY status`;
        let present=0,total=0;att.forEach(r=>{total+=r.n;if(r.status==='present')present=r.n;});
        const attSummary=await sql`SELECT s.name AS subject,s.code,COUNT(*) FILTER(WHERE a.status='present')::int AS present,COUNT(a.id)::int AS total
          FROM subjects s LEFT JOIN attendance a ON a.subject_id=s.id AND a.student_id=${sid} WHERE s.class_id=${cid} GROUP BY s.id,s.name,s.code ORDER BY s.name`;
        const history=await sql`SELECT a.date::text AS date,a.hour,a.status,sb.name AS subject,u.name AS marked_by FROM attendance a JOIN subjects sb ON sb.id=a.subject_id LEFT JOIN users u ON u.id=a.marked_by WHERE a.student_id=${sid} ORDER BY a.date DESC,a.hour LIMIT 1000`;
        const internal=await computeInternal(sql,sid,cid);
        return json(res,200,{student:st[0],overall:{present,total,pct:total?Math.round(present/total*1000)/10:null},attendance:attSummary,history,internal});
      }
      if (route === 'admin/settings') {
        if(req.method==='GET'){const rows=await sql`SELECT key,value FROM app_settings ORDER BY key`;return json(res,200,{settings:Object.fromEntries(rows.map(r=>[r.key,r.value]))});}
        if(req.method==='POST'){
          const b=await readBody(req);
          const allowed=['cia_weight','assignment_weight','attendance_weight','library_weight','cia_raw_max','cia_pass','internal_pass','external_pass','external_max','upi_id','payee_name','exam_fee_note','principal_name','vice_principal_name','college_calendar_info','app_name','college_name','college_tagline','college_place'];
          const entries=Object.entries(b).filter(([k])=>allowed.includes(k));
          if(!entries.length)return json(res,400,{error:'No settings provided'});
          const merged=Object.fromEntries((await sql`SELECT key,value FROM app_settings`).map(r=>[r.key,r.value]));
          for(const [k,v] of entries){
            const str=String(v).trim(); if(str.length>300)return json(res,400,{error:'Value too long: '+k});
            if(k==='upi_id'&&str&&!/^[\w.\-]{2,80}@[\w.\-]{2,80}$/.test(str))return json(res,400,{error:'Invalid UPI ID'});
            if(['cia_weight','assignment_weight','attendance_weight','library_weight','cia_raw_max','cia_pass','internal_pass','external_pass','external_max'].includes(k)&&(!/^\d{1,2}(\.\d{1,2})?$/.test(str)||Number(str)>75))return json(res,400,{error:'Invalid mark setting: '+k});
            merged[k]=str;
          }
          if(Math.abs(Number(merged.cia_weight)+Number(merged.assignment_weight)+Number(merged.attendance_weight)+Number(merged.library_weight)-25)>0.001)return json(res,400,{error:'Internal component weights must total 25'});
          if(Number(merged.cia_raw_max)<=0||Number(merged.cia_pass)>Number(merged.cia_raw_max)||Number(merged.internal_pass)>25||Number(merged.external_pass)>Number(merged.external_max))return json(res,400,{error:'Pass marks exceed their maximum'});
          for(const [k,v] of entries)await sql`INSERT INTO app_settings(key,value) VALUES(${k},${merged[k]}) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value`;
          return json(res,200,{ok:true,settings:merged});
        }
      }
    }

    /* ================= STAFF + ADMIN (entry features) ================= */
    if (rank >= 1) {
      if(route==='admin/settings')return json(res,403,{error:'Admin access only'});
      if (route === 'admin/classes') {
        const rows = me.role === 'incharge'
          ? (myDept ? await sql`SELECT id, name, semester FROM classes WHERE department_id = ${myDept} ORDER BY id` : [])
          : await sql`SELECT id, name, semester FROM classes ORDER BY id`;
        return json(res, 200, { classes: rows });
      }

      if (route === 'admin/summary') {
        if (me.role === 'incharge') {
          if (!myDept) return json(res, 200, { students: 0, subjects: 0, today: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), markedHours: [], overall: { present: 0, total: 0, pct: null }, upcomingExams: 0 });
          const students = await sql`SELECT COUNT(*)::int AS n FROM students st JOIN classes c ON c.id=st.class_id WHERE c.department_id=${myDept}`;
          const subjects = await sql`SELECT COUNT(*)::int AS n FROM subjects sb JOIN classes c ON c.id=sb.class_id WHERE c.department_id=${myDept}`;
          const today0 = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
          const marked = await sql`SELECT a.hour, COUNT(*)::int AS n FROM attendance a JOIN students st ON st.id=a.student_id JOIN classes c ON c.id=st.class_id WHERE a.date=${today0} AND c.department_id=${myDept} GROUP BY a.hour ORDER BY a.hour`;
          const att = await sql`SELECT a.status, COUNT(*)::int AS n FROM attendance a JOIN students st ON st.id=a.student_id JOIN classes c ON c.id=st.class_id WHERE c.department_id=${myDept} GROUP BY a.status`;
          let present = 0, total = 0; att.forEach((r) => { total += r.n; if (r.status === 'present') present = r.n; });
          const upcoming = await sql`SELECT COUNT(*)::int AS n FROM exams e JOIN classes c ON c.id=e.class_id WHERE e.exam_date >= ${today0} AND c.department_id=${myDept}`;
          return json(res, 200, { students: students[0].n, subjects: subjects[0].n, today: today0, markedHours: marked, overall: { present, total, pct: total ? Math.round((present / total) * 1000) / 10 : null }, upcomingExams: upcoming[0].n });
        }
        const students = await sql`SELECT COUNT(*)::int AS n FROM students`;
        const subjects = await sql`SELECT COUNT(*)::int AS n FROM subjects`;
        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        const marked = await sql`SELECT hour, COUNT(*)::int AS n FROM attendance WHERE date = ${today} GROUP BY hour ORDER BY hour`;
        const att = await sql`SELECT status, COUNT(*)::int AS n FROM attendance GROUP BY status`;
        let present = 0, total = 0;
        att.forEach((r) => { total += r.n; if (r.status === 'present') present = r.n; });
        const upcoming = await sql`SELECT COUNT(*)::int AS n FROM exams WHERE exam_date >= ${today}`;
        return json(res, 200, {
          students: students[0].n, subjects: subjects[0].n, today, markedHours: marked,
          overall: { present, total, pct: total ? Math.round((present / total) * 1000) / 10 : null },
          upcomingExams: upcoming[0].n
        });
      }

      if (route === 'admin/roster' && req.method === 'GET') {
        const date = /^\d{4}-\d{2}-\d{2}$/.test(q.date || '') ? q.date : null;
        const hour = parseInt(q.hour || '0');
        const cid = parseInt(q.class_id || '0');
        if (!date || !hour || !cid) return json(res, 400, { error: 'date, hour and class_id required' });
        await v16(sql);
        if (!(await inMyDept(cid))) return json(res, 403, { error: 'Outside your department' });
        const wd = new Date(date + 'T12:00:00Z').getUTCDay();
        const dayRow = await sql`SELECT day_order FROM date_day_orders WHERE class_id=${Number(req.method==='POST' ? b.class_id : q.class_id)} AND date=${date}`;
        const dayOrder=dayRow.length?dayRow[0].day_order:(wd===0?7:wd);
        const tt = await sql`
          SELECT s.id, s.name, s.code, s.is_elective FROM timetable t JOIN subjects s ON s.id = t.subject_id
          WHERE t.class_id = ${cid} AND t.weekday = ${dayOrder} AND t.hour = ${hour}`;
        const students = await sql`
          SELECT s.id, s.name, s.reg_no, s.roll_no, a.status, a.reason, a.marked_at
          FROM students s
          LEFT JOIN attendance a ON a.student_id = s.id AND a.date = ${date} AND a.hour = ${hour}
          WHERE s.class_id = ${cid} ORDER BY s.roll_no NULLS LAST, s.name`;
        return json(res, 200, { date, hour, weekday: wd, dayOrder, subject: tt[0] || null, students });
      }

      if (route === 'admin/attendance' && req.method === 'POST') {
        await v16(sql);
        const b = await readBody(req);
        const date = b.date, hour = parseInt(b.hour || '0');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !hour || !Array.isArray(b.records))
          return json(res, 400, { error: 'date, hour and records required' });
        const wd = new Date(date + 'T12:00:00Z').getUTCDay();
        const dayRow = await dbRetry(() => sql`SELECT day_order FROM date_day_orders WHERE class_id=${Number(req.method==='POST' ? b.class_id : q.class_id)} AND date=${date}`);
        const dayOrder=dayRow.length?dayRow[0].day_order:(wd===0?7:wd);
        const tt = await dbRetry(() => sql`SELECT subject_id, class_id FROM timetable WHERE weekday = ${dayOrder} AND hour = ${hour} AND class_id = ${parseInt(b.class_id || '0')}`);
        if (!tt.length) return json(res, 400, { error: 'No subject scheduled for this class, day and hour' });
        if (!(await inMyDept(tt[0].class_id))) return json(res, 403, { error: 'Outside your department' });
        const subjectId = tt[0].subject_id;
        const normR = b.records.map(r => {
          const st0 = String(r.status || 'present');
          return { sid: Number(r.student_id), status: ['absent','od','leave','holiday'].includes(st0) ? st0 : 'present', reason: String(r.reason || '').slice(0, 300) || null };
        }).filter(r => Number.isFinite(r.sid));
        const memberRows = normR.length ? await dbRetry(() => sql('SELECT id FROM students WHERE id = ANY($1) AND class_id = $2', [normR.map(r => r.sid), tt[0].class_id])) : [];
        const memberSet = new Set(memberRows.map(m => m.id));
        const okR = normR.filter(r => memberSet.has(r.sid));
        let saved = 0;
        if (okR.length) {
          await dbRetry(() => sql(
            'INSERT INTO attendance (student_id, subject_id, date, hour, status, reason, marked_by, marked_at) SELECT * FROM unnest($1::int[], $2::int[], $3::date[], $4::int[], $5::text[], $6::text[], $7::int[], $8::timestamptz[]) ON CONFLICT (student_id, date, hour) DO UPDATE SET status = EXCLUDED.status, subject_id = EXCLUDED.subject_id, reason = EXCLUDED.reason, marked_by = EXCLUDED.marked_by, marked_at = now()',
            [okR.map(r => r.sid), okR.map(() => subjectId), okR.map(() => date), okR.map(() => hour), okR.map(r => r.status), okR.map(r => r.reason), okR.map(() => me.uid), okR.map(() => new Date().toISOString())]));
          saved = okR.length;
        }
        return json(res, 200, { ok: true, saved, subject_id: subjectId });
      }

      if (route === 'admin/students') {
        if (req.method === 'GET') {
          const cid = parseInt(q.class_id || '0');
          if (cid && !(await inMyDept(cid))) return json(res, 403, { error: 'Outside your department' });
          const rows = cid
            ? await sql`SELECT s.id, s.name, s.reg_no, s.roll_no, u.mobile, c.name AS class_name, s.class_id FROM students s LEFT JOIN users u ON u.id = s.user_id JOIN classes c ON c.id = s.class_id WHERE s.class_id = ${cid} ORDER BY s.roll_no NULLS LAST, s.name`
            : await sql`SELECT s.id, s.name, s.reg_no, s.roll_no, u.mobile, c.name AS class_name, s.class_id FROM students s LEFT JOIN users u ON u.id = s.user_id JOIN classes c ON c.id = s.class_id ORDER BY s.class_id, s.roll_no NULLS LAST, s.name`;
          return json(res, 200, { students: rows });
        }
        if (req.method === 'POST') {
          const b = await readBody(req);
          const mobile = cleanMobile(b.mobile);
          if (!b.name || !b.reg_no || !mobile || !b.class_id) return json(res, 400, { error: 'Name, register number, mobile and class are required' });
          if (!(await inMyDept(b.class_id))) return json(res, 403, { error: 'Outside your department' });
          const dupe = await sql`SELECT id FROM users WHERE mobile = ${mobile}`;
          if (dupe.length) return json(res, 409, { error: 'A user with this mobile number already exists' });
          const pw = String(b.password || 'student123');
          const u = await sql`INSERT INTO users (mobile, password_hash, role, name) VALUES (${mobile}, ${hashPassword(pw)}, 'student', ${String(b.name).trim()}) RETURNING id`;
          const newRoll = b.roll_no ? String(b.roll_no).trim().slice(0, 20) : null;
          try {
            const s = await sql`INSERT INTO students (user_id, class_id, reg_no, roll_no, name) VALUES (${u[0].id}, ${parseInt(b.class_id)}, ${String(b.reg_no).trim()}, ${newRoll}, ${String(b.name).trim()}) RETURNING id`;
            return json(res, 200, { ok: true, id: s[0].id });
          } catch (e) {
            await sql`DELETE FROM users WHERE id = ${u[0].id}`;
            if (String(e.message).includes('unique')) return json(res, 409, { error: 'Register number already exists' });
            throw e;
          }
        }
        if (req.method === 'DELETE') {
          const sid = parseInt(q.id || '0');
          if (!sid) return json(res, 400, { error: 'id required' });
          const st = await sql`SELECT user_id FROM students WHERE id = ${sid}`;
          if (!st.length) return json(res, 404, { error: 'Student not found' });
          await sql`DELETE FROM users WHERE id = ${st[0].user_id}`;
          return json(res, 200, { ok: true });
        }
      }

      if (route === 'admin/import-students' && req.method === 'POST') {
        const b = await readBody(req);
        const cid = Number(b.class_id);
        if (!cid) return json(res, 400, { error: 'Class required' });
        if (!(await inMyDept(cid))) return json(res, 403, { error: 'Outside your department' });
        const cls = await sql`SELECT id FROM classes WHERE id = ${cid}`;
        if (!cls.length) return json(res, 404, { error: 'Class not found' });
        const rows = Array.isArray(b.rows) ? b.rows.slice(0, 500) : [];
        if (!rows.length) return json(res, 400, { error: 'No rows to import' });
        const results = { inserted: 0, skipped: [] };
        const norm = [];
        const seenReg = new Set(), seenMob = new Set();
        for (let i = 0; i < rows.length; i++) {
          const r = rows[i] || {};
          const name = String(r.name || '').trim().slice(0, 120);
          const reg = String(r.reg_no || '').trim().slice(0, 20);
          const roll = String(r.roll_no || '').trim().slice(0, 20) || null;
          const mobile = cleanMobile(r.mobile);
          const pw = String(r.password || 'student123').slice(0, 60);
          if (!name || !reg) { results.skipped.push({ row: i + 1, reg_no: reg || null, reason: 'Missing name or register number' }); continue; }
          if (seenReg.has(reg.toUpperCase())) { results.skipped.push({ row: i + 1, reg_no: reg, reason: 'Duplicate register number inside file' }); continue; }
          if (mobile && !/^\d{10}$/.test(mobile)) { results.skipped.push({ row: i + 1, reg_no: reg, reason: 'Mobile must be 10 digits' }); continue; }
          if (mobile && seenMob.has(mobile)) { results.skipped.push({ row: i + 1, reg_no: reg, reason: 'Duplicate mobile inside file' }); continue; }
          seenReg.add(reg.toUpperCase()); if (mobile) seenMob.add(mobile);
          norm.push({ row: i + 1, name, reg, roll, mobile: mobile || null, pw });
        }
        if (!norm.length) return json(res, 200, { ok: true, ...results });
        const regs = norm.map(r => r.reg);
        const mobs = norm.filter(r => r.mobile).map(r => r.mobile);
        const dupeRegs = new Set((await sql('SELECT reg_no FROM students WHERE reg_no = ANY($1)', [regs])).map(x => x.reg_no));
        const dupeMobs = mobs.length ? new Set((await sql('SELECT mobile FROM users WHERE mobile = ANY($1)', [mobs])).map(x => x.mobile)) : new Set();
        const okRows = [];
        for (const r of norm) {
          if (dupeRegs.has(r.reg)) { results.skipped.push({ row: r.row, reg_no: r.reg, reason: 'Register number already exists' }); continue; }
          if (r.mobile && dupeMobs.has(r.mobile)) { results.skipped.push({ row: r.row, reg_no: r.reg, reason: 'Mobile number already used' }); continue; }
          okRows.push(r);
        }
        if (!okRows.length) return json(res, 200, { ok: true, ...results });
        const withLogin = okRows.filter(r => r.mobile);
        const idByMobile = {};
        if (withLogin.length) {
          const created = await sql(
            'INSERT INTO users (mobile, password_hash, role, name) SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[]) RETURNING id, mobile',
            [withLogin.map(r => r.mobile), withLogin.map(r => hashPassword(r.pw)), withLogin.map(() => 'student'), withLogin.map(r => r.name)]);
          for (const u of created) idByMobile[u.mobile] = u.id;
        }
        const ins = await sql(
          'INSERT INTO students (user_id, class_id, reg_no, roll_no, name) SELECT * FROM unnest($1::int[], $2::int[], $3::text[], $4::text[], $5::text[]) RETURNING id',
          [okRows.map(r => r.mobile ? (idByMobile[r.mobile] || null) : null), okRows.map(() => cid), okRows.map(r => r.reg), okRows.map(r => r.roll), okRows.map(r => r.name)]);
        results.inserted = ins.length;
        return json(res, 200, { ok: true, ...results });
      }

      if (route === 'admin/subjects') {
        if (req.method === 'GET') {
          const cid = parseInt(q.class_id || '0');
          const rows = cid
            ? await sql`SELECT id, name, code, is_elective, credits, class_id FROM subjects WHERE class_id = ${cid} ORDER BY is_elective, name`
            : await sql`SELECT id, name, code, is_elective, credits, class_id FROM subjects ORDER BY class_id, is_elective, name`;
          return json(res, 200, { subjects: rows });
        }
        if (req.method === 'POST') {
          const b = await readBody(req);
          if (!b.name || !b.code || !b.class_id) return json(res, 400, { error: 'Name, code and class are required' });
          if (!(await inMyDept(b.class_id))) return json(res, 403, { error: 'Outside your department' });
          const r = await sql`INSERT INTO subjects (class_id, name, code, is_elective, credits) VALUES (${parseInt(b.class_id)}, ${String(b.name).trim()}, ${String(b.code).trim().toUpperCase()}, ${!!b.is_elective}, ${parseInt(b.credits || '3')}) RETURNING id`;
          return json(res, 200, { ok: true, id: r[0].id });
        }
        if (req.method === 'DELETE') {
          const id = parseInt(q.id || '0');
          if (!id) return json(res, 400, { error: 'id required' });
          await sql`DELETE FROM subjects WHERE id = ${id}`;
          return json(res, 200, { ok: true });
        }
      }

      if (route === 'admin/exams') {
        if (req.method === 'GET') {
          const cid = parseInt(q.class_id || '0');
          const rows = cid
            ? await sql`SELECT e.id, e.title, e.exam_date::text AS exam_date, e.start_time::text AS start_time, e.duration_minutes, e.max_marks, e.min_marks, s.name AS subject, s.code FROM exams e JOIN subjects s ON s.id = e.subject_id WHERE e.class_id = ${cid} ORDER BY e.exam_date, e.start_time`
            : await sql`SELECT e.id, e.title, e.exam_date::text AS exam_date, e.start_time::text AS start_time, e.duration_minutes, e.max_marks, e.min_marks, s.name AS subject, s.code FROM exams e JOIN subjects s ON s.id = e.subject_id ORDER BY e.exam_date, e.start_time`;
          return json(res, 200, { exams: rows });
        }
        if (req.method === 'POST') {
          const b = await readBody(req);
          if (!b.title || !b.subject_id || !b.exam_date || !b.start_time) return json(res, 400, { error: 'Title, subject, date and start time are required' });
          const sub = await sql`SELECT class_id FROM subjects WHERE id = ${parseInt(b.subject_id)}`;
          if (!sub.length) return json(res, 404, { error: 'Subject not found' });
          if (!(await inMyDept(sub[0].class_id))) return json(res, 403, { error: 'Outside your department' });
          const r = await sql`INSERT INTO exams (class_id, subject_id, title, exam_date, start_time, duration_minutes, max_marks, min_marks)
            VALUES (${sub[0].class_id}, ${parseInt(b.subject_id)}, ${String(b.title).trim()}, ${b.exam_date}, ${b.start_time}, ${parseInt(b.duration_minutes || '180')}, ${parseInt(b.max_marks || '100')}, ${parseInt(b.min_marks || '35')}) RETURNING id`;
          return json(res, 200, { ok: true, id: r[0].id });
        }
        if (req.method === 'DELETE') {
          const id = parseInt(q.id || '0');
          if (!id) return json(res, 400, { error: 'id required' });
          await sql`DELETE FROM exams WHERE id = ${id}`;
          return json(res, 200, { ok: true });
        }
      }

      /* ================= v18: marks sheet workflow ================= */
      const loadSubject = async (id) => { const r = await sql`SELECT s.id,s.name,s.code,s.class_id,c.name AS class_name FROM subjects s JOIN classes c ON c.id=s.class_id WHERE s.id=${id}`; return r[0] || null; };
      const logSheet = (subject_id, assessment, action, note) => sql`INSERT INTO mark_sheet_log(subject_id,assessment,action,by_user,note) VALUES(${subject_id},${assessment},${action},${me.uid},${note || null})`;
      const loadCfg = async () => { const rows = await sql`SELECT key,value FROM app_settings WHERE key IN ('cia_weight','assignment_weight','attendance_weight','library_weight','cia_raw_max','cia_pass','internal_pass','external_pass','external_max')`; return Object.fromEntries(rows.map(r => [r.key, Number(r.value)])); };
      const sheetMap = (rows) => { const out = {}; ASSESS_KEYS.forEach(k => { out[k] = { status: 'open', max: ASSESS.find(a => a.key === k).max, locked_at: null, locked_by: null, granted_at: null, request: null }; }); rows.forEach(r => { if (!out[r.assessment]) return; out[r.assessment] = { status: r.status, max: r.max_marks || out[r.assessment].max, locked_at: r.locked_at, locked_by: r.locked_by_name || null, granted_at: r.granted_at, request: r.request_reason ? { reason: r.request_reason, by: r.requested_by_name || null, at: r.requested_at } : null }; }); return out; };
      const sheetRows = (subjectId) => sql`SELECT ms.*, u1.name AS locked_by_name, u2.name AS requested_by_name FROM mark_sheets ms LEFT JOIN users u1 ON u1.id=ms.locked_by LEFT JOIN users u2 ON u2.id=ms.requested_by WHERE ms.subject_id=${subjectId}`;

      if (route === 'admin/marksheet' && req.method === 'GET') {
        const subjectId = parseInt(q.subject_id || '0');
        if (!subjectId) return json(res, 400, { error: 'subject_id required' });
        const sub = await loadSubject(subjectId);
        if (!sub) return json(res, 404, { error: 'Subject not found' });
        if (!(await inMyDept(sub.class_id))) return json(res, 403, { error: 'Outside your department' });
        const [students, marks, att, shRows, sm, cfg] = await Promise.all([
          sql`SELECT id AS student_id, name, reg_no, roll_no FROM students WHERE class_id=${sub.class_id} ORDER BY roll_no NULLS LAST, name`,
          sql`SELECT student_id, assessment, marks_obtained, max_marks FROM marks WHERE subject_id=${subjectId}`,
          sql`SELECT student_id, COUNT(*) FILTER (WHERE status='present')::int AS present, COUNT(*)::int AS total FROM attendance WHERE subject_id=${subjectId} GROUP BY student_id`,
          sheetRows(subjectId),
          sql`SELECT ss.status, ss.submitted_at, ss.note, u.name AS submitted_by FROM subject_submissions ss LEFT JOIN users u ON u.id=ss.submitted_by WHERE ss.subject_id=${subjectId}`,
          loadCfg()
        ]);
        const sheets = sheetMap(shRows);
        const rows = students.map(st => {
          const mm = {}; marks.filter(m => m.student_id === st.student_id).forEach(m => { mm[m.assessment] = { score: Number(m.marks_obtained), max: m.max_marks }; });
          const aa = att.find(a => a.student_id === st.student_id) || { present: 0, total: 0 };
          const sc = scoreSubject(cfg, mm, aa);
          return { ...st, marks: Object.fromEntries(Object.entries(mm).map(([k, v]) => [k, v.score])), att: aa, internal: sc.internal, attendanceScore: sc.attendanceScore };
        });
        const coreLocked = CORE_KEYS.filter(k => sheets[k].status !== 'locked');
        const missing = CORE_KEYS.filter(k => rows.some(r => r.marks[k] === undefined));
        const noAttendance = rows.filter(r => !r.att.total).length;
        const submission = sm[0] ? { status: sm[0].status, at: sm[0].submitted_at, by: sm[0].submitted_by, note: sm[0].note } : { status: 'open', at: null, by: null, note: null };
        return json(res, 200, { subject: sub, assessments: ASSESS, students: rows, sheets, submission, cfg,
          readiness: { ready: !coreLocked.length && !missing.length && !noAttendance, notLocked: coreLocked, incomplete: missing, studentsWithoutAttendance: noAttendance } });
      }

      if (route === 'admin/marksheet' && req.method === 'POST') {
        const b = await readBody(req);
        const subjectId = parseInt(b.subject_id || '0'), assessment = String(b.assessment || ''), action = String(b.action || 'draft');
        if (!subjectId || !ASSESS_KEYS.includes(assessment) || !Array.isArray(b.records) || !['draft', 'lock'].includes(action)) return json(res, 400, { error: 'subject_id, assessment, records and action (draft or lock) required' });
        const sub = await loadSubject(subjectId);
        if (!sub) return json(res, 404, { error: 'Subject not found' });
        if (!(await inMyDept(sub.class_id))) return json(res, 403, { error: 'Outside your department' });
        const def = ASSESS.find(a => a.key === assessment);
        const maxMarks = def.max !== null ? def.max : parseInt(b.max_marks || '0');
        if (!Number.isInteger(maxMarks) || maxMarks < 1 || maxMarks > 200) return json(res, 400, { error: 'Max marks must be a whole number between 1 and 200' });
        const cur = (await sql`SELECT status FROM mark_sheets WHERE subject_id=${subjectId} AND assessment=${assessment}`)[0];
        const status = cur ? cur.status : 'open';
        if (status === 'locked') return json(res, 403, { error: assessment + ' is locked. Ask the admin to give you edit access.' });
        if (status === 'unlocked' && action !== 'lock') return json(res, 400, { error: 'Admin gave edit access. Change the marks and use Save & Lock to finish.' });
        const roster = await sql`SELECT id FROM students WHERE class_id=${sub.class_id}`;
        const inClass = new Set(roster.map(r => r.id));
        const vals = new Map(), blanks = [], bad = [];
        for (const r of b.records) {
          const id = Number(r.student_id);
          if (!inClass.has(id)) { bad.push('Student ' + r.student_id + ' is not in this class'); continue; }
          if (r.marks === null || r.marks === undefined || r.marks === '') { blanks.push(id); continue; }
          const v = Number(r.marks);
          if (!isFinite(v) || v < 0 || v > maxMarks) { bad.push('Marks must be 0 to ' + maxMarks + ' (student ' + id + ')'); continue; }
          vals.set(id, Math.round(v * 100) / 100);
        }
        if (bad.length) return json(res, 400, { error: bad[0], problems: bad.slice(0, 20) });
        if (action === 'lock') {
          const missing = roster.filter(r => !vals.has(r.id)).length;
          if (missing) return json(res, 400, { error: missing + ' student' + (missing > 1 ? 's have' : ' has') + ' no mark yet. Fill every row (enter 0 for absent) before Save & Lock.', missing });
        }
        const ids = [...vals.keys()], nums = ids.map(i => vals.get(i));
        const lockNow = action === 'lock';
        const rowsJson = JSON.stringify(ids.map((id, i) => ({ sid: id, v: nums[i] }))), blanksJson = JSON.stringify(blanks);
        await sql`WITH w AS (INSERT INTO marks(student_id,subject_id,assessment,marks_obtained,max_marks) SELECT x.sid,${subjectId},${assessment},x.v,${maxMarks} FROM jsonb_to_recordset(${rowsJson}::jsonb) AS x(sid int, v numeric) ON CONFLICT (student_id,subject_id,assessment) DO UPDATE SET marks_obtained=EXCLUDED.marks_obtained,max_marks=EXCLUDED.max_marks RETURNING 1), d AS (DELETE FROM marks WHERE subject_id=${subjectId} AND assessment=${assessment} AND student_id IN (SELECT jsonb_array_elements_text(${blanksJson}::jsonb)::int) RETURNING 1)
          INSERT INTO mark_sheets(subject_id,assessment,status,max_marks,locked_by,locked_at) VALUES(${subjectId},${assessment},${lockNow ? 'locked' : 'open'},${maxMarks},${lockNow ? me.uid : null},${lockNow ? new Date().toISOString() : null})
          ON CONFLICT (subject_id,assessment) DO UPDATE SET status=${lockNow ? 'locked' : 'open'}, max_marks=${maxMarks}, locked_by=${lockNow ? me.uid : null}, locked_at=${lockNow ? new Date().toISOString() : null}, request_reason=NULL, requested_by=NULL, requested_at=NULL`;
        if (lockNow) await logSheet(subjectId, assessment, status === 'unlocked' ? 'edited and locked again' : 'saved and locked', ids.length + ' marks');
        return json(res, 200, { ok: true, saved: ids.length, sheet_status: lockNow ? 'locked' : 'open' });
      }

      if (route === 'admin/sheet-access' && req.method === 'POST') {
        const b = await readBody(req);
        const subjectId = parseInt(b.subject_id || '0'), assessment = String(b.assessment || ''), action = String(b.action || '');
        if (!subjectId || !ASSESS_KEYS.includes(assessment) || !['request', 'grant', 'deny', 'relock'].includes(action)) return json(res, 400, { error: 'subject_id, assessment and action (request, grant, deny, relock) required' });
        const sub = await loadSubject(subjectId);
        if (!sub) return json(res, 404, { error: 'Subject not found' });
        if (!(await inMyDept(sub.class_id))) return json(res, 403, { error: 'Outside your department' });
        const cur = (await sql`SELECT status,request_reason FROM mark_sheets WHERE subject_id=${subjectId} AND assessment=${assessment}`)[0];
        if (!cur) return json(res, 404, { error: 'This column has not been saved yet' });
        if (action === 'request') {
          if (cur.status !== 'locked') return json(res, 409, { error: cur.status === 'unlocked' ? 'You already have edit access' : 'This column is not locked' });
          const reason = String(b.reason || '').trim().slice(0, 300);
          if (reason.length < 3) return json(res, 400, { error: 'Write a short reason for the admin' });
          await sql`UPDATE mark_sheets SET request_reason=${reason}, requested_by=${me.uid}, requested_at=now() WHERE subject_id=${subjectId} AND assessment=${assessment}`;
          await logSheet(subjectId, assessment, 'edit access requested', reason);
          return json(res, 200, { ok: true });
        }
        if (rank < 3) return json(res, 403, { error: 'Only the admin can do this' });
        if (action === 'grant') {
          if (cur.status !== 'locked') return json(res, 409, { error: 'This column is not locked' });
          await sql`UPDATE mark_sheets SET status='unlocked', granted_by=${me.uid}, granted_at=now(), request_reason=NULL, requested_by=NULL, requested_at=NULL WHERE subject_id=${subjectId} AND assessment=${assessment}`;
          let reopened = false;
          if (CORE_KEYS.includes(assessment)) { const r = await sql`UPDATE subject_submissions SET status='open', note='Reopened because ' || ${assessment} || ' was unlocked' WHERE subject_id=${subjectId} AND status='submitted' RETURNING 1`; reopened = r.length > 0; }
          await logSheet(subjectId, assessment, 'edit access granted', reopened ? 'Final result withdrawn until staff submit again' : null);
          return json(res, 200, { ok: true, reopened });
        }
        if (action === 'deny') {
          if (!cur.request_reason) return json(res, 409, { error: 'No pending request' });
          await sql`UPDATE mark_sheets SET request_reason=NULL, requested_by=NULL, requested_at=NULL WHERE subject_id=${subjectId} AND assessment=${assessment}`;
          await logSheet(subjectId, assessment, 'edit access denied', String(b.note || '').slice(0, 300) || null);
          return json(res, 200, { ok: true });
        }
        if (cur.status !== 'unlocked') return json(res, 409, { error: 'This column is not open for editing' });
        await sql`UPDATE mark_sheets SET status='locked', locked_at=now(), locked_by=${me.uid} WHERE subject_id=${subjectId} AND assessment=${assessment}`;
        await logSheet(subjectId, assessment, 'locked again without changes', null);
        return json(res, 200, { ok: true });
      }

      if (route === 'admin/subject-submit' && req.method === 'POST') {
        const b = await readBody(req);
        const subjectId = parseInt(b.subject_id || '0'), action = String(b.action || 'submit');
        if (!subjectId || !['submit', 'reopen'].includes(action)) return json(res, 400, { error: 'subject_id and action (submit or reopen) required' });
        const sub = await loadSubject(subjectId);
        if (!sub) return json(res, 404, { error: 'Subject not found' });
        if (!(await inMyDept(sub.class_id))) return json(res, 403, { error: 'Outside your department' });
        const cur = (await sql`SELECT status FROM subject_submissions WHERE subject_id=${subjectId}`)[0];
        if (action === 'reopen') {
          if (rank < 3) return json(res, 403, { error: 'Only the admin can reopen a submitted subject' });
          if (!cur || cur.status !== 'submitted') return json(res, 409, { error: 'This subject is not submitted' });
          await sql`UPDATE subject_submissions SET status='open', note=${'Reopened by admin'} WHERE subject_id=${subjectId}`;
          await logSheet(subjectId, '-', 'submission reopened', null);
          return json(res, 200, { ok: true });
        }
        if (cur && cur.status === 'submitted') return json(res, 409, { error: 'Already submitted' });
        if (b.confirm_attendance !== true) return json(res, 400, { error: 'Tick the box to confirm attendance is complete' });
        const [students, marks, att, shRows] = await Promise.all([
          sql`SELECT id FROM students WHERE class_id=${sub.class_id}`,
          sql`SELECT student_id, assessment FROM marks WHERE subject_id=${subjectId}`,
          sql`SELECT student_id, COUNT(*) FILTER (WHERE status='present')::int AS present, COUNT(*)::int AS total FROM attendance WHERE subject_id=${subjectId} GROUP BY student_id`,
          sheetRows(subjectId)
        ]);
        if (!students.length) return json(res, 409, { error: 'No students in this class' });
        const sheets = sheetMap(shRows);
        const problems = [];
        CORE_KEYS.forEach(k => {
          if (sheets[k].status !== 'locked') problems.push(ASSESS.find(a => a.key === k).short + ' is not saved and locked');
          else if (students.some(s => !marks.some(m => m.student_id === s.id && m.assessment === k))) problems.push(ASSESS.find(a => a.key === k).short + ' has missing marks');
        });
        const noAtt = students.filter(s => !att.some(a => a.student_id === s.id && a.total > 0)).length;
        if (noAtt) problems.push('Attendance is missing for ' + noAtt + ' student' + (noAtt > 1 ? 's' : ''));
        if (problems.length) return json(res, 409, { error: 'Not ready to submit: ' + problems.join('; '), problems });
        const snap = {}; att.forEach(a => { snap[String(a.student_id)] = { present: a.present, total: a.total }; });
        await sql`INSERT INTO subject_submissions(subject_id,status,submitted_by,submitted_at,att_snapshot,note) VALUES(${subjectId},'submitted',${me.uid},now(),${JSON.stringify(snap)}::jsonb,NULL) ON CONFLICT (subject_id) DO UPDATE SET status='submitted', submitted_by=${me.uid}, submitted_at=now(), att_snapshot=${JSON.stringify(snap)}::jsonb, note=NULL`;
        await logSheet(subjectId, '-', 'submitted, final result generated', students.length + ' students');
        return json(res, 200, { ok: true, students: students.length });
      }

      if (route === 'admin/approvals' && req.method === 'GET') {
        if (rank < 3) return json(res, 403, { error: 'Admin access only' });
        const pending = await sql`SELECT ms.subject_id, ms.assessment, ms.request_reason AS reason, ms.requested_at AS at, u.name AS requested_by, sb.name AS subject, sb.code, c.name AS class_name FROM mark_sheets ms JOIN subjects sb ON sb.id=ms.subject_id JOIN classes c ON c.id=sb.class_id LEFT JOIN users u ON u.id=ms.requested_by WHERE ms.request_reason IS NOT NULL AND ms.status='locked' ORDER BY ms.requested_at`;
        const open = await sql`SELECT ms.subject_id, ms.assessment, ms.granted_at AS at, sb.name AS subject, c.name AS class_name FROM mark_sheets ms JOIN subjects sb ON sb.id=ms.subject_id JOIN classes c ON c.id=sb.class_id WHERE ms.status='unlocked' ORDER BY ms.granted_at`;
        const log = await sql`SELECT l.at, l.action, l.assessment, l.note, u.name AS by_name, sb.name AS subject, c.name AS class_name FROM mark_sheet_log l LEFT JOIN users u ON u.id=l.by_user LEFT JOIN subjects sb ON sb.id=l.subject_id LEFT JOIN classes c ON c.id=sb.class_id ORDER BY l.at DESC LIMIT 40`;
        return json(res, 200, { pending, unlocked: open, log });
      }

      if (route === 'admin/consolidated' && req.method === 'GET') {
        const cid = Number(q.class_id);
        if (!cid) return json(res, 400, { error: 'class_id required' });
        if (!(await inMyDept(cid))) return json(res, 403, { error: 'Outside your department' });
        return json(res, 200, await buildConsolidated(sql, cid));
      }

      if (route === 'admin/marks') {
        if (req.method === 'GET') {
          const subjectId = parseInt(q.subject_id || '0');
          const assessment = String(q.assessment || '');
          if (!subjectId || !assessment) return json(res, 400, { error: 'subject_id and assessment required' });
          const sub = await sql`SELECT id, name, code, class_id FROM subjects WHERE id = ${subjectId}`;
          if (!sub.length) return json(res, 404, { error: 'Subject not found' });
          if (!(await inMyDept(sub[0].class_id))) return json(res, 403, { error: 'Outside your department' });
          const rows = await sql`
            SELECT s.id AS student_id, s.name, s.reg_no, s.roll_no, m.marks_obtained, m.max_marks
            FROM students s
            LEFT JOIN marks m ON m.student_id = s.id AND m.subject_id = ${subjectId} AND m.assessment = ${assessment}
            WHERE s.class_id = ${sub[0].class_id} ORDER BY s.roll_no NULLS LAST, s.name`;
          return json(res, 200, { subject: sub[0], assessment, students: rows });
        }
        if (req.method === 'POST') {
          const b = await readBody(req);
          const subjectId = parseInt(b.subject_id || '0');
          const assessment = String(b.assessment || '').trim();
          const maxMarks = parseInt(b.max_marks || '50');
          { const sc = await sql`SELECT class_id FROM subjects WHERE id=${subjectId}`; if (sc.length && !(await inMyDept(sc[0].class_id))) return json(res, 403, { error: 'Outside your department' }); }
          const requiredMax=assessment==='Internal Assessment 1'||assessment==='Internal Assessment 2'?75:assessment==='Assignment 1'||assessment==='Assignment 2'?3:assessment==='Library'?1:null;
          if(requiredMax!==null&&maxMarks!==requiredMax)return json(res,400,{error:'This assessment must be out of '+requiredMax});
          if(!Number.isInteger(maxMarks)||maxMarks<1||maxMarks>200)return json(res,400,{error:'Max marks must be between 1 and 200'});
          if (!subjectId || !assessment || !Array.isArray(b.records)) return json(res, 400, { error: 'subject_id, assessment and records required' });
          { const ls = await sql`SELECT status FROM mark_sheets WHERE subject_id=${subjectId} AND assessment=${assessment}`; if (ls.length && ls[0].status !== 'open') return json(res, 403, { error: assessment + ' is locked. Ask the admin to give you edit access.' }); }
          let saved = 0;
          for (const r of b.records) {
            if (r.marks === null || r.marks === undefined || r.marks === '') continue;
            const val = parseFloat(r.marks);
            if (isNaN(val) || val < 0 || val > maxMarks) continue;
            const member=await sql`SELECT id FROM students WHERE id=${Number(r.student_id)} AND class_id=(SELECT class_id FROM subjects WHERE id=${subjectId})`;
            if(!member.length)continue;
            await sql`
              INSERT INTO marks (student_id, subject_id, assessment, marks_obtained, max_marks)
              VALUES (${parseInt(r.student_id)}, ${subjectId}, ${assessment}, ${val}, ${maxMarks})
              ON CONFLICT (student_id, subject_id, assessment)
              DO UPDATE SET marks_obtained = EXCLUDED.marks_obtained, max_marks = EXCLUDED.max_marks`;
            saved++;
          }
          if (saved) await sql`INSERT INTO mark_sheets(subject_id,assessment,status,max_marks) VALUES(${subjectId},${assessment},'open',${maxMarks}) ON CONFLICT (subject_id,assessment) DO NOTHING`;
          return json(res, 200, { ok: true, saved });
        }
      }

      /* ----- wave 2: quizzes, assignments, rank list, export, my day, seating data ----- */
      if (route === 'admin/quizzes' && req.method === 'GET') {
        const cid = Number(q.class_id); if (!cid) return json(res, 400, { error: 'class_id required' });
        if (!(await inMyDept(cid))) return json(res, 403, { error: 'Outside your department' });
        await v15();
        const rows = await sql`SELECT qz.id,qz.title,qz.created_at::text AS created_at,sb.name AS subject,sb.code,(SELECT COUNT(*)::int FROM quiz_questions qq WHERE qq.quiz_id=qz.id) AS questions,(SELECT COUNT(*)::int FROM quiz_attempts qa WHERE qa.quiz_id=qz.id) AS attempts,u.name AS by_name FROM quizzes qz JOIN subjects sb ON sb.id=qz.subject_id LEFT JOIN users u ON u.id=qz.created_by WHERE sb.class_id=${cid} ORDER BY qz.id DESC LIMIT 100`;
        return json(res, 200, { quizzes: rows });
      }
      if (route === 'admin/quiz' && req.method === 'POST') {
        const b = await readBody(req); await v15();
        const subjectId = Number(b.subject_id); const title = String(b.title || '').trim().slice(0, 160);
        const qs = Array.isArray(b.questions) ? b.questions.slice(0, 50) : [];
        if (!subjectId || !title || !qs.length) return json(res, 400, { error: 'Subject, title and at least one question required' });
        const sub = await sql`SELECT class_id FROM subjects WHERE id=${subjectId}`;
        if (!sub.length) return json(res, 404, { error: 'Subject not found' });
        if (!(await inMyDept(sub[0].class_id))) return json(res, 403, { error: 'Outside your department' });
        const qz = await sql`INSERT INTO quizzes (subject_id,title,created_by) VALUES (${subjectId},${title},${me.uid}) RETURNING id`;
        let qi = 0;
        for (const item of qs) {
          const opts = Array.isArray(item.o) ? item.o.map(x => String(x || '').slice(0, 300)) : [];
          const correct = Number(item.correct);
          if (!String(item.q || '').trim() || opts.length !== 4 || !(correct >= 0 && correct <= 3)) continue;
          await sql`INSERT INTO quiz_questions (quiz_id,q,o1,o2,o3,o4,correct) VALUES (${qz[0].id},${String(item.q).slice(0, 1000)},${opts[0]},${opts[1]},${opts[2]},${opts[3]},${correct})`;
          qi++;
        }
        if (!qi) { await sql`DELETE FROM quizzes WHERE id=${qz[0].id}`; return json(res, 400, { error: 'No valid questions' }); }
        return json(res, 200, { ok: true, id: qz[0].id, questions: qi });
      }
      if (route === 'admin/quiz' && req.method === 'DELETE') {
        const id = Number(q.id); if (!id) return json(res, 400, { error: 'id required' });
        await v15();
        const qz = await sql`SELECT qz.id,qz.created_by,sb.class_id FROM quizzes qz JOIN subjects sb ON sb.id=qz.subject_id WHERE qz.id=${id}`;
        if (!qz.length) return json(res, 404, { error: 'Quiz not found' });
        if (rank < 3 && Number(qz[0].created_by) !== Number(me.uid)) return json(res, 403, { error: 'Only the creator or an admin can delete' });
        if (!(await inMyDept(qz[0].class_id))) return json(res, 403, { error: 'Outside your department' });
        await sql`DELETE FROM quizzes WHERE id=${id}`;
        return json(res, 200, { ok: true });
      }
      if (route === 'admin/quiz-results' && req.method === 'GET') {
        const id = Number(q.quiz_id); if (!id) return json(res, 400, { error: 'quiz_id required' });
        await v15();
        const qz = await sql`SELECT sb.class_id FROM quizzes qz JOIN subjects sb ON sb.id=qz.subject_id WHERE qz.id=${id}`;
        if (!qz.length) return json(res, 404, { error: 'Quiz not found' });
        if (!(await inMyDept(qz[0].class_id))) return json(res, 403, { error: 'Outside your department' });
        const rows = await sql`SELECT qa.id,st.name,st.reg_no,qa.score,qa.total,qa.created_at::text AS taken_at FROM quiz_attempts qa JOIN students st ON st.id=qa.student_id WHERE qa.quiz_id=${id} ORDER BY qa.score DESC, qa.id`;
        return json(res, 200, { attempts: rows });
      }
      if (route === 'admin/assignments' && req.method === 'GET') {
        const cid = Number(q.class_id); if (!cid) return json(res, 400, { error: 'class_id required' });
        if (!(await inMyDept(cid))) return json(res, 403, { error: 'Outside your department' });
        await v15();
        const rows = await sql`SELECT a.id,a.title,a.details,a.due_date::text AS due_date,sb.name AS subject,sb.id AS subject_id,(SELECT COUNT(*)::int FROM assignment_submissions sub WHERE sub.assignment_id=a.id) AS submissions FROM assignments a JOIN subjects sb ON sb.id=a.subject_id WHERE sb.class_id=${cid} ORDER BY a.id DESC LIMIT 100`;
        return json(res, 200, { assignments: rows });
      }
      if (route === 'admin/assignments' && req.method === 'POST') {
        const b = await readBody(req); await v15();
        const subjectId = Number(b.subject_id); const title = String(b.title || '').trim().slice(0, 160);
        if (!subjectId || !title) return json(res, 400, { error: 'Subject and title required' });
        const sub = await sql`SELECT class_id FROM subjects WHERE id=${subjectId}`;
        if (!sub.length) return json(res, 404, { error: 'Subject not found' });
        if (!(await inMyDept(sub[0].class_id))) return json(res, 403, { error: 'Outside your department' });
        const r = await sql`INSERT INTO assignments (subject_id,title,details,due_date,created_by) VALUES (${subjectId},${title},${String(b.details || '').slice(0, 2000)},${/^\d{4}-\d{2}-\d{2}$/.test(b.due_date || '') ? b.due_date : null},${me.uid}) RETURNING id`;
        return json(res, 200, { ok: true, id: r[0].id });
      }
      if (route === 'admin/assignments' && req.method === 'DELETE') {
        const id = Number(q.id); if (!id) return json(res, 400, { error: 'id required' });
        await v15();
        const a = await sql`SELECT sb.class_id,a.created_by FROM assignments a JOIN subjects sb ON sb.id=a.subject_id WHERE a.id=${id}`;
        if (!a.length) return json(res, 404, { error: 'Assignment not found' });
        if (rank < 3 && Number(a[0].created_by) !== Number(me.uid)) return json(res, 403, { error: 'Only the creator or an admin can delete' });
        if (!(await inMyDept(a[0].class_id))) return json(res, 403, { error: 'Outside your department' });
        await sql`DELETE FROM assignments WHERE id=${id}`;
        return json(res, 200, { ok: true });
      }
      if (route === 'admin/submissions' && req.method === 'GET') {
        const id = Number(q.assignment_id); if (!id) return json(res, 400, { error: 'assignment_id required' });
        await v15();
        const a = await sql`SELECT sb.class_id FROM assignments a JOIN subjects sb ON sb.id=a.subject_id WHERE a.id=${id}`;
        if (!a.length) return json(res, 404, { error: 'Assignment not found' });
        if (!(await inMyDept(a[0].class_id))) return json(res, 403, { error: 'Outside your department' });
        const rows = await sql`SELECT sub.id,st.name,st.reg_no,sub.answer,sub.filename,sub.mime,sub.grade,sub.feedback,sub.submitted_at::text FROM assignment_submissions sub JOIN students st ON st.id=sub.student_id WHERE sub.assignment_id=${id} ORDER BY st.name`;
        return json(res, 200, { submissions: rows });
      }
      if (route === 'admin/grade' && req.method === 'POST') {
        const b = await readBody(req); await v15();
        const id = Number(b.submission_id); const grade = Number(b.grade);
        if (!id || !Number.isFinite(grade) || grade < 0 || grade > 100) return json(res, 400, { error: 'submission_id and grade 0-100 required' });
        const row = await sql`SELECT sb.class_id FROM assignment_submissions sub JOIN assignments a ON a.id=sub.assignment_id JOIN subjects sb ON sb.id=a.subject_id WHERE sub.id=${id}`;
        if (!row.length) return json(res, 404, { error: 'Submission not found' });
        if (!(await inMyDept(row[0].class_id))) return json(res, 403, { error: 'Outside your department' });
        await sql`UPDATE assignment_submissions SET grade=${grade}, feedback=${String(b.feedback || '').slice(0, 500)}, graded_at=now() WHERE id=${id}`;
        return json(res, 200, { ok: true });
      }
      if (route === 'admin/ranklist' && req.method === 'GET') {
        const cid = Number(q.class_id); if (!cid) return json(res, 400, { error: 'class_id required' });
        if (!(await inMyDept(cid))) return json(res, 403, { error: 'Outside your department' });
        const students = await sql`SELECT id,name,reg_no FROM students WHERE class_id=${cid} ORDER BY name`;
        const out = [];
        for (const st of students) {
          const d = await computeInternal(sql, st.id, cid);
          const pub = d.subjects.filter(x => x.combined !== null);
          out.push({ name: st.name, reg_no: st.reg_no, subjects: pub.length, avg: pub.length ? Math.round(pub.reduce((a2, x) => a2 + x.combined, 0) / pub.length * 10) / 10 : null, passed: pub.filter(x => x.pass === true).length });
        }
        out.sort((x, y) => (y.avg === null ? -1 : y.avg) - (x.avg === null ? -1 : x.avg));
        out.forEach((r, i) => { r.rank = r.avg === null ? null : i + 1; });
        return json(res, 200, { ranklist: out });
      }
      if (route === 'admin/export' && req.method === 'GET') {
        const cid = Number(q.class_id); const kind = String(q.kind || '');
        if (!cid || !['attendance', 'marks', 'consolidated'].includes(kind)) return json(res, 400, { error: 'class_id and kind=attendance|marks|consolidated required' });
        if (!(await inMyDept(cid))) return json(res, 403, { error: 'Outside your department' });
        const d = await buildConsolidated(sql, cid);
        if (!d) return json(res, 404, { error: 'Class not found' });
        const buf = makeXlsx(consolidatedSheets(d, kind));
        res.statusCode = 200; res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('Content-Disposition', 'attachment; filename="' + kind + '-class-' + cid + '.xlsx"');
        return res.end(buf);
      }
      if (route === 'staff/today' && req.method === 'GET') {
        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        const wd = new Date(today + 'T12:00:00Z').getUTCDay();
        const rows = await sql`SELECT t.weekday,t.hour,c.name AS class_name,s.name AS subject,s.code,(SELECT day_order FROM date_day_orders dd WHERE dd.class_id=t.class_id AND dd.date=${today}) AS override_order FROM timetable t JOIN subjects s ON s.id=t.subject_id JOIN subject_details d ON d.subject_id=s.id AND d.staff_user_id=${me.uid} JOIN classes c ON c.id=t.class_id`;
        const periods = rows.filter(r => (r.override_order != null ? r.override_order : (wd === 0 ? 7 : wd)) === r.weekday)
          .map(r => ({ class_name: r.class_name, hour: r.hour, subject: r.subject, code: r.code }))
          .sort((a, b) => a.hour - b.hour);
        return json(res, 200, { today, periods });
      }
      if (route === 'college/student-photo' && req.method === 'GET') {
        const sid = Number(q.sid);
        if (!sid) return json(res, 400, { error: 'sid required' });
        if (rank < 1) return json(res, 403, { error: 'Not permitted' });
        const st = await sql`SELECT class_id,photo,photo_mime FROM students WHERE id=${sid}`;
        if (!st.length || !st[0].photo) return json(res, 404, { error: 'No photo' });
        if (!(await inMyDept(st[0].class_id))) return json(res, 403, { error: 'Outside your department' });
        res.statusCode = 200; res.setHeader('Content-Type', st[0].photo_mime || 'image/jpeg'); res.setHeader('Cache-Control', 'private, no-store');
        return res.end(Buffer.from(st[0].photo));
      }

      /* ----- wave 3: QR attendance + question bank ----- */
      if (route === 'admin/qr-token' && req.method === 'POST') {
        const b = await readBody(req); await v15();
        const cid = Number(b.class_id), hour = Number(b.hour);
        if (!cid || !hour) return json(res, 400, { error: 'class_id and hour required' });
        if (!(await inMyDept(cid))) return json(res, 403, { error: 'Outside your department' });
        const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
        const wd = new Date(today + 'T12:00:00Z').getUTCDay();
        const ov = await sql`SELECT day_order FROM date_day_orders WHERE class_id=${cid} AND date=${today}`;
        const dayOrder = ov.length ? ov[0].day_order : (wd === 0 ? 7 : wd);
        const slot = await sql`SELECT subject_id FROM timetable WHERE class_id=${cid} AND weekday=${dayOrder} AND hour=${hour}`;
        if (!slot.length) return json(res, 404, { error: 'No subject in this slot today' });
        const code = Array.from({ length: 6 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 31)]).join('');
        await sql`INSERT INTO qr_tokens (code,class_id,subject_id,date,hour,expires_at) VALUES (${code},${cid},${slot[0].subject_id},${today},${hour}, now() + interval '15 minutes')`;
        await sql`DELETE FROM qr_tokens WHERE expires_at < now() - interval '1 day'`;
        return json(res, 200, { code, date: today, hour, subject_id: slot[0].subject_id });
      }
      if (route === 'admin/question-bank' && req.method === 'GET') {
        const subjectId = Number(q.subject_id); if (!subjectId) return json(res, 400, { error: 'subject_id required' });
        await v15();
        const sub = await sql`SELECT class_id FROM subjects WHERE id=${subjectId}`;
        if (!sub.length) return json(res, 404, { error: 'Subject not found' });
        if (!(await inMyDept(sub[0].class_id))) return json(res, 403, { error: 'Outside your department' });
        const rows = await sql`SELECT id,q,o1,o2,o3,o4,correct FROM question_bank WHERE subject_id=${subjectId} ORDER BY id DESC LIMIT 200`;
        return json(res, 200, { questions: rows });
      }
      if (route === 'admin/question-bank' && req.method === 'POST') {
        const b = await readBody(req); await v15();
        const subjectId = Number(b.subject_id); const qs = Array.isArray(b.questions) ? b.questions.slice(0, 50) : [];
        if (!subjectId || !qs.length) return json(res, 400, { error: 'subject_id and questions required' });
        const sub = await sql`SELECT class_id FROM subjects WHERE id=${subjectId}`;
        if (!sub.length) return json(res, 404, { error: 'Subject not found' });
        if (!(await inMyDept(sub[0].class_id))) return json(res, 403, { error: 'Outside your department' });
        let n = 0;
        for (const item of qs) {
          const opts = Array.isArray(item.o) ? item.o.map(x => String(x || '').slice(0, 300)) : [];
          const correct = Number(item.correct);
          if (!String(item.q || '').trim() || opts.length !== 4 || !(correct >= 0 && correct <= 3)) continue;
          await sql`INSERT INTO question_bank (subject_id,q,o1,o2,o3,o4,correct,created_by) VALUES (${subjectId},${String(item.q).slice(0, 1000)},${opts[0]},${opts[1]},${opts[2]},${opts[3]},${correct},${me.uid})`;
          n++;
        }
        if (!n) return json(res, 400, { error: 'No valid questions' });
        return json(res, 200, { ok: true, added: n });
      }
      if (route === 'admin/question-bank' && req.method === 'DELETE') {
        const id = Number(q.id); if (!id) return json(res, 400, { error: 'id required' });
        await v15();
        const row = await sql`SELECT sb.class_id FROM question_bank qb JOIN subjects sb ON sb.id=qb.subject_id WHERE qb.id=${id}`;
        if (!row.length) return json(res, 404, { error: 'Question not found' });
        if (!(await inMyDept(row[0].class_id))) return json(res, 403, { error: 'Outside your department' });
        await sql`DELETE FROM question_bank WHERE id=${id}`;
        return json(res, 200, { ok: true });
      }
      if (route === 'admin/quiz-from-bank' && req.method === 'POST') {
        const b = await readBody(req); await v15();
        const subjectId = Number(b.subject_id); const count = Math.min(Math.max(Number(b.count) || 5, 1), 25);
        const title = String(b.title || '').trim().slice(0, 160) || 'Auto quiz';
        const sub = await sql`SELECT class_id FROM subjects WHERE id=${subjectId}`;
        if (!sub.length) return json(res, 404, { error: 'Subject not found' });
        if (!(await inMyDept(sub[0].class_id))) return json(res, 403, { error: 'Outside your department' });
        const bank = await sql`SELECT q,o1,o2,o3,o4,correct FROM question_bank WHERE subject_id=${subjectId} ORDER BY random() LIMIT ${count}`;
        if (!bank.length) return json(res, 400, { error: 'Question bank is empty for this subject' });
        const qz = await sql`INSERT INTO quizzes (subject_id,title,created_by) VALUES (${subjectId},${title},${me.uid}) RETURNING id`;
        for (const item of bank) await sql`INSERT INTO quiz_questions (quiz_id,q,o1,o2,o3,o4,correct) VALUES (${qz[0].id},${item.q},${item.o1},${item.o2},${item.o3},${item.o4},${item.correct})`;
        return json(res, 200, { ok: true, id: qz[0].id, questions: bank.length });
      }

      if (route === 'admin/users' && rank >= 3) {
        if (req.method === 'GET') {
          const rows = await sql`SELECT u.id,u.name,u.mobile,u.role,p.title,p.department_id,d.name AS dept,st.reg_no,c.name AS class_name FROM users u LEFT JOIN staff_profiles p ON p.user_id=u.id LEFT JOIN departments d ON d.id=p.department_id LEFT JOIN students st ON st.user_id=u.id LEFT JOIN classes c ON c.id=st.class_id ORDER BY CASE u.role WHEN 'superadmin' THEN 0 WHEN 'admin' THEN 1 WHEN 'incharge' THEN 2 WHEN 'staff' THEN 3 ELSE 4 END, u.name LIMIT 300`;
          const depts = await sql`SELECT id,name FROM departments ORDER BY name`;
          const classes = await sql`SELECT id,name FROM classes ORDER BY id`;
          return json(res, 200, { users: rows, departments: depts, classes });
        }
        if (req.method === 'POST') {
          const b = await readBody(req);
          if (b.action === 'reset') {
            const uid = Number(b.user_id); const pw = String(b.password || '');
            if (!uid || pw.length < 6) return json(res, 400, { error: 'user_id and a password of 6+ chars required' });
            const target = await sql`SELECT role FROM users WHERE id=${uid}`;
            if (!target.length) return json(res, 404, { error: 'User not found' });
            if (target[0].role === 'superadmin' && Number(me.uid) !== uid) return json(res, 403, { error: 'Cannot reset another super admin' });
            await sql`UPDATE users SET password_hash=${hashPassword(pw)} WHERE id=${uid}`;
            return json(res, 200, { ok: true });
          }
          const role = String(b.role || '');
          if (!['student', 'staff', 'incharge', 'admin', 'superadmin', 'parent'].includes(role)) return json(res, 400, { error: 'Invalid role' });
        if (role === 'superadmin' && rank < 4) return json(res, 403, { error: 'Only a super admin can create another super admin' });
          const mobile = cleanMobile(b.mobile), name = String(b.name || '').trim();
          if (!name || !/^\d{10}$/.test(mobile)) return json(res, 400, { error: 'Name and valid 10-digit mobile required' });
          const dupe = await sql`SELECT id FROM users WHERE mobile=${mobile}`;
          if (dupe.length) return json(res, 409, { error: 'Mobile already registered' });
          const pw = String(b.password || 'jmc12345');
          if (pw.length < 6) return json(res, 400, { error: 'Password must be 6+ chars' });
          const u = await sql`INSERT INTO users (mobile,password_hash,role,name) VALUES (${mobile},${hashPassword(pw)},${role},${name}) RETURNING id`;
          try {
            if (role === 'student') {
              const cid = Number(b.class_id); const reg = String(b.reg_no || '').trim();
              if (!cid || !reg) throw new Error('bad-student');
              await sql`INSERT INTO students (user_id,class_id,reg_no,name) VALUES (${u[0].id},${cid},${reg},${name})`;
            } else if (role === 'parent') {
              await v15();
              let stuId = Number(b.student_id) || 0;
              if (!stuId && b.reg_no) { const sr = await sql`SELECT id FROM students WHERE reg_no=${String(b.reg_no).trim()}`; stuId = sr.length ? sr[0].id : 0; }
              if (!stuId) throw new Error('bad-parent');
              await sql`INSERT INTO parent_links (user_id,student_id) VALUES (${u[0].id},${stuId}) ON CONFLICT DO NOTHING`;
            } else {
              await sql`INSERT INTO staff_profiles (user_id,title,department_id) VALUES (${u[0].id},${String(b.title || role).slice(0, 80)},${Number(b.department_id) || null}) ON CONFLICT (user_id) DO NOTHING`;
            }
          } catch (e) { await sql`DELETE FROM users WHERE id=${u[0].id}`; return json(res, 400, { error: role === 'parent' ? 'Parent needs a linked student (register number)' : 'Student needs class and register number' }); }
          return json(res, 200, { ok: true, id: u[0].id });
        }
        if (req.method === 'DELETE') {
          const uid = Number(q.id || '0');
          if (!uid) return json(res, 400, { error: 'id required' });
          if (uid === Number(me.uid)) return json(res, 400, { error: 'Cannot remove yourself' });
          const target = await sql`SELECT role FROM users WHERE id=${uid}`;
          if (!target.length) return json(res, 404, { error: 'User not found' });
          if (target[0].role === 'superadmin') return json(res, 403, { error: 'Cannot remove a super admin' });
          await sql`DELETE FROM users WHERE id=${uid}`;
          return json(res, 200, { ok: true });
        }
      }
      if (route === 'admin/users') return json(res, 403, { error: 'Super admin access only' });
      return json(res, 404, { error: 'Not found' });
    }

    return json(res, 403, { error: 'Unknown role' });
  } catch (e) {
    return json(res, 500, { error: 'Server error: ' + e.message });
  }
};
