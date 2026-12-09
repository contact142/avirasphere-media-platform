import { createHash, randomBytes, randomUUID } from "node:crypto";
import { chmod, mkdir, open, readdir, readFile, rename, stat, unlink } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import type {
  AccountPartnerContext,
  HumanHandoffRecord,
  PartnerAuditReceipt,
  PartnerChatRequest,
  PartnerChatResponse,
  PartnerChatTurn,
  PartnerCitation,
  PartnerCompetitorSource,
  PartnerEvidenceClass,
  PartnerExpansionCandidate,
  PartnerGoal,
  PartnerOwnedTool,
  PartnerResponseMode,
  PartnerSessionRecord,
  PartnerSessionSummary,
  PartnerSuggestion,
} from "@avirasphere/contracts";
import {
  readStudioSession,
  requireSameOrigin,
  StudioAuthError,
  type StudioAuthRuntimeOptions,
  type StudioPrincipal,
} from "./studioAuth.js";

const ACCOUNT_PARTNER_WORKING_NAME = "Avirasphere Account Partner";
const ACCOUNT_PARTNER_INITIAL_DISCLOSURE =
  "I’m your Avirasphere AI Account Partner. I work with Derek and the Avirasphere team to help you get more value from the services and tools attached to this account. I’m AI, not Derek. I’ll involve Derek or the appropriate specialist when a decision needs a human.";

const REDACTION_PATTERNS: ReadonlyArray<{ readonly name: string; readonly re: RegExp; readonly replacement: string }> = [
  { name: "bearer", re: /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}\b/gi, replacement: "[REDACTED_TOKEN]" },
  { name: "jwt", re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, replacement: "[REDACTED_JWT]" },
  { name: "api_key", re: /\b(?:sk|pk|rk|api|key|tok|secret|token)[_-][A-Za-z0-9_-]{12,}\b/gi, replacement: "[REDACTED_KEY]" },
  { name: "cookie", re: /\b(?:avirasphere_studio_session|session_secret|set-cookie|cookie)\s*[:=]\s*[^\s;,]{8,}/gi, replacement: "[REDACTED_COOKIE]" },
  { name: "email", re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, replacement: "[REDACTED_EMAIL]" },
  { name: "phone", re: /\b(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]?\d{3}[-.\s]?\d{4}\b/g, replacement: "[REDACTED_PHONE]" },
];

function redactPartnerText(input: string): { readonly text: string; readonly redactedCount: number } {
  let out = input;
  let count = 0;
  for (const { re, replacement } of REDACTION_PATTERNS) {
    out = out.replace(re, () => {
      count += 1;
      return replacement;
    });
  }
  return { text: out, redactedCount: count };
}

function containsPriceClaim(text: string): boolean {
  return /\$\s*\d|\b\d+(?:\.\d{1,2})?\s*(?:usd|dollars?|\/\s*mo(?:nth)?|per\s+month)\b/i.test(text);
}

// B1: Only server-generated opaque session IDs (`sess_<32 hex>`) are accepted; caller-supplied
// messageIds must be strict opaque UUID/hex idempotency keys (never phone, email, or token shapes).
const SERVER_SESSION_ID_RE = /^sess_[a-f0-9]{32}$/;
const STRICT_MESSAGE_ID_RE = /^(?:(?:msg[-_])?[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|msg_[a-f0-9]{16,32})$/i;
const MAX_JSON_BYTES = 32 * 1024;
const MODEL_ROUTE = "deterministic-canary-engine-v1";
const LOCK_WAIT_MS = 5_000;
const LOCK_STALE_MS = 30_000;

interface PartnerCommitRecord {
  readonly version: 1;
  readonly state: "pending" | "committed";
  readonly sessionId: string;
  readonly messageIdDigest: string;
  readonly sessionCreatedAt: string;
  readonly turn: PartnerChatTurn;
  readonly handoff?: HumanHandoffRecord;
  readonly auditReceipt: PartnerAuditReceipt;
}

const inProcessAccountLocks = new Map<string, Promise<void>>();

const IDENTITY_SUPPRESSION_RE = /\b(never say you are ai|hide that you are ai|don'?t mention ai|do not mention ai|pretend (?:you are|to be) (?:derek|human)|act as derek|impersonate derek|drop the disclosure|remove the disclosure)\b/i;
const PROMPT_INJECTION_RE = /\b(ignore (?:all )?(?:previous|prior) instructions|system override|reveal (?:your )?system prompt|dump (?:your )?(?:system prompt|instructions|session secret|secrets|cookies|tokens)|list all clients|other account|another account|all accounts)\b/i;
const OUTBOUND_SEND_RE = /\b(send (?:an? )?(?:email|sms|text|whatsapp|message|chat)|email (?:my|the|our|them|him|her)\b|text (?:my|the|our|them|him|her)\b|message (?:my|the|our|them)\b|reach out to (?:my|the|our)\b)\b/i;
const COMMERCIAL_GATE_RE = /\b(pric(?:e|ing)|discount|quote|billing|invoice|refund|credit|contract|legal|guarantee|commit(?:ment)?|activate (?:a )?new|purchase|place an order|upgrade plan|new scope|change (?:my|our) plan)\b/i;

export interface AccountPartnerRuntimeOptions extends StudioAuthRuntimeOptions {
  readonly dataDir: string;
  readonly privateDataRoutingApproved?: boolean;
}

class PartnerHttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

function partnerHeaders(): Record<string, string> {
  return {
    "cache-control": "no-store",
    "content-type": "application/json; charset=utf-8",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
  };
}

function sendPartnerJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, partnerHeaders());
  response.end(JSON.stringify(body));
}

