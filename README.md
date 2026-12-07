# Step Challenge (installable web app)

Static PWA, no build step. Runs in demo mode until you add Supabase keys.

## Go live (about 10 minutes)
1. Create a free project at supabase.com. Authentication > Providers > Email: enabled; turn off "Confirm email" for simplicity.
2. SQL Editor: paste and run `supabase/schema.sql`.
3. (Recommended) Run `supabase/invite-only.sql` after changing the founder code in it. Sign-ups then require an invite link or code.
3. Project Settings > API: copy the Project URL and anon public key into `config.js`.
4. Host the folder on any static HTTPS host (Cloudflare Pages, Netlify, GitHub Pages).
5. Each friend opens the URL in Safari > Share > Add to Home Screen. One person creates the challenge, others join with the invite code.

## Local dev on Linux
`python3 -m http.server 8000` in this folder, then open http://localhost:8000

## Scoring
Defined in `scoring.js` (client) and the `leaderboard()` function in `schema.sql` (what the leaderboard uses). Change both together.

## Known limits / next steps
- iOS keeps Home Screen app storage separate from Safari, so sign in with email and password inside the installed app.
- Automated steps (Apple Health, Garmin) would replace the weekly entry later; `weekly_steps` stays as the source of truth.

## Email reminders (daily & weekly)
1. Run `supabase/migrate-email-reminders.sql` in Supabase > SQL Editor (included in `schema.sql` for fresh setups).
2. Create (or use) a dedicated Gmail account with 2-Step Verification enabled, then generate a 16-character **App Password** under Google Account > Security > App Passwords.
3. In your GitHub repo (**Settings > Secrets and variables > Actions**):
   - **Secrets** tab:
     - `SUPABASE_SERVICE_ROLE_KEY`: your Supabase secret (`sb_secret_...`) or legacy `service_role` key (Project Settings > API)
     - `GMAIL_USER`: your Gmail address (e.g. `friendsstepchallenge@gmail.com`)
     - `GMAIL_APP_PASSWORD`: the 16-character Gmail App Password
   - **Variables** tab:
     - `SUPABASE_URL`: your Supabase Project URL
     - `APP_URL` *(optional)*: your GitHub Pages URL (defaults to `https://mflanag.github.io/step-challenge/`)
4. Schedule hourly runs from Supabase (GitHub Actions' built-in `schedule` trigger delays and drops hourly runs):
   - In GitHub (**Settings > Developer settings > Personal access tokens > Fine-grained tokens**), create a token scoped only to `step-challenge` with **Actions: Read and write**.
   - In Supabase (**Integrations > Vault**), add a secret named `github_reminders_token` with that token value.
   - Run `supabase/setup-reminder-cron.sql` in Supabase > SQL Editor to schedule hourly `workflow_dispatch` triggers via `pg_cron` + `pg_net`.
   - You can still trigger a run manually anytime via **Actions > Send Email Reminders > Run workflow**. Users toggle daily and weekly email reminders in the **Me** tab.

## Invite-only
Run `supabase/invite-only.sql`. Your first account signs up with the founder code, then creates the challenge. From the Me tab, copy the invite link and send it to friends; the link opens the sign-up screen with the code filled in. Existing accounts just sign in. Open invite links in Safari, then add to Home Screen and sign in once inside the installed app.
