/**
 * Redaction for logs and for data sent to external AI models.
 * Logs: secrets and personal data are masked. AI: contact data is replaced with placeholders.
 */
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE = /(?<!\d)(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,3}\)?[\s.-]?)\d{3}[\s.-]?\d{3}(?:[\s.-]?\d{2,3})?(?!\d)/g;
const SECRET = /\b(sk-ant-[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9]{16,}|[A-Za-z0-9_-]{32,})\b/g;
const URL_LINKEDIN = /https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[^\s)]+/gi;
const SENSITIVE_KEYS = /pass(word)?|secret|token|api[_-]?key|authorization|cookie|app_key/i;

export function redactText(input: string): string {
  return input.replace(SECRET, "[secret]").replace(EMAIL, "[email]").replace(PHONE, "[phone]");
}

export function redactObject(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[depth]";
  if (typeof value === "string") return redactText(value).slice(0, 500);
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redactObject(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEYS.test(k) ? "[redacted]" : redactObject(v, depth + 1);
    }
    return out;
  }
  return value;
}

/**
 * Remove direct contact details from CV text before it is sent to the AI provider.
 * The candidate's name is replaced by a placeholder when known.
 */
export function stripContactData(text: string, fullName?: string | null): string {
  let out = text.replace(EMAIL, "[EMAIL]").replace(URL_LINKEDIN, "[LINKEDIN]").replace(PHONE, "[PHONE]");
  if (fullName && fullName.trim().length > 3) {
    const escaped = fullName.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(escaped, "gi"), "[CANDIDATE]");
  }
  return out;
}
