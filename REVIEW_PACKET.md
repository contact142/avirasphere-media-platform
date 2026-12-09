# Avirasphere Account Partner — Exact-Hash Review Packet (r2)

- **Mission Task:** `avirasphere-account-partner-fix-r2-20261209` (continuing `avirasphere-account-partner-canary-20261209`)
- **DRGB Key:** `avirasphere-client-account-agents-20261209`
- **Serves:** `N2`, `N3`, `N5`, `N6`
- **Build Family / Lane:** Gemini (`herdr/gemini-agy-reviewer`, pane `wH:p9`)
- **Required Reviewer:** Non-Gemini family (exact-hash independent re-review)
- **Worktree:** `/home/derek/work/avirasphere-account-partner-canary` (main worktree `/home/derek/work/avirasphere-media-platform` untouched at `f81d362228d39c887ef1ec34d426144091ec984a`)
- **Branch:** `feat/account-partner-canary-20261209`
- **Repository Base Commit:** `f81d362228d39c887ef1ec34d426144091ec984a`
- **Prior Reviewed Implementation (r1, pre-fix export):** `a59c8108847a83ab4531948fd0002f7089870452` (packet `c28a75e0683426e16055d3cd6bd59b43d6e27922`)
- **Preserved Reviewer Evidence (untracked, untouched):** `REVIEW_CODEX.md` (`sha256: beb8b24d37997de9c19674519573b8cb8ce766042afbb7f7279d57bb28b50b69`)
- **Pinned Implementation Commit (r2 review target):** `1ec3bdef46fc9cbb36061cec543ab56f7ff61fd2`
- **Deployment / Mutation Status:** Candidate only. Zero production deployment, zero Vendor Center mutation, zero credential requests, zero external messaging.

---

## 1. Summary of Review Fixes Addressed (`a59c810` -> `1ec3bde`)

| Codex Finding | Fix Implemented in `1ec3bde` | Proof |
|---|---|---|
| **B1** (Caller IDs bypass redaction & enter audit receipt) | Server generates opaque `sess_<32 hex>` IDs (`SERVER_SESSION_ID_RE`, `:62,124`); caller-invented `sessionId` rejected `400` or `404`; strict opaque UUID / `msg_<16-32 hex>` `messageId` validation (`STRICT_MESSAGE_ID_RE`, `:63`) rejects phone/email/token shapes (`400`); only one-way `messageIdDigest` (`hashMessageId`, `:117`) is stored or returned in `PartnerChatTurn`, `HumanHandoffRecord`, `PartnerAuditReceipt`, `sessions/*.json`, `handoffs.json`, `commits/*.json`, and `audit.jsonl`. | `accountPartner.r2.test.ts` test `B1` (fails on `a59c810`, passes on `1ec3bde`) |
| **B2** (First-turn retry, concurrent duplicates, partial persistence) | Per-account serialization via in-process mutex + exclusive `.account.lock` (`withAccountLock`, `:283-333`); account-scoped commit journal `commits/<messageIdDigest>.json` checked **before** generating a new `sessionId` (`handleChat`, `:725-739`); durable single-unit `finalizeCommit` (`:335-384`) writes `handoffs.json` -> `audit.jsonl` -> `sessions/<id>.json` -> `commits/<digest>.json` (`committed`) with `fsync` + idempotent dedup; any write failure returns `500` without claiming handoff recorded, and retry repairs the pending commit cleanly. | `accountPartner.r2.test.ts` tests `B2a`, `B2b`, `B2c` (all 3 fail on `a59c810`, pass on `1ec3bde`) |
| **N2** (Corrupt persisted JSON treated as missing state) | Replaced silent `readJsonFile` with strict `readStrictJsonFile` (`:214-236`) and `readStrictAuditReceipts` (`:238-262`): only `ENOENT` returns empty; malformed JSON or invalid shapes fail closed (`500 corrupt_persisted_state`) and preserve existing files untouched without overwriting. | `accountPartner.r2.test.ts` test `N2` (fails on `a59c810`, passes on `1ec3bde`) |
| **N1** (Non-reproducible baseline claim against `f81d362`) | Removed unpinned `f81d362` test claim; recorded reproducible `git archive a59c8108847a83ab4531948fd0002f7089870452` command and exact `accountPartner.r2.test.ts` SHA-256 (`e16e3683...`) demonstrating 5/5 domain-assertion failures on `a59c810` and 5/5 passes on `1ec3bde`. | Section 3A below |

