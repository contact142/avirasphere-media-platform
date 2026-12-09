# Avirasphere Account Partner — Exact-Hash Review Packet (r5)

- **Mission Task:** `avirasphere-account-partner-fix-r5-20261209` / `avirasphere-account-partner-fix-r5-finish-20261209` (continuing `r4`/`r3`/`r2`/canary `avirasphere-account-partner-canary-20261209`)
- **DRGB Key:** `avirasphere-client-account-agents-20261209`
- **Serves:** `N2`, `N3`, `N5`, `N6`
- **Build Family / Lane:** Gemini (`herdr/gemini-agy-reviewer`, pane `wH:p9`)
- **Required Reviewer:** Non-Gemini family (exact-hash independent re-review)
- **Worktree:** `/home/derek/work/avirasphere-account-partner-canary` (main worktree `/home/derek/work/avirasphere-media-platform` untouched at `f81d362228d39c887ef1ec34d426144091ec984a`)
- **Branch:** `feat/account-partner-canary-20261209`
- **Repository Base Commit:** `f81d362228d39c887ef1ec34d426144091ec984a`
- **Prior Reviewed Implementations:**
  - r1: `a59c8108847a83ab4531948fd0002f7089870452` (packet `c28a75e0683426e16055d3cd6bd59b43d6e27922`)
  - r2: `1ec3bdef46fc9cbb36061cec543ab56f7ff61fd2` (packet `b083f06e4096491363925d8811b62941d9db32e3`)
  - r3: `0eea35e9066cfa3f199e8a5174b9e5397846073f` (packet `2977176883a47c595df853b3d29a67578a4e86e4`)
  - r4 (pre-fix baseline for r5): `4ae565933ffd55bd76c39d1184f8c233b7635a56` (packet `670bd8b55e517bd25acbcd91a69462bf4d3ea589`)
- **Preserved Reviewer Evidence (untracked, untouched):**
  - `REVIEW_CODEX.md` (`sha256: beb8b24d37997de9c19674519573b8cb8ce766042afbb7f7279d57bb28b50b69`)
  - `REVIEW_CODEX_R2.md` (`sha256: f19dbbed5138705eed657bc66f1a69189d5ec4cb790315451be72c3cb2e02527`)
  - `REVIEW_CODEX_R3.md` (`sha256: 6a39bdf77328a6b302834acd70b320de755b2960aa7c406f287de7c65084e003`)
  - `REVIEW_CODEX_R4.md` (`sha256: a83b83b00e0c1d95af851745b3cea478e3c41f51441a741ff82b1835f6383931`)
- **Pinned Implementation Commit (r5 review target):** `8f214d421070bb6a1739ddfae9d2a5563cdbab7f`
- **Deployment / Mutation Status:** Candidate only. Zero production deployment, zero Vendor Center mutation, zero credential/OAuth/login actions, zero external messaging, synthetic data only.

---

## 1. Summary of r5 Blocker Closure (`4ae5659` -> `8f214d4`)

| Codex r4 Finding | Fix Implemented in `8f214d4` | Proof |
|---|---|---|
| **B1 (r5)** Credential-bearing connection-string environment assignments (`DATABASE_URL`, `DB_URL`, `REDIS_URL`, `MONGO_URI`, `*_URL`/`*_URI`) with embedded `userinfo@` bypassed redaction, leaking synthetic DB/cache passwords into `userMessageRedacted`, handoff summaries, sessions, and commits | Added `conn_uri_assignment` (matching `*_URL`/`*_URI`/`*_DSN`/`*_CONN(ECTION)_STR(ING)` assignments, including JSON-quoted keys, ONLY when the value contains a scheme with authority `userinfo@`) and `uri_userinfo` (matching bare URIs with authority `userinfo@`) identically in both `apps/media-api/src/accountPartner.ts:48-57` and `packages/contracts/src/accountPartner.ts:180-181`, placed ahead of the `email` pattern so short hostnames (`@db:5432`, `@cache:6379`, `@127.0.0.1:3306`) and dotted hostnames are uniformly redacted. Ordinary public URLs (`SITE_URL=https://studio.avirasphere.com/partner`, `https://docs.example.com/guide`), `@handle` paths (`https://medium.com/@avirasphere/updates`), credential-free connection URLs (`DATABASE_URL=postgres://db:5432/app`), and ordinary prose remain verbatim (`redactedCount: 0`). | `accountPartner.r5.test.ts` `R5-1` (fails on `4ae5659`, passes on `8f214d4`; verifies response, handoff, session, commit, audit, shared contracts redactor, and non-over-redaction of public URLs and prose) |

