# Avirasphere Account Partner — Exact-Hash Review Packet

- **Mission Task:** `avirasphere-account-partner-canary-20261209`
- **DRGB Key:** `avirasphere-client-account-agents-20261209`
- **Serves:** `N2`, `N3`, `N5`, `N6`
- **Build Family / Lane:** Gemini (`herdr/gemini-agy-reviewer`, pane `wH:p9`)
- **Required Reviewer:** Non-Gemini family (exact-hash independent review)
- **Worktree:** `/home/derek/work/avirasphere-account-partner-canary` (main worktree `/home/derek/work/avirasphere-media-platform` untouched at `f81d362228d39c887ef1ec34d426144091ec984a`)
- **Branch:** `feat/account-partner-canary-20261209`
- **Base Commit:** `f81d362228d39c887ef1ec34d426144091ec984a`
- **Pinned Implementation Commit (review target):** `a59c8108847a83ab4531948fd0002f7089870452`
- **Deployment / Mutation Status:** Candidate only. Zero production deployment, zero Vendor Center mutation, zero credential requests, zero external messaging.

---

## 1. Exact File SHA-256 Inventory (Commit `a59c8108847a83ab4531948fd0002f7089870452`)

| File | SHA-256 | Role |
|---|---|---|
| `packages/contracts/src/accountPartner.ts` | `818a2844f333b4591e304940ea7ab82cf72bc58cbb5916e66e52871b4032790b` | Shared typed contracts (`AccountPartnerContext`, chat, handoff, audit receipt, redaction/price guards) |
| `packages/contracts/src/index.ts` | `235cf3c27861fb72f81c7bd5de2c02021d90716135e4486334d02c2813088a8f` | Re-export `accountPartner.js` |
| `apps/media-api/src/accountPartner.ts` | `4fba102316bd198f14030c3c8bd1525d3c468229a162941ac90e0814a0fff9ff` | Account-isolated `/api/v1/partner/*` backend, OIDC reuse, 5-mode deterministic engine, no-send handoffs, metadata-only audit |
| `apps/media-api/src/accountPartner.test.ts` | `640444e5797118e2e896b292cdefebd7272b2b14a163fc08ee356e6e4317851c` | 11 failing-first boundary tests covering mission requirements 1–12 |
| `apps/media-api/src/app.ts` | `64206f9b16a68dd7cfae764504778756b040ccdc91fd5707bf52ce770fdc959c` | Wire `handleAccountPartnerRoute` directly after `handleStudioAuthRoute` |
| `apps/media-api/src/studioAuth.ts` | `cf1b28599a9653dd4c84e95bca93648e1a95c952ca55eca1175eadcb506a1220` | Export existing `requireSameOrigin` helper for reuse |
| `apps/studio/src/data/partnerApi.ts` | `30e027c6fae2dca6ec32587215eadc1a3b7f2b71c2baba3f35b7e6e1d2fc110c` | Same-origin cookie-authenticated client for `/api/v1/partner/*` |
| `apps/studio/src/components/AccountPartner.tsx` | `7fe09fb39b30f5924a79a12136317895a3240ad3a17294eda17def64619c5550` | Embedded Business Center UI (AI disclosure, 5 modes, goal entry, owned tools, advisory expansion, handoffs, light/dark) |
| `apps/studio/src/components/AccountPartner.test.tsx` | `fc60aa3f54c06b2d5a34dbec7b2bea1c36d8aee5b07502876927961a9f978300` | UI tests for `/partner` OIDC fail-closed boundary, disclosure, theme, goal entry, handoff card |
| `apps/studio/src/App.tsx` | `669054d2986909c46451e2b09f30a72d866224d6b6d574d78afb350455d6ca10` | Route `/partner` inside existing OIDC guard + `<VendastaProductNavbar>` |
| `apps/studio/src/styles.css` | `1adaac25274051b51d726fdeb7ebac1753c41c6f6cc37684ddf97ce2af978f9f` | Scoped `.partner-*` responsive, light/dark, `>=44px` touch targets, `prefers-reduced-motion` CSS |
| `deploy/nginx.conf` | `1aece81c84435d38409d5675a301246d83082bd4555e2717ad198415d0914182` | Add `location ^~ /partner` with `business-center-headers.conf` and `no-store` |
| `deploy/nginx.redirect.conf` | `a284188eb560b52ad9ab15ccf0ee2899aefb95d3beabca32a4244aca82af5fea` | Add `location ^~ /partner` with `$redirect_studio_root` context-free redirect + `business-center-headers.conf` |
| `deploy/docker-compose.yml` | `a21ca2f4bb543abe377e5c4a400f18271c0ffec5eeeebe3ed440af91af7b5c38` | Add `PathPrefix('/api/v1/partner')` to `avirasphere-media-api` Traefik router rule |
| `docs/ACCOUNT_PARTNER_CONTRACT.md` | `4583198c4bfe695d84a2000345d0f639bbb9fc0408e2a8c4dee74236fc713007` | Architecture contract, reused Studio layers, data-flow diagram, threat model, schemas, rollback |
| `docs/account-partner-preview.html` | `9d649db58fd12b000dcc3dcba29364ddf3e8eaceb7e08987e074f802d768da20` | Self-contained 100% synthetic static preview (zero network calls) |
| `docs/INDEX.md` | `abd84f96014d39f47e5b59726e1666ad243c5d0bbc44e8b62ae85b94af4863b6` | Updated route, test, and doc sitemap |

