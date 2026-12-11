# Instructions for the AI agent

You are setting up this comment-to-DM app for your user. Work through these steps in order. Ask before running anything that deploys or spends money.

## 1. Collect the values

Ask the user for each value below, one at a time. Explain in one sentence what it is. If they do not have it, point them to the free guide "Set up your Meta app for comment-to-DM" in the QX Space community on Whop (https://whop.com/qx-space/, free to join, under Free guides), and wait.

1. `META_APP_SECRET`
2. `META_PAGE_TOKEN`
3. `META_PAGE_ID`
4. `META_IG_ID` (needed only for Instagram; it stops the app replying to its own comments)
5. `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` (offer `file:local.db` with no token for a local test)

Generate these yourself unless the user wants to choose them, and tell the user what you set:

- `META_VERIFY_TOKEN`: a random string, for example `openssl rand -hex 16`.
- `ADMIN_PASSWORD`: a long random password, for example `openssl rand -base64 24`.

Leave `META_GRAPH_VERSION` empty unless the user asks.

## 2. Write `.env`

Copy `.env.example` to `.env` and fill in the values. Never commit `.env`, never print secrets back in full, and never paste them into issues, logs or chat outside this setup.

## 3. Install and check

```sh
npm install
npm run typecheck
npm test
npm run build
```

Stop and report if any of these fail.

## 4. Create the tables

```sh
npm run migrate
```

It is safe to run again.

## 5. Deploy

Ask the user before deploying. With the Vercel CLI:

1. `npx vercel link` (create or pick a project).
2. Add each value from `.env` as a production environment variable: `npx vercel env add <NAME> production`.
3. `npx vercel deploy --prod`.
4. Note the production domain.

## 6. Connect Meta

Tell the user to open their Meta app's Webhooks settings and enter:

- Callback URL: `https://<production-domain>/api/meta/webhook`
- Verify token: the `META_VERIFY_TOKEN` value

Then subscribe to `comments` (Instagram), `feed` (Page) and `messages` for both the Page and Instagram (button taps). You can check the handshake yourself:

```sh
curl "https://<production-domain>/api/meta/webhook?hub.mode=subscribe&hub.verify_token=<META_VERIFY_TOKEN>&hub.challenge=ok"
```

It should print `ok`.

## 7. First flow and test

1. Open `https://<production-domain>/`, enter `ADMIN_PASSWORD`.
2. Create a flow with keyword `GUIDE` and a short DM message.
3. Ask the user to comment "guide" on one of their posts from a different account (one that has a role on the Meta app while the app is not yet live).
4. Check "Recent sends" on the page. If it shows `failed`, read the error and help the user fix the token, permissions or IDs.
