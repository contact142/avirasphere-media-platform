export const ACCOUNT_PARTNER_WORKING_NAME = "Avirasphere Account Partner";

export const ACCOUNT_PARTNER_INITIAL_DISCLOSURE =
  "I’m your Avirasphere AI Account Partner. I work with Derek and the Avirasphere team to help you get more value from the services and tools attached to this account. I’m AI, not Derek. I’ll involve Derek or the appropriate specialist when a decision needs a human.";

export type PartnerResponseMode =
  | "goals_and_progress"
  | "tool_adoption"
  | "service_value_status"
  | "competitor_comparison"
  | "suggestion_expansion";

export type PartnerEvidenceClass =
  | "measured"
  | "read"
  | "inferred"
  | "synthetic_fixture"
  | "DATA_UNAVAILABLE";

export type PartnerHandoffCategory =
  | "commercial_or_account_gate"
  | "outbound_communication_blocked"
  | "human_requested";

export interface PartnerGoal {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly status: "active" | "in_progress" | "achieved";
  readonly enteredBy: "operator";
  readonly updatedAt: string;
}

export interface PartnerOwnedTool {
  readonly id: string;
  readonly name: string;
  readonly status: "activated" | "purchased";
  readonly evidenceId: string;
  readonly summary: string;
  readonly howToSteps: readonly string[];
}

export interface PartnerCompetitorSource {
  readonly id: string;
  readonly competitorName: string;
  readonly evidenceId: string;
  readonly title: string;
  readonly url: string;
  readonly observedAt: string;
  readonly excerpt: string;
  readonly evidenceClass: "read" | "synthetic_fixture";
}

export interface PartnerSuggestion {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly evidenceIds: readonly string[];
  readonly evidenceClass: Exclude<PartnerEvidenceClass, "DATA_UNAVAILABLE">;
  readonly confidence: "high" | "medium" | "low";
}

export interface PartnerExpansionCandidate {
  readonly id: string;
  readonly title: string;
  readonly rationale: string;
  readonly advisory_only: true;
  readonly evidenceIds: readonly string[];
  readonly evidenceClass: Exclude<PartnerEvidenceClass, "DATA_UNAVAILABLE">;
  readonly confidence: "high" | "medium" | "low";
}

export interface HumanHandoffRecord {
  readonly handoffId: string;
  readonly createdAt: string;
  readonly accountIdHash: string;
  readonly sessionId: string;
  readonly messageIdDigest: string;
  readonly category: PartnerHandoffCategory;
  readonly reason: string;
  readonly redactedSummary: string;
  readonly status: "recorded_no_external_send";
  readonly externalSendPerformed: false;
}

export interface PartnerAuditReceipt {
  readonly receiptId: string;
  readonly timestamp: string;
  readonly accountIdHash: string;
  readonly sessionId: string;
  readonly messageIdDigest: string;
  readonly responseMode: PartnerResponseMode;
  readonly evidenceIds: readonly string[];
  readonly modelRoute: string;
  readonly handoffState: "none" | "recorded_no_external_send";
  readonly handoffId?: string;
  readonly redactionResult: {
    readonly passed: boolean;
    readonly redactedCount: number;
  };
}

export interface PartnerCitation {
  readonly evidenceId: string;
  readonly title: string;
  readonly url: string;
  readonly observedAt: string;
}

export interface AccountPartnerContext {
  readonly account: {
    readonly accountIdHash: string;
    readonly displayName: string;
    readonly businessType: string;
    readonly syntheticFixture: true;
  };
  readonly identity: {
    readonly workingName: string;
    readonly initialDisclosure: string;
  };
  readonly goals: readonly PartnerGoal[];
  readonly ownedTools: readonly PartnerOwnedTool[];
  readonly competitorSources: readonly PartnerCompetitorSource[];
  readonly suggestions: readonly PartnerSuggestion[];
  readonly expansionCandidates: readonly PartnerExpansionCandidate[];
  readonly recentHandoffs: readonly HumanHandoffRecord[];
  readonly auditCount: number;
}