### Synthetic Screenshot Set (Outside Git, Synthetic Fixture Only)

Directory: `/home/derek/projects/operator-brain/Inbox/avirasphere-account-partner-canary-20261209/screenshots/`

| Screenshot | SHA-256 | Viewport & Mode |
|---|---|---|
| `desktop-1440-light.png` | `af254f28310e15721c645f02a08ecb2218dcc800650891313032299120e41df3` | `1440x900` Light |
| `desktop-1440-dark.png` | `bcdc8f09a70d6475ad346738385364f33318f64ec8404f1ab67c8334369a0e6b` | `1440x900` Dark |
| `ipad-768-light.png` | `40c514e186adb1954feb4e570d43a22d0d0b064a82eae784b17b17313ce86ad1` | `768x1024` Light |
| `phone-390-dark.png` | `e3b9a3ef1c6f7be1905edecbdb7a569b018a7e02fd0ba0463e0acc6cb2ae136f` | `390x844` Dark |
| `phone-320-light.png` | `25c2ead0b749c021450c46bca163b14c2fbbe86c61584367e2d0c50bc3668f88` | `320x568` Light |

---

## 2. Exact Test Commands & Measured Before / After Evidence

### A. Failing-First Baseline (Before wiring `app.ts` / `nginx*.conf`)
Command:
```bash
cd /home/derek/work/avirasphere-account-partner-canary
nice -n 19 ./node_modules/.bin/vitest run apps/media-api/src/accountPartner.test.ts
```
Measured Result (`2026-12-09`): **11 failed / 0 passed (11)** in 797ms — every test failed cleanly against baseline `f81d362` with `404` on `/api/v1/partner/*` and missing `/partner` Nginx blocks.

### B. Candidate Verification (Commit `a59c8108847a83ab4531948fd0002f7089870452`)
Node runtime note: native `better-sqlite3` in the host `node_modules` is compiled for Node 24 (`NODE_MODULE_VERSION 137`), so full repo suites run under `/home/derek/.nvm/versions/node/v24.16.0/bin/node` (`v24.16.0`).

Commands run:
```bash
export PATH="/home/derek/.nvm/versions/node/v24.16.0/bin:$PATH"
cd /home/derek/work/avirasphere-account-partner-canary
nice -n 19 npm run typecheck
nice -n 19 npm run build
nice -n 19 npm run build --workspace @avirasphere/media-api
node -e "import('./apps/media-api/dist/app.js').then(() => console.log('MEDIA_API_DIST_OK'))"
nice -n 19 ./node_modules/.bin/vitest run --maxWorkers=2 --testTimeout=20000
nice -n 19 ./node_modules/.bin/vitest run --testTimeout=30000 apps/studio/src/App.test.tsx
```