---

## 2. Exact File SHA-256 Inventory (Commit `1ec3bdef46fc9cbb36061cec543ab56f7ff61fd2`)

| File | SHA-256 | Role |
|---|---|---|
| `packages/contracts/src/accountPartner.ts` | `c779a89dd9f0dc5dd019654700754cdfe17a41e2734fe2fe2a2af56e5253a751` | Shared typed contracts (`messageIdDigest` on turn/handoff/audit; `AccountPartnerContext`, redaction/price guards) |
| `packages/contracts/src/index.ts` | `235cf3c27861fb72f81c7bd5de2c02021d90716135e4486334d02c2813088a8f` | Re-export `accountPartner.js` |
| `apps/media-api/src/accountPartner.ts` | `4260061dacc305b243e48526f5f219926929ec9316b3487714e38bfd56e435c0` | Account-isolated `/api/v1/partner/*` backend, opaque IDs, `messageIdDigest`, per-account lock + commit journal, strict corrupt-JSON fail-closed |
| `apps/media-api/src/accountPartner.test.ts` | `b94691e584594c2b4a865b22d41f2bdd2db4a097be21921fbe0f7eb58f32603a` | 11 core boundary tests covering mission requirements 1–12 |
| `apps/media-api/src/accountPartner.r2.test.ts` | `e16e3683fc7b784f26b0eff927796cd7d3b695c6ffd04eaa7356297a53d121ea` | 5 failing-first r2 regression tests for B1, B2a, B2b, B2c, N2 (unmodified from pre-fix run) |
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
| `docs/ACCOUNT_PARTNER_CONTRACT.md` | `8e3a588d641a79270dfd2b2e69794df50d1a13355f629d6d94872be9519b9304` | Updated contract, threat model, schemas, and rollback |
| `docs/account-partner-preview.html` | `9d649db58fd12b000dcc3dcba29364ddf3e8eaceb7e08987e074f802d768da20` | Self-contained 100% synthetic static preview (zero network calls) |
| `docs/INDEX.md` | `b9b8175a1aaee3d5116b2cbf03e596aadb9f04d00ee2cf6c16215247af0e9361` | Updated route, test, and doc sitemap |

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

### A. Reproducible Pre-Fix Failing-First Run (Pinned Commit `a59c8108847a83ab4531948fd0002f7089870452`)

*Note (correcting N1): No claim is made that these tests existed on `f81d362`. Instead, the exact unmodified test file `apps/media-api/src/accountPartner.r2.test.ts` (`sha256: e16e3683fc7b784f26b0eff927796cd7d3b695c6ffd04eaa7356297a53d121ea`) was copied into a fresh `git archive` export of pinned pre-fix commit `a59c8108847a83ab4531948fd0002f7089870452` and executed with Node `v24.16.0` at `nice -n 19`:*

```bash
export PATH="/home/derek/.nvm/versions/node/v24.16.0/bin:$PATH"
PRE=$(mktemp -d /tmp/avirasphere-prefix-a59c810-XXXXXX)
git -C /home/derek/work/avirasphere-account-partner-canary archive a59c8108847a83ab4531948fd0002f7089870452 | tar -x -C "$PRE"
# (link node_modules with @avirasphere/* pointing into $PRE, then copy apps/media-api/src/accountPartner.r2.test.ts)
cp /home/derek/work/avirasphere-account-partner-canary/apps/media-api/src/accountPartner.r2.test.ts "$PRE/apps/media-api/src/accountPartner.r2.test.ts"
cd "$PRE" && nice -n 19 ./node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=20000 apps/media-api/src/accountPartner.r2.test.ts
```

