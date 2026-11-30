# End-to-end tests

A real browser (Playwright, phone-sized) against this app's production build
and the real API: the Workers app from `PaceStreak/api` under `wrangler dev`,
with local D1, Queues and R2. CI runs them on every push
(`.github/workflows/ci.yml`, job `e2e`) and starts the API the same way.

Locally, give the API Cloudflare's always-pass Turnstile secret, printed email
and no per-IP minute limits in its gitignored `.dev.vars` (see
`.dev.vars.example` in api; `IP_LIMITS_OFF` is refused outside development):

```text
MAILER=console
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
IP_LIMITS_OFF=1
```

then start it with its output in a file, and run the tests:

```bash
cd ../api && pnpm install && pnpm wrangler d1 migrations apply pacestreak --local
pnpm dev > /tmp/pacestreak-api.log 2>&1 &   # wrangler dev on :8787
cd ../app && npx playwright install chromium
E2E_API_LOG=/tmp/pacestreak-api.log npx playwright test
```

Verification codes are read from that log (`E2E_API_LOG`). The tests default
to the API on `http://localhost:8787`; `E2E_API_ORIGIN` and `E2E_API` point
them elsewhere. Restore your own `.dev.vars` afterwards.

Each test makes its own throwaway account. Offline is simulated by failing
every request to the API, because Playwright's `setOffline` also cuts the
service worker off from its own cache, which no real phone does.

## Email on and off

The specs read the API's public `GET /v1/config` and follow its
`email_enabled` (the API's `EMAIL_ENABLED`). Off, as in production, accounts
start with recovery codes and the email-off specs run; on, verification and
reset codes are read from the API log and the emailed-code specs run. Each
spec that needs one mode is skipped in the other. To cover both, run the suite
twice against `wrangler dev` with `EMAIL_ENABLED=0` and `EMAIL_ENABLED=1`
(free port, `IP_LIMITS_OFF=1`, Turnstile secret
`1x0000000000000000000000000000000AA`, and `E2E_API_ORIGIN`, `E2E_API`,
`E2E_API_LOG` pointing at it).
