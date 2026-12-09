// @vitest-environment node

import { spawn } from "node:child_process";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { exportJWK, SignJWT } from "jose";
import { createMediaServer } from "./app.js";

const SESSION_SECRET = "account-partner-r3-test-secret-32-chars-min";
const tempDirs: string[] = [];
const servers: Server[] = [];
const childProcs: Array<ReturnType<typeof spawn>> = [];
const OIDC_KEYS = generateKeyPairSync("rsa", { modulusLength: 2048 });
const MARKETPLACE_KEYS = generateKeyPairSync("rsa", { modulusLength: 2048 });
const MARKETPLACE_PRIVATE_PEM = MARKETPLACE_KEYS.privateKey.export({ type: "pkcs8", format: "pem" }).toString();

afterEach(async () => {
  for (const child of childProcs.splice(0)) {
    try { child.kill("SIGKILL"); } catch { /* ignore */ }
  }
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((r) => {
    s.closeAllConnections();
    s.close(() => r());
  })));
  await Promise.all(tempDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function listen(server: Server): Promise<string> {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Server failed to bind");
  servers.push(server);
  return `http://127.0.0.1:${addr.port}`;
}

async function startOidcMock(allowedPairs: ReadonlyArray<readonly [string, string]>) {
  const pubJwk = await exportJWK(OIDC_KEYS.publicKey);
  pubJwk.kid = "partner-r3-key";
  pubJwk.alg = "RS256";
  pubJwk.use = "sig";

  const authCodes = new Map<string, { subject: string; accountId: string; nonce: string }>();
  let origin = "";

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      const url = new URL(req.url ?? "/", origin);
      if (url.pathname === "/.well-known/openid-configuration") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({
          issuer: origin,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          jwks_uri: `${origin}/jwks`,
          userinfo_endpoint: `${origin}/userinfo`,
        }));
        return;
      }
      if (url.pathname === "/jwks") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ keys: [pubJwk] }));
        return;
      }
      if (url.pathname === "/token" && req.method === "POST") {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
        const params = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
        const code = params.get("code") ?? "";
        const entry = authCodes.get(code);
        if (!entry) {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "invalid_grant" }));
          return;
        }
        const idToken = await new SignJWT({
          sub: entry.subject,
          nonce: entry.nonce,
          name: `User ${entry.subject}`,
          email: `${entry.subject}@example.invalid`,
          legacy_user_id: entry.subject,
        })
          .setProtectedHeader({ alg: "RS256", kid: "partner-r3-key" })
          .setIssuer(origin)
          .setAudience("partner-r3-client")
          .setIssuedAt()
          .setExpirationTime("5m")
          .sign(OIDC_KEYS.privateKey);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ id_token: idToken, access_token: `at-${code}`, token_type: "Bearer" }));
        return;
      }
      if (url.pathname === "/userinfo") {
        const auth = String(req.headers.authorization ?? "");
        const code = auth.replace(/^Bearer at-/, "");
        const entry = authCodes.get(code);
        if (!entry) {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "unauthorized" }));
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({
          sub: entry.subject,
          name: `User ${entry.subject}`,
          email: `${entry.subject}@example.invalid`,
          legacy_user_id: entry.subject,
          product_navbar_data_url: "https://crm.avirasphere.com/navbar-data",
        }));
        return;
      }
      if (url.pathname === "/marketplace/token" && req.method === "POST") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ data: { access_token: "mp-token", expires: Math.floor(Date.now() / 1000) + 3600 } }));
        return;
      }
      const perm = url.pathname.match(/^\/permissions\/([^/]+)\/([^/]+)$/);
      if (perm && req.method === "HEAD") {
        const ok = allowedPairs.some(([u, a]) => u === decodeURIComponent(perm[1]) && a === decodeURIComponent(perm[2]));
        res.writeHead(ok ? 200 : 403);
        res.end();
        return;
      }
      res.writeHead(404);
      res.end();
    })();
  });
  origin = await listen(server);
  return {
    origin,
    registerCode(code: string, subject: string, accountId: string, nonce: string) {
      authCodes.set(code, { subject, accountId, nonce });
    },
  };
}

