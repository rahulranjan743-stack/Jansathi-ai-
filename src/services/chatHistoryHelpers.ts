import type { ChatMessage, ChatRecommendedOpportunity, Language } from '../types';
import { redactChatMessageForStorage, redactSensitiveInfo } from '../utils/piiRedaction.ts';

export const CHAT_FIRESTORE_LIMITS = {
  maxMessagesFetch: 50,
  maxIdLength: 128,
  maxContentLength: 4000,
  maxTimestampLength: 40,
  maxRecommended: 4,
  maxFollowUps: 3,
  deleteBatchSize: 400,
} as const;

const SAFE_DOC_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_LANGUAGES = new Set<Language>(['en', 'hi', 'kn']);

export interface FirestoreChatMessagePayload {
  id: string;
  ownerId: string;
  role: 'user' | 'assistant';
  content: string;
  clientTimestamp: string;
  clientOrder: number;
  createdAt: unknown;
  detectedLanguage?: Language;
  recommendedOpportunities?: ChatRecommendedOpportunity[];
  followUpQuestions?: string[];
  privacyRedacted?: boolean;
}

export type SortableChatMessage = ChatMessage & { clientOrder?: number };

export function createChatMessageId(
  role: 'user' | 'assistant',
  nowMs: number = Date.now(),
  randomSuffix?: string,
): string {
  const prefix = role === 'user' ? 'msg-u' : 'msg-a';
  const suffix = (randomSuffix ?? Math.random().toString(36).slice(2, 8)).replace(/[^a-zA-Z0-9_-]/g, '');
  const raw = `${prefix}-${Math.max(0, Math.floor(nowMs))}-${suffix || '0'}`;
  return raw.slice(0, CHAT_FIRESTORE_LIMITS.maxIdLength);
}

export function isValidFirestoreChatDocId(id: string): boolean {
  return SAFE_DOC_ID_PATTERN.test(id);
}

function sanitizeOpportunityHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, 400);
  if (!trimmed) return null;
  return /^https?:\/\/.+/i.test(trimmed) ? trimmed : null;
}

function sanitizeDetailPath(raw: unknown, category: 'scheme' | 'job', id: string): string {
  const fallback = category === 'job' ? `/jobs/${id}` : `/schemes/${id}`;
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().slice(0, 200);
  return /^\/(schemes|jobs)\/.+/.test(trimmed) ? trimmed : fallback;
}

function sanitizeRecommendedOpportunities(raw: unknown): ChatRecommendedOpportunity[] {
  if (!Array.isArray(raw)) return [];
  const items: ChatRecommendedOpportunity[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 128) : '';
    const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 200) : '';
    if (!id || !title) continue;
    const category: 'scheme' | 'job' = obj.category === 'job' ? 'job' : 'scheme';
    const detailPath = sanitizeDetailPath(obj.detailPath, category, id);

    items.push({
      id,
      title,
      category,
      topicalCategory:
        typeof obj.topicalCategory === 'string' && obj.topicalCategory.trim()
          ? obj.topicalCategory.trim().slice(0, 80)
          : 'Public Welfare',
      department:
        typeof obj.department === 'string' && obj.department.trim()
          ? obj.department.trim().slice(0, 160)
          : 'Government Authority',
      deadline:
        typeof obj.deadline === 'string' && obj.deadline.trim()
          ? obj.deadline.trim().slice(0, 60)
          : 'Ongoing',
      applicationUrl: sanitizeOpportunityHttpUrl(obj.applicationUrl),
      sourceName:
        typeof obj.sourceName === 'string' && obj.sourceName.trim()
          ? obj.sourceName.trim().slice(0, 160)
          : null,
      sourceUrl: sanitizeOpportunityHttpUrl(obj.sourceUrl),
      isPortal: Boolean(obj.isPortal),
      detailPath,
    });
    if (items.length >= CHAT_FIRESTORE_LIMITS.maxRecommended) break;
  }
  return items;
}

function sanitizeFollowUpQuestions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((q): q is string => typeof q === 'string')
    .map((q) => redactSensitiveInfo(q).redactedText.replace(/\s+/g, ' ').trim().slice(0, 160))
    .filter((q) => q.length > 0)
    .slice(0, CHAT_FIRESTORE_LIMITS.maxFollowUps);
}