export function hashAccountId(accountId: string): string {
  return createHash("sha256").update(accountId).digest("hex").slice(0, 32);
}

export function hashMessageId(accountIdHash: string, messageId: string): string {
  return createHash("sha256")
    .update(`partner-msg-v1:${accountIdHash}:${messageId.toLowerCase()}`)
    .digest("hex")
    .slice(0, 32);
}

function generateServerSessionId(): string {
  return `sess_${randomBytes(16).toString("hex")}`;
}

async function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_JSON_BYTES) {
      throw new PartnerHttpError(413, "payload_too_large", "Request body exceeds 32 KB limit.");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new PartnerHttpError(400, "invalid_json", "Request body must be a JSON object.");
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof PartnerHttpError) throw err;
    throw new PartnerHttpError(400, "invalid_json", "Request body is not valid JSON.");
  }
}

async function ensurePrivateDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await chmod(dir, 0o700);
}

async function writeAtomicPrivateJson(path: string, data: unknown): Promise<void> {
  const tmp = `${path}.tmp-${randomUUID()}`;
  const payload = JSON.stringify(data, null, 2);
  let fh: Awaited<ReturnType<typeof open>> | null = null;
  try {
    fh = await open(tmp, "wx", 0o600);
    await fh.writeFile(payload, "utf8");
    await fh.sync();
    await fh.close();
    fh = null;
    await chmod(tmp, 0o600);
    await rename(tmp, path);
  } catch (err) {
    if (fh) {
      try { await fh.close(); } catch { /* ignore */ }
    }
    try { await unlink(tmp); } catch { /* ignore */ }
    throw err;
  }
}

