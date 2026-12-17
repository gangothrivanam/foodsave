# Deploying FoodSave

Three parts, three places:

| Part | Where | Why |
| --- | --- | --- |
| Frontend (React) | Vercel (or Netlify) | static site |
| Backend (Node.js) | Railway | runs the API |
| Database (MySQL 8) | Railway | needs real MySQL with triggers |

Check current prices and limits on each site first. Free plans change.

## 1. Push the code to GitHub
Make the repository empty (do not tick README, .gitignore or licence), then:

    git remote set-url origin https://github.com/YOURNAME/foodsave.git
    git push -u origin main --force

## 2. Database and backend on Railway
1. railway.com, sign in with GitHub, **New Project**, **Deploy from GitHub repo**, pick `foodsave`.
2. Open the new service, **Settings**, set **Root Directory** to `server`.
3. In the same project choose **New**, **Database**, **MySQL**.
4. Back in the backend service, **Variables**. Add references to the MySQL service for
   `MYSQLHOST`, `MYSQLPORT`, `MYSQLUSER`, `MYSQLPASSWORD`, `MYSQLDATABASE`.
5. Add plain variables:
   - `JWT_SECRET` a long random string
   - `ADMIN_EMAIL` and `ADMIN_PASSWORD` (your real admin login)
   - `APP_URL` and `CORS_ORIGIN` (fill these in at step 4, once you know the frontend address)
6. **Settings, Networking, Generate Domain** to get the API address, for example `https://foodsave-production.up.railway.app`.
7. Create the tables once: in the MySQL service open **Connect**, copy the public host, port, user and password,
   connect with MySQL Workbench, and run `server/schema-hosted.sql` inside the `railway` database.
8. Redeploy the backend. Open `YOUR-API-ADDRESS/api/health`. It should show `{"ok":true}`.

## 3. Frontend on Vercel
1. vercel.com, **Add New, Project**, import `foodsave`.
2. **Root Directory**: `foodsave-frontend`. Framework: Vite.
3. **Environment Variable**: `VITE_API_URL` = your Railway API address (no trailing slash).
4. Deploy. You get an address like `https://foodsave.vercel.app`.

## 4. Connect them
Back on Railway set `CORS_ORIGIN` and `APP_URL` to the Vercel address, then redeploy the backend.
Open the Vercel address and log in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`.

## Know before you launch
- Uploaded photos and documents are saved on the server's disk and disappear when the service is rebuilt,
  unless you attach a Railway volume mounted at `/app/uploads` and `/app/private-docs`. For a real launch, move them to cloud storage.
- Without SMTP settings, verification and reset links appear in the Railway deploy logs instead of being emailed.
  Add `SMTP_*` and `MAIL_FROM`, then consider `REQUIRE_EMAIL_VERIFICATION=true`.
- Notifications use database triggers. If the log says "Notifications are off", the database user lacks permission to create triggers.
- Use a strong admin password. Never commit `.env`.