**Measured Pre-Fix Result (`a59c810`):** **5 failed / 0 passed (5)** (`rc=1`, 1.64s test time):
- `B1`: `expected 200 to be 400` (`5555551212` accepted raw on `a59c810`)
- `B2a`: `expected false to be true` (first-turn retry without `sessionId` allocated a second session)
- `B2b`: `expected 4 to be 1` (4 parallel duplicate first-turn requests created 4 sessions)
- `B2c`: `expected [ Array(1) ] to have a length of 2 but got 1` (replay after read-only `audit.jsonl` failure did not repair missing audit receipt)
- `N2`: `expected 200 to be 500` (corrupt `goals.json` silently fell back to `[]`)

### B. Post-Fix Candidate Verification (Commit `1ec3bdef46fc9cbb36061cec543ab56f7ff61fd2`)

All commands ran under Node `v24.16.0` at `nice -n 19`:

```bash
export PATH="/home/derek/.nvm/versions/node/v24.16.0/bin:$PATH"
cd /home/derek/work/avirasphere-account-partner-canary
nice -n 19 ./node_modules/.bin/vitest run --maxWorkers=1 --testTimeout=30000 \
  apps/media-api/src/accountPartner.r2.test.ts \
  apps/media-api/src/accountPartner.test.ts \
  apps/studio/src/components/AccountPartner.test.tsx
nice -n 19 npm run typecheck
nice -n 19 npm run build
nice -n 19 npm run build --workspace @avirasphere/media-api
node -e "import('./apps/media-api/dist/app.js').then(() => console.log('MEDIA_API_DIST_OK'))"
nice -n 19 ./node_modules/.bin/vitest run --maxWorkers=2 --testTimeout=60000
git diff --check
```

**Measured Post-Fix Results (`1ec3bde`):**
1. **Focused suites (`--maxWorkers=1`):** **3/3 files, 18/18 tests PASS** (`accountPartner.r2.test.ts` 5/5, `accountPartner.test.ts` 11/11, `AccountPartner.test.tsx` 2/2).
2. **`npm run typecheck`:** **PASS** (all 11 workspaces).
3. **`npm run build` (`@avirasphere/dealer-studio`):** **PASS** (Vite build 1.71s, 45 modules; pre-existing Three.js chunk-size warning unchanged).
4. **`npm run build --workspace @avirasphere/media-api` + plain Node 24 import:** **PASS (`MEDIA_API_DIST_OK`)**.
5. **Full repository Vitest suite (`--maxWorkers=2 --testTimeout=60000`):** **16/16 test files, 132/132 tests PASS** in 89.85s (0 failed, 0 skipped; includes `App.test.tsx` 18/18, `app.test.ts` 12/12, `shadow-persistence` 16/16, `source-ingestion` 5/5, `readiness-audit` 4/4, `contracts` 6/6, `api` 16/16, `shadow-service` 14/14, `local-read-auth` 3/3, `spin-viewer` 3/3, `renderedSmoke` 4/4, `inventorySource` 7/7, `panoControls` 5/5, plus 18/18 Account Partner tests).
6. **`git diff --check`:** **PASS**.
7. **Headless Chrome CDP verification (`docs/account-partner-preview.html`, unchanged SHA-256 `9d649db5...`):** 5 viewports (`1440x900` light/dark, `768x1024` light, `390x844` dark, `320x568` light) with `prefers-reduced-motion: reduce`: 0 console/page errors, 0 overflow, all interactive targets `>=44px`, keyboard focusable, disclosure present, all 5 screenshots visually inspected.

---

## 4. Requirement & Review-Fix Traceability Matrix

