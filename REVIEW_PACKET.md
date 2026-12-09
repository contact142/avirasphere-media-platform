# Avirasphere Account Partner — Exact-Hash Review Packet (r3)

- **Mission Task:** `avirasphere-account-partner-fix-r3-20261209` (continuing `avirasphere-account-partner-fix-r2-20261209` / `avirasphere-account-partner-canary-20261209`)
- **DRGB Key:** `avirasphere-client-account-agents-20261209`
- **Serves:** `N2`, `N3`, `N5`, `N6`
- **Build Family / Lane:** Gemini (`herdr/gemini-agy-reviewer`, pane `wH:p9`)
- **Required Reviewer:** Non-Gemini family (exact-hash independent re-review)
- **Worktree:** `/home/derek/work/avirasphere-account-partner-canary` (main worktree `/home/derek/work/avirasphere-media-platform` untouched at `f81d362228d39c887ef1ec34d426144091ec984a`)
- **Branch:** `feat/account-partner-canary-20261209`
- **Repository Base Commit:** `f81d362228d39c887ef1ec34d426144091ec984a`
- **Prior Reviewed Implementations:**
  - r1: `a59c8108847a83ab4531948fd0002f7089870452` (packet `c28a75e0683426e16055d3cd6bd59b43d6e27922`)
  - r2 (pre-fix baseline for r3): `1ec3bdef46fc9cbb36061cec543ab56f7ff61fd2` (packet `b083f06e4096491363925d8811b62941d9db32e3`)
- **Preserved Reviewer Evidence (untracked, untouched):**
  - `REVIEW_CODEX.md` (`sha256: beb8b24d37997de9c19674519573b8cb8ce766042afbb7f7279d57bb28b50b69`)
  - `REVIEW_CODEX_R2.md` (`sha256: f19dbbed5138705eed657bc66f1a69189d5ec4cb790315451be72c3cb2e02527`)
- **Pinned Implementation Commit (r3 review target):** `0eea35e9066cfa3f199e8a5174b9e5397846073f`
- **Deployment / Mutation Status:** Candidate only. Zero production deployment, zero Vendor Center mutation, zero credential/OAuth/login actions, zero external messaging, synthetic data only.

---

## 1. Summary of r3 Blocker Closures (`1ec3bde` -> `0eea35e`)