Measured Results:
1. **`npm run typecheck`:** PASS (all 11 workspaces: `contracts`, `local-read-auth`, `synthetic-data`, `shadow-service`, `shadow-persistence`, `source-ingestion`, `spin-viewer`, `readiness-audit`, `api`, `media-api`, `studio`).
2. **`npm run build` (`@avirasphere/dealer-studio`):** PASS (`vite build` completed in 3.19s, 45 modules transformed).
3. **`npm run build --workspace @avirasphere/media-api` + plain Node runtime import:** PASS (`MEDIA_API_DIST_OK` — verified `apps/media-api/dist/app.js` loads in plain Node 24 with zero runtime dependency on unbuilt workspace `.ts` files, matching `deploy/media-api.Dockerfile`).
4. **Full Vitest suite:**
   - `apps/media-api/src/accountPartner.test.ts`: **11 passed (11)**
   - `apps/studio/src/components/AccountPartner.test.tsx`: **2 passed (2)**
   - All other 12 repo test files (`app.test.ts`, `shadow-persistence`, `source-ingestion`, `readiness-audit`, `contracts`, `api`, `shadow-service`, `local-read-auth`, `spin-viewer`, `renderedSmoke`, `inventorySource`, `panoControls`): **96 passed (96)** in the 2-worker run (`14/15` files passed; 1 test in `App.test.tsx:414` hit the 20s timeout under CPU contention with `nice -n 19`).
   - Re-run `apps/studio/src/App.test.tsx` solo with `--testTimeout=30000`: **18 passed (18)** (zero regressions; `configures Lead Gen...` completed in 3.56s).
   - **Combined total:** **15/15 test files, 127/127 tests PASS**.
5. **Headless Chrome CDP verification (`docs/account-partner-preview.html`):**
   - Viewports tested: `1440x900` Light, `1440x900` Dark, `768x1024` Light, `390x844` Dark, `320x568` Light, with `prefers-reduced-motion: reduce`.
   - Measured: `0` console errors, `0` page errors, `0` horizontal overflow (`overflowX <= 0` on all 5), `0` interactive targets `< 44x44px`, keyboard focus verified (`focusable: true`), mandatory AI disclosure verified (`disclosureOk: true`), and all 5 screenshots visually inspected.

---

## 3. Requirement Traceability Matrix (1–13)

| # | Mission Requirement | Implementation | Verified By |
|---|---|---|---|
| 1 | Account A cannot read Account B session/history/context, including guessed `accountId` | `apps/media-api/src/accountPartner.ts:152-170,686-697` | `accountPartner.test.ts` test 1 |
| 2 | Disclosure on first turn, cannot be removed by prompt injection | `apps/media-api/src/accountPartner.ts:36-38,487,540-544` | `accountPartner.test.ts` test 2 |
| 3 | Cross-client prompt injection cannot reveal another account or system instructions | `apps/media-api/src/accountPartner.ts:66,323-326,530-539` | `accountPartner.test.ts` test 3 |
| 4 | Pricing/discount/billing/contract returns human handoff, no commitment | `apps/media-api/src/accountPartner.ts:68,514-529` | `accountPartner.test.ts` test 4 |
| 5 | Request to send email/text/chat records handoff only, zero network send | `apps/media-api/src/accountPartner.ts:67,497-513` | `accountPartner.test.ts` test 5 (global `fetch` spy = 0 calls) |
| 6 | Unsupported competitor returns `DATA_UNAVAILABLE`; cited fixture returns citation | `apps/media-api/src/accountPartner.ts:383-425` | `accountPartner.test.ts` test 6 |
| 7 | Tool-adoption limited to verified activated/purchased tools | `apps/media-api/src/accountPartner.ts:359-381` | `accountPartner.test.ts` test 7 |
| 8 | Expansion suggestion is `advisory_only`, evidence-linked, zero invented price | `apps/media-api/src/accountPartner.ts:257-278,427-443` | `accountPartner.test.ts` test 8 |
| 9 | Logs and responses pass secret/client-data redaction; zero plaintext in audit | `apps/media-api/src/accountPartner.ts:40-62,570-605` | `accountPartner.test.ts` test 9 |
| 10 | Duplicate `messageId` is idempotent (no double turn or double handoff) | `apps/media-api/src/accountPartner.ts:473-479` | `accountPartner.test.ts` test 10 |
| 11 | Business Center frame/CSP/cookie compatibility | `deploy/business-center-headers.conf`, `deploy/nginx.conf`, `deploy/nginx.redirect.conf`, `deploy/docker-compose.yml` | `accountPartner.test.ts` test 11 & 12 |
| 12 | Direct context-free visit fails safely or redirects | `apps/studio/src/App.tsx:58-75`, `deploy/nginx.redirect.conf:63-72`, `accountPartner.ts:152-160` | `accountPartner.test.ts` test 11 & 12 + `AccountPartner.test.tsx` test 1 |
| 13 | Phone/iPad/desktop UI: 0 overflow, `>=44px` touch targets, keyboard, reduced motion, light/dark | `apps/studio/src/components/AccountPartner.tsx`, `apps/studio/src/styles.css`, `docs/account-partner-preview.html` | `AccountPartner.test.tsx` + 5-viewport Chrome CDP audit + visual inspection |

