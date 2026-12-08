# LUXiDOM · Google Home account linking

A dependency-free, responsive English **static frontend**, isolated from the Flutter app and all existing production services. **This is not a completed linking integration:** the new authorization backend is not deployed. The shipped page truthfully displays **“Account linking is not available yet”**, with the form disabled. No credentials or network requests are sent in this state, even when opened with OAuth parameters.

## Run and verify

Requires Node 20+ (Node 24+ for the optional Chrome smoke check). No install step, CDN, framework, SDK or third-party package is needed.

```sh
npm test                 # node --test, built-in test runner
npm start                # static preview at http://127.0.0.1:4173
npm run test:browser     # optional real headless Chrome desktop/mobile smoke check
```

`CHROME_PATH` can point to a Chrome executable for the smoke check. It uses a fresh temporary profile, never the signed-in browser profile. The local preview exposes only the five public static resources, adds `_headers`, and is **not** an authorization backend. Open through HTTP rather than `file://` for ES modules.

## Deploy static assets (Cloudflare Pages)

Use build command `npm run build` and build output directory `dist`. The explicit asset bundle includes only the six required public assets; repository tools, tests and documentation are not deployed. `_headers` applies security headers on Pages, including no-store, no-referrer, frame restrictions and a restrictive CSP. No Pages Functions or API routes are included. Do not publish secrets. This repository contains no API keys, tokens, Supabase client, analytics, browser storage, or external asset dependencies.

Publishing these files does **not** enable account linking. Do not reuse the old H-Bot backend or its credentials.

## Enable only after a new backend is ready

1. Independently implement and review the authorization/token/account-linking backend. It must validate the client, exact callback and OAuth request itself, authenticate the user, and issue short-lived, single-use authorization codes bound to the correct user, client, redirect URI and state. The frontend cannot enforce server-side security or exchange tokens.
2. Set public `authorizationEndpoint` in `config.js` to the new HTTPS JSON authorization endpoint. It must not contain credentials, query parameters, or a fragment. Set `expectedClientId` to the exact client configured in Google Home Developer Console. The current `luxidom-google-home` is a proposed public identifier, **not evidence of a deployed integration**.
3. Keep an explicit, exact `allowedRedirectUris` list for the verified Google project; never use wildcard Google domains. Align it with the backend and the actual Console redirect URI.
4. Change `_headers` CSP `connect-src 'none'` to the **specific new authorization origin** (for example `connect-src https://auth.example.invalid`). Do not leave that example in a live setup. The initial policy intentionally prevents all fetches. The backend must support CORS preflight for the exact Pages/custom origin, POST and Content-Type, without credentialed cookies. Do not allow arbitrary origins.
5. Re-run tests and test the actual backend flow on a non-production account before claiming linking works. Configure the separate OAuth token and smart-home fulfillment services in Google; they are out of scope here.

### Google callback verification

The exact configured callback is:

```
https://oauth-redirect.googleusercontent.com/r/luxidom-003e27
```

During implementation, both official pages below were retrieved successfully and still documented `https://oauth-redirect.googleusercontent.com/r/YOUR_PROJECT_ID` (or `YOUR_PARTNER_ID`). They also mention a sandbox host, which is **not enabled** here. No newer migration URL was established from those sources; do not assume one or silently broaden the allowlist. Re-check the live Console and current documentation before backend activation; if Google changes callbacks, explicitly update both frontend and backend allowlists.

- https://developers.home.google.com/cloud-to-cloud/project/authorization
- https://developers.google.com/identity/account-linking/oauth-linking

## Frontend/backend contract

Inbound page query parameters: required `client_id`, `redirect_uri`, nonblank opaque `state`, and `response_type=code`; optional `scope` (empty if omitted). Missing, duplicate, unknown or credential-bearing parameters are rejected before any request. The page must be opened from Google Home for a valid flow. State and scope are decoded once by URLSearchParams and otherwise preserved; **state is not trimmed or rewritten**.

The frontend POSTs JSON to `authorizationEndpoint`:

```json
{
  "email": "person@example.com",
  "password": "  password is unchanged  ",
  "client_id": "luxidom-google-home",
  "redirect_uri": "https://oauth-redirect.googleusercontent.com/r/luxidom-003e27",
  "state": "original opaque state",
  "response_type": "code",
  "scope": "original scope"
}
```

Only the email is trimmed. Password whitespace is preserved. Fetch uses omitted credentials, no-store, no referrer and disallows HTTP redirects. Configure CORS correctly; never work around it by putting credentials in the URL or using `no-cors`.

Success: HTTP 2xx JSON `{ "redirect_url": "https://oauth-redirect.googleusercontent.com/r/luxidom-003e27?code=...&state=..." }`. Navigation requires the exact allowed origin/path, nonempty single code, and single state equal to the original decoded state. Additional response query parameters, credentials and fragments are rejected. The password is cleared before navigation.

Error: non-2xx JSON `{ "error": "invalid_credentials" }`. Recognized codes are `invalid_credentials`, `email_not_confirmed`, `account_disabled`, `rate_limited`. All other errors map to fixed safe English text; upstream exception messages and response bodies are never rendered or logged. Backend must also redact secrets and avoid cacheable auth responses.

The default 12-second request timeout is bounded to 25–30000ms in configuration and covers both fetch and JSON parsing; requests are aborted and retry remains possible. Duplicate submits are blocked. Page hide and back/forward-cache restore abort stale requests, clear passwords and reset state. There is no fake success or generated authorization code in production code.

## Files and tests

- `index.html`: semantic English page, labels/autofill, live status, keyboard focus, disabled-by-default fieldset, no-JS fallback.
- `style.css`: charcoal theme, #FBBA00 → #FFDB66 gradient, #2275BB blue accents, mobile/desktop layout, forced-color support.
- `config.js`: public settings only; authorization disabled initially.
- `app.js`: exported real validation/controller functions plus the browser DOM adapter.
- `assets/luxidom_logo.png`: copied only from the verified existing local branding asset (PNG, 512×512, 64,983 bytes); no remote logo fetched.
- `_headers`: Cloudflare Pages response policies.
- `test/app.test.js`: real JS validation and injected view/network/navigation flow tests, including password spaces, opaque punctuation/Unicode state, unavailable configuration, invalid requests, malicious responses, duplicate submits, retries, timeout and bfcache reset.
- `test/static.test.js`: real static HTTP response, headers and public-file scope checks.
- `tools/serve.js`, `tools/browser-smoke.js`: dependency-free local preview and optional real browser smoke verification.

Tests were written and run before app implementation: the initial RED run failed with a missing `app.js` import; the implementation was then added and the suite rerun to GREEN. Browser smoke tests do not prove a live backend exists. No commit, push, deployment, production-service changes or edits to the main Flutter repository are part of this artifact.
