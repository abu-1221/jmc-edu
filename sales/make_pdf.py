from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, KeepTogether

ACCENT = colors.HexColor('#6a5ae0'); DARK = colors.HexColor('#23203a'); GREY = colors.HexColor('#55556a')
def st(name, **kw):
    base = dict(fontName='Helvetica', fontSize=9.5, leading=13, textColor=DARK)
    base.update(kw); return ParagraphStyle(name, **base)
H1 = st('H1', fontName='Helvetica-Bold', fontSize=20, leading=24, textColor=ACCENT)
SUB = st('SUB', fontSize=11, leading=15, textColor=GREY)
H2 = st('H2', fontName='Helvetica-Bold', fontSize=12.5, leading=16, textColor=ACCENT, spaceBefore=12, spaceAfter=4)
BODY = st('BODY', spaceAfter=4)
SMALL = st('SMALL', fontSize=8.5, leading=11.5, textColor=GREY)
CELL = st('CELL', fontSize=8.8, leading=11.5)
CELLB = st('CELLB', fontName='Helvetica-Bold', fontSize=8.8, leading=11.5, textColor=colors.white)

doc = SimpleDocTemplate('JMC-Tracker-Sales-Report.pdf', pagesize=A4, leftMargin=16*mm, rightMargin=16*mm, topMargin=15*mm, bottomMargin=14*mm, title='JMC Tracker - Product & Sales Report')
E = []
E.append(Paragraph('JMC Tracker (JMC EDU)', H1))
E.append(Paragraph('College attendance, marks and student-record management - web app + Android app, one server, shared live data', SUB))
E.append(Paragraph('Product and sales report · 28 October 2026 · Prepared for internal sales use', SMALL))
E.append(Spacer(1, 6))

E.append(Paragraph('Purpose', H2))
E.append(Paragraph('JMC Tracker is a phone-first college management app for autonomous arts and science colleges. It is designed to replace paper attendance registers, manual internal-mark calculation and scattered student records with one shared system: staff mark attendance and marks from their phone, students and parents view their own records, and the college office manages classes, subjects, exams and reports from the same data.', BODY))

E.append(Paragraph('Who it is for', H2))
E.append(Paragraph('Colleges running UG/PG programmes with CIA (internal) assessment. Daily users: students, teaching staff, department in-charges (HODs), the college office, and parents. The demonstration deployment runs 10 classes with 250 demo students - 25 demo records from the original build plus 225 added in this upgrade. No real student records are used.', BODY))

E.append(Paragraph('Roles and privileges', H2))
rows = [
    [Paragraph('Role', CELLB), Paragraph('Privileges', CELLB)],
    [Paragraph('Student', CELL), Paragraph('View own attendance percentage and history, marks and results, timetable, exam schedule, fee instructions, library dues, study materials and announcements. Submit own assignments, attempt quizzes, mark own attendance via QR in class, download own digital ID card and progress card. Cannot see other students\' records.', CELL)],
    [Paragraph('Parent', CELL), Paragraph('Read-only view of their own child\'s attendance, marks and progress. No edit rights, no other students\' data. Verified live: parent sees own child attendance, marks and progress only.', CELL)],
    [Paragraph('Staff', CELL), Paragraph('Mark attendance for their classes, enter marks for their subjects, publish study materials, assignments and quizzes, view class rosters and the college-wide dashboard summary. Cannot change settings, manage users, or edit college identity.', CELL)],
    [Paragraph('Dept In-Charge (HOD)', CELL), Paragraph('Mark attendance and enter marks like staff, but scoped to their own department only: department classes, students and subjects, marks edit-request approvals, department reports. Cannot see other departments\' records or change college settings.', CELL)],
    [Paragraph('Admin (college office)', CELL), Paragraph('Manage students (add one by one, Excel import with preview, Excel export), subjects, exams and user accounts; configure marking logic (CIA weights, pass marks); edit the college identity (app name, college name, tagline, place) shown across the app; manage calendar details and fee payment instructions; review marks edit requests. Cannot manage other administrators.', CELL)],
    [Paragraph('Super Admin', CELL), Paragraph('Everything Admin can do, plus administrator account management. Highest privilege; intended for one owner account per college.', CELL)],
]
t = Table(rows, colWidths=[34*mm, 144*mm])
t.setStyle(TableStyle([
    ('BACKGROUND', (0,0), (-1,0), ACCENT), ('ROWBACKGROUNDS', (0,1), (-1,-1), [colors.white, colors.HexColor('#f4f4fd')]),
    ('GRID', (0,0), (-1,-1), 0.4, colors.HexColor('#c9c9ec')), ('VALIGN', (0,0), (-1,-1), 'TOP'),
    ('LEFTPADDING', (0,0), (-1,-1), 5), ('RIGHTPADDING', (0,0), (-1,-1), 5), ('TOPPADDING', (0,0), (-1,-1), 4), ('BOTTOMPADDING', (0,0), (-1,-1), 4)]))