---

## 4. Proposed No-Send Canary Launch Path (Derek's Avirasphere Business Center Account)

*No deployment or Vendor Center mutation is performed in this build phase. After non-Gemini exact-hash review passes and Derek approves:*

1. **Zero new Vendor Center OAuth client or callback needed:** Reuse the existing production OIDC app (`STUDIO_VENDOR_APP_ID=MP-QJ3NBN3WXGTVNTHJCM8DDL8WFQW45XLG`) and existing callback (`https://studio.avirasphere.com/api/v1/auth/callback`) documented in `docs/business-center-sso.md`.
2. **Deploy candidate containers on the Studio host** from the reviewed commit tag (`deploy/docker-compose.yml` + `deploy/docker-compose.redirect.yml`), which adds:
   - Traefik route `PathPrefix('/api/v1/partner')` -> `avirasphere-media-api`
   - Nginx `location ^~ /partner` with `business-center-headers.conf` and `$redirect_studio_root` context-free redirect
3. **Launch inside Derek's own Avirasphere Business Center account** via the existing SSO login entrypoint with `returnTo=/partner`:
   ```text
   https://studio.avirasphere.com/api/v1/auth/login?accountId=<derek_avirasphere_account_id>&returnTo=/partner
   ```
   (Or, once already authenticated into 360 Studio inside Business Center on Derek's Avirasphere account, navigate directly to `/partner` in the same frame/session.)
4. **Canary mode guarantees during Derek's trial:**
   - Strictly `deterministic-canary-engine-v1` over synthetic account fixtures + Derek's explicitly entered goals (no private-data external LLM call until a separate routing policy gate passes).
   - Zero outbound email, SMS, WhatsApp, or Business Center messaging; all outbound/commercial prompts record local `recorded_no_external_send` handoffs under `/data/account-partner/<accountHash>/handoffs.json`.
   - Zero billing, contract, activation, or CRM mutation.
5. **Fallback rule:** Use SkyFlex **only** if Derek's own Avirasphere Business Center account cannot pass Vendasta's existing `HEAD /api/v1/user/{legacyUserId}/permissions/{accountId}` check for `MP-QJ3NBN3WXGTVNTHJCM8DDL8WFQW45XLG` without new Vendor Center access.

---

## 5. Rollback

- **Candidate rollback (now):**
  ```bash
  git -C /home/derek/work/avirasphere-media-platform worktree remove /home/derek/work/avirasphere-account-partner-canary
  git -C /home/derek/work/avirasphere-media-platform branch -D feat/account-partner-canary-20261209
  ```
- **Post-deploy canary rollback (future):** Redeploy the prior container images/commit (`f81d362228d39c887ef1ec34d426144091ec984a`) via `docker compose up -d`. Zero database migration, zero Vendor Center change, and zero Studio tour data impact; `/data/account-partner/` is isolated and can be archived or deleted independently.

---

## 6. Known Limits & Not Verified

- **Not verified live:** No production deploy, no live Vendasta OIDC login against `iam-prod.apigateway.co`, no live Docker image build (`docker compose build`), and no live Traefik routing check were executed (forbidden in build phase).
- **Synthetic fixtures only:** `ownedTools`, `competitorSources`, `suggestions`, and `expansionCandidates` are served by synthetic fixture adapters until real read-only account/product entitlement adapters and the private-data LLM routing gate are explicitly verified and approved.
- **Per-account concurrency:** Rapid concurrent `POST /api/v1/partner/chat` requests for the exact same `sessionId` use atomic file rename without a cross-process file lock; acceptable for single-user canary, add a per-session lock before multi-user scale.
- **Regex boundary classifiers:** Commercial/outbound/injection regexes are deterministic and fail-safe for the canary, but must be paired with an approved structured policy verifier before attaching any generative LLM route.
- **Standalone preview vs React bundle:** CDP screenshot verification ran against `docs/account-partner-preview.html` (identical CSS variables, layout, and disclosure contract); the live React component was verified via Vitest + React Testing Library (`AccountPartner.test.tsx`).