*(All r2, r3, and r4 fixes—opaque IDs/`messageIdDigest`, first-turn retry/commit journal, ownership/fencing-safe cross-process lock, partial `audit.jsonl` recovery, deep schema validation, env/prefixed credential redaction, top-level/nested commit & handoff/audit consistency, and expanded commercial handoffs—remain intact and verified by `accountPartner.r2.test.ts` 5/5, `accountPartner.r3.test.ts` 5/5, and `accountPartner.r4.test.ts` 2/2.)*

---

## 2. Exact File SHA-256 Inventory (Commit `8f214d421070bb6a1739ddfae9d2a5563cdbab7f`)

| File | SHA-256 | Role |
|---|---|---|
| `packages/contracts/src/accountPartner.ts` | `887d48cf48783618d57737c79a772df1ef14d8cb11642010ac9716b705d85a9d` | Shared typed contracts + synced `SECRET_PATTERNS` (bare, env/prefixed, and credential-bearing connection-string URI redaction) |
| `packages/contracts/src/index.ts` | `235cf3c27861fb72f81c7bd5de2c02021d90716135e4486334d02c2813088a8f` | Re-export `accountPartner.js` |
| `apps/media-api/src/accountPartner.ts` | `915251c78a861e0fc00fb0b4b2005153b02089fb348b3761a55e18135c48f70d` | Account-isolated `/api/v1/partner/*` backend with r5 credential-bearing connection-string URI redaction |
| `apps/media-api/src/accountPartner.test.ts` | `b372b3ab6bb21474b2510fd3ee65ff8a5e7fef69fe1c31ba7cd2e250f81e617b` | 12 core boundary tests (requirements 1–12 + fenced lock release test 13) |
| `apps/media-api/src/accountPartner.r2.test.ts` | `e16e3683fc7b784f26b0eff927796cd7d3b695c6ffd04eaa7356297a53d121ea` | 5 r2 regression tests (`B1`, `B2a`, `B2b`, `B2c`, `N2`) |
| `apps/media-api/src/accountPartner.r3.test.ts` | `340d8cb0248fa7635db0f66d9de8bafe2264463975b025619709fa03cfbaeac6` | 5 r3 regression tests (`R3-1` through `R3-5`) |
| `apps/media-api/src/accountPartner.r4.test.ts` | `804cb6ee12f4b2154d39007896c3444c9bfe7ec35780321ec2c39a5cbf592727` | 2 r4 regression tests (`R4-1`, `R4-2`) |
| `apps/media-api/src/accountPartner.r5.test.ts` | `9a14dc8ea64b8d579bf8f56f846bc332a07c57f1312495df633f32a25d3641bd` | Failing-first r5 connection-string redaction & public-URL preservation test (`R5-1`, unmodified from pre-fix `4ae5659` run) |
| `apps/media-api/src/app.ts` | `64206f9b16a68dd7cfae764504778756b040ccdc91fd5707bf52ce770fdc959c` | Wire `handleAccountPartnerRoute` directly after `handleStudioAuthRoute` |
| `apps/media-api/src/studioAuth.ts` | `cf1b28599a9653dd4c84e95bca93648e1a95c952ca55eca1175eadcb506a1220` | Export existing `requireSameOrigin` helper for reuse |
| `apps/studio/src/data/partnerApi.ts` | `30e027c6fae2dca6ec32587215eadc1a3b7f2b71c2baba3f35b7e6e1d2fc110c` | Same-origin cookie-authenticated client for `/api/v1/partner/*` |
| `apps/studio/src/components/AccountPartner.tsx` | `7cf25da4e801199fa63d36cfe1c60347818f63c7539b977658d0f883f3512858` | Embedded Business Center UI (AI disclosure, 5 modes, goal entry, strict opaque `makeMessageId`, `messageIdDigest` dedup, light/dark) |
| `apps/studio/src/components/AccountPartner.test.tsx` | `66bc96fbbeef22b656f195b4cebf42be53f73c4b1fc5c4caf070725f96d9a9dd` | UI tests for `/partner` OIDC fail-closed boundary, disclosure, theme, goal entry, handoff card |
| `apps/studio/src/App.tsx` | `669054d2986909c46451e2b09f30a72d866224d6b6d574d78afb350455d6ca10` | Route `/partner` inside existing OIDC guard + `<VendastaProductNavbar>` |
| `apps/studio/src/styles.css` | `1adaac25274051b51d726fdeb7ebac1753c41c6f6cc37684ddf97ce2af978f9f` | Scoped `.partner-*` responsive, light/dark, `>=44px` touch targets, `prefers-reduced-motion` CSS |
| `deploy/nginx.conf` | `1aece81c84435d38409d5675a301246d83082bd4555e2717ad198415d0914182` | Add `location ^~ /partner` with `business-center-headers.conf` and `no-store` |
| `deploy/nginx.redirect.conf` | `a284188eb560b52ad9ab15ccf0ee2899aefb95d3beabca32a4244aca82af5fea` | Add `location ^~ /partner` with `$redirect_studio_root` context-free redirect + `business-center-headers.conf` |
| `deploy/docker-compose.yml` | `a21ca2f4bb543abe377e5c4a400f18271c0ffec5eeeebe3ed440af91af7b5c38` | Add `PathPrefix('/api/v1/partner')` to `avirasphere-media-api` Traefik router rule |
| `docs/ACCOUNT_PARTNER_CONTRACT.md` | `3f2500be7a94749f52cb1a6a82bff98a8d5329e5ff56941e415595842b374c45` | Updated contract, threat model, schemas, r5 hardening, and rollback |
| `docs/account-partner-preview.html` | `9d649db58fd12b000dcc3dcba29364ddf3e8eaceb7e08987e074f802d768da20` | Self-contained 100% synthetic static preview (zero network calls) |
| `docs/INDEX.md` | `56c22430a436d0cc89f8bb52ffa7a2232ab457b58fae76c98211a1a15edcf584` | Updated route, test, and doc sitemap |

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