export function prepareChatMessageForFirestore(
  message: ChatMessage,
  ownerId: string,
  clientOrder: number,
  createdAtValue: unknown = null,
): {
  payload: FirestoreChatMessagePayload;
  sanitizedMessage: ChatMessage;
  hadRedactions: boolean;
} {
  const cleanOwnerId = ownerId.trim().slice(0, CHAT_FIRESTORE_LIMITS.maxIdLength);
  const safeId = isValidFirestoreChatDocId(message.id)
    ? message.id
    : createChatMessageId(message.role);

  const { sanitized: storageSafe, hadRedactions } = redactChatMessageForStorage(message);
  const cleanContent = (storageSafe.content || '[REDACTED]').slice(0, CHAT_FIRESTORE_LIMITS.maxContentLength);

  const clientTimestamp =
    typeof message.timestamp === 'string' && message.timestamp.trim()
      ? message.timestamp.trim().slice(0, CHAT_FIRESTORE_LIMITS.maxTimestampLength)
      : new Date().toISOString();

  const safeClientOrder =
    typeof clientOrder === 'number' && Number.isFinite(clientOrder) && clientOrder >= 0
      ? clientOrder
      : Date.now() * 10;

  const detectedLanguage =
    message.detectedLanguage && VALID_LANGUAGES.has(message.detectedLanguage)
      ? message.detectedLanguage
      : undefined;

  const recommendedOpportunities = sanitizeRecommendedOpportunities(message.recommendedOpportunities);
  const followUpQuestions = sanitizeFollowUpQuestions(message.followUpQuestions);
  const privacyRedacted = Boolean(message.privacyRedacted || hadRedactions);

  const payload: FirestoreChatMessagePayload = {
    id: safeId,
    ownerId: cleanOwnerId,
    role: message.role === 'assistant' ? 'assistant' : 'user',
    content: cleanContent,
    clientTimestamp,
    clientOrder: safeClientOrder,
    createdAt: createdAtValue,
  };

  if (detectedLanguage) {
    payload.detectedLanguage = detectedLanguage;
  }
  if (recommendedOpportunities.length > 0) {
    payload.recommendedOpportunities = recommendedOpportunities;
  }
  if (followUpQuestions.length > 0) {
    payload.followUpQuestions = followUpQuestions;
  }
  if (privacyRedacted) {
    payload.privacyRedacted = true;
  }

  const sanitizedMessage: ChatMessage = {
    id: safeId,
    role: payload.role,
    content: cleanContent,
    timestamp: clientTimestamp,
    ...(detectedLanguage ? { detectedLanguage } : {}),
    ...(recommendedOpportunities.length > 0 ? { recommendedOpportunities } : {}),
    ...(followUpQuestions.length > 0 ? { followUpQuestions } : {}),
    ...(privacyRedacted ? { privacyRedacted: true } : {}),
  };

  return {
    payload,
    sanitizedMessage,
    hadRedactions,
  };
}

export function sortAndLimitChatMessages(
  messages: SortableChatMessage[],
  maxCount: number = CHAT_FIRESTORE_LIMITS.maxMessagesFetch,
): ChatMessage[] {
  const byId = new Map<string, SortableChatMessage>();
  for (const msg of messages) {
    if (!msg || typeof msg.id !== 'string' || !msg.id) continue;
    if (msg.error) continue;
    const redaction = redactSensitiveInfo(msg.content);
    const cleanContent = redaction.redactedText.trim();
    if (!cleanContent) continue;

    byId.set(msg.id, {
      ...msg,
      content: cleanContent.slice(0, CHAT_FIRESTORE_LIMITS.maxContentLength),
      ...(msg.privacyRedacted || redaction.hadRedactions ? { privacyRedacted: true } : {}),
    });
  }

  const ordered = Array.from(byId.values()).sort((a, b) => {
    const orderA = typeof a.clientOrder === 'number' ? a.clientOrder : Date.parse(a.timestamp) || 0;
    const orderB = typeof b.clientOrder === 'number' ? b.clientOrder : Date.parse(b.timestamp) || 0;
    if (orderA !== orderB) return orderA - orderB;
    const tsCompare = (a.timestamp || '').localeCompare(b.timestamp || '');
    if (tsCompare !== 0) return tsCompare;
    return a.id.localeCompare(b.id);
  });

  const sliced = ordered.slice(-maxCount);
  return sliced.map(({ clientOrder: _drop, ...msg }) => msg);
}

