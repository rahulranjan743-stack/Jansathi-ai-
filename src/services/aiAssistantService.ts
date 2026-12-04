import type { ChatRecommendedOpportunity, ChatWebCitation, Language } from '../types';

export const MAX_CHAT_INPUT_LENGTH = 1000;
export const MAX_CLIENT_HISTORY_TURNS = 10;

export interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AIChatRequestContext {
  history?: ChatHistoryTurn[];
  language?: Language;
  signal?: AbortSignal;
}

export interface AIResponsePayload {
  response: string;
  detectedLanguage: Language;
  recommendedOpportunities: ChatRecommendedOpportunity[];
  webCitations: ChatWebCitation[];
  webSearchQueries: string[];
  groundingUsed: boolean;
  followUpQuestions: string[];
  privacyRedacted: boolean;
}

interface ChatErrorBody {
  ok?: false;
  error?: string;
  code?: string;
}

interface ChatSuccessBody extends Partial<AIResponsePayload> {
  ok?: true;
}

export class ChatServiceError extends Error {
  status?: number;
  code?: string;

  constructor(message: string, status?: number, code?: string) {
    super(message);
    this.name = 'ChatServiceError';
    this.status = status;
    this.code = code;
  }
}

function sanitizeDetailPath(rawPath: unknown, id: string, category: string): string {
  if (typeof rawPath === 'string' && (rawPath.startsWith('/schemes/') || rawPath.startsWith('/jobs/'))) {
    return rawPath;
  }
  return category === 'job' ? `/jobs/${id}` : `/schemes/${id}`;
}

function isOfficialGovHostname(host: string): boolean {
  const clean = host.trim().toLowerCase().replace(/\.+$/, '');
  return (
    clean === 'gov.in' ||
    clean.endsWith('.gov.in') ||
    clean === 'nic.in' ||
    clean.endsWith('.nic.in')
  );
}

export function sanitizeWebCitations(raw: unknown): ChatWebCitation[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const citations: ChatWebCitation[] = [];

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const item = entry as Record<string, unknown>;
    if (typeof item.uri !== 'string') continue;

    let parsed: URL;
    try {
      parsed = new URL(item.uri.trim());
    } catch {
      continue;
    }

    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) continue;
    const uriHost = parsed.hostname.toLowerCase().replace(/\.+$/, '');
    if (!uriHost || !uriHost.includes('.') || uriHost === 'localhost') continue;

    const safeUri = parsed.toString();
    if (seen.has(safeUri)) continue;
    seen.add(safeUri);

    const rawDomain = typeof item.domain === 'string' ? item.domain.trim().toLowerCase().replace(/\.+$/, '') : '';
    const isRedirect = uriHost === 'vertexaisearch.cloud.google.com';
    const resolvedDomain =
      isRedirect && rawDomain && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(rawDomain)
        ? rawDomain
        : uriHost;

    const isOfficialSource =
      Boolean(item.isOfficialSource) && isOfficialGovHostname(resolvedDomain);

    const rawTitle = typeof item.title === 'string' ? item.title.replace(/\s+/g, ' ').trim() : '';

    citations.push({
      title: (rawTitle || resolvedDomain).slice(0, 140),
      uri: safeUri,
      domain: resolvedDomain,
      isOfficialSource,
    });

    if (citations.length >= 6) break;
  }

  return citations;
}

export async function generateAssistantResponse(
  query: string,
  context: AIChatRequestContext = {},
): Promise<AIResponsePayload> {
  const trimmed = query.trim();
  if (!trimmed) {
    throw new ChatServiceError('Please enter a question before sending.', 400, 'EMPTY_MESSAGE');
  }
  if (trimmed.length > MAX_CHAT_INPUT_LENGTH) {
    throw new ChatServiceError(
      `Message is too long. Please keep questions within ${MAX_CHAT_INPUT_LENGTH} characters.`,
      400,
      'MESSAGE_TOO_LONG',
    );
  }

  const sanitizedHistory = (context.history || [])
    .filter(
      (turn) =>
        (turn.role === 'user' || turn.role === 'assistant') &&
        typeof turn.content === 'string' &&
        turn.content.trim().length > 0,
    )
    .slice(-MAX_CLIENT_HISTORY_TURNS)
    .map((turn) => ({
      role: turn.role,
      content: turn.content.trim().slice(0, MAX_CHAT_INPUT_LENGTH),
    }));

  let res: Response;
  try {
    res = await fetch('/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: trimmed,
        history: sanitizedHistory,
        language: context.language,
      }),
      signal: context.signal,
    });
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      throw err;
    }
    throw new ChatServiceError(
      'Unable to reach the JanSathi AI server. Please check your connection and retry.',
      0,
      'NETWORK_ERROR',
    );
  }

  let payload: (ChatSuccessBody & ChatErrorBody) | null = null;
  try {
    payload = (await res.json()) as ChatSuccessBody & ChatErrorBody;
  } catch {
    payload = null;
  }

  if (!res.ok || !payload?.ok || typeof payload.response !== 'string' || !payload.response.trim()) {
    throw new ChatServiceError(
      payload?.error || `JanSathi AI could not process your request right now (HTTP ${res.status}).`,
      res.status,
      payload?.code,
    );
  }

  const detectedLanguage: Language =
    payload.detectedLanguage === 'hi' || payload.detectedLanguage === 'kn' || payload.detectedLanguage === 'en'
      ? payload.detectedLanguage
      : context.language || 'en';

  const recommendedOpportunities: ChatRecommendedOpportunity[] = Array.isArray(payload.recommendedOpportunities)
    ? payload.recommendedOpportunities
        .filter((item): item is ChatRecommendedOpportunity => Boolean(item && typeof item.id === 'string' && item.title))
        .map((item) => ({
          ...item,
          detailPath: sanitizeDetailPath(item.detailPath, item.id, item.category),
        }))
    : [];

  const webCitations = sanitizeWebCitations(payload.webCitations);
  const webSearchQueries = Array.isArray(payload.webSearchQueries)
    ? payload.webSearchQueries.filter((q): q is string => typeof q === 'string' && q.trim().length > 0).slice(0, 4)
    : [];

  const followUpQuestions = Array.isArray(payload.followUpQuestions)
    ? payload.followUpQuestions.filter((q): q is string => typeof q === 'string' && q.trim().length > 0).slice(0, 3)
    : [];

  return {
    response: payload.response.trim(),
    detectedLanguage,
    recommendedOpportunities,
    webCitations,
    webSearchQueries,
    groundingUsed: Boolean(payload.groundingUsed && (webCitations.length > 0 || webSearchQueries.length > 0)),
    followUpQuestions,
    privacyRedacted: Boolean(payload.privacyRedacted),
  };
}