## 3. Exact Reproducible Before / After Evidence

### A. Reproducible Pre-Fix Failing-First Run (Pinned Commit `4ae565933ffd55bd76c39d1184f8c233b7635a56`)

The exact unmodified test file `apps/media-api/src/accountPartner.r5.test.ts` (`sha256: 9a14dc8ea64b8d579bf8f56f846bc332a07c57f1312495df633f32a25d3641bd`) was copied into a fresh `git archive` export of pinned pre-fix commit `4ae565933ffd55bd76c39d1184f8c233b7635a56` and executed with Node `v24.16.0` at `nice -n 19`:

```bash
export PATH="/home/derek/.nvm/versions/node/v24.16.0/bin:$PATH"
PRE=$(mktemp -d /tmp/avirasphere-prefix-4ae5659-XXXXXX)
git -C /home/derek/work/avirasphere-account-partner-canary archive 4ae565933ffd55bd76c39d1184f8c233b7635a56 | tar -x -C "$PRE"
# (link node_modules with @avirasphere/* pointing into $PRE, then copy apps/media-api/src/accountPartner.r5.test.ts)
cp /home/derek/work/avirasphere-account-partner-canary/apps/media-api/src/accountPartner.r5.test.ts "$PRE/apps/media-api/src/accountPartner.r5.test.ts"
cd "$PRE" && nice -n 19 ./node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=60000 apps/media-api/src/accountPartner.r5.test.ts
```