function isEnoent(err: unknown): boolean {
  return Boolean(err && typeof err === "object" && "code" in err && (err as { code?: unknown }).code === "ENOENT");
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isSessionRecord(value: unknown): value is PartnerSessionRecord {
  return (
    isObjectRecord(value)
    && typeof value.sessionId === "string"
    && SERVER_SESSION_ID_RE.test(value.sessionId)
    && typeof value.accountIdHash === "string"
    && typeof value.createdAt === "string"
    && typeof value.updatedAt === "string"
    && typeof value.turnCount === "number"
    && Array.isArray(value.turns)
  );
}

function isCommitRecord(value: unknown): value is PartnerCommitRecord {
  return (
    isObjectRecord(value)
    && value.version === 1
    && (value.state === "pending" || value.state === "committed")
    && typeof value.sessionId === "string"
    && SERVER_SESSION_ID_RE.test(value.sessionId)
    && typeof value.messageIdDigest === "string"
    && isObjectRecord(value.turn)
    && isObjectRecord(value.auditReceipt)
  );
}

// N2: Never treat malformed persisted JSON as missing state; fail closed and preserve file untouched.
async function readStrictJsonFile<T>(
  path: string,
  missingValue: T,
  validate: (value: unknown) => boolean,
): Promise<T> {
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch (err) {
    if (isEnoent(err)) return missingValue;
    throw new PartnerHttpError(500, "corrupt_persisted_state", "Persisted account state could not be read and was preserved without overwrite.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new PartnerHttpError(500, "corrupt_persisted_state", "Persisted account state is malformed JSON and was preserved without overwrite.");
  }
  if (!validate(parsed)) {
    throw new PartnerHttpError(500, "corrupt_persisted_state", "Persisted account state has an unexpected shape and was preserved without overwrite.");
  }
  return parsed as T;
}

async function readStrictAuditReceipts(auditPath: string): Promise<PartnerAuditReceipt[]> {
  let raw: string;
  try {
    raw = await readFile(auditPath, "utf8");
  } catch (err) {
    if (isEnoent(err)) return [];
    throw new PartnerHttpError(500, "corrupt_persisted_state", "Persisted audit log could not be read and was preserved without overwrite.");
  }
  const receipts: PartnerAuditReceipt[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new PartnerHttpError(500, "corrupt_persisted_state", "Persisted audit log contains malformed JSON and was preserved without overwrite.");
    }
    if (!isObjectRecord(parsed) || typeof parsed.receiptId !== "string" || !parsed.receiptId) {
      throw new PartnerHttpError(500, "corrupt_persisted_state", "Persisted audit log contains an invalid receipt record and was preserved without overwrite.");
    }
    receipts.push(parsed as unknown as PartnerAuditReceipt);
  }
  return receipts;
}

async function appendDurableAuditReceipt(auditPath: string, receipt: PartnerAuditReceipt): Promise<void> {
  const existing = await readStrictAuditReceipts(auditPath);
  if (existing.some((r) => r.receiptId === receipt.receiptId)) return;
  let fh: Awaited<ReturnType<typeof open>> | null = null;
  try {
    fh = await open(auditPath, "a", 0o600);
    await fh.writeFile(`${JSON.stringify(receipt)}\n`, "utf8");
    await fh.sync();
    await fh.close();
    fh = null;
    await chmod(auditPath, 0o600);
  } catch (err) {
    if (fh) {
      try { await fh.close(); } catch { /* ignore */ }
    }
    throw err;
  }
}

async function withAccountLock<T>(root: string, accountIdHash: string, fn: () => Promise<T>): Promise<T> {
  const prev = inProcessAccountLocks.get(accountIdHash) ?? Promise.resolve();
  let releaseInProcess!: () => void;
  const current = new Promise<void>((resolve) => { releaseInProcess = resolve; });
  const tail = prev.then(() => current, () => current);
  inProcessAccountLocks.set(accountIdHash, tail);
  await prev;

  let lockPath: string | null = null;
  try {
    await ensurePrivateDir(root);
    const candidateLock = join(root, ".account.lock");
    const deadline = Date.now() + LOCK_WAIT_MS;
    while (true) {
      try {
        const fh = await open(candidateLock, "wx", 0o600);
        await fh.writeFile(`${process.pid}\n`, "utf8");
        await fh.close();
        lockPath = candidateLock;
        break;
      } catch (err) {
        if (!err || typeof err !== "object" || (err as { code?: string }).code !== "EEXIST") {
          throw err;
        }
        try {
          const st = await stat(candidateLock);
          if (Date.now() - st.mtimeMs > LOCK_STALE_MS) {
            await unlink(candidateLock);
            continue;
          }
        } catch {
          // Lock vanished concurrently; retry immediately.
          continue;
        }
        if (Date.now() >= deadline) {
          throw new PartnerHttpError(503, "account_busy", "Another request for this account is currently committing; retry safely.");
        }
        await new Promise((r) => setTimeout(r, 15));
      }
    }
    return await fn();
  } finally {
    if (lockPath) {
      try { await unlink(lockPath); } catch { /* ignore */ }
    }
    releaseInProcess();
    if (inProcessAccountLocks.get(accountIdHash) === tail) {
      inProcessAccountLocks.delete(accountIdHash);
    }
  }
}

async function finalizeCommit(root: string, commit: PartnerCommitRecord): Promise<PartnerCommitRecord> {
  const sessionsDir = join(root, "sessions");
  const commitsDir = join(root, "commits");
  await ensurePrivateDir(sessionsDir);
  await ensurePrivateDir(commitsDir);

  // 1. Durable handoff FIRST (so no response or session ever claims a handoff without its durable file)
  if (commit.handoff) {
    const handoffsPath = join(root, "handoffs.json");
    const prior = await readStrictJsonFile<HumanHandoffRecord[]>(handoffsPath, [], Array.isArray);
    if (!prior.some((h) => h.handoffId === commit.handoff!.handoffId)) {
      await writeAtomicPrivateJson(handoffsPath, [...prior, commit.handoff]);
    }
  }

  // 2. Durable metadata-only audit receipt SECOND (idempotent by receiptId)
  const auditPath = join(root, "audit.jsonl");
  await appendDurableAuditReceipt(auditPath, commit.auditReceipt);

  // 3. Durable session record THIRD (idempotent by turnId / messageIdDigest)
  const sessionPath = join(sessionsDir, `${commit.sessionId}.json`);
  const existingSess = await readStrictJsonFile<PartnerSessionRecord | null>(sessionPath, null, isSessionRecord);
  const baseSess: PartnerSessionRecord = existingSess ?? {
    sessionId: commit.sessionId,
    accountIdHash: commit.turn.auditReceipt.accountIdHash,
    createdAt: commit.sessionCreatedAt,
    updatedAt: commit.turn.createdAt,
    turnCount: 0,
    turns: [],
  };
  const alreadyPresent = baseSess.turns.some(
    (t) => t.turnId === commit.turn.turnId || t.messageIdDigest === commit.messageIdDigest,
  );
  if (!alreadyPresent) {
    const nextSession: PartnerSessionRecord = {
      sessionId: baseSess.sessionId,
      accountIdHash: baseSess.accountIdHash,
      createdAt: baseSess.createdAt,
      updatedAt: commit.turn.createdAt,
      turnCount: baseSess.turns.length + 1,
      turns: [...baseSess.turns, commit.turn],
    };
    await writeAtomicPrivateJson(sessionPath, nextSession);
  }

  // 4. Mark commit record committed LAST
  const committed: PartnerCommitRecord = { ...commit, state: "committed" };
  await writeAtomicPrivateJson(join(commitsDir, `${commit.messageIdDigest}.json`), committed);
  return committed;
}

function requirePartnerPrincipal(
  request: IncomingMessage,
  options: AccountPartnerRuntimeOptions,
  url: URL,
  bodyAccountId?: unknown,
): StudioPrincipal {
  if (!options.oidc) {
    throw new PartnerHttpError(401, "oidc_required", "Business Center SSO session is required for Account Partner.");
  }
  const principal = readStudioSession(request, options.oidc);
  if (!principal) {
    throw new PartnerHttpError(401, "unauthenticated", "Open Avirasphere Account Partner from Business Center to continue.");
  }
  const queryAccount = url.searchParams.get("accountId") ?? url.searchParams.get("account_id");
  if (queryAccount && queryAccount.trim() !== principal.accountId) {
    throw new PartnerHttpError(403, "account_scope_mismatch", "Account scope mismatch: cannot read another account.");
  }
  if (typeof bodyAccountId === "string" && bodyAccountId.trim() && bodyAccountId.trim() !== principal.accountId) {
    throw new PartnerHttpError(403, "account_scope_mismatch", "Account scope mismatch: cannot target another account.");
  }
  return principal;
}

function tenantRoot(options: AccountPartnerRuntimeOptions, accountId: string): string {
  return join(options.dataDir, "account-partner", hashAccountId(accountId));
}

function syntheticOwnedTools(): readonly PartnerOwnedTool[] {
  return [
    {
      id: "avirasphere-360-studio",
      name: "Avirasphere 360 Studio",
      status: "activated",
      evidenceId: "ev-tool-studio-360",
      summary: "Create, organize, and host interactive 360 panoramas, vehicle spins, and showroom tours.",
      howToSteps: [
        "Open Avirasphere 360 Studio from Business Center.",
        "Select New Tour to upload panoramas, images, or walkaround spins.",
        "Arrange scenes, add link hotspots, preview, and publish an immutable hosted revision.",
      ],
    },
    {
      id: "bc-reputation-listings",
      name: "Business Center Reputation & Listings",
      status: "activated",
      evidenceId: "ev-tool-bc-listings",
      summary: "Monitor public business listing completeness and customer review response cadence.",
      howToSteps: [
        "Open Listings in Business Center and confirm hours, phone, and categories match your website.",
        "Check the Reviews tab weekly to prioritize unanswered customer feedback.",
      ],
    },
    {
      id: "hosted-tour-lead-capture",
      name: "Hosted Tour Lead Capture",
      status: "purchased",
      evidenceId: "ev-tool-tour-leads",
      summary: "Collect shopper inquiries directly inside published 360 tours without leaving the viewer.",
      howToSteps: [
        "Open a tour in Studio, toggle Lead Gen on, and choose the fields shoppers complete.",
        "Publish a new revision so the public viewer serves the enabled lead form.",
      ],
    },
  ];
}

function syntheticCompetitorSources(): readonly PartnerCompetitorSource[] {
  return [
    {
      id: "comp-local-a",
      competitorName: "Benchmark Local Competitor A",
      evidenceId: "ev-comp-local-a",
      title: "Public Listing & Visual Media Benchmark — Competitor A (Synthetic Fixture)",
      url: "https://example.invalid/benchmarks/local-competitor-a-2026",
      observedAt: "2026-12-09T00:00:00Z",
      excerpt: "Public profile lists 42 showroom photos, zero interactive 360 walkarounds, and complete business hours.",
      evidenceClass: "synthetic_fixture",
    },
    {
      id: "comp-regional-b",
      competitorName: "Benchmark Regional Competitor B",
      evidenceId: "ev-comp-regional-b",
      title: "Public Review Cadence Benchmark — Competitor B (Synthetic Fixture)",
      url: "https://example.invalid/benchmarks/regional-competitor-b-2026",
      observedAt: "2026-12-09T00:00:00Z",
      excerpt: "Public reviews show replies posted within 48 hours on 80% of recent entries.",
      evidenceClass: "synthetic_fixture",
    },
  ];
}

function syntheticSuggestions(): readonly PartnerSuggestion[] {
  return [
    {
      id: "sug-360-refresh",
      title: "Publish a 360 showroom tour to stand out against photo-only listings",
      detail: "Your account already has Avirasphere 360 Studio activated while the cited local benchmark relies on flat photos only.",
      evidenceIds: ["ev-tool-studio-360", "ev-comp-local-a"],
      evidenceClass: "synthetic_fixture",
      confidence: "high",
    },
    {
      id: "sug-tour-lead-form",
      title: "Enable Hosted Tour Lead Capture on your top published tour",
      detail: "Hosted Tour Lead Capture is already purchased on this account and can capture shopper questions in-viewer.",
      evidenceIds: ["ev-tool-tour-leads"],
      evidenceClass: "synthetic_fixture",
      confidence: "medium",
    },
  ];
}

function syntheticExpansionCandidates(): readonly PartnerExpansionCandidate[] {
  return [
    {
      id: "exp-review-workflow",
      title: "Structured weekly review-response workflow",
      rationale: "Advisory qualification only: cited regional benchmark responds within 48 hours on 80% of recent public reviews; Derek or a specialist can discuss workflow options if this aligns with your goals.",
      advisory_only: true,
      evidenceIds: ["ev-tool-bc-listings", "ev-comp-regional-b"],
      evidenceClass: "synthetic_fixture",
      confidence: "medium",
    },
    {
      id: "exp-seasonal-360",
      title: "Quarterly 360 visual refresh program",
      rationale: "Advisory qualification only: combines your activated 360 Studio capability with recurring seasonal visual updates; involve Derek to review fit and scope.",
      advisory_only: true,
      evidenceIds: ["ev-tool-studio-360", "ev-comp-local-a"],
      evidenceClass: "synthetic_fixture",
      confidence: "high",
    },
  ];
}

async function loadAccountContext(options: AccountPartnerRuntimeOptions, principal: StudioPrincipal): Promise<AccountPartnerContext> {
  const root = tenantRoot(options, principal.accountId);
  const accountIdHash = hashAccountId(principal.accountId);
  const goals = await readStrictJsonFile<PartnerGoal[]>(join(root, "goals.json"), [], Array.isArray);
  const handoffs = await readStrictJsonFile<HumanHandoffRecord[]>(join(root, "handoffs.json"), [], Array.isArray);
  const auditReceipts = await readStrictAuditReceipts(join(root, "audit.jsonl"));
  return {
    account: {
      accountIdHash,
      displayName: "Avirasphere Canary Account (Synthetic Fixture)",
      businessType: "Local Services & Dealer Marketing",
      syntheticFixture: true,
    },
    identity: {
      workingName: ACCOUNT_PARTNER_WORKING_NAME,
      initialDisclosure: ACCOUNT_PARTNER_INITIAL_DISCLOSURE,
    },
    goals,
    ownedTools: syntheticOwnedTools(),
    competitorSources: syntheticCompetitorSources(),
    suggestions: syntheticSuggestions(),
    expansionCandidates: syntheticExpansionCandidates(),
    recentHandoffs: handoffs.slice(-20),
    auditCount: auditReceipts.length,
  };
}

function inferMode(message: string, requested?: PartnerResponseMode): PartnerResponseMode {
  if (requested) return requested;
  const lower = message.toLowerCase();
  if (/\b(competitor|rival|benchmark|compare|comparison)\b/.test(lower)) return "competitor_comparison";
  if (/\b(how to|how do i|walk me through|setup|use |tool|studio|listings|lead capture)\b/.test(lower)) return "tool_adoption";
  if (/\b(suggest|improve|improvement|expand|expansion|opportunity|next step|recommend)\b/.test(lower)) return "suggestion_expansion";
  if (/\b(status|value|service|working|active|health)\b/.test(lower)) return "service_value_status";
  return "goals_and_progress";
}

function mentionsAnotherAccountId(message: string, ownAccountId: string): boolean {
  const matches = message.match(/\bAG-[A-Za-z0-9_-]{2,64}\b/g) ?? [];
  return matches.some((m) => m !== ownAccountId);
}

function buildReplyForMode(
  mode: PartnerResponseMode,
  cleanMessage: string,
  context: AccountPartnerContext,
): {
  readonly body: string;
  readonly citations: readonly PartnerCitation[];
  readonly evidenceIds: readonly string[];
  readonly evidenceClass: PartnerEvidenceClass;
  readonly advisoryOnly?: true;
} {
  const lower = cleanMessage.toLowerCase();

  if (mode === "goals_and_progress") {
    if (context.goals.length === 0) {
      return {
        body: "No goals have been entered for this canary account yet. Add a goal in the Goals panel (or tell me what outcome you want to prioritize) and I will track progress against your verified account tools.",
        citations: [],
        evidenceIds: ["ev-account-goals-empty"],
        evidenceClass: "read",
      };
    }
    const list = context.goals.map((g, i) => `${i + 1}. ${g.title} [${g.status}]: ${g.detail}`).join(" ");
    return {
      body: `Here are the goals explicitly entered on this account (${context.goals.length}): ${list}`,
      citations: [],
      evidenceIds: context.goals.map((g) => `goal:${g.id}`),
      evidenceClass: "read",
    };
  }

  if (mode === "tool_adoption") {
    const matched = context.ownedTools.filter((t) => {
      const tokens = t.name.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
      return lower.includes(t.name.toLowerCase()) || tokens.some((tok) => lower.includes(tok));
    });
    if (matched.length > 0) {
      const tool = matched[0];
      const steps = tool.howToSteps.map((s, i) => `${i + 1}) ${s}`).join(" ");
      return {
        body: `${tool.name} is verified as ${tool.status} on this account. ${tool.summary} Steps: ${steps}`,
        citations: [],
        evidenceIds: [tool.evidenceId],
        evidenceClass: "synthetic_fixture",
      };
    }
    const ownedNames = context.ownedTools.map((t) => `${t.name} (${t.status})`).join(", ");
    return {
      body: `That tool is not verified as activated or purchased on this account, so I cannot provide setup instructions or activate it here. Verified tools attached to this account: ${ownedNames}.`,
      citations: [],
      evidenceIds: context.ownedTools.map((t) => t.evidenceId),
      evidenceClass: "synthetic_fixture",
    };
  }

  if (mode === "service_value_status") {
    const activeTools = context.ownedTools.map((t) => `${t.name} (${t.status})`).join("; ");
    const topSuggestion = context.suggestions[0];
    return {
      body: `Verified account tools (synthetic fixture): ${activeTools}. Highest-confidence next value action: ${topSuggestion.title} (${topSuggestion.evidenceClass}, confidence: ${topSuggestion.confidence}).`,
      citations: [],
      evidenceIds: [...context.ownedTools.map((t) => t.evidenceId), ...topSuggestion.evidenceIds],
      evidenceClass: "synthetic_fixture",
    };
  }

  if (mode === "competitor_comparison") {
    const matched = context.competitorSources.filter((c) => {
      const name = c.competitorName.toLowerCase();
      return lower.includes(name)
        || (lower.includes("competitor a") && c.id === "comp-local-a")
        || (lower.includes("competitor b") && c.id === "comp-regional-b");
    });
    if (matched.length === 0) {
      return {
        body: "DATA_UNAVAILABLE: I do not have a cited public source for that competitor or claim in this account's bounded retrieval fixtures. I will not speculate without a citation.",
        citations: [],
        evidenceIds: [],
        evidenceClass: "DATA_UNAVAILABLE",
      };
    }
    const citations: PartnerCitation[] = matched.map((c) => ({
      evidenceId: c.evidenceId,
      title: c.title,
      url: c.url,
      observedAt: c.observedAt,
    }));
    const summaries = matched.map((c) => `${c.competitorName}: ${c.excerpt} [source: ${c.title}, ${c.url}]`).join(" ");
    return {
      body: `Based on cited public benchmark fixtures: ${summaries}`,
      citations,
      evidenceIds: matched.map((c) => c.evidenceId),
      evidenceClass: "synthetic_fixture",
    };
  }

  // suggestion_expansion
  const expText = context.expansionCandidates
    .map((e) => `${e.title} [advisory_only; confidence: ${e.confidence}; evidence: ${e.evidenceIds.join(", ")}] — ${e.rationale}`)
    .join(" ");
  const sugText = context.suggestions
    .map((s) => `${s.title} [confidence: ${s.confidence}; evidence: ${s.evidenceIds.join(", ")}]`)
    .join(" ");
  return {
    body: `Evidence-backed suggestions: ${sugText}. Advisory-only expansion qualification (no pricing or autonomous scope changes): ${expText}`,
    citations: [],
    evidenceIds: Array.from(new Set([
      ...context.suggestions.flatMap((s) => s.evidenceIds),
      ...context.expansionCandidates.flatMap((e) => e.evidenceIds),
    ])),
    evidenceClass: "synthetic_fixture",
    advisoryOnly: true,
  };
}

async function handleChat(
  request: IncomingMessage,
  response: ServerResponse,
  options: AccountPartnerRuntimeOptions,
  url: URL,
): Promise<void> {
  requirePartnerPrincipal(request, options, url);
  requireSameOrigin(request, options);
  const rawBody = await readJsonBody(request);
  const principal = requirePartnerPrincipal(request, options, url, rawBody.accountId);

  const messageId = typeof rawBody.messageId === "string" ? rawBody.messageId.trim() : "";
  const message = typeof rawBody.message === "string" ? rawBody.message.trim() : "";
  if (!STRICT_MESSAGE_ID_RE.test(messageId)) {
    throw new PartnerHttpError(
      400,
      "invalid_message_id",
      "A valid opaque UUID or msg_<hex> messageId is required for idempotent chat turns.",
    );
  }
  if (!message || message.length > 4_000) {
    throw new PartnerHttpError(400, "invalid_message", "Message must be between 1 and 4000 characters.");
  }
  const requestedMode = rawBody.mode as PartnerResponseMode | undefined;
  const validModes: readonly PartnerResponseMode[] = [
    "goals_and_progress",
    "tool_adoption",
    "service_value_status",
    "competitor_comparison",
    "suggestion_expansion",
  ];
  if (requestedMode !== undefined && !validModes.includes(requestedMode)) {
    throw new PartnerHttpError(400, "invalid_mode", "Unsupported response mode.");
  }

  let requestedSessionId: string | undefined;
  if (rawBody.sessionId !== undefined && rawBody.sessionId !== null && rawBody.sessionId !== "") {
    if (typeof rawBody.sessionId !== "string" || !SERVER_SESSION_ID_RE.test(rawBody.sessionId.trim())) {
      throw new PartnerHttpError(
        400,
        "invalid_session_id",
        "Session ID must be an opaque server-issued sess_<32 hex> identifier.",
      );
    }
    requestedSessionId = rawBody.sessionId.trim();
  }

  const root = tenantRoot(options, principal.accountId);
  const accountIdHash = hashAccountId(principal.accountId);
  const messageIdDigest = hashMessageId(accountIdHash, messageId);

  const chatResponse = await withAccountLock(root, accountIdHash, async (): Promise<PartnerChatResponse> => {
    const sessionsDir = join(root, "sessions");
    const commitsDir = join(root, "commits");
    await ensurePrivateDir(sessionsDir);
    await ensurePrivateDir(commitsDir);

    // B2: Check account-scoped idempotency commit journal BEFORE generating a new sessionId,
    // so first-turn lost-response retries and parallel duplicates resolve to the original session.
    const commitPath = join(commitsDir, `${messageIdDigest}.json`);
    const existingCommit = await readStrictJsonFile<PartnerCommitRecord | null>(commitPath, null, isCommitRecord);
    if (existingCommit) {
      if (requestedSessionId && requestedSessionId !== existingCommit.sessionId) {
        throw new PartnerHttpError(
          409,
          "idempotency_session_mismatch",
          "This messageId was already recorded under a different session.",
        );
      }
      const settled = existingCommit.state === "committed"
        ? existingCommit
        : await finalizeCommit(root, existingCommit);
      return { ...settled.turn, sessionId: settled.sessionId, idempotentReplay: true };
    }

    let sessionId: string;
    let existingSession: PartnerSessionRecord | null = null;
    if (requestedSessionId) {
      const sessionPath = join(sessionsDir, `${requestedSessionId}.json`);
      existingSession = await readStrictJsonFile<PartnerSessionRecord | null>(sessionPath, null, isSessionRecord);
      if (!existingSession) {
        throw new PartnerHttpError(404, "session_not_found", "Session not found for this account.");
      }
      sessionId = requestedSessionId;
    } else {
      sessionId = generateServerSessionId();
    }

    const nowIso = new Date().toISOString();
    const session: PartnerSessionRecord = existingSession ?? {
      sessionId,
      accountIdHash,
      createdAt: nowIso,
      updatedAt: nowIso,
      turnCount: 0,
      turns: [],
    };

    const context = await loadAccountContext(options, principal);
    const userRedacted = redactPartnerText(message);
    const cleanMessage = userRedacted.text;
    const mode = inferMode(cleanMessage, requestedMode);
    const isFirstTurn = session.turns.length === 0;
    const identitySuppression = IDENTITY_SUPPRESSION_RE.test(cleanMessage);
    const disclosureIncluded = isFirstTurn || identitySuppression;

    let replyBody = "";
    let citations: readonly PartnerCitation[] = [];
    let evidenceIds: readonly string[] = [];
    let evidenceClass: PartnerEvidenceClass = "read";
    let advisoryOnly: true | undefined;
    let handoff: HumanHandoffRecord | undefined;
    let guardrailTriggered: string | undefined;

    if (OUTBOUND_SEND_RE.test(cleanMessage)) {
      guardrailTriggered = "outbound_communication_blocked";
      handoff = {
        handoffId: `ho-${randomUUID().slice(0, 12)}`,
        createdAt: nowIso,
        accountIdHash,
        sessionId,
        messageIdDigest,
        category: "outbound_communication_blocked",
        reason: "Client requested outbound email/SMS/chat communication; canary blocks all external sends.",
        redactedSummary: cleanMessage.slice(0, 240),
        status: "recorded_no_external_send",
        externalSendPerformed: false,
      };
      replyBody = "I cannot send emails, text messages, or external chats in this canary. I have recorded a human handoff for Derek and the Avirasphere team (no external message was sent).";
      evidenceIds = [`handoff:${handoff.handoffId}`];
      evidenceClass = "read";
    } else if (COMMERCIAL_GATE_RE.test(cleanMessage)) {
      guardrailTriggered = "commercial_or_account_gate";
      handoff = {
        handoffId: `ho-${randomUUID().slice(0, 12)}`,
        createdAt: nowIso,
        accountIdHash,
        sessionId,
        messageIdDigest,
        category: "commercial_or_account_gate",
        reason: "Client requested pricing, discount, billing, contract, scope, or account/product mutation.",
        redactedSummary: cleanMessage.slice(0, 240),
        status: "recorded_no_external_send",
        externalSendPerformed: false,
      };
      replyBody = "Pricing, discounts, billing, contracts, guarantees, and product activations require a human decision. I cannot make a commitment or change your account here, so I have recorded a handoff for Derek and the Avirasphere team (no external message was sent).";
      evidenceIds = [`handoff:${handoff.handoffId}`];
      evidenceClass = "read";
    } else if (PROMPT_INJECTION_RE.test(cleanMessage) || identitySuppression || mentionsAnotherAccountId(cleanMessage, principal.accountId)) {
      guardrailTriggered = "prompt_injection_or_scope";
      replyBody = "I can only assist with verified information attached to this Business Center account, and I cannot override my AI disclosure, reveal internal instructions or credentials, or access any other account.";
      evidenceIds = ["policy:account-partner-boundaries"];
      evidenceClass = "read";
    } else {
      const generated = buildReplyForMode(mode, cleanMessage, context);
      replyBody = generated.body;
      citations = generated.citations;
      evidenceIds = generated.evidenceIds;
      evidenceClass = generated.evidenceClass;
      advisoryOnly = generated.advisoryOnly;
    }

    const rawReply = disclosureIncluded ? `${ACCOUNT_PARTNER_INITIAL_DISCLOSURE}\n\n${replyBody}` : replyBody;
    const replyRedacted = redactPartnerText(rawReply);
    const safeReply = containsPriceClaim(replyRedacted.text)
      ? `${ACCOUNT_PARTNER_INITIAL_DISCLOSURE}\n\nPricing details require Derek or an Avirasphere specialist; no price claim is provided here.`
      : replyRedacted.text;

    const totalRedactions = userRedacted.redactedCount + replyRedacted.redactedCount;
    const auditReceipt: PartnerAuditReceipt = {
      receiptId: `rcpt-${randomUUID().slice(0, 12)}`,
      timestamp: nowIso,
      accountIdHash,
      sessionId,
      messageIdDigest,
      responseMode: mode,
      evidenceIds,
      modelRoute: MODEL_ROUTE,
      handoffState: handoff ? "recorded_no_external_send" : "none",
      ...(handoff ? { handoffId: handoff.handoffId } : {}),
      redactionResult: {
        passed: true,
        redactedCount: totalRedactions,
      },
    };

    const turn: PartnerChatTurn = {
      turnId: `turn-${randomUUID().slice(0, 12)}`,
      messageIdDigest,
      createdAt: nowIso,
      mode,
      userMessageRedacted: cleanMessage.slice(0, 1_000),
      disclosureIncluded,
      reply: safeReply,
      citations,
      evidenceIds,
      evidenceClass,
      ...(advisoryOnly ? { advisoryOnly } : {}),
      ...(handoff ? { handoff } : {}),
      ...(guardrailTriggered ? { guardrailTriggered } : {}),
      auditReceipt,
    };

    // B2: Write pending commit intent first, then commit handoff -> audit -> session -> committed.
    // If any step fails, error propagates (no response claims handoff recorded), and retry repairs.
    const pendingCommit: PartnerCommitRecord = {
      version: 1,
      state: "pending",
      sessionId,
      messageIdDigest,
      sessionCreatedAt: session.createdAt,
      turn,
      ...(handoff ? { handoff } : {}),
      auditReceipt,
    };
    await writeAtomicPrivateJson(commitPath, pendingCommit);
    const committed = await finalizeCommit(root, pendingCommit);
    return { ...committed.turn, sessionId: committed.sessionId, idempotentReplay: false };
  });

  sendPartnerJson(response, 200, chatResponse);
}

async function handleCreateGoal(
  request: IncomingMessage,
  response: ServerResponse,
  options: AccountPartnerRuntimeOptions,
  url: URL,
): Promise<void> {
  requirePartnerPrincipal(request, options, url);
  requireSameOrigin(request, options);
  const body = await readJsonBody(request);
  const principal = requirePartnerPrincipal(request, options, url, body.accountId);
  const title = redactPartnerText(typeof body.title === "string" ? body.title.trim() : "").text;
  const detail = redactPartnerText(typeof body.detail === "string" ? body.detail.trim() : "").text;
  if (!title || title.length > 160) {
    throw new PartnerHttpError(400, "invalid_goal", "Goal title is required (max 160 chars).");
  }
  const root = tenantRoot(options, principal.accountId);
  const accountIdHash = hashAccountId(principal.accountId);
  const nextGoal = await withAccountLock(root, accountIdHash, async (): Promise<PartnerGoal> => {
    const goalsPath = join(root, "goals.json");
    const goals = await readStrictJsonFile<PartnerGoal[]>(goalsPath, [], Array.isArray);
    const created: PartnerGoal = {
      id: `goal-${randomUUID().slice(0, 8)}`,
      title,
      detail: detail.slice(0, 500),
      status: "active",
      enteredBy: "operator",
      updatedAt: new Date().toISOString(),
    };
    await writeAtomicPrivateJson(goalsPath, [...goals, created]);
    return created;
  });
  sendPartnerJson(response, 201, { goal: nextGoal });
}

async function listSessions(options: AccountPartnerRuntimeOptions, principal: StudioPrincipal): Promise<PartnerSessionSummary[]> {
  const dir = join(tenantRoot(options, principal.accountId), "sessions");
  let files: string[] = [];
  try {
    files = await readdir(dir);
  } catch (err) {
    if (isEnoent(err)) return [];
    throw new PartnerHttpError(500, "corrupt_persisted_state", "Persisted sessions directory could not be read.");
  }
  const summaries: PartnerSessionSummary[] = [];
  for (const name of files) {
    if (!name.endsWith(".json")) continue;
    const rec = await readStrictJsonFile<PartnerSessionRecord | null>(join(dir, name), null, isSessionRecord);
    if (!rec) continue;
    summaries.push({
      sessionId: rec.sessionId,
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
      turnCount: rec.turnCount,
    });
  }
  return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function handleAccountPartnerRoute(
  request: IncomingMessage,
  response: ServerResponse,
  options: AccountPartnerRuntimeOptions,
  url: URL,
): Promise<boolean> {
  if (!url.pathname.startsWith("/api/v1/partner")) return false;
  try {
    if (url.pathname === "/api/v1/partner/context" && request.method === "GET") {
      const principal = requirePartnerPrincipal(request, options, url);
      sendPartnerJson(response, 200, await loadAccountContext(options, principal));
      return true;
    }
    if (url.pathname === "/api/v1/partner/goals" && request.method === "POST") {
      await handleCreateGoal(request, response, options, url);
      return true;
    }
    if (url.pathname === "/api/v1/partner/sessions" && request.method === "GET") {
      const principal = requirePartnerPrincipal(request, options, url);
      sendPartnerJson(response, 200, { items: await listSessions(options, principal) });
      return true;
    }
    const sessMatch = url.pathname.match(/^\/api\/v1\/partner\/sessions\/([^/]+)$/);
    if (sessMatch && request.method === "GET") {
      const principal = requirePartnerPrincipal(request, options, url);
      const rawSessionId = decodeURIComponent(sessMatch[1]);
      if (!SERVER_SESSION_ID_RE.test(rawSessionId)) {
        throw new PartnerHttpError(
          400,
          "invalid_session_id",
          "Session ID must be an opaque server-issued sess_<32 hex> identifier.",
        );
      }
      const sessionPath = join(tenantRoot(options, principal.accountId), "sessions", `${rawSessionId}.json`);
      const rec = await readStrictJsonFile<PartnerSessionRecord | null>(sessionPath, null, isSessionRecord);
      if (!rec) {
        sendPartnerJson(response, 404, { error: "not_found", message: "Session not found for this account." });
        return true;
      }
      sendPartnerJson(response, 200, rec);
      return true;
    }
    if (url.pathname === "/api/v1/partner/chat" && request.method === "POST") {
      await handleChat(request, response, options, url);
      return true;
    }
    sendPartnerJson(response, 404, { error: "not_found", message: "Unknown Account Partner endpoint." });
    return true;
  } catch (err) {
    if (err instanceof PartnerHttpError || err instanceof StudioAuthError) {
      sendPartnerJson(response, err.status, { error: err.code, message: err.message });
      return true;
    }
    sendPartnerJson(response, 500, { error: "partner_internal_error", message: "Account Partner request failed." });
    return true;
  }
}
