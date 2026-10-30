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
E.append(Paragraph('Product and sales report · 28 October 2026, updated 30 October 2026 · Prepared for internal sales use', SMALL))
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

E.append(KeepTogether([Paragraph('Verified live on 28 October 2026 (demonstration deployment)', H2), Paragraph('Sign-in and role logins for super admin, admin, staff, in-charge, student and parent; college-identity editing from settings with the new name shown on the sign-in page; Excel student import (sample file previewed in the app, 225 sample students actually loaded through the import route across 9 classes with duplicate protection); Excel attendance export (downloaded and opened as a real workbook); attendance marking for a full class in one action, visible immediately in the student\'s own view; department scoping (in-charge sees 50 own-department students where staff see all 250); access control checks (student and outsider accounts denied admin routes; one student cannot read another\'s record); removal of demo-password disclosure from the user-management API and screen. Same day, later pass: every menu route for all six roles (105 screens, real sign-ins, phone viewport) rendered with zero script errors, zero failed data calls and zero error cards; every button, dropdown, tab, search box, upload and print/export control exercised - safe actions on the live demo, account-creating and delete/reset actions on an isolated local copy of the full system; the 250-student master roster workbook plus ten per-class Excel import files verified end-to-end through the real import route (250/250 rows, no duplicates, correct class placement) on that isolated copy, with no production re-import.', BODY)]))


E.append(KeepTogether([Paragraph('Security hardening applied 28 October 2026 (verified live)', H2),
Paragraph("Demo passwords removed from the public sign-in page and from the administrator user list (removal verified live). Security headers on every response: strict transport security, frame denial, referrer and permissions policy, and a strict content security policy - scripts restricted to same-origin files only (no inline scripts anywhere in the app); the only documented allowance is inline style attributes used by the app screen templates, and that allowance is deliberate and listed here rather than silently broad. A stale-session defect that could show a valid student not-found error was fixed and verified with negative access tests (one student cannot read or override another student record). Attendance QR codes are generated and rendered locally inside the app using a vendored open-source library; the earlier third-party QR image service has been removed entirely and the content security policy now permits images only from the app itself. No attendance code or student data is sent to an external QR service.", BODY)]))
E.append(Paragraph('Module verification detail (production walkthrough + automated suite)', H2))
E.append(Paragraph("Exercised live on the production deployment on 28 October across all six roles: sign-in for super admin, admin, in-charge, staff, student and parent; college-identity editing and restore; Excel student import (225 records across 9 classes, duplicate protection) and Excel attendance export; attendance by bulk entry, by staff records write, and by QR code full cycle (code issued, student marked present, wrong code rejected); marks save-and-lock with completeness validation and admin edit-grant; quiz creation by admin, staff and in-charge plus student attempt and scoring; assignment creation, student submission, admin grading with feedback and the student reading the grade; exam scheduling; study-material and calendar attachment upload with file-type validation; timetable slot editing; fee status update with invalid-status rejection; library book return; announcements posting and removal; department scoping (in-charge 50 own-department students vs college-wide for staff/admin). The automated suite (17 API and 22 interface checks) asserts the marks lifecycle end to end, role scoping, Excel import/export and college-identity settings. Digital ID card, progress card and CGPA calculator are verified live with rendered pages inspected (college crest, identity and live computed data present on each).", BODY))

E.append(KeepTogether([
    Paragraph('Features that can be added (on request)', H2),
    Paragraph('SMS/WhatsApp attendance alerts to parents · online fee payment with automatic receipt reconciliation · biometric or face-recognition attendance · hostel and transport modules · admission and enquiry module · NAAC/NIRF and university-format report exports · staff leave management · multi-college reseller console with per-college branding and data separation.', BODY)]))