**Measured Pre-Fix Result (`4ae5659`):** **1 failed / 0 passed (1)** (`rc=1`, `1.06s` total / `143ms` tests):
- `R5-1 (B1)`: `AssertionError: expected 3 to be greater than or equal to 7` (only the 3 dotted hostnames matched `email`; all 4 short-host/IP connection strings `DATABASE_URL=...`, `DB_URL=...`, `REDIS_URL=...`, and bare `mysql://...` leaked their passwords unchanged)

*(Prior failing-first proofs remain reproducible: `accountPartner.r4.test.ts` `804cb6ee...` 2/2 FAIL on `0eea35e` -> 2/2 PASS on `8f214d4`; `accountPartner.r3.test.ts` `340d8cb0...` 5/5 FAIL on `1ec3bde` -> 5/5 PASS on `8f214d4`; `accountPartner.r2.test.ts` `e16e3683...` 5/5 FAIL on `a59c810` -> 5/5 PASS on `8f214d4`.)*

### B. Post-Fix Candidate Verification (Commit `8f214d421070bb6a1739ddfae9d2a5563cdbab7f`)

All commands ran under Node `v24.16.0` at `nice -n 19`:

```bash
export PATH="/home/derek/.nvm/versions/node/v24.16.0/bin:$PATH"
cd /home/derek/work/avirasphere-account-partner-canary
nice -n 19 npm run typecheck
nice -n 19 npm run build
nice -n 19 npm run build --workspace @avirasphere/media-api
nice -n 19 node -e "import('./apps/media-api/dist/app.js').then(() => console.log('MEDIA_API_DIST_OK'))"
nice -n 19 ./node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=60000 \
  apps/media-api/src/accountPartner.r5.test.ts \
  apps/media-api/src/accountPartner.r4.test.ts \
  apps/media-api/src/accountPartner.r3.test.ts \
  apps/media-api/src/accountPartner.r2.test.ts \
  apps/media-api/src/accountPartner.test.ts \
  apps/studio/src/components/AccountPartner.test.tsx
nice -n 19 ./node_modules/.bin/vitest run --maxWorkers=2 --testTimeout=60000
git diff --check
```

**Measured Post-Fix Results (`8f214d4`):**
1. **`npm run typecheck`:** **PASS** (all 11 workspaces).
2. **`npm run build` (`@avirasphere/dealer-studio`):** **PASS** (Vite build `1.95s`, 45 modules; pre-existing Three.js chunk-size warning unchanged).
3. **`npm run build --workspace @avirasphere/media-api` + plain Node 24 import:** **PASS (`MEDIA_API_DIST_OK`)**.
4. **Focused Account Partner suites (`--maxWorkers=1`):** **6/6 files, 27/27 tests PASS** (`accountPartner.r5.test.ts` 1/1, `accountPartner.r4.test.ts` 2/2, `accountPartner.r3.test.ts` 5/5, `accountPartner.r2.test.ts` 5/5, `accountPartner.test.ts` 12/12, `AccountPartner.test.tsx` 2/2).
5. **Full repository Vitest suite (`--maxWorkers=2 --testTimeout=60000`):** **19/19 test files, 141/141 tests PASS** in `40.30s` (0 failed, 0 skipped).
6. **`git diff --check`:** **PASS** (0 issues).
7. **Headless Chrome CDP verification (`docs/account-partner-preview.html`, unchanged `sha256: 9d649db5...`):** 5 viewports (`1440x900` light/dark, `768x1024` light, `390x844` dark, `320x568` light) with `prefers-reduced-motion: reduce`: 0 console/page errors, 0 overflow, all interactive targets `>=44px`, keyboard focusable, disclosure present.

---

## 4. Requirement & Review-Fix Traceability Matrix

