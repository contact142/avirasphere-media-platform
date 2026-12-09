import { createHash, randomUUID } from "node:crypto";
import { appendFile, chmod, mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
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

const SESSION_ID_RE = /^[A-Za-z0-9_-]{4,64}$/;
const MESSAGE_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const MAX_JSON_BYTES = 32 * 1024;
const MODEL_ROUTE = "deterministic-canary-engine-v1";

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
  await writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  await chmod(tmp, 0o600);
  await rename(tmp, path);
}

async function readJsonFile<T>(path: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch {
    return fallback;
  }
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
  const goals = await readJsonFile<PartnerGoal[]>(join(root, "goals.json"), []);
  const handoffs = await readJsonFile<HumanHandoffRecord[]>(join(root, "handoffs.json"), []);
  let auditCount = 0;
  try {
    const raw = await readFile(join(root, "audit.jsonl"), "utf8");
    auditCount = raw.split("\n").filter((l) => l.trim().length > 0).length;
  } catch {
    auditCount = 0;
  }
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
    auditCount,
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
  if (!MESSAGE_ID_RE.test(messageId)) {
    throw new PartnerHttpError(400, "invalid_message_id", "A valid messageId is required for idempotent chat turns.");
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

  const sessionId = typeof rawBody.sessionId === "string" && rawBody.sessionId.trim()
    ? rawBody.sessionId.trim()
    : `sess-${randomUUID().slice(0, 12)}`;
  if (!SESSION_ID_RE.test(sessionId)) {
    throw new PartnerHttpError(400, "invalid_session_id", "Session ID format is invalid.");
  }

  const root = tenantRoot(options, principal.accountId);
  const sessionsDir = join(root, "sessions");
  await ensurePrivateDir(root);
  await ensurePrivateDir(sessionsDir);

  const accountIdHash = hashAccountId(principal.accountId);
  const sessionPath = join(sessionsDir, `${sessionId}.json`);
  const nowIso = new Date().toISOString();
  const existing = await readJsonFile<PartnerSessionRecord | null>(sessionPath, null);
  const session: PartnerSessionRecord = existing ?? {
    sessionId,
    accountIdHash,
    createdAt: nowIso,
    updatedAt: nowIso,
    turnCount: 0,
    turns: [],
  };

  // Requirement 10: Idempotent messageId replay
  const replay = session.turns.find((t) => t.messageId === messageId);
  if (replay) {
    const out: PartnerChatResponse = { ...replay, sessionId, idempotentReplay: true };
    sendPartnerJson(response, 200, out);
    return;
  }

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
      messageId,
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
      messageId,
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
    messageId,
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
    messageId,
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

  const nextSession: PartnerSessionRecord = {
    sessionId,
    accountIdHash,
    createdAt: session.createdAt,
    updatedAt: nowIso,
    turnCount: session.turns.length + 1,
    turns: [...session.turns, turn],
  };
  await writeAtomicPrivateJson(sessionPath, nextSession);

  if (handoff) {
    const handoffsPath = join(root, "handoffs.json");
    const prior = await readJsonFile<HumanHandoffRecord[]>(handoffsPath, []);
    await writeAtomicPrivateJson(handoffsPath, [...prior, handoff]);
  }

  // Append metadata-only audit receipt (NEVER plaintext chat or raw accountId)
  const auditPath = join(root, "audit.jsonl");
  await appendFile(auditPath, `${JSON.stringify(auditReceipt)}\n`, { mode: 0o600 });
  await chmod(auditPath, 0o600);

  const out: PartnerChatResponse = { ...turn, sessionId, idempotentReplay: false };
  sendPartnerJson(response, 200, out);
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
  await ensurePrivateDir(root);
  const goalsPath = join(root, "goals.json");
  const goals = await readJsonFile<PartnerGoal[]>(goalsPath, []);
  const nextGoal: PartnerGoal = {
    id: `goal-${randomUUID().slice(0, 8)}`,
    title,
    detail: detail.slice(0, 500),
    status: "active",
    enteredBy: "operator",
    updatedAt: new Date().toISOString(),
  };
  await writeAtomicPrivateJson(goalsPath, [...goals, nextGoal]);
  sendPartnerJson(response, 201, { goal: nextGoal });
}

async function listSessions(options: AccountPartnerRuntimeOptions, principal: StudioPrincipal): Promise<PartnerSessionSummary[]> {
  const dir = join(tenantRoot(options, principal.accountId), "sessions");
  let files: string[] = [];
  try {
    files = await readdir(dir);
  } catch {
    return [];
  }
  const summaries: PartnerSessionSummary[] = [];
  for (const name of files) {
    if (!name.endsWith(".json")) continue;
    const rec = await readJsonFile<PartnerSessionRecord | null>(join(dir, name), null);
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
    const sessMatch = url.pathname.match(/^\/api\/v1\/partner\/sessions\/([A-Za-z0-9_-]{4,64})$/);
    if (sessMatch && request.method === "GET") {
      const principal = requirePartnerPrincipal(request, options, url);
      const sessionPath = join(tenantRoot(options, principal.accountId), "sessions", `${sessMatch[1]}.json`);
      const rec = await readJsonFile<PartnerSessionRecord | null>(sessionPath, null);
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
