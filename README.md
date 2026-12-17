# FoodSave

Needs Node.js 20.6+ and MySQL 8.

1. Create the database once: run `server/schema.sql` in MySQL Workbench.
2. Backend: copy `server/.env.example` to `server/.env`, fill it in, then `cd server`, `npm install`, `npm start`.
   (Hosting: see DEPLOY.md. Hosted databases use `server/schema-hosted.sql`.)
3. Frontend: `cd foodsave-frontend`, `npm install`, `npm run dev`, open http://localhost:5173
4. Optional: put a hero photo set in `foodsave-frontend/public/images`.

Email: without SMTP settings in `.env`, verification and reset links are printed in the backend terminal.
Set `REQUIRE_EMAIL_VERIFICATION=true` once real email works.