E.append(t)

E.append(Paragraph('Modules', H2))
E.append(Paragraph('Attendance (hour-wise, QR option, shortage flag below 75%) · Marks and internal assessment with configurable CIA weights · Exams and semester results · Timetable and college calendar · Exam fees with UPI payment instructions · Library dues · Study materials · Assignments and quizzes · Announcements · Digital ID card and progress card · CGPA calculator · Analytics and rank lists · College records · User management · Excel import/export · College identity (white-label) settings.', BODY))

E.append(KeepTogether([Paragraph('Verified live on 28 October 2026 (demonstration deployment)', H2), Paragraph('Sign-in and role logins for admin, staff, in-charge, student and parent; college-identity editing from settings with the new name shown on the sign-in page; Excel student import (sample file previewed in the app, 225 sample students actually loaded through the import route across 9 classes with duplicate protection); Excel attendance export (downloaded and opened as a real workbook); attendance marking for a full class in one action, visible immediately in the student\'s own view; department scoping (in-charge sees 50 own-department students where staff see all 250); access control checks (student and outsider accounts denied admin routes; one student cannot read another\'s record); removal of demo-password disclosure from the user-management API and screen.', BODY)]))

E.append(Paragraph('Module verification detail (production walkthrough + automated suite)', H2))
E.append(Paragraph("Parent role, QR attendance marking, marks entry with edit-request approvals, quizzes, assignment submission and grading, library and fee screens, digital ID card, progress card, CGPA calculator, announcements posting, user management, calendar attachments. Verified live on the production deployment on 28 October: parent role (own-child view only), announcements posting and removal, attendance entry and the student attendance view, marks save-and-lock with completeness validation and admin edit-grant, user management, Excel student import and Excel attendance export, and the student screens for quizzes, assignments, materials, library, fees, exams and timetable. The automated suite (17 API and 10 interface checks) asserts the marks lifecycle end to end, role scoping, Excel import/export and college-identity settings. QR attendance marking, digital ID card, progress card, CGPA calculator and calendar attachments are implemented and checked by source inspection and local tests.", BODY))

E.append(KeepTogether([
    Paragraph('Features that can be added (on request)', H2),
    Paragraph('SMS/WhatsApp attendance alerts to parents · online fee payment with automatic receipt reconciliation · biometric or face-recognition attendance · hostel and transport modules · admission and enquiry module · NAAC/NIRF and university-format report exports · staff leave management · multi-college reseller console with per-college branding and data separation.', BODY)]))

E.append(Paragraph('Advantages (design goals)', H2))
E.append(Paragraph('Phone-first: daily use needs no computer. No installation for web users; the Android app wraps the same live system and connects to the same server and database, so web and app share one data source (verified live for the web app; confirmed for the app build by static inspection - on-device emulator verification is pending, owned by us). Excel in, Excel out: office staff keep their existing sheets. Department scoping matches college hierarchy. The college keeps ownership of its data. These are design goals for positioning, not measured performance guarantees.', BODY))

E.append(Paragraph('Distinguishing points', H2))
E.append(Paragraph('White-label identity: college name, tagline and place are edited in settings and shown on the sign-in page and across the web app (verified live); receipts, ID cards and the app read the same settings (source-inspected and locally tested). One server serves both web and app, so both share a single data source. Marking logic (CIA weights, pass marks, conversions) is configurable per institution rather than hard-coded.', BODY))