E.append(KeepTogether([Paragraph('Advantages (design goals)', H2), Paragraph('Phone-first: daily use needs no computer. No installation for web users; the Android app wraps the same live system and connects to the same server and database, so web and app share one data source (verified live for the web app and verified on a physical Android device on 30 October 2026: nine of nine on-device checks passed - sign-in, module navigation, back behavior and logout for all six roles, logout-cancel, fast page switching, and Excel template download (file downloaded with the expected name, non-trivial size and a valid Excel ZIP signature on the device - not a full workbook-content parse). On-device checks still open: Excel import upload and UPI payment hand-off; offline use is not supported by the current build). Excel in, Excel out: office staff keep their existing sheets. Department scoping matches college hierarchy. The college keeps ownership of its data. These are design goals for positioning, not measured performance guarantees.', BODY)]))

E.append(KeepTogether([Paragraph('Distinguishing points', H2), Paragraph('White-label identity: college name, tagline and place are edited in settings and shown on the sign-in page and across the web app (verified live); ID cards and the printable progress card show the same identity (verified live); receipts and the app read the same settings (source-inspected and locally tested). One server serves both web and app, so both share a single data source. Marking logic (CIA weights, pass marks, conversions) is configurable per institution rather than hard-coded.', BODY)]))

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
PR.append(Paragraph("Pricing assumptions: current demo hosting (Vercel Hobby) is licensed for non-commercial use only, so a sold deployment moves to a commercial-permitted host. Free commercial-permitted options exist: the Netlify free plan explicitly allows commercial projects, the Cloudflare Pages/Workers free tier permits commercial use, and the Render free tier grants 750 instance hours per month (idle services sleep). These free tiers carry usage limits; if a college outgrows them, a paid plan at the provider's then-current rates applies. Hosting is NOT included above either way and must be passed through or priced in. Also excluded: SMS/WhatsApp gateway charges, payment-gateway fees, Google Play Console one-time fee (US$25) if the app is published, and on-call support. Prices are a recommendation for discussion, not a committed quote; adjust per college and negotiation. Login credentials for a hands-on demo are shared privately on request, never printed. Sources: https://vercel.com/docs/accounts/plans/hobby - https://www.netlify.com/blog/introducing-netlify-free-plan - https://community.cloudflare.com/t/971058 - https://render.com/docs/free.", SMALL))
E.append(KeepTogether(PR))

E.append(Paragraph('Readiness notes (internal)', H2))
E.append(Paragraph("The current deployment is a demonstration environment: the college structure holds 85 class records, of which 10 are populated with 250 demo students (25 original demo records plus 225 added in this upgrade); of those, only one class currently carries a full timetable, and the remaining 75 class records are empty (no students). No real student records. The parent role and the items in the Verified live list above are verified on the production deployment; the Android app currently distributed remains the earlier build; a rebuilt, device-verified app (nine of nine on-device checks on 30 October 2026) is prepared for rollout; the rollout itself is on internal hold pending the remaining checks below. All 30 demonstration login accounts (1 super admin, 1 admin, 1 in-charge, 1 staff, 1 parent, 25 students) use default passwords that were publicly visible on the sign-in page until 28 October; they remain active for now and must be treated as exposed. Rotating them to owner-chosen credentials before any real-college rollout rests with the owner. The admin user list previously disclosed demo passwords to administrators; that disclosure was removed and the removal verified on 28 October. New administrator credentials are collected only through a secure vault link, never in chat or documents. Remaining test gaps, stated explicitly: super-admin account reset/delete and other credential mutations are intentionally NOT executed on production; they are now exercised and passing on an isolated local copy of the full system (account create, password reset, account and student removal), so the code paths are tested while production data stays untouched; rotation of the 30 exposed demonstration accounts waits on the owner's choice; remaining gaps, stated explicitly: on-device verification of Excel import upload remains open; the UPI payment link targets Google Pay specifically rather than any UPI app (widening it is a small, safe change - no payment is ever processed inside the app); offline use is KNOWN unsupported - the app has no offline mode or sync, so this is an unmet requirement, not merely an untested one.", BODY))
doc.build(E)
print('PDF v2 built')
