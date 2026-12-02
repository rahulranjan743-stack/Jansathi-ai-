import type { ChatMessage } from '../types';

export interface RedactionResult {
  redactedText: string;
  hadRedactions: boolean;
  redactedTypes: string[];
}

export function redactSensitiveInfo(rawText: string): RedactionResult {
  if (!rawText || typeof rawText !== 'string') {
    return { redactedText: '', hadRedactions: false, redactedTypes: [] };
  }

  let text = rawText;
  const types = new Set<string>();

  const applyMask = (
    pattern: RegExp,
    label: string,
    replacer: string | ((...args: string[]) => string),
  ) => {
    const before = text;
    text = text.replace(pattern, replacer as string);
    if (text !== before) {
      types.add(label);
    }
  };

  // Explicit password / PIN / OTP / secret / token / credential value assignments
  applyMask(
    /\b(password|passcode|passphrase|pwd|pin|otp|cvv|secret|token|api[_-]?key|apikey|credential|credentials)\b(\s*(?:is|are|:|=)\s*)([^\s,;]+)/gi,
    'credential',
    (_match, key, sep) => `${key}${sep}[REDACTED_SECRET]`,
  );

  // Bearer tokens
  applyMask(/\bBearer\s+[A-Za-z0-9\-._~+/]{8,}=*\b/gi, 'credential', 'Bearer [REDACTED_SECRET]');

  // Email addresses
  applyMask(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, 'email', '[REDACTED_EMAIL]');

  // UPI handles (e.g., name@okicici, 9876543210@ybl, user@upi)
  applyMask(
    /\b[A-Z0-9._-]{2,}@(?:oksbi|okaxis|okhdfcbank|okicici|ybl|ibl|axl|paytm|upi|sbi|hdfcbank|icici|kotak|apl|fbl)\b/gi,
    'upi',
    '[REDACTED_UPI]',
  );

  // Indian PAN card format (e.g., ABCDE1234F)
  applyMask(/\b[A-Z]{5}\d{4}[A-Z]\b/gi, 'pan', '[REDACTED_PAN]');

  // Bank IFSC code format (e.g., SBIN0001234)
  applyMask(/\b[A-Z]{4}0[A-Z0-9]{6}\b/gi, 'ifsc', '[REDACTED_IFSC]');

  // Aadhaar 12-digit format (spaced, hyphenated, or contiguous)
  applyMask(/\b\d{4}[\s-]\d{4}[\s-]\d{4}\b/g, 'aadhaar', '[REDACTED_AADHAAR]');
  applyMask(/(?<!\d)\d{12}(?!\d)/g, 'aadhaar', '[REDACTED_AADHAAR]');

  // Indian +91 / 10-digit / 0-prefixed mobile numbers (while preserving scheme numbers like 800000 or dates like 2026-11-30)
  applyMask(/(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/g, 'phone', '[REDACTED_PHONE]');
  applyMask(/(?:\+91[\s-]?)?[6-9]\d{2}[\s-]\d{3}[\s-]\d{4}\b/g, 'phone', '[REDACTED_PHONE]');
  applyMask(/\b0[6-9]\d{9}\b/g, 'phone', '[REDACTED_PHONE]');
  applyMask(
    /\b(phone|mobile|cell|contact|tel|whatsapp)\b(\s*(?:no\.?|number)?\s*(?:is|:|=)?\s*)(?:\+?\d[\d\s-]{6,15}\d)\b/gi,
    'phone',
    (_match, key, sep) => `${key}${sep}[REDACTED_PHONE]`,
  );

  // Explicit labeled bank / account / card numbers (must contain at least one digit to avoid masking prose like "bank account for PMJDY")
  applyMask(
    /\b(a\/c|acct|account|bank\s+account|debit\s+card|credit\s+card)\b(\s*(?:no\.?|number|id)?\s*(?:is|:|=|#)?\s*)(?=[A-Z0-9-]*\d)[A-Z0-9-]{6,24}\b/gi,
    'account_number',
    (_match, key, sep) => `${key}${sep}[REDACTED_NUMBER]`,
  );

  // Grouped 12-16 digit card/account numbers & contiguous 9-18 digit numbers
  applyMask(/\b\d{4}(?:[\s-]\d{4}){2,3}\b/g, 'account_number', '[REDACTED_NUMBER]');
  applyMask(/(?<!\d)\d{9,18}(?!\d)/g, 'account_number', '[REDACTED_NUMBER]');

  return {
    redactedText: text,
    hadRedactions: types.size > 0,
    redactedTypes: Array.from(types),
  };
}

export function redactChatMessageForStorage(message: ChatMessage): {
  sanitized: ChatMessage;
  hadRedactions: boolean;
} {
  const redaction = redactSensitiveInfo(message.content);
  const safeContent = redaction.redactedText.trim();

  const sanitized: ChatMessage = {
    ...message,
    content: safeContent,
    ...(redaction.hadRedactions ? { privacyRedacted: true } : {}),
  };

  if (typeof sanitized.failedQuery === 'string') {
    sanitized.failedQuery = redactSensitiveInfo(sanitized.failedQuery).redactedText;
  }

  return {
    sanitized,
    hadRedactions: redaction.hadRedactions,
  };
}