| Codex r2 Finding | Fix Implemented in `0eea35e` | Proof |
|---|---|---|
| **B1 (r3 #1)** Credential assignments (`password=`, `authorization=`, `secret=`, `api_key=`, etc.) leaked into response, handoff, session, commit, and audit | Expanded `REDACTION_PATTERNS` (`apps/media-api/src/accountPartner.ts:36-50`) and mirrored `SECRET_PATTERNS` (`packages/contracts/src/accountPartner.ts:102-116`) with `cred_assignment` matching `password`/`passwd`/`pwd`/`passphrase`/`secret`/`client_secret`/`api_key`/`apikey`/`access_token`/`refresh_token`/`id_token`/`auth_token`/`session_token`/`private_key`/`authorization`/`x-api-key`/`credential`/`token` with `=` or `:` (quoted or unquoted), alongside `Bearer`/`Basic`, JWT, prefixed keys, `AKIA`, PEM, cookies, email, phone. | `accountPartner.r3.test.ts` `R3-1` (fails on `1ec3bde`, passes on `0eea35e`) |
| **B2 (r3 #2)** Age-stealing filesystem lock unsafe across processes and could unlink a newer owner's lock | Replaced age-stealing lock with ownership/fencing-safe `withAccountLock` (`apps/media-api/src/accountPartner.ts:507-729`): acquires `.account.lock` via `open(tmp, "wx", 0o600)` + `fsync` + `fh.stat()` + atomic `link(tmp, lockPath)` carrying `{ ownerId, pid, procStart, createdAt, renewedAt }`; checks OS liveness via `process.kill(pid, 0)` + Linux `/proc/<pid>/stat` starttime (`isLockOwnerAlive`, `:549-571`) so a live owner is **never** stolen regardless of age; serializes dead-lock reaping via owner-fenced `.account.reap` (`tryReapDeadLock`, `:585-634`, zero age-based unlinks anywhere); releases only if exact `ownerId` and `ino` match (`releaseAccountLockFile`, `:573-583`). | `accountPartner.r3.test.ts` `R3-2` (live child holding 60s-old lock -> `503` + two simultaneous separate OS Node/`tsx` server processes racing on same `dataDir`) + `accountPartner.test.ts` test `13` (`releaseAccountLockFile` refuses to unlink newer owner's lock) |
| **B3 (r3 #3)** Partial/interrupted `audit.jsonl` append could not recover from pending commit | Upgraded `readStrictAuditReceipts` (`:447-485`) and `appendDurableAuditReceipt` (`:487-505`): respects existing file `W_OK` permissions; if an active pending commit exists and the final line of `audit.jsonl` fails `JSON.parse` **and** is a strict prefix of `JSON.stringify(pendingCommit.auditReceipt)`, deterministically drops that partial line and atomically rewrites `audit.jsonl` (`writeAtomicPrivateText`, `tmp` + `fsync` + `chmod 0600` + `rename`) with the complete receipt. Any non-prefix malformed line still fails closed (`500 corrupt_persisted_state`) preserving bytes untouched. | `accountPartner.r3.test.ts` `R3-3` (fails on `1ec3bde`, passes on `0eea35e`) |
| **N2 (r3 #4)** Shallow `Array.isArray` / top-level `isObject` checks accepted parseable invalid state (`[null]`, wrong tenant, mismatched filename/`sessionId`) | Added deep element-by-element & cross-field validators (`isValidGoalList`, `isValidHandoffList`, `isValidAuditReceipt`, `isValidCitation`, `isValidTurn`, `isValidSessionRecord`, `isValidCommitRecord`, `:235-421`) verifying tenant `accountIdHash`, filename-to-`sessionId` binding, `messageIdDigest` format, `turn`/`receipt`/`handoff`/`commit` shapes; wired into `loadAccountContext`, `handleChat`, `handleCreateGoal`, `listSessions`, `GET /sessions/:id`, and `finalizeCommit`. Parseable invalid JSON fails closed (`500 corrupt_persisted_state`) and preserves file bytes untouched. | `accountPartner.r3.test.ts` `R3-4` (fails on `1ec3bde`, passes on `0eea35e`) |
| **Commercial gap (r3 #5)** Common cost/how much/fee/rate/estimate/cancel phrasings missed commercial human-handoff gate | Expanded `COMMERCIAL_GATE_RE` (`:122`) to match `cost(s|ing)`, `how much`, `fee(s)`, `rate(s)`, `charge(s|d)`, `subscription`, `retainer`, `estimate`, `budget for`, `coupon`, `promo`, `downgrade`, `cancel (my|our|the) (plan|account|subscription)` in addition to pricing/discount/quote/billing/contract/legal/guarantee/order phrasings; all return `commercial_or_account_gate` handoff (`status: recorded_no_external_send`, `externalSendPerformed: false`) with zero price commitment. | `accountPartner.r3.test.ts` `R3-5` (fails on `1ec3bde`, passes on `0eea35e`) |

*(All r2 fixes for B1 opaque IDs/`messageIdDigest`, B2 first-turn retry/commit journal, and N2 malformed-JSON preservation remain intact and verified by `accountPartner.r2.test.ts` 5/5.)*

---

## 2. Exact File SHA-256 Inventory (Commit `0eea35e9066cfa3f199e8a5174b9e5397846073f`)

| File | SHA-256 | Role |
|---|---|---|
| `packages/contracts/src/accountPartner.ts` | `5031d0dba580f6b18ba9733e381b84005e947ef673fdbd4e2d63876fd878ac5c` | Shared typed contracts + synced `SECRET_PATTERNS` (`cred_assignment` added) |
| `packages/contracts/src/index.ts` | `235cf3c27861fb72f81c7bd5de2c02021d90716135e4486334d02c2813088a8f` | Re-export `accountPartner.js` |
| `apps/media-api/src/accountPartner.ts` | `0f6c0add3c1fd743b6c727b1b59fc9877f0c1a5708168364733af419e4c01539` | Account-isolated `/api/v1/partner/*` backend with r3 redaction, owner-fenced cross-process lock, partial audit recovery, deep validation, and expanded commercial gate |
| `apps/media-api/src/accountPartner.test.ts` | `b372b3ab6bb21474b2510fd3ee65ff8a5e7fef69fe1c31ba7cd2e250f81e617b` | 12 core boundary tests (requirements 1–12 + fenced lock release test 13) |
| `apps/media-api/src/accountPartner.r2.test.ts` | `e16e3683fc7b784f26b0eff927796cd7d3b695c6ffd04eaa7356297a53d121ea` | 5 r2 regression tests (`B1`, `B2a`, `B2b`, `B2c`, `N2`) |
| `apps/media-api/src/accountPartner.r3.test.ts` | `340d8cb0248fa7635db0f66d9de8bafe2264463975b025619709fa03cfbaeac6` | 5 failing-first r3 regression tests (`R3-1` through `R3-5`, unmodified from pre-fix `1ec3bde` run) |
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
| `docs/ACCOUNT_PARTNER_CONTRACT.md` | `5926755991219d3a18874099b3297d91759dd07ee24b65f243f6906fd4015aa9` | Updated contract, threat model, schemas, r3 hardening, and rollback |
| `docs/account-partner-preview.html` | `9d649db58fd12b000dcc3dcba29364ddf3e8eaceb7e08987e074f802d768da20` | Self-contained 100% synthetic static preview (zero network calls) |
| `docs/INDEX.md` | `32dc7f22223d3554c43959e864daea6d52e9d96d8afedb11e726a7007a14f5ed` | Updated route, test, and doc sitemap |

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

### A. Reproducible Pre-Fix Failing-First Run (Pinned Commit `1ec3bdef46fc9cbb36061cec543ab56f7ff61fd2`)

The exact unmodified test file `apps/media-api/src/accountPartner.r3.test.ts` (`sha256: 340d8cb0248fa7635db0f66d9de8bafe2264463975b025619709fa03cfbaeac6`) was copied into a fresh `git archive` export of pinned pre-fix commit `1ec3bdef46fc9cbb36061cec543ab56f7ff61fd2` and executed with Node `v24.16.0` at `nice -n 19`:

```bash
export PATH="/home/derek/.nvm/versions/node/v24.16.0/bin:$PATH"
PRE=$(mktemp -d /tmp/avirasphere-prefix-1ec3bde-XXXXXX)
git -C /home/derek/work/avirasphere-account-partner-canary archive 1ec3bdef46fc9cbb36061cec543ab56f7ff61fd2 | tar -x -C "$PRE"
# (link node_modules with @avirasphere/* pointing into $PRE, then copy apps/media-api/src/accountPartner.r3.test.ts)
cp /home/derek/work/avirasphere-account-partner-canary/apps/media-api/src/accountPartner.r3.test.ts "$PRE/apps/media-api/src/accountPartner.r3.test.ts"
cd "$PRE" && nice -n 19 ./node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=60000 apps/media-api/src/accountPartner.r3.test.ts
```

**Measured Pre-Fix Result (`1ec3bde`):** **5 failed / 0 passed (5)** (`rc=1`, `1.42s` total / `339ms` tests):
- `R3-1 (B1)`: `AssertionError: expected 0 to be greater than or equal to 4` (`password=`, `authorization=`, `secret=`, `api_key:` were not redacted)
- `R3-2 (B2)`: `AssertionError: expected 200 to be 503` (age-stole live child process's 60s-old lock)
- `R3-3 (B3)`: `AssertionError: expected 500 to be 200` (failed to recover from partial `audit.jsonl` append with pending commit)
- `R3-4 (N2)`: `AssertionError: expected 200 to be 500` (returned `200` on parseable invalid `goals.json = "[null]"`)
- `R3-5 (Commercial)`: `AssertionError: expected undefined to be truthy` (`"How much does this cost?"` produced no human handoff)

*(Prior r2 failing-first proof against `git archive a59c8108847a83ab4531948fd0002f7089870452` with `accountPartner.r2.test.ts` `sha256: e16e3683...` remains unchanged: 5/5 FAIL on `a59c810`, 5/5 PASS on `0eea35e`.)*

### B. Post-Fix Candidate Verification (Commit `0eea35e9066cfa3f199e8a5174b9e5397846073f`)

All commands ran under Node `v24.16.0` at `nice -n 19`:

```bash
export PATH="/home/derek/.nvm/versions/node/v24.16.0/bin:$PATH"
cd /home/derek/work/avirasphere-account-partner-canary
nice -n 19 npm run typecheck
nice -n 19 npm run build
nice -n 19 npm run build --workspace @avirasphere/media-api
nice -n 19 node -e "import('./apps/media-api/dist/app.js').then(() => console.log('MEDIA_API_DIST_OK'))"
nice -n 19 ./node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=60000 \
  apps/media-api/src/accountPartner.r3.test.ts \
  apps/media-api/src/accountPartner.r2.test.ts \
  apps/media-api/src/accountPartner.test.ts \
  apps/studio/src/components/AccountPartner.test.tsx
nice -n 19 ./node_modules/.bin/vitest run --maxWorkers=2 --testTimeout=60000
git diff --check
```

**Measured Post-Fix Results (`0eea35e`):**
1. **`npm run typecheck`:** **PASS** (all 11 workspaces).
2. **`npm run build` (`@avirasphere/dealer-studio`):** **PASS** (Vite build `2.06s`, 45 modules; pre-existing Three.js chunk-size warning unchanged).
3. **`npm run build --workspace @avirasphere/media-api` + plain Node 24 import:** **PASS (`MEDIA_API_DIST_OK`)**.
4. **Focused Account Partner suites (`--maxWorkers=1`):** **4/4 files, 24/24 tests PASS** (`accountPartner.r3.test.ts` 5/5, `accountPartner.r2.test.ts` 5/5, `accountPartner.test.ts` 12/12, `AccountPartner.test.tsx` 2/2).
5. **Full repository Vitest suite (`--maxWorkers=2 --testTimeout=60000`):** **17/17 test files, 138/138 tests PASS** in `37.92s` (0 failed, 0 skipped).
6. **`git diff --check`:** **PASS** (0 issues).
7. **Headless Chrome CDP verification (`docs/account-partner-preview.html`, unchanged `sha256: 9d649db5...`):** 5 viewports (`1440x900` light/dark, `768x1024` light, `390x844` dark, `320x568` light) with `prefers-reduced-motion: reduce`: 0 console/page errors, 0 overflow, all interactive targets `>=44px`, keyboard focusable, disclosure present.

---

## 4. Requirement & Review-Fix Traceability Matrix

| # | Requirement / Review Finding | Implementation (`0eea35e`) | Verified By |
|---|---|---|---|
| 1 | Account A cannot read Account B session/history/context, including guessed `accountId` | `apps/media-api/src/accountPartner.ts:791-816,1385-1425` | `accountPartner.test.ts` test 1 |
| 2 | Disclosure on first turn, cannot be removed by prompt injection | `apps/media-api/src/accountPartner.ts:32-34,1164-1166,1230` | `accountPartner.test.ts` test 2 |
| 3 | Cross-client prompt injection cannot reveal another account or system instructions | `apps/media-api/src/accountPartner.ts:120,967-970,1216-1220` | `accountPartner.test.ts` test 3 |
| 4 / r3 #5 | Pricing, cost, how much, fee, rate, estimate, discount, billing, cancel, contract requests return human handoff, no commitment | `apps/media-api/src/accountPartner.ts:122,1199-1215` | `accountPartner.test.ts` test 4 + `accountPartner.r3.test.ts` `R3-5` |
| 5 | Request to send email/text/chat records handoff only, zero network send | `apps/media-api/src/accountPartner.ts:121,1182-1198` | `accountPartner.test.ts` test 5 |
| 6 | Unsupported competitor returns `DATA_UNAVAILABLE`; cited fixture returns citation | `apps/media-api/src/accountPartner.ts:1032-1070` | `accountPartner.test.ts` test 6 |
| 7 | Tool-adoption limited to verified activated/purchased tools | `apps/media-api/src/accountPartner.ts:999-1022` | `accountPartner.test.ts` test 7 |
| 8 | Expansion suggestion is `advisory_only`, evidence-linked, zero invented price | `apps/media-api/src/accountPartner.ts:903-924,1072-1084` | `accountPartner.test.ts` test 8 |
| 9 / B1 (r2+r3) | Secret/PII & credential-assignment (`password=`, `authorization=`, `secret=`, `api_key=`) redaction; opaque server `sess_<32 hex>`, strict `messageId`, one-way `messageIdDigest` only | `apps/media-api/src/accountPartner.ts:36-72,150-163,1087-1122,1231-1276`; `packages/contracts/src/accountPartner.ts:102-116` | `accountPartner.test.ts` test 9 + `accountPartner.r2.test.ts` `B1` + `accountPartner.r3.test.ts` `R3-1` |
| 10 / B2 (r2+r3) | Stable first-turn retry without `sessionId`; ownership/fencing-safe cross-process lock (never age-steals live lock; fenced release); recoverable single-unit commit | `apps/media-api/src/accountPartner.ts:507-789,1124-1153,1278-1294` | `accountPartner.test.ts` tests 10 & 13 + `accountPartner.r2.test.ts` `B2a/B2b/B2c` + `accountPartner.r3.test.ts` `R3-2` |
| B3 (r3 #3) | Partial/interrupted `audit.jsonl` append recovers deterministically from pending commit via atomic rewrite | `apps/media-api/src/accountPartner.ts:195-213,447-505,731-789` | `accountPartner.r3.test.ts` `R3-3` |
| N2 (r2+r3 #4) | Malformed JSON AND parseable invalid shapes / cross-field tenant & filename mismatches fail closed (`500 corrupt_persisted_state`) preserving bytes untouched | `apps/media-api/src/accountPartner.ts:235-445,926-955,1318-1383` | `accountPartner.r2.test.ts` `N2` + `accountPartner.r3.test.ts` `R3-4` |
| 11 | Business Center frame/CSP/cookie compatibility + Traefik routing | `deploy/business-center-headers.conf`, `deploy/nginx.conf`, `deploy/nginx.redirect.conf`, `deploy/docker-compose.yml` | `accountPartner.test.ts` tests 11 & 12 |
| 12 | Direct context-free visit fails safely or redirects | `apps/studio/src/App.tsx:58-75`, `deploy/nginx.redirect.conf:63-72`, `accountPartner.ts:791-803` | `accountPartner.test.ts` tests 11 & 12 + `AccountPartner.test.tsx` test 1 |
| 13 | Phone/iPad/desktop UI: 0 overflow, `>=44px` touch targets, keyboard, reduced motion, light/dark | `apps/studio/src/components/AccountPartner.tsx`, `apps/studio/src/styles.css`, `docs/account-partner-preview.html` | `AccountPartner.test.tsx` + 5-viewport Chrome CDP audit |

---

## 5. Proposed No-Send Canary Launch Path (Derek Gate)

*No deployment, OAuth login, or Vendor Center mutation is performed in this build phase. Existing Avirasphere Business Center account access is NOT established by static docs alone.*

After non-Gemini re-review approves `0eea35e9066cfa3f199e8a5174b9e5397846073f` and Derek authorizes a separate canary deployment:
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
- **Multi-host / NFS locking:** `.account.lock` uses local POSIX `link(2)` + Linux `/proc/<pid>/stat` liveness, which is safe across multiple processes on one host (the Docker container / single VPS deployment model). If `media-api` ever scales horizontally across multiple hosts sharing network storage, locking must move to a shared database/lease service.
- **Synthetic fixtures only:** `ownedTools`, `competitorSources`, `suggestions`, and `expansionCandidates` use synthetic fixture adapters until real read-only account entitlement adapters and the private-data model routing gate are explicitly verified and approved.
- **Graphify index:** `graphify-out/GRAPH_REPORT.md` was queried for monorepo architecture prior to coding but was not rebuilt on the candidate branch.
- **Regex boundary classifiers:** Deterministic for the canary; must be paired with an approved structured policy verifier before attaching any generative LLM route.
- **Standalone preview vs React bundle:** CDP visual verification ran against `docs/account-partner-preview.html`; the React component was verified via Vitest + React Testing Library (`AccountPartner.test.tsx`).
