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

## Repository safety and scope

This private repository preserves the deployed web source, including its demo login credentials and default demo passwords. Those are demonstration accounts, not deployment secrets. DATABASE_URL and JWT_SECRET must be configured outside Git. No .env, database records, tokens, or Android signing material are included. This is a source backup only; creating this repository does not deploy or change the live application.