function resolveTimestampIso(createdAt: unknown, fallbackTimestamp: unknown): string {
  if (
    createdAt &&
    typeof createdAt === 'object' &&
    'toDate' in createdAt &&
    typeof (createdAt as { toDate?: unknown }).toDate === 'function'
  ) {
    try {
      const date = (createdAt as { toDate: () => Date }).toDate();
      if (date instanceof Date && !Number.isNaN(date.getTime())) {
        return date.toISOString();
      }
    } catch {
      // fallback below
    }
  }
  if (typeof fallbackTimestamp === 'string' && fallbackTimestamp.trim()) {
    return fallbackTimestamp.trim();
  }
  return new Date().toISOString();
}

export function mapFirestoreDocToChatMessage(
  docId: string,
  data: Record<string, unknown>,
): SortableChatMessage | null {
  const role = data.role === 'assistant' ? 'assistant' : data.role === 'user' ? 'user' : null;
  const rawContent = typeof data.content === 'string' ? data.content : '';
  if (!role || !rawContent.trim()) return null;

  const redaction = redactSensitiveInfo(rawContent);
  const content = redaction.redactedText.trim().slice(0, CHAT_FIRESTORE_LIMITS.maxContentLength);
  if (!content) return null;

  const detectedLanguage =
    typeof data.detectedLanguage === 'string' && VALID_LANGUAGES.has(data.detectedLanguage as Language)
      ? (data.detectedLanguage as Language)
      : undefined;

  const recommendedOpportunities = sanitizeRecommendedOpportunities(data.recommendedOpportunities);
  const followUpQuestions = sanitizeFollowUpQuestions(data.followUpQuestions);
  const privacyRedacted = Boolean(data.privacyRedacted || redaction.hadRedactions);

  return {
    id: typeof data.id === 'string' && data.id ? data.id : docId,
    role,
    content,
    timestamp: resolveTimestampIso(data.createdAt, data.clientTimestamp),
    clientOrder: typeof data.clientOrder === 'number' && Number.isFinite(data.clientOrder) ? data.clientOrder : undefined,
    ...(detectedLanguage ? { detectedLanguage } : {}),
    ...(recommendedOpportunities.length > 0 ? { recommendedOpportunities } : {}),
    ...(followUpQuestions.length > 0 ? { followUpQuestions } : {}),
    ...(privacyRedacted ? { privacyRedacted: true } : {}),
  };
}

export interface PagedChatDocCandidate<TRef> {
  id: string;
  ref: TRef;
  parentUserId?: string | null;
  ownerId?: unknown;
}

export async function deleteUserChatHistoryPaged<TRef>(options: {
  targetUid: string;
  authenticatedUid: string | null | undefined;
  pageSize?: number;
  maxPages?: number;
  fetchPage: (limitCount: number) => Promise<PagedChatDocCandidate<TRef>[]>;
  commitBatchDelete: (refs: TRef[]) => Promise<void>;
}): Promise<{ deletedCount: number; pageCount: number }> {
  const cleanUid = options.targetUid.trim();
  if (!cleanUid || !isValidFirestoreChatDocId(cleanUid)) {
    throw new Error('Invalid user identifier for clearing chat history.');
  }
  if (!options.authenticatedUid || options.authenticatedUid !== cleanUid) {
    throw new Error('Permission denied: authenticated user does not match target chat history owner.');
  }

  const pageSize = Math.min(
    Math.max(1, Math.floor(options.pageSize ?? CHAT_FIRESTORE_LIMITS.deleteBatchSize)),
    450,
  );
  const maxPages = Math.max(1, Math.floor(options.maxPages ?? 250));

  let deletedCount = 0;
  let pageCount = 0;

  while (pageCount < maxPages) {
    const candidates = await options.fetchPage(pageSize);
    if (candidates.length === 0) break;

    const ownerRefs: TRef[] = [];
    for (const item of candidates) {
      if (item.parentUserId !== undefined && item.parentUserId !== cleanUid) {
        continue;
      }
      if (typeof item.ownerId === 'string' && item.ownerId !== cleanUid) {
        continue;
      }
      ownerRefs.push(item.ref);
    }

    if (ownerRefs.length === 0) {
      break;
    }

    await options.commitBatchDelete(ownerRefs);
    deletedCount += ownerRefs.length;
    pageCount += 1;

    if (candidates.length < pageSize) {
      break;
    }
  }

  return { deletedCount, pageCount };
}
