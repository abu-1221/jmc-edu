# JMC EDU - finalized web app source

Recovered from the current production deployment on 30 Sep 2026.
Live: https://edutrack-two-mauve.vercel.app/

- Frontend: public/index.html and public/jmc-logo.png.
- Backend: api/index.js (Node serverless function).
- Hosting: package.json and vercel.json.
- Database: Neon PostgreSQL. database-schema.sql and database-schema-metadata.json were recovered read-only from edutrack-db main / neondb. They contain structure only, not records or passwords.
- Required environment variables: DATABASE_URL, JWT_SECRET. Set them securely in the host.
- Install dependencies with npm install. Preserve environment variables and use an existing database for the current deployment. Do not run a demo seed or schema reset against live data.
- The SQL file is for a new empty database only. App startup migrations remain in api/index.js.
- Timetable tabs use the requested short date format, such as 29 Sept.
- APK v2.0 is the existing separately delivered wrapper. The web source does not include the Android project because it was not part of the deployment.

Recovered production deployment: dpl_8z339j9z54C3p7aNArCZ2todvW7v.

Direct APK download: https://edutrack-two-mauve.vercel.app/JMC-EDU.apk
The hosted APK is byte-identical to the finalized JMC-EDU-v2.0.apk in the APK folder (com.jmc.edu, version 2.0, versionCode 4). The static download and attachment/MIME headers were added on 1 Oct 2026 without changing the frontend or API.

## v18 - Marks sheet, locking and consolidated view
- Per-column Save and Lock for CA1, CA2, Assignments, Library (practical and model optional). Locked columns need an admin grant to edit.
- Final result is generated only after the core columns are locked, attendance is complete and staff submit.
- Admin pages: Approvals (requests, open edit windows, log) and Consolidated (status, marks, attendance, final) with .xlsx download.
- Migration v18 in api/index.js is additive and idempotent; existing marks are auto-locked so nothing disappears.
- Tests (not shipped to production): test/*.cjs run on embedded Postgres (needs @electric-sql/pglite, exceljs, puppeteer-core installed locally).