PR=[Paragraph('Recommended pricing (proposal - assumptions stated)', H2)]
rows = [
    [Paragraph('Item', CELLB), Paragraph('Suggested price', CELLB), Paragraph('Notes and assumptions', CELLB)],
    [Paragraph('One-time setup and branding', CELL), Paragraph('Rs. 25,000', CELL), Paragraph('Covers our time: identity setup, classes/subjects/staff onboarding, student data import from the college\'s existing Excel records, staff orientation.', CELL)],
    [Paragraph('Annual subscription', CELL), Paragraph('Rs. 15,000 / year', CELL), Paragraph('Up to 1,000 students. Covers maintenance and feature updates. Does NOT include third-party infrastructure costs - see below.', CELL)],
    [Paragraph('Additional students', CELL), Paragraph('Rs. 12 / student / year', CELL), Paragraph('Beyond the first 1,000 students.', CELL)],
    [Paragraph('Optional add-on modules', CELL), Paragraph('Quoted separately', CELL), Paragraph('SMS/WhatsApp alerts, payment gateway, biometric attendance, hostel/transport.', CELL)],
]
t = Table(rows, colWidths=[48*mm, 32*mm, 98*mm])
t.setStyle(TableStyle([
    ('BACKGROUND', (0,0), (-1,0), ACCENT), ('ROWBACKGROUNDS', (0,1), (-1,-1), [colors.white, colors.HexColor('#f4f4fd')]),
    ('GRID', (0,0), (-1,-1), 0.4, colors.HexColor('#c9c9ec')), ('VALIGN', (0,0), (-1,-1), 'TOP'),
    ('LEFTPADDING', (0,0), (-1,-1), 5), ('RIGHTPADDING', (0,0), (-1,-1), 5), ('TOPPADDING', (0,0), (-1,-1), 4), ('BOTTOMPADDING', (0,0), (-1,-1), 4)]))
PR.append(t)
PR.append(Spacer(1, 3))
PR.append(Paragraph("Pricing assumptions: current demo hosting (Vercel Hobby) is licensed for non-commercial use only, so a sold deployment moves to a commercial-permitted host. Free commercial-permitted options exist: the Netlify free plan explicitly allows commercial projects, the Cloudflare Pages/Workers free tier permits commercial use, and the Render free tier grants 750 instance hours per month (idle services sleep). These free tiers carry usage limits; if a college outgrows them, a paid plan at the provider's then-current rates applies. Hosting is NOT included above either way and must be passed through or priced in. Also excluded: SMS/WhatsApp gateway charges, payment-gateway fees, Google Play Console one-time fee (US$25) if the app is published, and on-call support. Prices are a recommendation for discussion, not a committed quote; adjust per college and negotiation. Login credentials for a hands-on demo are shared privately on request, never printed. Sources: vercel.com/docs/accounts/plans/hobby - netlify.com/blog/introducing-netlify-free-plan - community.cloudflare.com/t/971058 - render.com/docs/free.", SMALL))
E.append(KeepTogether(PR))

E.append(Paragraph('Readiness notes (internal)', H2))
E.append(Paragraph("The current deployment is a demonstration environment: 10 classes, 250 demo students (25 original demo records plus 225 added in this upgrade), no real student records. The parent role and the items in the Verified live list above are verified on the production deployment; the Android app delivered is the same build previously distributed (restored byte-identical), with on-device emulator verification still owned by us - it is currently blocked by a billing limit on the deployment GitHub account, which needs the account owner to review GitHub billing settings. Demonstration logins were publicly visible on the sign-in page until 28 October; they remain active for now. Rotating them to owner-chosen credentials before any real-college rollout rests with the owner. The admin user list previously disclosed demo passwords to administrators; that disclosure was removed and the removal verified on 28 October. New administrator credentials are collected only through a secure vault link, never in chat or documents.", BODY))
doc.build(E)
print('PDF v2 built')
