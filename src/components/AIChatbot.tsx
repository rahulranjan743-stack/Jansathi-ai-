import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Bot,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  ChatHistoryTurn,
  ChatServiceError,
  generateAssistantResponse,
  MAX_CHAT_INPUT_LENGTH,
} from '../services/aiAssistantService';
import { createChatMessageId } from '../services/chatHistoryService';
import { ChatMessage, Language } from '../types';
import { redactSensitiveInfo } from '../utils/piiRedaction';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function toSpeechLocale(lang: Language): string {
  if (lang === 'hi') return 'hi-IN';
  if (lang === 'kn') return 'kn-IN';
  return 'en-IN';
}

function buildConversationHistory(messages: ChatMessage[]): ChatHistoryTurn[] {
  return messages
    .filter(
      (msg) =>
        !msg.error &&
        msg.id !== 'chat-welcome' &&
        !msg.id.startsWith('chat-reset-') &&
        typeof msg.content === 'string' &&
        msg.content.trim().length > 0,
    )
    .slice(-10)
    .map((msg) => ({
      role: msg.role,
      content: msg.content.trim(),
    }));
}

export const AIChatbot: React.FC = () => {
  const {
    chatbotOpen,
    setChatbotOpen,
    chatMessages,
    setChatMessages,
    recordChatMessage,
    clearChatHistory,
    chatHistoryLoading,
    chatHistoryError,
    language,
    setLanguage,
    t,
  } = useApp();

  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (chatbotOpen) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages, loading, chatbotOpen]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort?.();
      } catch {
        // ignore cleanup error
      }
      abortControllerRef.current?.abort();
    };
  }, []);

  const sendQuery = async (
    text: string,
    options?: { skipUserAppend?: boolean; baseMessages?: ChatMessage[] },
  ) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    setVoiceNotice(null);

    const clientRedaction = redactSensitiveInfo(trimmed);
    const safeQuery = clientRedaction.redactedText.trim() || '[REDACTED]';

    const priorMessages = options?.baseMessages ?? chatMessages;
    const history = buildConversationHistory(priorMessages);

    if (options?.skipUserAppend) {
      setChatMessages(priorMessages);
    } else {
      const userMsg: ChatMessage = {
        id: createChatMessageId('user'),
        role: 'user',
        content: safeQuery,
        timestamp: new Date().toISOString(),
        ...(clientRedaction.hadRedactions ? { privacyRedacted: true } : {}),
      };
      setInput('');
      void recordChatMessage(userMsg);
    }

    setLoading(true);

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const reply = await generateAssistantResponse(safeQuery, {
        history,
        language,
        signal: controller.signal,
      });

      const assistantRedaction = redactSensitiveInfo(reply.response);
      const safeFollowUps = reply.followUpQuestions
        .map((q) => redactSensitiveInfo(q).redactedText.trim())
        .filter((q) => q.length > 0);

      const assistantMsg: ChatMessage = {
        id: createChatMessageId('assistant'),
        role: 'assistant',
        content: assistantRedaction.redactedText.trim() || '[REDACTED]',
        timestamp: new Date().toISOString(),
        detectedLanguage: reply.detectedLanguage,
        recommendedOpportunities: reply.recommendedOpportunities,
        ...(reply.webCitations.length > 0 ? { webCitations: reply.webCitations } : {}),
        ...(reply.webSearchQueries.length > 0 ? { webSearchQueries: reply.webSearchQueries } : {}),
        ...(reply.groundingUsed ? { groundingUsed: true } : {}),
        followUpQuestions: safeFollowUps,
        privacyRedacted:
          reply.privacyRedacted || clientRedaction.hadRedactions || assistantRedaction.hadRedactions,
      };
      void recordChatMessage(assistantMsg);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return;
      }
      const errorMessage =
        err instanceof ChatServiceError || err instanceof Error
          ? err.message
          : 'Unable to reach JanSathi AI right now. Please try again.';

      const errorBubble: ChatMessage = {
        id: `msg-err-${Date.now()}`,
        role: 'assistant',
        content: redactSensitiveInfo(errorMessage).redactedText,
        timestamp: new Date().toISOString(),
        error: true,
        failedQuery: safeQuery,
      };
      void recordChatMessage(errorBubble);
    } finally {
      setLoading(false);
    }
  };

  const handleRetry = (failedMessage: ChatMessage) => {
    if (!failedMessage.failedQuery || loading) return;
    const withoutError = chatMessages.filter((m) => m.id !== failedMessage.id);
    void sendQuery(failedMessage.failedQuery, {
      skipUserAppend: true,
      baseMessages: withoutError,
    });
  };

  const handleVoiceInput = () => {
    if (listening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        setListening(false);
      }
      return;
    }

    const RecognitionCtor = getSpeechRecognitionCtor();
    if (!RecognitionCtor) {
      setVoiceNotice(t.chatbot.voiceUnsupported);
      return;
    }

    setVoiceNotice(null);

    try {
      const recognition = new RecognitionCtor();
      recognition.lang = toSpeechLocale(language);
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.continuous = false;

      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setInput((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript).slice(0, MAX_CHAT_INPUT_LENGTH));
        }
      };

      recognition.onerror = (event) => {
        setListening(false);
        if (event.error !== 'aborted') {
          setVoiceNotice(t.chatbot.voiceError);
        }
      };

      recognition.onend = () => {
        setListening(false);
        recognitionRef.current = null;
      };

      recognitionRef.current = recognition;
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      setVoiceNotice(t.chatbot.voiceError);
    }
  };

  const handleCopy = (id: string, content: string) => {
    navigator.clipboard?.writeText(content).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const clearChat = async () => {
    abortControllerRef.current?.abort();
    setLoading(false);
    setVoiceNotice(null);
    await clearChatHistory();
  };

  const lastAssistantId = [...chatMessages].reverse().find((m) => m.role === 'assistant' && !m.error)?.id;

  return (
    <>
      {!chatbotOpen && (
        <button
          type="button"
          onClick={() => setChatbotOpen(true)}
          aria-label="Open JanSathi AI Assistant"
          className="fixed bottom-4 right-4 sm:bottom-5 sm:right-5 z-40 inline-flex items-center gap-2.5 p-3.5 sm:px-4 sm:py-3 rounded-full bg-[#168C83] hover:bg-[#12776f] text-white shadow-lg border border-white/15 transition-transform hover:scale-[1.02] cursor-pointer"
        >
          <Bot className="w-5 h-5" aria-hidden="true" />
          <span className="hidden sm:inline text-sm font-semibold whitespace-nowrap">{t.nav.aiAssistant}</span>
        </button>
      )}

      {chatbotOpen && (
        <section
          aria-label="JanSathi AI Chatbot"
          className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] sm:w-[410px] max-h-[82vh] flex flex-col rounded-[16px] border border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#19283B] shadow-2xl overflow-hidden"
        >
          {/* Header */}
          <div className="shrink-0 px-4 py-3.5 bg-[#15345B] text-white flex items-center justify-between gap-2 border-b border-[#204A78]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-[10px] bg-[#168C83] text-white flex items-center justify-center shrink-0">
                <Bot className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-sm font-bold truncate">{t.chatbot.title}</h2>
                <p className="text-[11px] text-[#E7EEF7]/80 truncate">{t.chatbot.subtitle}</p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <div className="relative flex items-center">
                <Globe className="w-3 h-3 text-[#2CB6A7] absolute left-2 pointer-events-none" aria-hidden="true" />
                <select
                  aria-label="Chatbot language"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as Language)}
                  className="pl-6 pr-1.5 py-1 text-[11px] font-semibold rounded-[8px] bg-[#204A78] text-white border border-[#2d5b8f] focus:outline-none"
                >
                  <option value="en">EN</option>
                  <option value="hi">HI</option>
                  <option value="kn">KN</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() => void clearChat()}
                disabled={chatHistoryLoading}
                aria-label="Clear conversation"
                title={t.chatbot.clearChat}
                className="p-1.5 rounded-lg hover:bg-[#204A78] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setChatbotOpen(false)}
                aria-label="Close AI assistant"
                className="p-1.5 rounded-lg hover:bg-[#204A78] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 bg-[#F5F7FA] dark:bg-[#101B2B]">
            {chatHistoryLoading && (
              <div className="text-[11px] text-[#168C83] dark:text-[#2CB6A7] font-medium px-1">
                Syncing saved chat history...
              </div>
            )}
            {chatHistoryError && (
              <div
                role="alert"
                className="rounded-[10px] border border-[#FECACA] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#2D161A] px-3 py-2 text-xs text-[#991B1B] dark:text-[#FCA5A5] flex items-start gap-2"
              >
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{chatHistoryError}</span>
              </div>
            )}
            {chatMessages.map((msg) => {
              const hasNewRecs = Boolean(msg.recommendedOpportunities && msg.recommendedOpportunities.length > 0);
              const hasLegacyRecs = Boolean(
                !hasNewRecs &&
                  ((msg.recommendedSchemes && msg.recommendedSchemes.length > 0) ||
                    (msg.recommendedJobs && msg.recommendedJobs.length > 0)),
              );
              const showFollowUps =
                msg.role === 'assistant' &&
                !msg.error &&
                msg.id === lastAssistantId &&
                !loading &&
                Boolean(msg.followUpQuestions && msg.followUpQuestions.length > 0);

              return (
                <div key={msg.id} className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[90%] rounded-[14px] px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-line ${
                      msg.role === 'user'
                        ? 'bg-[#15345B] text-white'
                        : msg.error
                          ? 'bg-[#FEF2F2] dark:bg-[#2D161A] text-[#991B1B] dark:text-[#FCA5A5] border border-[#FECACA] dark:border-[#7F1D1D]'
                          : 'bg-white dark:bg-[#19283B] text-[#243449] dark:text-[#F1F5F9] border border-[#E2E8F0] dark:border-[#26384F]'
                    }`}
                  >
                    {msg.error ? (
                      <div className="space-y-2">
                        <div className="flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626] dark:text-[#F87171]" aria-hidden="true" />
                          <div>
                            <p className="text-xs font-semibold">{t.chatbot.errorTitle}</p>
                            <p className="mt-0.5 text-xs leading-relaxed">{msg.content}</p>
                          </div>
                        </div>
                        {msg.failedQuery && (
                          <button
                            type="button"
                            onClick={() => handleRetry(msg)}
                            disabled={loading}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold transition-colors cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" aria-hidden="true" />
                            {t.chatbot.retry}
                          </button>
                        )}
                      </div>
                    ) : (
                      msg.content
                    )}

                    {msg.role === 'assistant' && !msg.error && msg.privacyRedacted && (
                      <div className="mt-2 flex items-start gap-1.5 text-[11px] text-[#66758A] dark:text-[#AAB8C8]">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#168C83] dark:text-[#2CB6A7] shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{t.chatbot.privacyNotice}</span>
                      </div>
                    )}

                    {msg.role === 'assistant' && hasNewRecs && (
                      <div className="mt-3 pt-2.5 border-t border-[#E2E8F0] dark:border-[#26384F] space-y-1.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-[#66758A] dark:text-[#AAB8C8]">
                          {t.chatbot.recommendedLabel}
                        </p>
                        {msg.recommendedOpportunities?.map((opp) => (
                          <Link
                            key={opp.id}
                            to={opp.detailPath}
                            onClick={() => setChatbotOpen(false)}
                            className={`flex items-center justify-between gap-2 p-2 rounded-[10px] hover:opacity-90 text-xs transition-opacity ${
                              opp.category === 'job'
                                ? 'bg-[#E7EEF7] dark:bg-[#1E324B]'
                                : 'bg-[#E8F5F2] dark:bg-[#132F35]'
                            }`}
                          >
                            <div className="min-w-0">
                              <p
                                className={`font-semibold truncate ${
                                  opp.category === 'job'
                                    ? 'text-[#15345B] dark:text-[#F1F5F9]'
                                    : 'text-[#168C83] dark:text-[#2CB6A7]'
                                }`}
                              >
                                {opp.title}
                              </p>
                              <p className="text-[11px] text-[#66758A] dark:text-[#AAB8C8] truncate">
                                {opp.department} · {opp.deadline}
                              </p>
                            </div>
                            <ArrowRight
                              className={`w-3.5 h-3.5 shrink-0 ${
                                opp.category === 'job'
                                  ? 'text-[#356AC3] dark:text-[#60A5FA]'
                                  : 'text-[#168C83] dark:text-[#2CB6A7]'
                              }`}
                              aria-hidden="true"
                            />
                          </Link>
                        ))}
                      </div>
                    )}

                    {msg.role === 'assistant' && hasLegacyRecs && (
                      <div className="mt-3 pt-2.5 border-t border-[#E2E8F0] dark:border-[#26384F] space-y-1.5">
                        {msg.recommendedSchemes?.map((s) => (
                          <Link
                            key={s.id}
                            to={`/schemes/${s.id}`}
                            onClick={() => setChatbotOpen(false)}
                            className="flex items-center justify-between gap-2 p-2 rounded-[10px] bg-[#E8F5F2] dark:bg-[#132F35] hover:opacity-90 text-xs transition-opacity"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-[#168C83] dark:text-[#2CB6A7] truncate">{s.title}</p>
                              <p className="text-[11px] text-[#66758A] dark:text-[#AAB8C8] truncate">{s.department}</p>
                            </div>
                            <ArrowRight className="w-3.5 h-3.5 text-[#168C83] dark:text-[#2CB6A7] shrink-0" aria-hidden="true" />
                          </Link>
                        ))}
                        {msg.recommendedJobs?.map((j) => (
                          <Link
                            key={j.id}
                            to={`/jobs/${j.id}`}
                            onClick={() => setChatbotOpen(false)}
                            className="flex items-center justify-between gap-2 p-2 rounded-[10px] bg-[#E7EEF7] dark:bg-[#1E324B] hover:opacity-90 text-xs transition-opacity"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-[#15345B] dark:text-[#F1F5F9] truncate">{j.title}</p>
                              <p className="text-[11px] text-[#66758A] dark:text-[#AAB8C8] truncate">{j.organization}</p>
                            </div>
                            <ArrowRight className="w-3.5 h-3.5 text-[#356AC3] dark:text-[#60A5FA] shrink-0" aria-hidden="true" />
                          </Link>
                        ))}
                      </div>
                    )}

                    {msg.role === 'assistant' && !msg.error && msg.webCitations && msg.webCitations.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-[#E2E8F0] dark:border-[#26384F] space-y-1.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-[#66758A] dark:text-[#AAB8C8]">
                          {t.chatbot.webCitationsLabel}
                        </p>
                        {msg.webCitations.map((citation) => (
                          <a
                            key={citation.uri}
                            href={citation.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-between gap-2 p-2 rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F8FAFC] dark:bg-[#101B2B] hover:border-[#168C83] text-xs transition-colors"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-[#15345B] dark:text-[#F1F5F9] truncate">
                                {citation.title}
                              </p>
                              <div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
                                <span
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold ${
                                    citation.isOfficialSource
                                      ? 'bg-[#E8F5F2] dark:bg-[#132F35] text-[#168C83] dark:text-[#2CB6A7]'
                                      : 'bg-[#E2E8F0]/70 dark:bg-[#26384F] text-[#475569] dark:text-[#CBD5E1]'
                                  }`}
                                >
                                  {citation.isOfficialSource && (
                                    <ShieldCheck className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                  )}
                                  {citation.isOfficialSource
                                    ? t.chatbot.officialSourceBadge
                                    : t.chatbot.webSourceBadge}
                                </span>
                                <span className="text-[10px] text-[#66758A] dark:text-[#AAB8C8] truncate">
                                  {citation.domain}
                                </span>
                              </div>
                            </div>
                            <ExternalLink
                              className="w-3.5 h-3.5 text-[#66758A] dark:text-[#AAB8C8] shrink-0"
                              aria-hidden="true"
                            />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>

                  {msg.role === 'assistant' && !msg.error && (
                    <button
                      type="button"
                      onClick={() => handleCopy(msg.id, msg.content)}
                      className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#66758A] hover:text-[#15345B] dark:text-[#AAB8C8] dark:hover:text-white px-1 cursor-pointer"
                    >
                      {copiedId === msg.id ? (
                        <>
                          <Check className="w-3 h-3 text-[#21865B]" aria-hidden="true" /> {t.chatbot.copied}
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" aria-hidden="true" /> {t.chatbot.copy}
                        </>
                      )}
                    </button>
                  )}

                  {showFollowUps && (
                    <div className="mt-2 w-full space-y-1">
                      <p className="text-[10px] font-medium text-[#66758A] dark:text-[#AAB8C8] px-1">
                        {t.chatbot.followUpLabel}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {msg.followUpQuestions?.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => void sendQuery(q)}
                            className="text-left px-2.5 py-1 rounded-[8px] border border-[#168C83]/40 bg-white dark:bg-[#19283B] hover:border-[#168C83] text-[11px] font-medium text-[#15345B] dark:text-[#E2E8F0] transition-colors cursor-pointer"
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {loading && (
              <div
                role="status"
                aria-live="polite"
                className="inline-flex items-center gap-2 rounded-[12px] bg-white dark:bg-[#19283B] border border-[#E2E8F0] dark:border-[#26384F] px-3 py-2 text-xs text-[#168C83] dark:text-[#2CB6A7] font-medium"
              >
                <span className="inline-flex gap-1" aria-hidden="true">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#168C83] animate-pulse" />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#168C83] animate-pulse" />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#168C83] animate-pulse" />
                </span>
                <span>{t.chatbot.thinking}</span>
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Voice status / unsupported notice */}
          {(listening || voiceNotice) && (
            <div
              role="status"
              className={`shrink-0 px-3 py-1.5 text-[11px] flex items-center justify-between gap-2 border-t ${
                listening
                  ? 'bg-[#E8F5F2] dark:bg-[#132F35] text-[#168C83] dark:text-[#2CB6A7] border-[#168C83]/30'
                  : 'bg-[#FFFBEB] dark:bg-[#2D2412] text-[#92400E] dark:text-[#FCD34D] border-[#FDE68A] dark:border-[#78350F]'
              }`}
            >
              <span>{listening ? t.chatbot.voiceListening : voiceNotice}</span>
              {voiceNotice && !listening && (
                <button
                  type="button"
                  onClick={() => setVoiceNotice(null)}
                  aria-label="Dismiss voice notice"
                  className="p-0.5 hover:opacity-75 cursor-pointer"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {/* Suggested Questions */}
          <div className="shrink-0 px-3 py-2 border-t border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#19283B] flex gap-1.5 overflow-x-auto">
            {t.chatbot.suggestedQuestions.map((q) => (
              <button
                key={q}
                type="button"
                disabled={loading}
                onClick={() => void sendQuery(q)}
                className="px-2.5 py-1 rounded-[8px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#E8F5F2]/60 dark:bg-[#132F35] hover:border-[#168C83] disabled:opacity-50 text-[11px] font-medium text-[#15345B] dark:text-[#F1F5F9] whitespace-nowrap shrink-0 cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendQuery(input);
            }}
            className="shrink-0 p-3 border-t border-[#E2E8F0] dark:border-[#26384F] bg-white dark:bg-[#19283B] flex items-center gap-2"
          >
            <button
              type="button"
              onClick={handleVoiceInput}
              aria-label={t.chatbot.voiceLabel}
              aria-pressed={listening}
              title={listening ? t.chatbot.voiceListening : t.chatbot.voiceLabel}
              className={`p-2.5 rounded-[10px] border transition-colors shrink-0 cursor-pointer ${
                listening
                  ? 'border-[#D94B4B] bg-[#D94B4B]/10 text-[#D94B4B]'
                  : 'border-[#E2E8F0] dark:border-[#26384F] text-[#66758A] dark:text-[#AAB8C8] hover:bg-[#F5F7FA] dark:hover:bg-[#1E324B]'
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" aria-hidden="true" /> : <Mic className="w-4 h-4" aria-hidden="true" />}
            </button>
            <input
              type="text"
              value={input}
              maxLength={MAX_CHAT_INPUT_LENGTH}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t.chatbot.placeholder}
              aria-label="Ask JanSathi AI Assistant"
              className="flex-1 min-w-0 px-3 py-2 text-sm rounded-[10px] border border-[#E2E8F0] dark:border-[#26384F] bg-[#F5F7FA] dark:bg-[#101B2B] text-[#243449] dark:text-[#F1F5F9] focus:outline-none focus:ring-2 focus:ring-[#168C83]"
            />
            <button
              type="submit"
              disabled={!input.trim() || loading}
              aria-label="Send message"
              className="p-2.5 rounded-[10px] bg-[#168C83] hover:bg-[#12776f] disabled:opacity-50 text-white transition-colors shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
            </button>
          </form>
        </section>
      )}
    </>
  );
};