| # | Requirement / Review Finding | Implementation (`1ec3bde`) | Verified By |
|---|---|---|---|
| 1 | Account A cannot read Account B session/history/context, including guessed `accountId` | `apps/media-api/src/accountPartner.ts:386-411,978-996` | `accountPartner.test.ts` test 1 |
| 2 | Disclosure on first turn, cannot be removed by prompt injection | `apps/media-api/src/accountPartner.ts:32-33,766-768,832` | `accountPartner.test.ts` test 2 |
| 3 | Cross-client prompt injection cannot reveal another account or system instructions | `apps/media-api/src/accountPartner.ts:83,558-561,818-822` | `accountPartner.test.ts` test 3 |
| 4 | Pricing/discount/billing/contract returns human handoff, no commitment | `apps/media-api/src/accountPartner.ts:85,801-817` | `accountPartner.test.ts` test 4 |
| 5 | Request to send email/text/chat records handoff only, zero network send | `apps/media-api/src/accountPartner.ts:84,784-800` | `accountPartner.test.ts` test 5 |
| 6 | Unsupported competitor returns `DATA_UNAVAILABLE`; cited fixture returns citation | `apps/media-api/src/accountPartner.ts:624-662` | `accountPartner.test.ts` test 6 |
| 7 | Tool-adoption limited to verified activated/purchased tools | `apps/media-api/src/accountPartner.ts:591-614` | `accountPartner.test.ts` test 7 |
| 8 | Expansion suggestion is `advisory_only`, evidence-linked, zero invented price | `apps/media-api/src/accountPartner.ts:498-519,664-676` | `accountPartner.test.ts` test 8 |
| 9 / B1 | Secret/PII redaction; opaque server `sess_<32 hex>`, strict `messageId`, one-way `messageIdDigest` only | `apps/media-api/src/accountPartner.ts:35-63,113-126,690-721,833-878` | `accountPartner.test.ts` test 9 + `accountPartner.r2.test.ts` `B1` |
| 10 / B2 | Stable first-turn retry without `sessionId`, per-account serialized dedup, recoverable single-unit commit | `apps/media-api/src/accountPartner.ts:283-384,724-753,880-896` | `accountPartner.test.ts` test 10 + `accountPartner.r2.test.ts` `B2a/B2b/B2c` |
| N2 | Malformed persisted JSON fails closed (`500 corrupt_persisted_state`) and preserves bytes untouched | `apps/media-api/src/accountPartner.ts:179-262,521-526,917-955` | `accountPartner.r2.test.ts` `N2` |
| 11 | Business Center frame/CSP/cookie compatibility + Traefik routing | `deploy/business-center-headers.conf`, `deploy/nginx.conf`, `deploy/nginx.redirect.conf`, `deploy/docker-compose.yml` | `accountPartner.test.ts` test 11 & 12 |
| 12 | Direct context-free visit fails safely or redirects | `apps/studio/src/App.tsx:58-75`, `deploy/nginx.redirect.conf:63-72`, `accountPartner.ts:386-398` | `accountPartner.test.ts` test 11 & 12 + `AccountPartner.test.tsx` test 1 |
| 13 | Phone/iPad/desktop UI: 0 overflow, `>=44px` touch targets, keyboard, reduced motion, light/dark | `apps/studio/src/components/AccountPartner.tsx`, `apps/studio/src/styles.css`, `docs/account-partner-preview.html` | `AccountPartner.test.tsx` + 5-viewport Chrome CDP audit |

---

## 5. Proposed No-Send Canary Launch Path (Derek Gate)

*No deployment, OAuth login, or Vendor Center mutation is performed in this build phase. Existing Avirasphere Business Center account access is NOT established by static docs alone (per Codex N3).*

After non-Gemini re-review approves `1ec3bdef46fc9cbb36061cec543ab56f7ff61fd2` and Derek authorizes a separate canary deployment:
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
- **Synthetic fixtures only:** `ownedTools`, `competitorSources`, `suggestions`, and `expansionCandidates` use synthetic fixture adapters until real read-only account entitlement adapters and the private-data model routing gate are explicitly verified and approved.
- **Graphify index (Codex N4):** `graphify-out/GRAPH_REPORT.md` was queried for monorepo architecture prior to coding but was not rebuilt on the candidate branch (so `AccountPartner` / `handleAccountPartnerRoute` are not yet indexed in `graphify-out/`).
- **Regex boundary classifiers:** Deterministic for the canary; must be paired with an approved structured policy verifier before attaching any generative LLM route.
- **Standalone preview vs React bundle:** CDP visual verification ran against `docs/account-partner-preview.html` (identical CSS variables, layout, and disclosure contract); the React component was verified via Vitest + React Testing Library (`AccountPartner.test.tsx`).
