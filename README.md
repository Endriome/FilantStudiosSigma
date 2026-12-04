# Filant Studios

Upload a `.zip` or `.html` file and Filant hosts it at its own link (`/p/<project>/`). Black and white, accounts, forums, a staff tab, Filant Project ratings and awards.

## What's inside

| Feature | How it works |
|---|---|
| Accounts | Username + password (scrypt-hashed). Edit profile picture, display name and bio. Forum posting needs an account; browsing sites and reading forums doesn't. |
| Hosting | Upload `.zip` (with `index.html` at the top) or one `.html` file. Files are stored in the database and served at `/p/<slug>/`. |
| Staff tab | Only staff see it. **Head of Staff (`hcv`)** promotes/removes staff and gives them titles. Staff rate public projects as **Filant Project** and give awards. |
| Gallery + editing | The Gallery tab lists every site. Owners get an Edit button to rename, change the description, set a cover image, and add or remove files. |
| Awards | Site of the Month, Site of the Year, Most Original Site, Best Quality Site |
| Appearance | Settings tab: Light, Dark or match-my-device theme, plus four font choices. Saved to the account, so it follows people across devices. |
| Saved everywhere | Everything (accounts, sessions, forum posts, avatars, **uploaded site files**) lives in PostgreSQL, so it is the same on every device and survives restarts and redeploys. |

Uploaded sites run in a sandbox (`Content-Security-Policy: sandbox`), so a site can't read other people's sessions or act as them on Filant. Side effect: uploaded sites can't use `localStorage` or cookies of their own.

## Run it on your computer

1. Install Node 18+ and PostgreSQL (or use a free hosted database, see below).
2. `cp .env.example .env`, fill it in, and load it (`export $(cat .env | xargs)` on Mac/Linux).
3. `npm install && npm start`, then open http://localhost:3000

`localhost` only works on your own machine. To let everyone use it, deploy it (next section).

## Make it public so anyone on the internet can use it

GitHub Pages can't run this site (it only serves static files, and Filant needs a server and a database). Use a Node host. These steps use Render for the server and Neon for the database; Railway, Fly.io and Supabase work the same way. Check each service's current free-tier limits.

1. **Put the folder on GitHub.** Create a repo, then in this folder run:
   `git init && git add . && git commit -m "Filant Studios" && git branch -M main && git remote add origin <your-repo-url> && git push -u origin main`
2. **Create a database.** On neon.tech (or Supabase) create a free Postgres project and copy the connection string (`postgres://...`). The tables are created automatically on first start.
3. **Create the web service.** On render.com choose New, then Web Service, connect your GitHub repo, and set:
   - Build command: `npm install`
   - Start command: `npm start`
   - Environment variables: `DATABASE_URL` (from step 2), `HEAD_CODE` (a long random secret only you know), `NODE_ENV=production`
4. **Deploy.** Render gives you a public HTTPS address like `https://filant-studios.onrender.com`. Anyone can open that link from any device. Free servers may sleep after a while and take a few seconds to wake up.
5. **Claim the Head of Staff account right away.** Open your site, choose Create account, use the username `hcv`, pick a password and enter your `HEAD_CODE` in the Staff code box. Nobody else can register `hcv` without that code.
6. **(Optional) Custom domain.** Buy a domain, add it under your host's Custom Domains setting, and add the DNS records it shows. HTTPS is set up for you.

Updating later: push to GitHub and Render redeploys automatically. Your data stays in the database.

## Staff role ideas

- **Head of Staff** (`hcv`): promotes staff, final say on awards.
- **Curator**: reviews new sites and rates strong ones as Filant Projects.
- **Awards Committee**: nominates and decides the monthly and yearly awards.
- **Moderator**: keeps the forums friendly, removes spam threads and replies.
- **Community Host**: welcomes new members and runs events like "build a site in a weekend".
- **Support**: helps people with failed uploads and account problems.
- **Safety Reviewer**: checks reported sites and removes anything harmful.
- **Showcase Editor**: writes up the winners and picks the homepage highlights.

Use the "Title" box when promoting someone to give them one of these.

## Notes

- Staff (not only the Head) can rate Filant Projects and give awards. To make that Head-only, change `needStaff` to `needHead` on the `/rate` and `/awards` routes in `server.js`.
- Limits: 25 MB per upload, 400 files per site, 20 projects per account.