| # | Requirement / Review Finding | Implementation (`8f214d4`) | Verified By |
|---|---|---|---|
| 1 | Account A cannot read Account B session/history/context, including guessed `accountId` | `apps/media-api/src/accountPartner.ts:881-906,1490-1530` | `accountPartner.test.ts` test 1 |
| 2 | Disclosure on first turn, cannot be removed by prompt injection | `apps/media-api/src/accountPartner.ts:32-34,1268-1270,1334` | `accountPartner.test.ts` test 2 |
| 3 | Cross-client prompt injection cannot reveal another account or system instructions | `apps/media-api/src/accountPartner.ts:130,1057-1060,1320-1324` | `accountPartner.test.ts` test 3 |
| 4 / r3 #5 | Pricing, cost, how much, fee, rate, estimate, discount, billing, cancel, contract requests return human handoff, no commitment | `apps/media-api/src/accountPartner.ts:132,1303-1319` | `accountPartner.test.ts` test 4 + `accountPartner.r3.test.ts` `R3-5` |
| 5 | Request to send email/text/chat records handoff only, zero network send | `apps/media-api/src/accountPartner.ts:131,1286-1302` | `accountPartner.test.ts` test 5 |
| 6 | Unsupported competitor returns `DATA_UNAVAILABLE`; cited fixture returns citation | `apps/media-api/src/accountPartner.ts:1122-1160` | `accountPartner.test.ts` test 6 |
| 7 | Tool-adoption limited to verified activated/purchased tools | `apps/media-api/src/accountPartner.ts:1089-1112` | `accountPartner.test.ts` test 7 |
| 8 | Expansion suggestion is `advisory_only`, evidence-linked, zero invented price | `apps/media-api/src/accountPartner.ts:993-1014,1162-1174` | `accountPartner.test.ts` test 8 |
| 9 / B1 (r2–r5) | Bare, env/prefixed (`AWS_SECRET_ACCESS_KEY`, `GOOGLE_API_KEY`, `DATABASE_PASSWORD`, `*_TOKEN`/`*_SECRET`/`*_PASSWORD`/`*_KEY`), and credential-bearing connection-string (`DATABASE_URL`, `DB_URL`, `REDIS_URL`, `MONGO_URI`, `*_URL`/`*_URI` + bare userinfo URIs) redaction without over-redacting public URLs or prose; opaque server `sess_<32 hex>`, strict `messageId`, one-way `messageIdDigest` only | `apps/media-api/src/accountPartner.ts:36-82,160-173,1177-1225,1335-1380`; `packages/contracts/src/accountPartner.ts:172-184` | `accountPartner.test.ts` test 9 + `r2` `B1` + `r3` `R3-1` + `r4` `R4-1` + `r5` `R5-1` |
| 10 / B2 (r2–r4) | Stable first-turn retry without `sessionId`; ownership/fencing-safe cross-process lock; recoverable single-unit commit; strict top-level vs nested `handoff`/`auditReceipt` equality & committed `handoffs.json` presence check | `apps/media-api/src/accountPartner.ts:245-283,327-495,581-879,1230-1272,1382-1419` | `accountPartner.test.ts` tests 10 & 13 + `r2` `B2a/B2b/B2c` + `r3` `R3-2` + `r4` `R4-2` |
| B3 (r3 #3) | Partial/interrupted `audit.jsonl` append recovers deterministically from pending commit via atomic rewrite | `apps/media-api/src/accountPartner.ts:205-223,521-579,805-879` | `accountPartner.r3.test.ts` `R3-3` |
| N2 (r2+r3 #4) | Malformed JSON AND parseable invalid shapes / cross-field tenant & filename mismatches fail closed (`500 corrupt_persisted_state`) preserving bytes untouched | `apps/media-api/src/accountPartner.ts:285-519,1016-1045,1423-1488` | `accountPartner.r2.test.ts` `N2` + `accountPartner.r3.test.ts` `R3-4` |
| 11 | Business Center frame/CSP/cookie compatibility + Traefik routing | `deploy/business-center-headers.conf`, `deploy/nginx.conf`, `deploy/nginx.redirect.conf`, `deploy/docker-compose.yml` | `accountPartner.test.ts` tests 11 & 12 |
| 12 | Direct context-free visit fails safely or redirects | `apps/studio/src/App.tsx:58-75`, `deploy/nginx.redirect.conf:63-72`, `accountPartner.ts:881-893` | `accountPartner.test.ts` tests 11 & 12 + `AccountPartner.test.tsx` test 1 |
| 13 | Phone/iPad/desktop UI: 0 overflow, `>=44px` touch targets, keyboard, reduced motion, light/dark | `apps/studio/src/components/AccountPartner.tsx`, `apps/studio/src/styles.css`, `docs/account-partner-preview.html` | `AccountPartner.test.tsx` + 5-viewport Chrome CDP audit |

---

## 5. Proposed No-Send Canary Launch Path (Derek Gate)

*No deployment, OAuth login, or Vendor Center mutation is performed in this build phase. Existing Avirasphere Business Center account access is NOT established by static docs alone.*

After non-Gemini re-review approves `8f214d421070bb6a1739ddfae9d2a5563cdbab7f` and Derek authorizes a separate canary deployment:
1. Deploy the reviewed candidate container images (`deploy/docker-compose.yml` + `deploy/docker-compose.redirect.yml`) reusing the existing production OIDC configuration (`STUDIO_VENDOR_APP_ID=MP-QJ3NBN3WXGTVNTHJCM8DDL8WFQW45XLG`) with zero new OAuth clients, credentials, or Vendor Center changes.
2. **Derek gate proof:** From Derek's already-authenticated Avirasphere Business Center / 360 Studio session, open `https://studio.avirasphere.com/partner` once (or `https://studio.avirasphere.com/api/v1/auth/login?accountId=<derek_account_id>&returnTo=/partner`). Treat success as the only proof of existing-account access.
3. If that single visit fails, stop without creating new OAuth access or mutating Vendor Center. SkyFlex is **not** selected unless existing Avirasphere Business Center access failure is established and separately approved.
4. Canary guarantees remain enforced: `deterministic-canary-engine-v1`, synthetic fixtures + Derek's explicit goals only, zero external messaging, zero commercial/account mutation.

---

## 6. Rollback

- **Candidate rollback (now):**
  ```bash
  git -C /home/derek/work/avirasphere-media-platform worktree remove /home/derek/work/avirasphere-account-partner-canary
  git -C /home/derek/work/avirasphere-media-platform branch -D feat/account-partner-canary-20261209
  ```
- **Post-deploy canary rollback (future):** Redeploy the prior container images/commit (`f81d362228d39c887ef1ec34d426144091ec984a`) via `docker compose up -d`. Zero database migration, zero Vendor Center change, and zero Studio tour data impact; `/data/account-partner/` is isolated and removable independently.

---

## 7. Known Limits & Not Verified

- **Not verified live:** No production deploy, no live Vendasta OIDC login, no live Docker image build, and no live Traefik routing check were executed. Existing Avirasphere Business Center account access to `/partner` is **NOT VERIFIED** (requires Derek's single post-approval visit).
- **Multi-host / NFS locking:** `.account.lock` uses local POSIX `link(2)` + Linux `/proc/<pid>/stat` liveness, which is safe across multiple processes on one host (the single-VPS Docker deployment model). If `media-api` ever scales horizontally across multiple hosts sharing network storage, locking must move to a shared database/lease service.
- **Synthetic fixtures only:** `ownedTools`, `competitorSources`, `suggestions`, and `expansionCandidates` use synthetic fixture adapters until real read-only account entitlement adapters and the private-data model routing gate are explicitly verified and approved.
- **Graphify index:** `graphify-out/GRAPH_REPORT.md` was queried for monorepo architecture prior to coding but was not rebuilt on the candidate branch.
- **Regex boundary classifiers:** Deterministic for the canary; must be paired with an approved structured policy verifier before attaching any generative LLM route.
- **Standalone preview vs React bundle:** CDP visual verification ran against `docs/account-partner-preview.html`; the React component was verified via Vitest + React Testing Library (`AccountPartner.test.tsx`).
