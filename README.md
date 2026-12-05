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
- Reminders fire only while the app is open or recently active. Reliable background push needs web push (VAPID keys plus a Supabase Edge Function on a schedule).
- iOS keeps Home Screen app storage separate from Safari, so sign in with email and password inside the installed app.
- Automated steps (Apple Health, Garmin) would replace the weekly entry later; `weekly_steps` stays as the source of truth.

## Invite-only
Run `supabase/invite-only.sql`. Your first account signs up with the founder code, then creates the challenge. From the Me tab, copy the invite link and send it to friends; the link opens the sign-up screen with the code filled in. Existing accounts just sign in. Open invite links in Safari, then add to Home Screen and sign in once inside the installed app.