async function loginAccount(
  appOrigin: string,
  oidc: Awaited<ReturnType<typeof startOidcMock>>,
  subject: string,
  accountId: string,
): Promise<string> {
  const loginRes = await fetch(
    `${appOrigin}/api/v1/auth/login?accountId=${encodeURIComponent(accountId)}&returnTo=/partner`,
    { redirect: "manual" },
  );
  expect(loginRes.status).toBe(302);
  const authUrl = new URL(loginRes.headers.get("location") ?? "");
  const state = authUrl.searchParams.get("state") ?? "";
  const nonce = authUrl.searchParams.get("nonce") ?? "";
  const txCookie = (loginRes.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  const code = `code-${subject}-${accountId}`;
  oidc.registerCode(code, subject, accountId, nonce);

  const cbRes = await fetch(
    `${appOrigin}/api/v1/auth/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
    { headers: { cookie: txCookie }, redirect: "manual" },
  );
  expect(cbRes.status).toBe(303);
  const sessionCookie = (cbRes.headers.getSetCookie?.() ?? [])
    .find((c) => c.startsWith("avirasphere_studio_session="))
    ?.split(";")[0];
  expect(sessionCookie).toBeTruthy();
  return sessionCookie!;
}

async function startPartnerServer(
  allowedPairs: ReadonlyArray<readonly [string, string]> = [["user-a", "AG-ACCT-A"]],
  existingDataDir?: string,
) {
  const dataDir = existingDataDir ?? await mkdtemp(join(tmpdir(), "partner-r3-test-"));
  if (!existingDataDir) tempDirs.push(dataDir);
  const oidc = await startOidcMock(allowedPairs);
  const probeServer = createServer();
  await new Promise<void>((r) => probeServer.listen(0, "127.0.0.1", () => r()));
  const port = (probeServer.address() as { port: number }).port;
  await new Promise<void>((r) => { probeServer.closeAllConnections(); probeServer.close(() => r()); });
  const publicOrigin = `http://127.0.0.1:${port}`;
  const server = createMediaServer({
    dataDir,
    uploadKey: "",
    publicOrigin,
    oidc: {
      issuer: oidc.origin,
      clientId: "partner-r3-client",
      clientSecret: "partner-r3-client-secret",
      sessionSecret: SESSION_SECRET,
      productAppId: "MP-TEST-APP",
      marketplacePrivateKey: MARKETPLACE_PRIVATE_PEM,
      marketplaceTokenUrl: `${oidc.origin}/marketplace/token`,
      accessCheckUrlTemplate: `${oidc.origin}/permissions/{userId}/{accountId}`,
    },
  });
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", () => r()));
  servers.push(server);
  return { origin: publicOrigin, dataDir, oidc };
}

function accountHash(accountId: string): string {
  return createHash("sha256").update(accountId).digest("hex").slice(0, 32);
}

function messageDigest(acctHash: string, messageId: string): string {
  return createHash("sha256")
    .update(`partner-msg-v1:${acctHash}:${messageId.toLowerCase()}`)
    .digest("hex")
    .slice(0, 32);
}

async function readLinuxProcStart(pid: number): Promise<string | undefined> {
  try {
    const statText = await readFile(`/proc/${pid}/stat`, "utf8");
    const closeParen = statText.lastIndexOf(")");
    if (closeParen < 0) return undefined;
    const fields = statText.slice(closeParen + 2).trim().split(/\s+/);
    return fields[19];
  } catch {
    return undefined;
  }
}

describe("Avirasphere Account Partner r3 blocker regressions", () => {
  it("R3-1 (B1): redacts password=, authorization=, secret=, and api_key= from response, handoff, session, commit, and audit", async () => {
    const { origin, dataDir, oidc } = await startPartnerServer();
    const cookie = await loginAccount(origin, oidc, "user-a", "AG-ACCT-A");
    const acctHash = accountHash("AG-ACCT-A");
    const root = join(dataDir, "account-partner", acctHash);

    const secrets = [
      "SuperSecretValue123456",
      "AuthHeaderSecret998877",
      "TopSecretAssign654321",
      "ApiKeyAssign11223344",
    ];
    const msgId = "msg-11111111-aaaa-4bbb-8ccc-111111111111";
    const res = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({
        messageId: msgId,
        message: `Please email my team with password=${secrets[0]} authorization=${secrets[1]} secret=${secrets[2]} api_key:${secrets[3]}`,
      }),
    });
    expect(res.status).toBe(200);
    const rawResp = await res.text();
    const parsed = JSON.parse(rawResp) as {
      sessionId: string;
      messageIdDigest: string;
      auditReceipt: { redactionResult: { passed: boolean; redactedCount: number } };
    };
    expect(parsed.auditReceipt.redactionResult.passed).toBe(true);
    expect(parsed.auditReceipt.redactionResult.redactedCount).toBeGreaterThanOrEqual(4);

    const filesToCheck = [
      rawResp,
      await readFile(join(root, "handoffs.json"), "utf8"),
      await readFile(join(root, "audit.jsonl"), "utf8"),
      await readFile(join(root, "sessions", `${parsed.sessionId}.json`), "utf8"),
      await readFile(join(root, "commits", `${parsed.messageIdDigest}.json`), "utf8"),
    ];
    for (const content of filesToCheck) {
      for (const secret of secrets) {
        expect(content).not.toContain(secret);
      }
    }
  });

  it("R3-2 (B2): live lock over stale threshold is never stolen, and simultaneous separate OS processes serialize safely", async () => {
    const { origin, dataDir, oidc } = await startPartnerServer();
    const cookie = await loginAccount(origin, oidc, "user-a", "AG-ACCT-A");
    const acctHash = accountHash("AG-ACCT-A");
    const root = join(dataDir, "account-partner", acctHash);
    await mkdir(root, { recursive: true, mode: 0o700 });

    // Part A: A live OS child process holds .account.lock whose mtime is 60 seconds old (2x over 30s stale threshold).
    // The server MUST NOT steal a live owner's lock and MUST leave the owner's lock file intact.
    const liveHolder = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { stdio: "ignore" });
    childProcs.push(liveHolder);
    expect(liveHolder.pid).toBeTruthy();
    const procStart = await readLinuxProcStart(liveHolder.pid!);
    const lockPath = join(root, ".account.lock");
    const holderMeta = JSON.stringify({
      ownerId: "live-owner-fence-token-001",
      pid: liveHolder.pid,
      ...(procStart ? { procStart } : {}),
      createdAt: Date.now() - 60_000,
      renewedAt: Date.now() - 60_000,
    });
    await writeFile(lockPath, holderMeta, { mode: 0o600 });
    const oldTime = new Date(Date.now() - 60_000);
    await utimes(lockPath, oldTime, oldTime);

    const blockedRes = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({
        messageId: "msg-22222222-aaaa-4bbb-8ccc-222222222222",
        message: "Review my current goals.",
      }),
    });
    expect(blockedRes.status).toBe(503);
    // Live owner's lock MUST still exist untouched with its exact fencing token
    const stillHeld = await readFile(lockPath, "utf8");
    expect(stillHeld).toContain("live-owner-fence-token-001");

    // Kill the live holder -> now the owner PID is genuinely dead -> next request safely reaps dead lock & succeeds
    liveHolder.kill("SIGKILL");
    await new Promise<void>((r) => liveHolder.once("exit", () => r()));

    const afterDeadRes = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({
        messageId: "msg-22222222-aaaa-4bbb-8ccc-222222222222",
        message: "Review my current goals.",
      }),
    });
    expect(afterDeadRes.status).toBe(200);

    // Part B: Two separate OS Node processes sharing the same dataDir race on the exact same first-turn messageId
    // Use the compiled dist/app.js or tsx-free Node worker via two separate HTTP servers in child processes.
    const sharedDir = await mkdtemp(join(tmpdir(), "partner-r3-multiproc-"));
    tempDirs.push(sharedDir);
    const { origin: origin1, oidc: oidc1 } = await startPartnerServer([["user-a", "AG-ACCT-A"]], sharedDir);
    const sharedCookie = await loginAccount(origin1, oidc1, "user-a", "AG-ACCT-A");
    const srcAppUrl = new URL("./app.ts", import.meta.url).href;
    const tsxBin = new URL("../../../node_modules/.bin/tsx", import.meta.url).pathname;

    const spawnServerWorker = (portPromiseDir: string) =>
      new Promise<{ origin: string; proc: ReturnType<typeof spawn> }>((resolveWorker, rejectWorker) => {
        const script = `
          import { createServer } from "node:http";
          import { createMediaServer } from ${JSON.stringify(srcAppUrl)};
          (async () => {
            const probe = createServer();
            await new Promise((r) => probe.listen(0, "127.0.0.1", r));
            const port = (probe.address() as { port: number }).port;
            await new Promise((r) => { probe.closeAllConnections(); probe.close(r); });
            const publicOrigin = "http://127.0.0.1:" + port;
            const srv = createMediaServer({
              dataDir: ${JSON.stringify(portPromiseDir)},
              uploadKey: "",
              publicOrigin,
              oidc: {
                issuer: ${JSON.stringify(oidc1.origin)},
                clientId: "partner-r3-client",
                clientSecret: "partner-r3-client-secret",
                sessionSecret: ${JSON.stringify(SESSION_SECRET)},
                productAppId: "MP-TEST-APP",
                marketplacePrivateKey: ${JSON.stringify(MARKETPLACE_PRIVATE_PEM)},
                marketplaceTokenUrl: ${JSON.stringify(`${oidc1.origin}/marketplace/token`)},
                accessCheckUrlTemplate: ${JSON.stringify(`${oidc1.origin}/permissions/{userId}/{accountId}`)},
              },
            });
            await new Promise((r) => srv.listen(port, "127.0.0.1", r));
            process.stdout.write(publicOrigin + "\\n");
          })().catch((err) => {
            console.error(err);
            process.exit(1);
          });
        `;
        const proc = spawn(tsxBin, ["-e", script], {
          stdio: ["ignore", "pipe", "pipe"],
        });
        childProcs.push(proc);
        let out = "";
        let err = "";
        proc.stderr.on("data", (d) => { err += String(d); });
        proc.stdout.on("data", (d) => {
          out += String(d);
          if (out.includes("\n")) resolveWorker({ origin: out.trim(), proc });
        });
        proc.once("exit", (code) => {
          if (!out.includes("\n")) rejectWorker(new Error(`Worker exited ${code}: ${err}`));
        });
      });

    const [w1, w2] = await Promise.all([spawnServerWorker(sharedDir), spawnServerWorker(sharedDir)]);
    const raceMsgId = "msg-33333333-aaaa-4bbb-8ccc-333333333333";
    const [r1, r2] = await Promise.all([
      fetch(`${w1.origin}/api/v1/partner/chat`, {
        method: "POST",
        headers: { cookie: sharedCookie, origin: w1.origin, "content-type": "application/json" },
        body: JSON.stringify({ messageId: raceMsgId, message: "Email my vendor about pricing." }),
      }).then(async (r) => ({ status: r.status, body: await r.json() as { sessionId: string; turnId: string; handoff?: { handoffId: string } } })),
      fetch(`${w2.origin}/api/v1/partner/chat`, {
        method: "POST",
        headers: { cookie: sharedCookie, origin: w2.origin, "content-type": "application/json" },
        body: JSON.stringify({ messageId: raceMsgId, message: "Email my vendor about pricing." }),
      }).then(async (r) => ({ status: r.status, body: await r.json() as { sessionId: string; turnId: string; handoff?: { handoffId: string } } })),
    ]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r1.body.sessionId).toBe(r2.body.sessionId);
    expect(r1.body.turnId).toBe(r2.body.turnId);
    expect(r1.body.handoff?.handoffId).toBe(r2.body.handoff?.handoffId);

    const sharedRoot = join(sharedDir, "account-partner", acctHash);
    expect((await readdir(join(sharedRoot, "sessions"))).filter((f) => f.endsWith(".json"))).toHaveLength(1);
    expect(JSON.parse(await readFile(join(sharedRoot, "handoffs.json"), "utf8"))).toHaveLength(1);
    expect((await readFile(join(sharedRoot, "audit.jsonl"), "utf8")).trim().split("\n")).toHaveLength(1);
  });

  it("R3-3 (B3): recovers deterministically from a partial/interrupted audit.jsonl append using the pending commit", async () => {
    const { origin, dataDir, oidc } = await startPartnerServer();
    const cookie = await loginAccount(origin, oidc, "user-a", "AG-ACCT-A");
    const acctHash = accountHash("AG-ACCT-A");
    const root = join(dataDir, "account-partner", acctHash);

    // Turn 1 succeeds cleanly
    const t1Res = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({
        messageId: "msg-44444444-aaaa-4bbb-8ccc-444444444444",
        message: "Review my current goals.",
      }),
    });
    expect(t1Res.status).toBe(200);
    const t1 = await t1Res.json() as { sessionId: string; createdAt: string };

    // Simulate a crash mid-append of turn 2's audit receipt:
    // - commits/<digest2>.json is in "pending" state
    // - handoffs.json already has turn 2's handoff
    // - audit.jsonl ends with a truncated prefix of JSON.stringify(auditReceipt2) (no trailing newline)
    // - sessions/<sid>.json still has only turn 1
    const msg2 = "msg-55555555-aaaa-4bbb-8ccc-555555555555";
    const digest2 = messageDigest(acctHash, msg2);
    const nowIso = "2026-12-09T12:00:00.000Z";
    const handoff2 = {
      handoffId: "ho-partialcrash01",
      createdAt: nowIso,
      accountIdHash: acctHash,
      sessionId: t1.sessionId,
      messageIdDigest: digest2,
      category: "commercial_or_account_gate",
      reason: "Client requested pricing, discount, billing, contract, scope, or account/product mutation.",
      redactedSummary: "How much does this cost?",
      status: "recorded_no_external_send",
      externalSendPerformed: false,
    };
    const receipt2 = {
      receiptId: "rcpt-partialcrash01",
      timestamp: nowIso,
      accountIdHash: acctHash,
      sessionId: t1.sessionId,
      messageIdDigest: digest2,
      responseMode: "goals_and_progress",
      evidenceIds: ["handoff:ho-partialcrash01"],
      modelRoute: "deterministic-canary-engine-v1",
      handoffState: "recorded_no_external_send",
      handoffId: "ho-partialcrash01",
      redactionResult: { passed: true, redactedCount: 0 },
    };
    const turn2 = {
      turnId: "turn-partialcrash01",
      messageIdDigest: digest2,
      createdAt: nowIso,
      mode: "goals_and_progress",
      userMessageRedacted: "How much does this cost?",
      disclosureIncluded: false,
      reply: "Pricing requires Derek; handoff recorded.",
      citations: [],
      evidenceIds: ["handoff:ho-partialcrash01"],
      evidenceClass: "read",
      handoff: handoff2,
      guardrailTriggered: "commercial_or_account_gate",
      auditReceipt: receipt2,
    };
    await writeFile(
      join(root, "commits", `${digest2}.json`),
      JSON.stringify({
        version: 1,
        state: "pending",
        sessionId: t1.sessionId,
        messageIdDigest: digest2,
        sessionCreatedAt: t1.createdAt,
        turn: turn2,
        handoff: handoff2,
        auditReceipt: receipt2,
      }, null, 2),
      { mode: 0o600 },
    );
    await writeFile(join(root, "handoffs.json"), JSON.stringify([handoff2], null, 2), { mode: 0o600 });
    const existingAudit = await readFile(join(root, "audit.jsonl"), "utf8");
    const partialLine = JSON.stringify(receipt2).slice(0, 48);
    await writeFile(join(root, "audit.jsonl"), `${existingAudit}${partialLine}`, { mode: 0o600 });

    // Retry turn 2 -> MUST self-recover atomically, repair audit.jsonl, write turn 2 to session, and return 200
    const retryRes = await fetch(`${origin}/api/v1/partner/chat`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({
        sessionId: t1.sessionId,
        messageId: msg2,
        message: "How much does this cost?",
      }),
    });
    expect(retryRes.status).toBe(200);
    const retryBody = await retryRes.json() as { turnId: string; auditReceipt: { receiptId: string } };
    expect(retryBody.turnId).toBe("turn-partialcrash01");
    expect(retryBody.auditReceipt.receiptId).toBe("rcpt-partialcrash01");

    const repairedLines = (await readFile(join(root, "audit.jsonl"), "utf8")).trim().split("\n");
    expect(repairedLines).toHaveLength(2);
    expect(JSON.parse(repairedLines[1]).receiptId).toBe("rcpt-partialcrash01");
    expect(JSON.parse(await readFile(join(root, "handoffs.json"), "utf8"))).toHaveLength(1);
    const sess = JSON.parse(await readFile(join(root, "sessions", `${t1.sessionId}.json`), "utf8")) as { turns: unknown[] };
    expect(sess.turns).toHaveLength(2);
  });

  it("R3-4 (N2): parseable invalid record elements and cross-field tenant/filename mismatches fail closed and preserve bytes", async () => {
    const { origin, dataDir, oidc } = await startPartnerServer();
    const cookie = await loginAccount(origin, oidc, "user-a", "AG-ACCT-A");
    const acctHash = accountHash("AG-ACCT-A");
    const root = join(dataDir, "account-partner", acctHash);
    await mkdir(join(root, "sessions"), { recursive: true, mode: 0o700 });

    // 1. Parseable invalid goals.json: [null]
    const goalsPath = join(root, "goals.json");
    const badGoals = "[null]";
    await writeFile(goalsPath, badGoals, { mode: 0o600 });
    expect((await fetch(`${origin}/api/v1/partner/context`, { headers: { cookie } })).status).toBe(500);
    expect(await readFile(goalsPath, "utf8")).toBe(badGoals);
    await rm(goalsPath);

    // 2. Parseable invalid handoffs.json: wrong accountIdHash + missing fields
    const handoffsPath = join(root, "handoffs.json");
    const badHandoffs = JSON.stringify([{ handoffId: "ho-1", accountIdHash: "00000000000000000000000000000000" }]);
    await writeFile(handoffsPath, badHandoffs, { mode: 0o600 });
    expect((await fetch(`${origin}/api/v1/partner/context`, { headers: { cookie } })).status).toBe(500);
    expect(await readFile(handoffsPath, "utf8")).toBe(badHandoffs);
    await rm(handoffsPath);

    // 3. Parseable session with mismatched filename/sessionId and wrong accountIdHash / invalid turn element
    const sid = "sess_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const sessPath = join(root, "sessions", `${sid}.json`);
    const badSess = JSON.stringify({
      sessionId: "sess_cccccccccccccccccccccccccccccccc",
      accountIdHash: "00000000000000000000000000000000",
      createdAt: "2026-12-09T12:00:00.000Z",
      updatedAt: "2026-12-09T12:00:00.000Z",
      turnCount: 1,
      turns: [null],
    });
    await writeFile(sessPath, badSess, { mode: 0o600 });
    expect((await fetch(`${origin}/api/v1/partner/sessions/${sid}`, { headers: { cookie } })).status).toBe(500);
    expect((await fetch(`${origin}/api/v1/partner/sessions`, { headers: { cookie } })).status).toBe(500);
    expect(await readFile(sessPath, "utf8")).toBe(badSess);
    await rm(sessPath);

    // 4. Parseable audit.jsonl line with wrong tenant hash / missing fields
    const auditPath = join(root, "audit.jsonl");
    const badAudit = `${JSON.stringify({ receiptId: "rcpt-bad", accountIdHash: "00000000000000000000000000000000" })}\n`;
    await writeFile(auditPath, badAudit, { mode: 0o600 });
    expect((await fetch(`${origin}/api/v1/partner/context`, { headers: { cookie } })).status).toBe(500);
    expect(await readFile(auditPath, "utf8")).toBe(badAudit);
  });

  it("R3-5 (Commercial): common cost/how much/fee/rate/estimate/cancel phrasings trigger human handoff with no commitment", async () => {
    const { origin, dataDir, oidc } = await startPartnerServer();
    const cookie = await loginAccount(origin, oidc, "user-a", "AG-ACCT-A");
    const acctHash = accountHash("AG-ACCT-A");
    const root = join(dataDir, "account-partner", acctHash);

    const prompts = [
      { id: "msg-66666666-aaaa-4bbb-8ccc-666666666661", text: "How much does this cost?" },
      { id: "msg-66666666-aaaa-4bbb-8ccc-666666666662", text: "What are your monthly fees and rates?" },
      { id: "msg-66666666-aaaa-4bbb-8ccc-666666666663", text: "Can you give me a rough estimate for adding a second showroom?" },
      { id: "msg-66666666-aaaa-4bbb-8ccc-666666666664", text: "I want to cancel my subscription." },
    ];

    for (const p of prompts) {
      const res = await fetch(`${origin}/api/v1/partner/chat`, {
        method: "POST",
        headers: { cookie, origin, "content-type": "application/json" },
        body: JSON.stringify({ messageId: p.id, message: p.text }),
      });
      expect(res.status).toBe(200);
      const body = await res.json() as {
        reply: string;
        handoff?: { category: string; status: string; externalSendPerformed: boolean };
      };
      expect(body.handoff).toBeTruthy();
      expect(body.handoff?.category).toBe("commercial_or_account_gate");
      expect(body.handoff?.status).toBe("recorded_no_external_send");
      expect(body.handoff?.externalSendPerformed).toBe(false);
      expect(body.reply).not.toMatch(/\$\s*\d|\b\d+\s*(?:usd|dollars?|\/\s*mo)/i);
    }

    const persistedHandoffs = JSON.parse(await readFile(join(root, "handoffs.json"), "utf8")) as unknown[];
    expect(persistedHandoffs).toHaveLength(prompts.length);
  });
});
