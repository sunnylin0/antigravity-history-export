import crypto from "crypto";
import os from "os";
import path from "path";

export const REDACTED = "[REDACTED]";

/**
 * Secret detection patterns (Regexes).
 */
const SECRET_PATTERNS: [string, RegExp][] = [
  ["jwt", /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/g],
  ["jwt_partial", /eyJ[A-Za-z0-9_-]{15,}/g],
  ["db_url", /postgres(?:ql)?:\/\/[^:]+:[^@\s]+@[^\s"'`]+/g],
  ["anthropic_key", /sk-ant-[A-Za-z0-9_-]{20,}/g],
  ["openai_key", /sk-[A-Za-z0-9]{40,}/g],
  ["hf_token", /hf_[A-Za-z0-9]{20,}/g],
  ["github_token", /(?:ghp|gho|ghs|ghr)_[A-Za-z0-9]{30,}/g],
  ["pypi_token", /pypi-[A-Za-z0-9_-]{50,}/g],
  ["npm_token", /npm_[A-Za-z0-9]{30,}/g],
  ["aws_key", /(?<![A-Za-z0-9\[])AKIA[0-9A-Z]{16}(?![0-9A-Z\]{}])/g],
  ["aws_secret", /(?:aws_secret_access_key|secret_key)\s*[=:]\s*['"]?([A-Za-z0-9/+=]{40})['"]?/gi],
  ["slack_token", /xox[bpsa]-[A-Za-z0-9-]{20,}/g],
  ["discord_webhook", /https?:\/\/(?:discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{20,}/g],
  ["private_key", /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/g],
  ["cli_token_flag", /(?:--|-)(?:access[_-]?token|auth[_-]?token|api[_-]?key|secret|password|token)[\s=]+([A-Za-z0-9_/+=.-]{8,})/gi],
  ["env_secret", /(?:SECRET|PASSWORD|TOKEN|API_KEY|AUTH_KEY|ACCESS_KEY|SERVICE_KEY|DB_PASSWORD|SUPABASE_KEY|SUPABASE_SERVICE|ANON_KEY|SERVICE_ROLE)\s*[=]\s*['"]?([^\s'"]{6,})['"]?/gi],
  ["generic_secret", /(?:secret[_-]?key|api[_-]?key|api[_-]?secret|access[_-]?token|auth[_-]?token|service[_-]?role[_-]?key|private[_-]?key)\s*[=:]\s*['"]([A-Za-z0-9_/+=.-]{20,})['"]/gi],
  ["bearer", /Bearer\s+(eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,})/g],
  ["ip_address", /\b(?!127\.0\.0\.)(?!0\.0\.0\.0)(?!255\.255\.)(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g],
  ["url_token", /[?&](?:key|token|secret|password|apikey|api_key|access_token|auth)=([A-Za-z0-9_/+=.-]{8,})/gi],
  ["email", /\b[A-Za-z0-9._%+-]{2,}@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g],
  ["high_entropy", /['"][A-Za-z0-9_/+=.-]{40,}['"]/g],
];

const ALLOWLIST: RegExp[] = [
  /noreply@/i,
  /@example\.com/i,
  /@localhost/i,
  /@anthropic\.com/i,
  /@github\.com/i,
  /@users\.noreply\.github\.com/i,
  /AKIA\[/i,
  /sk-ant-\.\*/i,
  /postgres:\/\/user:pass@/i,
  /postgres:\/\/username:password@/i,
  /@pytest/i,
  /@tasks\./i,
  /@mcp\./i,
  /@server\./i,
  /@app\./i,
  /@router\./i,
  /192\.168\./i,
  /10\.\d+\.\d+\.\d+/i,
  /172\.(?:1[6-9]|2\d|3[01])\./i,
  /8\.8\.8\.8/i,
  /8\.8\.4\.4/i,
  /1\.1\.1\.1/i,
];

/**
 * Calculates Shannon Entropy for a string.
 */
export function calculateShannonEntropy(s: string): number {
  if (!s) return 0;
  const freq: Record<string, number> = {};
  for (const char of s) {
    freq[char] = (freq[char] || 0) + 1;
  }
  const len = s.length;
  let entropy = 0;
  for (const count of Object.values(freq)) {
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function hasMixedCharTypes(s: string): boolean {
  return /[a-z]/.test(s) && /[A-Z]/.test(s) && /[0-9]/.test(s);
}

interface Finding {
  type: string;
  start: number;
  end: number;
  match: string;
}

/**
 * Scan text for secrets and PII.
 */
export function scanText(text: string): Finding[] {
  if (!text) return [];
  const findings: Finding[] = [];

  for (const [name, pattern] of SECRET_PATTERNS) {
    let match;
    // Reset regex lastIndex because of /g flag
    pattern.lastIndex = 0;
    while ((match = pattern.exec(text)) !== null) {
      const matchedText = match[0];
      if (ALLOWLIST.some((al) => al.test(matchedText))) continue;

      if (name === "high_entropy") {
        const inner = matchedText.slice(1, -1);
        if (!hasMixedCharTypes(inner)) continue;
        if (calculateShannonEntropy(inner) < 3.5) continue;
        if ((inner.match(/\./g) || []).length > 2) continue;
      }

      findings.push({
        type: name,
        start: match.index,
        end: match.index + matchedText.length,
        match: matchedText,
      });
    }
  }
  return findings;
}

/**
 * Redact all detected secrets from text.
 */
export function redactText(text: string): { redactedText: string; count: number } {
  if (!text) return { redactedText: text, count: 0 };
  const findings = scanText(text);
  if (findings.length === 0) return { redactedText: text, count: 0 };

  // Sort by start position descending to replace without breaking indices
  findings.sort((a, b) => b.start - a.start);

  const deduped: Finding[] = [];
  for (const f of findings) {
    if (deduped.length === 0 || f.end <= deduped[deduped.length - 1].start) {
      deduped.push(f);
    }
  }

  let result = text;
  for (const f of deduped) {
    result = result.slice(0, f.start) + REDACTED + result.slice(f.end);
  }

  return { redactedText: result, count: deduped.length };
}

/**
 * Username / path anonymization.
 */
export class Anonymizer {
  private username: string;
  private usernameHash: string;
  private extra: [string, string][] = [];

  constructor(extraUsernames: string[] = []) {
    const home = os.homedir();
    this.username = path.basename(home);
    this.usernameHash = this.hashUsername(this.username);

    for (const name of extraUsernames) {
      const trimmed = name.trim();
      if (trimmed && trimmed !== this.username) {
        this.extra.push([trimmed, this.hashUsername(trimmed)]);
      }
    }
  }

  private hashUsername(username: string): string {
    return "user_" + crypto.createHash("sha256").update(username).digest("hex").slice(0, 8);
  }

  /**
   * Replace username occurrences in text with hash.
   */
  anonymizeText(text: string): string {
    if (!text || !this.username) return text;

    const escaped = this.username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    
    // Path patterns (macOS, Linux, Windows, and file:// URIs)
    let result = text.replace(
      new RegExp(`/Users/${escaped}(?=/|[^a-zA-Z0-9_-]|$)`, "gi"),
      `/Users/${this.usernameHash}`
    );
    result = result.replace(
      new RegExp(`\\\\Users\\\\${escaped}(?=\\\\|[^a-zA-Z0-9_-]|$)`, "gi"),
      `\\Users\\${this.usernameHash}`
    );
    result = result.replace(
      new RegExp(`/home/${escaped}(?=/|[^a-zA-Z0-9_-]|$)`, "gi"),
      `/home/${this.usernameHash}`
    );

    // Word boundary pattern
    if (this.username.length >= 4) {
      result = result.replace(new RegExp(`\\b${escaped}\\b`, "g"), this.usernameHash);
    }

    // Extra usernames
    for (const [name, hashed] of this.extra) {
      const escName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      result = result.replace(new RegExp(escName, "gi"), hashed);
    }

    return result;
  }
}

/**
 * Apply both secret redaction and username anonymization.
 */
export function redactFull(text: string, anonymizer?: Anonymizer): { redactedText: string; count: number } {
  let { redactedText, count } = redactText(text);
  if (anonymizer) {
    redactedText = anonymizer.anonymizeText(redactedText);
  }
  return { redactedText, count };
}