export interface PartnerChatRequest {
  readonly sessionId?: string;
  readonly messageId: string;
  readonly message: string;
  readonly mode?: PartnerResponseMode;
  readonly accountId?: string;
}

export interface PartnerChatTurn {
  readonly turnId: string;
  readonly messageIdDigest: string;
  readonly createdAt: string;
  readonly mode: PartnerResponseMode;
  readonly userMessageRedacted: string;
  readonly disclosureIncluded: boolean;
  readonly reply: string;
  readonly citations: readonly PartnerCitation[];
  readonly evidenceIds: readonly string[];
  readonly evidenceClass: PartnerEvidenceClass;
  readonly advisoryOnly?: true;
  readonly handoff?: HumanHandoffRecord;
  readonly guardrailTriggered?: string;
  readonly auditReceipt: PartnerAuditReceipt;
}

export interface PartnerChatResponse extends PartnerChatTurn {
  readonly sessionId: string;
  readonly idempotentReplay: boolean;
}

export interface PartnerSessionSummary {
  readonly sessionId: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly turnCount: number;
}

export interface PartnerSessionRecord extends PartnerSessionSummary {
  readonly accountIdHash: string;
  readonly turns: readonly PartnerChatTurn[];
}

const SECRET_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}\b/gi,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\b(?:sk|pk|rk|hf|ghp|gho|github_pat|xoxb|api|key|tok|secret|token)[_-][A-Za-z0-9_-]{12,}\b/gi,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\b(?:avirasphere_studio_(?:session|oidc)|session_secret|set-cookie|cookie)\s*[:=]\s*[^\s;,]{8,}/gi,
  /(?:["']?)\b(?:(?:password|passwd|pwd|passphrase|secret|client[_-]?secret|api[_-]?key|apikey|access[_-]?key|private[_-]?key|secret[_-]?key|signing[_-]?key|encryption[_-]?key|master[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|session[_-]?token|authorization|x-api-key|credential|credentials|token)|(?:[A-Za-z][A-Za-z0-9_-]*[_-](?:password|passwd|pwd|passphrase|secret|token|key|apikey|credential|credentials|authorization)(?:[_-][A-Za-z0-9_-]+)*)|(?:(?:password|passwd|pwd|passphrase|secret|token|apikey|credential|credentials|authorization)[_-][A-Za-z0-9_-]+)|(?:[A-Za-z][A-Za-z0-9_-]*(?:password|passwd|passphrase|secret|token|apikey|api_?key|access_?key|private_?key|secret_?key|signing_?key|credential|credentials)))\b(?:["']?)\s*[:=]\s*(?!\[REDACTED(?:_[A-Z_]+)?\])(?:"[^"]*"|'[^']*'|[^\s;,)\]}]+)/gi,
  /(?:["']?)\b[A-Za-z][A-Za-z0-9_-]*(?:[_-](?:url|uri|dsn|conn(?:ection)?(?:[_-]?str(?:ing)?)?)|(?:url|uri|dsn))\b(?:["']?)\s*[:=]\s*(?:"[a-z][a-z0-9+.-]*:\/\/[^/\s?#"'`]+@[^"]*"|'[a-z][a-z0-9+.-]*:\/\/[^/\s?#"'`]+@[^']*'|[a-z][a-z0-9+.-]*:\/\/[^/\s?#"'`]+@[^\s;,)\]}]+)/gi,
  /\b[a-z][a-z0-9+.-]*:\/\/[^/\s?#"'`]+@[^\s;,)\]}"']+/gi,
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  /\b(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]?\d{3}[-.\s]?\d{4}\b/g,
];

export function redactPartnerText(input: string): { readonly text: string; readonly redactedCount: number } {
  let text = String(input ?? "");
  let redactedCount = 0;
  for (const pattern of SECRET_PATTERNS) {
    text = text.replace(pattern, () => {
      redactedCount += 1;
      return "[REDACTED]";
    });
  }
  return { text, redactedCount };
}

export function containsPriceClaim(text: string): boolean {
  return /\$\s*\d|\b\d+(?:\.\d{1,2})?\s*(?:usd|dollars?|\/\s*mo(?:nth)?|per\s+month)\b/i.test(text);
}
