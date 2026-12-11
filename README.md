# Comment to DM

Give this repo to your AI agent. It will ask you for these Meta values and plug them in.

When someone comments a keyword (for example `GUIDE`) on your Instagram or Facebook Page post, this app sends them a DM automatically. It can also post a public reply under their comment and add buttons to the DM that send a follow-up message when tapped. You manage the keywords and messages on a small dashboard page.

## What you need

| Name | What it is | Where it comes from |
|------|------------|---------------------|
| `META_APP_SECRET` | Your Meta app's secret. Used to check that webhook calls really come from Meta. | Meta developer dashboard, your app's basic settings. |
| `META_VERIFY_TOKEN` | Any random string you make up. Meta sends it back once when you connect the webhook. | You choose it, then paste the same value into Meta's webhook settings. |
| `META_PAGE_TOKEN` | A Page access token that can send messages and reply to comments for your Page. | Generated for your Page in your Meta app. |
| `META_PAGE_ID` | The ID of your Facebook Page. DMs are sent from it. | Your Page's settings, or the Graph API Explorer. |
| `META_IG_ID` | The ID of the Instagram professional account linked to the Page. Used so the app never replies to its own comments (which would loop). | Graph API Explorer, or your app's Instagram settings. |
| `META_GRAPH_VERSION` | Optional. Graph API version. Defaults to `v26.0`. | Leave empty unless you need another version. |
| `TURSO_DATABASE_URL` | Where the flows are stored. A Turso database URL, or `file:local.db` for local testing. | Turso dashboard or `turso db show <name> --url`. |
| `TURSO_AUTH_TOKEN` | Token for the Turso database. Not needed for a `file:` database. | `turso db tokens create <name>`. |
| `ADMIN_PASSWORD` | The password for the dashboard page and its API. | You choose it. Use a long random one (for example `openssl rand -base64 24`): the API has no rate limit, so a short password can be guessed. |

For the step by step Meta setup (creating the app, linking the Instagram account, getting the token and IDs), see the free guide "Set up your Meta app for comment-to-DM" in the QX Space community on Whop: https://whop.com/qx-space/ (join free, then open Free guides).

All values go in a `.env` file for local use (copy `.env.example`) and in your hosting provider's environment variables for production. Never commit `.env`.

## How it works

- `api/dm.ts` is the only server function. `vercel.json` routes these paths to it:
  - `/api/meta/webhook`: Meta's webhook (GET for the verify handshake, POST for events).
  - `/api/dm/flows`, `/api/dm/flows/:id`, `/api/dm/sends`: the dashboard API, protected by `ADMIN_PASSWORD`.
- Every webhook POST must carry a valid `X-Hub-Signature-256` header signed with `META_APP_SECRET`. Anything else gets a 401.
- A flow has: keywords (comma separated), a match mode (`contains`: the keyword appears as a whole word anywhere; `exact`: the comment is only the keyword), a platform (Instagram, Facebook or both), an optional single post or media ID, the DM text, an optional public reply and up to 10 buttons.
- When several flows match, the oldest active one wins.
- Each comment gets at most one DM, even when Meta sends the same webhook twice. Every attempt is logged in the `dm_sends` table and shown under "Recent sends" on the page.

Graph API calls the code makes (all `POST`, token sent as a Bearer header):

- `/{version}/{META_PAGE_ID}/messages` with `recipient.comment_id`: the private reply DM to the commenter.
- `/{version}/{META_PAGE_ID}/messages` with `recipient.id` and `messaging_type: RESPONSE`: the follow-up when someone taps a button.
- `/{version}/{comment-id}/replies` (Instagram) or `/{version}/{comment-id}/comments` (Facebook): the optional public reply.

## Run locally

Requires Node 20.6 or newer.

```sh
npm install
cp .env.example .env      # then fill in the values
npm run migrate           # creates the tables (safe to run again)
npx vercel dev            # serves the page and the /api routes
```

Open the local URL it prints, enter `ADMIN_PASSWORD`, and create a flow. `npm run dev` is a shortcut for `vercel dev` and needs the Vercel CLI (`npx vercel` works without installing it).

Meta can only call a public HTTPS URL, so to test the webhook from your machine you need a tunnel (for example ngrok or cloudflared) pointing at the local port. Deploying is usually simpler.

Checks:

```sh
npm run typecheck
npm test
npm run build
```

## Deploy (Vercel + Turso)

1. Create a Turso database and get its URL and a token.
2. Run `npm run migrate` once with those values in `.env`.
3. Import this repo into Vercel (or run `npx vercel`). Vercel reads `vercel.json` for the build and routes.
4. Add every value from the table above as an environment variable in the Vercel project, then redeploy.
5. Your webhook URL is `https://<your-deployment-domain>/api/meta/webhook`.

## Connect the webhook in Meta

1. In your Meta app, open the Webhooks settings.
2. Callback URL: `https://<your-deployment-domain>/api/meta/webhook`.
3. Verify token: the same value as `META_VERIFY_TOKEN`.
4. Meta calls the URL with `hub.mode=subscribe`. The app answers with the challenge only if the token matches, otherwise 403.
5. Subscribe to the `comments` field for Instagram and the `feed` field for the Page (the code reads Instagram `comments` changes and Page `feed` changes with `item=comment, verb=add`).
6. To make buttons work, also subscribe to `messages`, once for the Page (Facebook taps) and once for Instagram (Instagram taps).

Permissions the Page token needs: `pages_messaging`, `pages_read_engagement`, `pages_manage_metadata`, `instagram_basic`, `instagram_manage_comments`, `instagram_manage_messages`, plus `pages_manage_engagement` for public replies on Facebook. If Facebook comments arrive but are ignored, check the webhook payload has `from`: Meta may leave out the commenter unless the app also has `pages_read_user_content`.

## Test it

1. On the dashboard, create a flow: keyword `GUIDE`, match "Contains the keyword", a DM message, and optionally a public reply and a button.
2. From a different account than your own (the app ignores comments from your own Page and Instagram account), comment "Send me the guide" on one of your posts.
3. You should get the DM, and the public reply under the comment. The send appears under "Recent sends". A failed send shows the error Meta returned.

## Limits

- Webhook work runs before the app answers Meta. Fine for normal accounts; a very large batch could be slow enough for Meta to retry. Retries never send a DM twice, but a send that was cut off mid-way shows as `pending` and is not retried automatically.

- Meta allows one private reply per comment, within 7 days of the comment. A send that Meta refuses shows up as failed with Meta's error.
- Button follow-ups are sent as normal messages, which rely on the 24 hour window that opens when the person taps.
- Button labels are cut to 20 characters (Meta's limit for quick reply titles).
- Your Meta app needs to pass Meta's app review and be switched to live before it works for the public. Until then, test with accounts that have a role on the app.
- Other DMs sent to your account are ignored. Only button taps are handled.
- The dashboard uses one shared password. Anyone with it can edit flows.

## License

MIT, see `LICENSE`.
