# WeFix production website

The static proof of concept is being replaced by a standalone server-rendered website on the canonical domain wefix.pics. Existing brand assets and landing page are retained. The website is not a GitHub Pages application once deployed.

## Architecture
- Google social sign-in using Better Auth; standard callback https://wefix.pics/api/auth/callback/google. No browser secrets or old POC OAuth links.
- Dedicated PostgreSQL authentication database; Better Auth is the website's session authority.
- Public native Help Centre, Chatwoot portal wefix. My Tickets is part of /help, uses account 5 / API inbox 9, verified user identity and server-side credentials only.
- The first hosting release retains the complete incumbent photo-tool and waitlist destinations. Help uses the same marketing-site header/footer; My Tickets is nested in Help. Google sign-in in this release serves tickets only.
- The prototype signed processing adapter and companion API (mAIstudio PR #36) remain in source but are not mounted or provisioned in this hosting release. Retrofit the complete restoration/upscaling/colourisation journey and account identity after owner approval. Do not activate the control bridge just to host Help.
- Bounded technical request metrics and private structured log drain with isolated KAN-83-style collectors; no URL query, email, photo, token or ticket text in application logs.

## Run locally
Use Node 22+, a dedicated PostgreSQL database and test OAuth credentials. Export settings from deploy/website/website.env.example with a localhost origin and matching Google callback. Never source production credentials on a developer machine.
Run npm install, npm run migrate:auth, npm run check, npm test and npm start.

## Release gate
This is a candidate, not an approved production deployment. The reviewed generated package-lock.json is committed; require frozen-install CI before building the image. Verify Google OAuth, migrations, sign-out, private session behaviour, Chatwoot credential admission and two-user isolation, complete processing and same-origin media delivery, account erasure/retention, final legal notices and actual billing/credit handling. A website API proxy must never expose admin, worker, arbitrary URL or raw media endpoints.

On the enrolled website VPS, the tagged deployment receiver creates /etc/wefix/website.env (root:root 0600) from validated GitHub Environment configuration. DATABASE_URL uses the dedicated wefix database and a URL-encoded POSTGRES_PASSWORD. Never create production secrets in a source checkout. Use the existing reverse proxy after review; Caddyfile.example is a candidate, not a command to overwrite shared config. The Compose migration is explicit and must complete before start. DNS must move from GitHub Pages only after staging acceptance. Back up the authentication database; do not share the control DB or its session secrets.

## Tagged deployment

See [Tagged website deployment](docs/tagged-deployment.md). CI runs on PRs and main; Deploy Production is manually dispatched only from a reviewed stable tag. Build and verify the exact production image before private deployment. GitHub-managed configuration is streamed to the enrolled host; no live cutover occurs in this change.
