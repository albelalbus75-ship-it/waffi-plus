import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  Headphones,
  Loader2,
  Mic,
  MicOff,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import {
  AssistantApiError,
  AssistantChatMessage,
  AssistantTransactionRef,
  ProposedAssistantAction,
  executeAssistantAction,
  fetchAssistantStatus,
  getLatestEditableTransaction,
  isShortAffirmativeArabicReply,
  isShortNegativeArabicReply,
  majorToMinorUnits,
  normalizeArabicName,
  sendWaffiAssistantMessage,
} from '../../core/assistant/waffiAssistantService';
import {
  ProposedErpAction,
  executeErpAssistantAction,
  transcribeAudioWithGemini,
} from '../../core/assistant/waffiErpAssistant';
import { tryHandleMessageLocally } from '../../core/assistant/localAccountantEngine';
import {
  BrowserSpeechRecognition,
  blobToBase64,
  convertSpokenArabicNumbersToDigits,
  getSpeechRecognitionConstructor,
  isMediaRecorderSupported,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  pickBestArabicVoice,
  pickSupportedAudioMimeType,
  prepareTextForArabicSpeech,
} from '../../core/assistant/arabicSpeechHelper';
import { CURRENCY_CONFIGS, formatMinorAmount } from '../../core/formatting/formatters';
import { calculateAccountBalancesByCurrency } from '../../domain/calculator/ledgerCalculator';
import { LedgerTransactionEntity } from '../../domain/model/types';
import { TransactionVoucherModal } from '../../core/voucher/TransactionVoucherModal';
import {
  InlineAccountStatementCard,
  InlineVoucherCard,
} from './AssistantAccountantCards';
import { useLedger } from '../../state/LedgerContext';

const QUICK_PROMPTS = [
  'كم قيمة المخزون كاملة؟',
  'كم بعت اليوم؟',
  'وش الأصناف اللي قربت تخلص؟',
  'من عليه أكبر دين؟',
];

const AUTO_VOICE_STORAGE_KEY = 'waffi_assistant_auto_voice';
const PENDING_QUEUE_STORAGE_KEY = 'waffi_assistant_pending_queue_v1';
const RETRY_WAIT_SECONDS = 20;
const MAX_429_FAILURES_BEFORE_OFFLINE = 3;
const BUSY_429_MESSAGE = 'انتظر ثواني، المساعد مضغوط شوي...';
const UNCLEAR_VOICE_MESSAGE = 'ما سمعتك واضح، ممكن تعيد؟';

interface QueuedAssistantRequest {
  id: string;
  text: string;
  createdAtIso: string;
}

function loadQueuedRequests(): QueuedAssistantRequest[] {
  try {
    const raw = localStorage.getItem(PENDING_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is QueuedAssistantRequest =>
        Boolean(item && typeof item.id === 'string' && typeof item.text === 'string')
    );
  } catch {
    return [];
  }
}

function createWelcomeMessage(): AssistantChatMessage {
  return {
    id: 'waffi_welcome',
    role: 'assistant',
    text: 'أهلاً بك يا غالي! أنا مساعد وفّي، أساعدك في المخزون، المبيعات، الأسعار، العملات، والديون بالكتابة أو بالصوت (حتى بدون إنترنت). وأي تعديل سعر أو سداد أعرض لك تفاصيله للتأكيد أولاً.',
    createdAtIso: new Date().toISOString(),
  };
}

interface WaffiAssistantWidgetProps {
  showFloatingTriggers: boolean;
  onOpenSupport: () => void;
  externalOpen?: boolean;
  onExternalOpenHandled?: () => void;
}

export const WaffiAssistantWidget: React.FC<WaffiAssistantWidgetProps> = ({
  showFloatingTriggers,
  onOpenSupport,
  externalOpen = false,
  onExternalOpenHandled,
}) => {
  const { snapshot, db, useCases, showToast, openAccountStatement } = useLedger();
  const lang = snapshot.app_settings.language;

  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<AssistantChatMessage[]>(() => [createWelcomeMessage()]);
  const [inputValue, setInputValue] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [statusChecked, setStatusChecked] = useState(false);
  const [isConfigured, setIsConfigured] = useState(true);
  const [statusMessage, setStatusMessage] = useState('');
  const [lastSavedTx, setLastSavedTx] = useState<AssistantTransactionRef | null>(null);
  const [activeVoucherModalTx, setActiveVoucherModalTx] = useState<LedgerTransactionEntity | null>(
    null
  );

  // Voice conversation states (Web Speech API — text only, zero audio recordings saved)
  const [isListening, setIsListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [pendingAutoSend, setPendingAutoSend] = useState(false);
  const [autoVoiceReply, setAutoVoiceReply] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AUTO_VOICE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);

  // 429 Auto-Retry, Temporary Offline ("الوضع بدون ذكاء") Mode, and Pending Queue
  const [retryState, setRetryState] = useState<{
    secondsLeft: number;
    attempt: number;
    messageText: string;
  } | null>(null);
  const [isOfflineMode, setIsOfflineMode] = useState(false);
  const [isTranscribingAudio, setIsTranscribingAudio] = useState(false);
  const [queuedRequests, setQueuedRequests] = useState<QueuedAssistantRequest[]>(() =>
    loadQueuedRequests()
  );
  const [isFlushingQueue, setIsFlushingQueue] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const autoSendTimerRef = useRef<number | null>(null);
  const retryIntervalRef = useRef<number | null>(null);
  const retryTimeoutRef = useRef<number | null>(null);
  const consecutive429Ref = useRef<number>(0);
  const finalTranscriptRef = useRef<string>('');
  const interimTranscriptRef = useRef<string>('');
  const bestConfidenceRef = useRef<number>(1);
  const hadSpeechErrorRef = useRef<boolean>(false);
  const manualStopRef = useRef<boolean>(false);
  const autoVoiceRef = useRef<boolean>(autoVoiceReply);
  const handleSendRef = useRef<(overrideText?: string) => Promise<void>>(async () => {});
  const isFlushingQueueRef = useRef<boolean>(false);

  useEffect(() => {
    try {
      localStorage.setItem(PENDING_QUEUE_STORAGE_KEY, JSON.stringify(queuedRequests));
    } catch {
      // ignore storage errors
    }
  }, [queuedRequests]);

  const clearRetryTimers = useCallback(() => {
    if (retryIntervalRef.current !== null) {
      window.clearInterval(retryIntervalRef.current);
      retryIntervalRef.current = null;
    }
    if (retryTimeoutRef.current !== null) {
      window.clearTimeout(retryTimeoutRef.current);
      retryTimeoutRef.current = null;
    }
    setRetryState(null);
  }, []);

  useEffect(() => {
    autoVoiceRef.current = autoVoiceReply;
    try {
      localStorage.setItem(AUTO_VOICE_STORAGE_KEY, String(autoVoiceReply));
    } catch {
      // ignore storage errors
    }
  }, [autoVoiceReply]);

  const clearAutoSendTimer = useCallback(() => {
    if (autoSendTimerRef.current !== null) {
      window.clearTimeout(autoSendTimerRef.current);
      autoSendTimerRef.current = null;
    }
    setPendingAutoSend(false);
  }, []);

  const stopSpeaking = useCallback(() => {
    if (isSpeechSynthesisSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore synthesis cancel errors
      }
    }
    setSpeakingMessageId(null);
  }, []);

  const speakArabicText = useCallback(
    (messageId: string, rawText: string) => {
      // If speechSynthesis is not supported in this browser/WebView, show text silently without any red error
      if (!isSpeechSynthesisSupported()) {
        return;
      }

      const cleaned = prepareTextForArabicSpeech(rawText);
      if (!cleaned) return;

      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(cleaned);
        utterance.lang = 'ar-SA';
        utterance.rate = 0.98;
        utterance.pitch = 1;

        const arabicVoice = pickBestArabicVoice();
        if (arabicVoice) {
          utterance.voice = arabicVoice;
          utterance.lang = arabicVoice.lang;
        }

        utterance.onstart = () => {
          setSpeakingMessageId(messageId);
        };
        utterance.onend = () => {
          setSpeakingMessageId((curr) => (curr === messageId ? null : curr));
        };
        utterance.onerror = () => {
          setSpeakingMessageId((curr) => (curr === messageId ? null : curr));
        };

        setSpeakingMessageId(messageId);
        window.speechSynthesis.speak(utterance);
      } catch {
        setSpeakingMessageId(null);
      }
    },
    []
  );

  const stopListening = useCallback(() => {
    manualStopRef.current = true;
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {
        // ignore stop errors
      }
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // ignore stop errors
      }
      return;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setIsListening(false);
  }, []);

  // Preload SpeechSynthesis voices when available
  useEffect(() => {
    if (!isSpeechSynthesisSupported()) return;
    const loadVoices = () => {
      window.speechSynthesis.getVoices();
    };
    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, []);

  // Cleanup voice resources when closing drawer or unmounting
  useEffect(() => {
    if (!isOpen) {
      clearAutoSendTimer();
      stopListening();
      stopSpeaking();
    }
  }, [isOpen, clearAutoSendTimer, stopListening, stopSpeaking]);

  useEffect(() => {
    return () => {
      clearAutoSendTimer();
      clearRetryTimers();
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
      stopSpeaking();
    };
  }, [clearAutoSendTimer, clearRetryTimers, stopSpeaking]);

  useEffect(() => {
    if (externalOpen) {
      setIsOpen(true);
      onExternalOpenHandled?.();
    }
  }, [externalOpen, onExternalOpenHandled]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    void fetchAssistantStatus().then((res) => {
      if (!active) return;
      setIsConfigured(res.configured);
      setStatusMessage(res.message);
      setStatusChecked(true);
    });
    return () => {
      active = false;
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isSending, isListening, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const activeAccountNamesNormalized = useMemo(() => {
    const map = new Map<string, string>();
    for (const acc of snapshot.accounts) {
      if (!acc.archived) {
        map.set(acc.id, acc.name);
        map.set(normalizeArabicName(acc.name), acc.name);
      }
    }
    return map;
  }, [snapshot.accounts]);

  const latestPendingActionMessage = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (
        m.role === 'assistant' &&
        (m.proposedAction || m.proposedErpAction) &&
        m.actionStatus === 'pending'
      ) {
        return m;
      }
    }
    return null;
  }, [messages]);

  const effectiveLastSavedTx = useMemo(() => {
    if (lastSavedTx) {
      const stillExists = snapshot.ledger_transactions.find(
        (t) => t.id === lastSavedTx.transactionId
      );
      if (stillExists) {
        return {
          ...lastSavedTx,
          amount: Number((stillExists.amountMinor / 100).toFixed(2)),
          currency: stillExists.currency,
        };
      }
    }
    return getLatestEditableTransaction(snapshot);
  }, [lastSavedTx, snapshot]);

  const pushUnclearVoiceReply = useCallback(() => {
    const msgId = `asst_unclear_${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      {
        id: msgId,
        role: 'assistant',
        text: UNCLEAR_VOICE_MESSAGE,
        createdAtIso: new Date().toISOString(),
      },
    ]);
    if (autoVoiceRef.current) {
      speakArabicText(msgId, UNCLEAR_VOICE_MESSAGE);
    }
  }, [speakArabicText]);

  const handleConfirmAction = (messageId: string, action: ProposedAssistantAction) => {
    try {
      const result = executeAssistantAction({
        action,
        useCases,
        db,
        snapshot,
        language: lang,
      });

      setLastSavedTx(result.savedTransactionRef);
      const doneMsgId = `asst_done_${Date.now()}`;

      setMessages((prev) => [
        ...prev.map((m) => (m.id === messageId ? { ...m, actionStatus: 'executed' as const } : m)),
        {
          id: doneMsgId,
          role: 'assistant',
          text: result.confirmationText,
          createdAtIso: new Date().toISOString(),
          uiAction: {
            type: 'SHOW_VOUCHER',
            voucherId: result.voucher?.id,
            transactionId: result.transactionId,
            accountId: result.accountId,
            accountName: result.accountName,
          },
        },
      ]);

      if (autoVoiceRef.current) {
        speakArabicText(doneMsgId, result.confirmationText);
      }

      showToast(
        action.actionType === 'EDIT_TRANSACTION'
          ? `تم تعديل القيد #${result.sequenceNumber} لحساب ${result.accountName}`
          : action.actionType === 'ADD_DEBT'
          ? `تمت إضافة الدين لحساب ${result.accountName} (#${result.sequenceNumber})`
          : `تم تسجيل السداد لحساب ${result.accountName} (#${result.sequenceNumber})`,
        'success'
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'تعذر تنفيذ العملية.';
      const errId = `asst_err_${Date.now()}`;
      const fullErr = `عفواً، لم أتمكن من حفظ الحركة: ${errMsg}`;
      setMessages((prev) => [
        ...prev,
        {
          id: errId,
          role: 'assistant',
          text: fullErr,
          createdAtIso: new Date().toISOString(),
          isError: true,
        },
      ]);
      if (autoVoiceRef.current) {
        speakArabicText(errId, fullErr);
      }
    }
  };

  const handleConfirmErpAction = (messageId: string, action: ProposedErpAction) => {
    try {
      const result = executeErpAssistantAction(action, snapshot.app_settings.businessName || 'المستخدم');
      const doneMsgId = `asst_erp_done_${Date.now()}`;
      setMessages((prev) => [
        ...prev.map((m) => (m.id === messageId ? { ...m, actionStatus: 'executed' as const } : m)),
        {
          id: doneMsgId,
          role: 'assistant',
          text: result.confirmationText,
          createdAtIso: new Date().toISOString(),
        },
      ]);
      if (autoVoiceRef.current) {
        speakArabicText(doneMsgId, result.confirmationText);
      }
      showToast(
        action.actionType === 'UPDATE_ITEM_PRICE'
          ? `تم تحديث سعر ${action.itemName}`
          : `تم تسجيل سداد العميل ${action.customerName}`,
        'success'
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'تعذر تنفيذ العملية.';
      const errId = `asst_err_${Date.now()}`;
      const fullErr = `عفواً، لم أتمكن من تنفيذ العملية: ${errMsg}`;
      setMessages((prev) => [
        ...prev,
        {
          id: errId,
          role: 'assistant',
          text: fullErr,
          createdAtIso: new Date().toISOString(),
          isError: true,
        },
      ]);
    }
  };

  const handleCancelAction = (messageId: string) => {
    const cancelId = `asst_cancel_${Date.now()}`;
    const cancelText = 'تمام يا غالي، تم الإلغاء وما سجّلنا شي.';
    setMessages((prev) => [
      ...prev.map((m) => (m.id === messageId ? { ...m, actionStatus: 'cancelled' as const } : m)),
      {
        id: cancelId,
        role: 'assistant',
        text: cancelText,
        createdAtIso: new Date().toISOString(),
      },
    ]);
    if (autoVoiceRef.current) {
      speakArabicText(cancelId, cancelText);
    }
  };

  const handleClearChat = () => {
    clearAutoSendTimer();
    clearRetryTimers();
    stopListening();
    stopSpeaking();
    setVoiceNotice(null);
    setMessages([createWelcomeMessage()]);
    setInputValue('');
    inputRef.current?.focus();
  };

  const latestContextRef = useRef({
    snapshot,
    messages,
    effectiveLastSavedTx,
    pendingProposal: latestPendingActionMessage?.proposedAction ?? null,
    queuedRequests,
    isOfflineMode,
  });

  latestContextRef.current = {
    snapshot,
    messages,
    effectiveLastSavedTx,
    pendingProposal: latestPendingActionMessage?.proposedAction ?? null,
    queuedRequests,
    isOfflineMode,
  };

  const appendAssistantResponse = useCallback(
    (res: {
      reply: string;
      proposedAction: ProposedAssistantAction | null;
      proposedErpAction?: ProposedErpAction | null;
      uiAction: AssistantChatMessage['uiAction'];
    }, prefixNote?: string) => {
      const replyId = `asst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const fullReply = prefixNote ? `${prefixNote}\n${res.reply}` : res.reply;
      const hasProposal = Boolean(res.proposedAction || res.proposedErpAction);

      setMessages((prev) => {
        const updatedPrev = hasProposal
          ? prev.map((m) =>
              m.actionStatus === 'pending' ? { ...m, actionStatus: 'superseded' as const } : m
            )
          : prev;

        return [
          ...updatedPrev,
          {
            id: replyId,
            role: 'assistant',
            text: fullReply,
            createdAtIso: new Date().toISOString(),
            proposedAction: res.proposedAction,
            proposedErpAction: res.proposedErpAction ?? null,
            actionStatus: hasProposal ? 'pending' : undefined,
            uiAction: res.uiAction ?? null,
          },
        ];
      });

      if (autoVoiceRef.current) {
        speakArabicText(replyId, fullReply);
      }
    },
    [speakArabicText]
  );

  const enqueueRequestForGemini = useCallback((text: string) => {
    const item: QueuedAssistantRequest = {
      id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text,
      createdAtIso: new Date().toISOString(),
    };
    setQueuedRequests((prev) => [...prev, item]);
  }, []);

  const flushQueuedRequests = useCallback(
    async (manualTrigger = false) => {
      if (isFlushingQueueRef.current) return;
      const currentQueue = latestContextRef.current.queuedRequests;

      if (currentQueue.length === 0) {
        if (manualTrigger) {
          consecutive429Ref.current = 0;
          setIsOfflineMode(false);
          showToast('تمت إعادة تفعيل المساعد الذكي', 'success');
        }
        return;
      }

      isFlushingQueueRef.current = true;
      setIsFlushingQueue(true);

      try {
        const remaining = [...currentQueue];
        let recovered = false;

        while (remaining.length > 0) {
          const item = remaining[0];
          const ctx = latestContextRef.current;

          try {
            const historyPayload = ctx.messages
              .filter((m) => m.id !== 'waffi_welcome' && !m.isError && !m.isNotice)
              .slice(-8)
              .map((m) => ({ role: m.role, text: m.text }));

            const res = await sendWaffiAssistantMessage({
              message: item.text,
              history: historyPayload,
              snapshot: ctx.snapshot,
              lastSavedTransaction: ctx.effectiveLastSavedTx,
              pendingProposal: ctx.pendingProposal,
            });

            recovered = true;
            consecutive429Ref.current = 0;
            setIsOfflineMode(false);
            setIsConfigured(true);

            remaining.shift();
            setQueuedRequests([...remaining]);

            appendAssistantResponse(res, `رد على طلبك المحفوظ («${item.text}»):`);
          } catch (err) {
            if (err instanceof AssistantApiError && err.code === 'QUOTA_EXCEEDED') {
              if (manualTrigger && !recovered) {
                showToast('المساعد الذكي ما زال مضغوطاً، سنعيد المحاولة تلقائياً قريباً', 'info');
              }
              break;
            }
            // Non-429 failure: stop flushing for now and keep queue intact
            break;
          }
        }

        if (recovered && remaining.length === 0) {
          showToast('عاد المساعد الذكي وتم تنفيذ الطلبات المحفوظة', 'success');
        }
      } finally {
        isFlushingQueueRef.current = false;
        setIsFlushingQueue(false);
      }
    },
    [appendAssistantResponse, showToast]
  );

  // Automatic background check every 45s while Offline Mode or Queue is active
  useEffect(() => {
    if (!isOfflineMode && queuedRequests.length === 0) return;
    const intervalId = window.setInterval(() => {
      if (!isSending && !retryState) {
        void flushQueuedRequests(false);
      }
    }, 45000);
    return () => window.clearInterval(intervalId);
  }, [isOfflineMode, queuedRequests.length, isSending, retryState, flushQueuedRequests]);

  const sendToGeminiWithAutoRetry = useCallback(
    async (text: string, attemptNumber = 1): Promise<void> => {
      const ctx = latestContextRef.current;
      setIsSending(true);

      try {
        const historyPayload = ctx.messages
          .filter((m) => m.id !== 'waffi_welcome' && !m.isError && !m.isNotice)
          .slice(-8)
          .map((m) => ({
            role: m.role,
            text: m.text,
          }));

        const res = await sendWaffiAssistantMessage({
          message: text,
          history: historyPayload,
          snapshot: ctx.snapshot,
          lastSavedTransaction: ctx.effectiveLastSavedTx,
          pendingProposal: ctx.pendingProposal,
        });

        clearRetryTimers();
        consecutive429Ref.current = 0;
        setIsOfflineMode(false);
        setIsConfigured(true);

        appendAssistantResponse(res);

        // If Gemini succeeded and there were queued items, flush them too
        if (latestContextRef.current.queuedRequests.length > 0) {
          void flushQueuedRequests(false);
        }
      } catch (err) {
        const isQuota429 =
          (err instanceof AssistantApiError && err.code === 'QUOTA_EXCEEDED') ||
          (err instanceof Error && /429|QUOTA|مضغوط/.test(err.message));

        if (isQuota429) {
          consecutive429Ref.current += 1;
          const failureCount = consecutive429Ref.current;

          if (failureCount >= MAX_429_FAILURES_BEFORE_OFFLINE) {
            // 3 consecutive 429s -> Activate temporary Offline ("الوضع بدون ذكاء") Mode & queue this request
            clearRetryTimers();
            setIsOfflineMode(true);
            enqueueRequestForGemini(text);

            const offlineNoticeId = `asst_offline_${Date.now()}`;
            const offlineNoticeText =
              'تم تشغيل «الوضع بدون ذكاء» مؤقتاً لأن الخدمة مضغوطة حالياً.\n' +
              'تقدر تكمّل شغلك طبيعي (تسجيل دين، سداد، عرض كشف حساب، عرض سند) مباشرة من جهازك، وتم حفظ طلبك في قائمة الانتظار وسيتنفّذ تلقائياً فور عودة الخدمة.';

            setMessages((prev) => [
              ...prev,
              {
                id: offlineNoticeId,
                role: 'assistant',
                text: offlineNoticeText,
                createdAtIso: new Date().toISOString(),
                isNotice: true,
                isQueued: true,
              },
            ]);
            if (autoVoiceRef.current) {
              speakArabicText(offlineNoticeId, offlineNoticeText);
            }
            return;
          }

          // Failure 1 or 2 -> Friendly message + automatic 20-second retry without user clicking anything
          const waitSec =
            err instanceof AssistantApiError && err.retryAfterSeconds
              ? err.retryAfterSeconds
              : RETRY_WAIT_SECONDS;

          if (attemptNumber === 1) {
            setMessages((prev) => [
              ...prev,
              {
                id: `asst_busy_${Date.now()}`,
                role: 'assistant',
                text: `${BUSY_429_MESSAGE} سأعيد المحاولة تلقائياً خلال ${waitSec} ثانية بدون ما تضغط أي شي.`,
                createdAtIso: new Date().toISOString(),
                isNotice: true,
              },
            ]);
          }

          clearRetryTimers();
          let remaining = waitSec;
          setRetryState({ secondsLeft: remaining, attempt: failureCount, messageText: text });

          retryIntervalRef.current = window.setInterval(() => {
            remaining -= 1;
            if (remaining > 0) {
              setRetryState((curr) => (curr ? { ...curr, secondsLeft: remaining } : null));
            } else if (retryIntervalRef.current !== null) {
              window.clearInterval(retryIntervalRef.current);
              retryIntervalRef.current = null;
            }
          }, 1000);

          retryTimeoutRef.current = window.setTimeout(() => {
            clearRetryTimers();
            void sendToGeminiWithAutoRetry(text, attemptNumber + 1);
          }, waitSec * 1000);
          return;
        }

        // Non-429 errors (e.g., missing/invalid API key or network issue)
        const errText =
          err instanceof Error && err.message
            ? err.message
            : 'المساعد غير مفعل، أضف مفتاح Gemini في الإعدادات';
        if (errText.includes('المساعد غير مفعل') || errText.includes('غير صالح')) {
          setIsConfigured(false);
          setStatusMessage(errText);
        }
        setMessages((prev) => [
          ...prev,
          {
            id: `asst_err_${Date.now()}`,
            role: 'assistant',
            text: errText,
            createdAtIso: new Date().toISOString(),
            isError: true,
          },
        ]);
      } finally {
        setIsSending(false);
      }
    },
    [
      appendAssistantResponse,
      clearRetryTimers,
      enqueueRequestForGemini,
      flushQueuedRequests,
      speakArabicText,
    ]
  );

  const handleSend = async (overrideText?: string) => {
    clearAutoSendTimer();
    const rawText = (overrideText ?? inputValue).trim();
    if (!rawText || isSending) return;

    // Deterministically normalize spoken Arabic numbers (e.g. "خمسة آلاف" -> "5000", "خمسين" -> "50")
    const text = convertSpokenArabicNumbersToDigits(rawText);

    const userMsg: AssistantChatMessage = {
      id: `usr_${Date.now()}`,
      role: 'user',
      text,
      createdAtIso: new Date().toISOString(),
    };

    // Rule 2: ONLY record/edit after explicit "نعم" / "تأكيد" confirmation
    if (latestPendingActionMessage?.proposedAction || latestPendingActionMessage?.proposedErpAction) {
      if (isShortAffirmativeArabicReply(text)) {
        setInputValue('');
        setMessages((prev) => [...prev, userMsg]);
        if (latestPendingActionMessage.proposedErpAction) {
          handleConfirmErpAction(latestPendingActionMessage.id, latestPendingActionMessage.proposedErpAction);
        } else if (latestPendingActionMessage.proposedAction) {
          handleConfirmAction(latestPendingActionMessage.id, latestPendingActionMessage.proposedAction);
        }
        return;
      }
      if (isShortNegativeArabicReply(text)) {
        setInputValue('');
        setMessages((prev) => [...prev, userMsg]);
        handleCancelAction(latestPendingActionMessage.id);
        return;
      }
    }

    setInputValue('');
    setMessages((prev) => [...prev, userMsg]);

    // Step 1: Local-First Fast Path — handle statements, vouchers, totals, corrections,
    // and clear Hadrami debt/payment commands directly from local DB with ZERO Gemini calls!
    const localResult = tryHandleMessageLocally({
      rawMessage: text,
      snapshot,
      lastSavedTransaction: effectiveLastSavedTx,
      pendingProposal: latestPendingActionMessage?.proposedAction ?? null,
      offlineMode: isOfflineMode || (statusChecked && !isConfigured),
    });

    if (localResult.handled && localResult.response) {
      appendAssistantResponse(localResult.response);
      return;
    }

    // Step 2: Send to Gemini if configured & online, OR seamlessly answer in Offline Mode without blocking!
    if (isOfflineMode) {
      enqueueRequestForGemini(text);
      const queuedMsgId = `asst_queued_${Date.now()}`;
      const queuedMsgText =
        'المساعد يعمل الآن في الوضع المحلي (بدون الحاجة لإنترنت) — يمكنك السؤال عن المخزون، المبيعات، العملات، الديون، وتسجيل السداد وتعديل الأسعار مباشرة.';
      setMessages((prev) => [
        ...prev,
        {
          id: queuedMsgId,
          role: 'assistant',
          text: queuedMsgText,
          createdAtIso: new Date().toISOString(),
          isNotice: true,
          isQueued: true,
        },
      ]);
      if (autoVoiceRef.current) {
        speakArabicText(queuedMsgId, queuedMsgText);
      }
      return;
    }

    // Step 3: Complex conversational query -> Send to Gemini (with automatic Offline Mode fallback if unconfigured/offline)
    clearRetryTimers();
    await sendToGeminiWithAutoRetry(text, 1);
  };

  handleSendRef.current = handleSend;

  const startMediaRecorderFallback = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      inputRef.current?.focus();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const mimeType = pickSupportedAudioMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      audioChunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        setIsListening(false);
        mediaRecorderRef.current = null;
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((t) => t.stop());
          mediaStreamRef.current = null;
        }

        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];
        if (chunks.length === 0) return;

        const audioBlob = new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/webm' });
        if (audioBlob.size < 120) {
          pushUnclearVoiceReply();
          return;
        }

        setIsTranscribingAudio(true);
        try {
          const base64Audio = await blobToBase64(audioBlob);
          const result = await transcribeAudioWithGemini({
            base64Audio,
            mimeType: audioBlob.type || 'audio/webm',
          });

          if (!result.ok) {
            setVoiceNotice(result.message);
            return;
          }

          setInputValue(result.text);
          setPendingAutoSend(true);
          autoSendTimerRef.current = window.setTimeout(() => {
            autoSendTimerRef.current = null;
            setPendingAutoSend(false);
            void handleSendRef.current(result.text);
          }, 800);
        } catch (err) {
          console.log('[Waffi Voice] MediaRecorder transcription error:', err);
          setVoiceNotice('تعذر معالجة التسجيل الصوتي، يمكنك الكتابة مباشرة.');
        } finally {
          setIsTranscribingAudio(false);
        }
      };

      recorder.start();
      setIsListening(true);
      setVoiceNotice(null);
    } catch {
      setIsListening(false);
      setVoiceNotice('يرجى السماح بإذن الميكروفون لاستخدام التسجيل الصوتي.');
    }
  };

  const startVoiceListening = async () => {
    clearAutoSendTimer();
    stopSpeaking();
    setVoiceNotice(null);

    if (isListening) {
      stopListening();
      return;
    }

    // Request microphone permission first cleanly
    if (navigator.mediaDevices?.getUserMedia) {
      try {
        const tempStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        tempStream.getTracks().forEach((track) => track.stop());
      } catch {
        setVoiceNotice('يرجى السماح بإذن الميكروفون من إعدادات التطبيق لاستخدام الصوت.');
        return;
      }
    }

    // 1) Fast native SpeechRecognition when supported; 2) MediaRecorder + Gemini audio fallback (e.g. Android WebView)
    if (!isSpeechRecognitionSupported()) {
      if (isMediaRecorderSupported()) {
        await startMediaRecorderFallback();
      } else {
        inputRef.current?.focus();
      }
      return;
    }

    const SpeechRecognitionCtor = getSpeechRecognitionConstructor();
    if (!SpeechRecognitionCtor) {
      if (isMediaRecorderSupported()) {
        await startMediaRecorderFallback();
      }
      return;
    }

    try {
      const recognition = new SpeechRecognitionCtor();
      recognition.lang = 'ar-SA';
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      finalTranscriptRef.current = '';
      interimTranscriptRef.current = '';
      bestConfidenceRef.current = 1;
      hadSpeechErrorRef.current = false;
      manualStopRef.current = false;

      recognition.onstart = () => {
        setIsListening(true);
        setVoiceNotice(null);
      };

      recognition.onresult = (event) => {
        let finalText = '';
        let interimText = '';
        let minConfidence = 1;

        for (let i = 0; i < event.results.length; i++) {
          const result = event.results[i];
          const alt = result[0];
          if (!alt) continue;
          if (result.isFinal) {
            finalText += `${alt.transcript} `;
            if (typeof alt.confidence === 'number' && alt.confidence > 0) {
              minConfidence = Math.min(minConfidence, alt.confidence);
            }
          } else {
            interimText += alt.transcript;
          }
        }

        finalTranscriptRef.current = finalText.trim();
        interimTranscriptRef.current = interimText.trim();
        bestConfidenceRef.current = minConfidence;

        const combined = [finalTranscriptRef.current, interimTranscriptRef.current]
          .filter(Boolean)
          .join(' ')
          .trim();

        if (combined) {
          setInputValue(convertSpokenArabicNumbersToDigits(combined));
        }
      };

      recognition.onnomatch = () => {
        hadSpeechErrorRef.current = true;
        pushUnclearVoiceReply();
      };

      recognition.onerror = (event) => {
        hadSpeechErrorRef.current = true;
        setIsListening(false);
        const code = event.error;
        if (code === 'not-allowed') {
          setVoiceNotice('تم رفض إذن الميكروفون. اسمح بالوصول للميكروفون من الإعدادات.');
        } else if (code === 'audio-capture') {
          setVoiceNotice('لم يتم العثور على ميكروفون متصل بجهازك.');
        } else if ((code === 'service-not-allowed' || code === 'language-not-supported' || code === 'network') && isMediaRecorderSupported()) {
          // Fallback transparently to MediaRecorder + Gemini audio transcription
          void startMediaRecorderFallback();
        } else if (code === 'no-speech' || code === 'nomatch') {
          pushUnclearVoiceReply();
        } else if (code !== 'aborted') {
          pushUnclearVoiceReply();
        }
      };

      recognition.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;

        if (hadSpeechErrorRef.current) return;

        const rawCaptured = (finalTranscriptRef.current || interimTranscriptRef.current).trim();
        if (!rawCaptured) {
          if (!manualStopRef.current) {
            pushUnclearVoiceReply();
          }
          return;
        }

        if (bestConfidenceRef.current > 0 && bestConfidenceRef.current < 0.28) {
          setInputValue('');
          pushUnclearVoiceReply();
          return;
        }

        const convertedText = convertSpokenArabicNumbersToDigits(rawCaptured);
        setInputValue(convertedText);
        setPendingAutoSend(true);

        autoSendTimerRef.current = window.setTimeout(() => {
          autoSendTimerRef.current = null;
          setPendingAutoSend(false);
          void handleSendRef.current(convertedText);
        }, 750);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListening(false);
      if (isMediaRecorderSupported()) {
        await startMediaRecorderFallback();
      }
    }
  };

  const renderProposedErpActionCard = (msg: AssistantChatMessage) => {
    const action = msg.proposedErpAction;
    if (!action) return null;

    const isPrice = action.actionType === 'UPDATE_ITEM_PRICE';
    const title = isPrice ? 'تأكيد تعديل سعر صنف' : 'تأكيد تسجيل سداد عميل';

    return (
      <div className="mt-2.5 p-3 rounded-xl bg-[#F3F8F5] dark:bg-slate-800/90 border border-[#C9A227]/70 text-slate-900 dark:text-slate-100 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-extrabold text-[#0B3D2E] dark:text-[#C9A227] flex items-center gap-1">
            {isPrice ? <Edit3 className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
            {title}
          </span>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#0B3D2E] text-[#C9A227]">
            {isPrice ? 'تحديث تسعيرة' : 'سداد عميل'}
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900/80 p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-700 space-y-1.5 text-xs">
          {isPrice ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">الصنف:</span>
                <span className="font-bold">{action.itemName}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">السعر الحالي:</span>
                <span className="font-num font-semibold text-slate-600">
                  {formatMinorAmount(action.currentPriceMinor, action.currency, lang)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                <span className="text-slate-500">السعر الجديد:</span>
                <span className="font-num font-extrabold text-sm text-[#0B3D2E] dark:text-[#C9A227]">
                  {formatMinorAmount(action.newPriceMinor, action.currency, lang)}
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">العميل:</span>
                <span className="font-bold">{action.customerName}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">الدين الحالي:</span>
                <span className="font-num font-semibold text-rose-600">
                  {formatMinorAmount(action.currentDebtMinor, action.customerCurrency, lang)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                <span className="text-slate-500">مبلغ السداد:</span>
                <span className="font-num font-extrabold text-sm text-[#0B3D2E] dark:text-[#C9A227]">
                  {formatMinorAmount(action.amountMinor, action.currency, lang)}
                </span>
              </div>
            </>
          )}
        </div>

        {msg.actionStatus === 'pending' && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-[#0B3D2E] dark:text-[#C9A227]">
              هل أأكد؟
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleConfirmErpAction(msg.id, action)}
                className="flex-1 min-h-[36px] px-3 py-1.5 rounded-xl bg-[#0B3D2E] hover:bg-[#082d22] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors border border-[#C9A227]/60"
              >
                <Check className="w-3.5 h-3.5 text-[#C9A227]" />
                <span>تأكيد</span>
              </button>
              <button
                type="button"
                onClick={() => handleCancelAction(msg.id)}
                className="min-h-[36px] px-4 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold border border-slate-200 dark:border-slate-700 cursor-pointer transition-colors"
              >
                لا
              </button>
            </div>
          </div>
        )}

        {msg.actionStatus === 'executed' && (
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>تم التأكيد والتنفيذ بنجاح</span>
          </div>
        )}

        {msg.actionStatus === 'cancelled' && (
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            تم الإلغاء بدون تغيير
          </div>
        )}

        {msg.actionStatus === 'superseded' && (
          <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
            تم تحديث الاقتراح أدناه
          </div>
        )}
      </div>
    );
  };

  const renderProposedActionCard = (msg: AssistantChatMessage) => {
    const action = msg.proposedAction;
    if (!action) return null;

    const cfg = CURRENCY_CONFIGS[action.currency];
    const amountMinor = majorToMinorUnits(action.amount);
    const formattedAmount = formatMinorAmount(amountMinor, action.currency, lang);
    const formattedPreviousAmount =
      typeof action.previousAmount === 'number' && action.previousAmount > 0
        ? formatMinorAmount(majorToMinorUnits(action.previousAmount), action.currency, lang)
        : null;

    const existingMatch =
      (action.matchedAccountId && activeAccountNamesNormalized.get(action.matchedAccountId)) ||
      activeAccountNamesNormalized.get(normalizeArabicName(action.accountName));

    const isEdit = action.actionType === 'EDIT_TRANSACTION';
    const isDebt = action.actionType === 'ADD_DEBT';

    const cardHeading = isEdit
      ? `تعديل القيد السابق${action.sequenceNumber ? ` #${action.sequenceNumber}` : ''}`
      : 'بطاقة تأكيد قبل التسجيل';

    const typeLabel = isEdit
      ? action.transactionType === 'DEBT'
        ? 'تعديل دين'
        : 'تعديل سداد'
      : isDebt
      ? action.debtDirection === 'ON_ME'
        ? 'دين عليك'
        : 'دين لك'
      : action.paymentDirection === 'OUT'
      ? 'سداد'
      : 'سداد (مستلم)';

    return (
      <div className="mt-2.5 p-3 rounded-xl bg-[#F3F8F5] dark:bg-slate-800/90 border border-[#C9A227]/70 text-slate-900 dark:text-slate-100 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-extrabold text-[#0B3D2E] dark:text-[#C9A227] flex items-center gap-1">
            {isEdit ? <Edit3 className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
            {cardHeading}
          </span>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#0B3D2E] text-[#C9A227]">
            {typeLabel}
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900/80 p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-700 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400">الشخص:</span>
            <span className="font-bold text-slate-900 dark:text-slate-100 truncate">
              {existingMatch || action.accountName}
              {!isEdit && !existingMatch && (
                <span className="mr-1 text-[10px] font-normal text-emerald-700 dark:text-emerald-400">
                  (حساب جديد)
                </span>
              )}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400">النوع:</span>
            <span className="font-bold text-slate-800 dark:text-slate-200">{typeLabel}</span>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400">
              {isEdit ? 'المبلغ الجديد:' : 'المبلغ:'}
            </span>
            <div className="text-left">
              <div className="font-num font-extrabold text-sm text-[#0B3D2E] dark:text-[#C9A227]">
                {formattedAmount}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                {cfg.nameAr}
                {isEdit && formattedPreviousAmount ? ` • بدلاً من ${formattedPreviousAmount}` : ''}
              </div>
            </div>
          </div>
        </div>

        {msg.actionStatus === 'pending' && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-[#0B3D2E] dark:text-[#C9A227]">
              {isEdit ? 'هل أعتمد التعديل؟' : 'هل أسجل؟'}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleConfirmAction(msg.id, action)}
                className="flex-1 min-h-[36px] px-3 py-1.5 rounded-xl bg-[#0B3D2E] hover:bg-[#082d22] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors border border-[#C9A227]/60"
              >
                <Check className="w-3.5 h-3.5 text-[#C9A227]" />
                <span>{isEdit ? 'نعم، اعتمد التعديل' : 'نعم، سجّل'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleCancelAction(msg.id)}
                className="min-h-[36px] px-4 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold border border-slate-200 dark:border-slate-700 cursor-pointer transition-colors"
              >
                لا
              </button>
            </div>
          </div>
        )}

        {msg.actionStatus === 'executed' && (
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{isEdit ? 'تم تعديل القيد في دفتر وفّي بنجاح' : 'تم الحفظ في دفتر وفّي بنجاح'}</span>
          </div>
        )}

        {msg.actionStatus === 'cancelled' && (
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            تم الإلغاء بدون تسجيل
          </div>
        )}

        {msg.actionStatus === 'superseded' && (
          <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
            تم تحديث الاقتراح أدناه
          </div>
        )}
      </div>
    );
  };

  const renderUiActionCard = (msg: AssistantChatMessage) => {
    const uiAction = msg.uiAction;
    if (!uiAction) return null;

    if (uiAction.type === 'SHOW_STATEMENT') {
      const targetAccount =
        (uiAction.accountId
          ? snapshot.accounts.find((a) => a.id === uiAction.accountId)
          : undefined) ||
        (uiAction.accountName
          ? snapshot.accounts.find((a) => {
              const normA = normalizeArabicName(a.name);
              const normQ = normalizeArabicName(uiAction.accountName || '');
              return (
                normA === normQ ||
                (normQ.length >= 2 && (normA.includes(normQ) || normQ.includes(normA)))
              );
            })
          : undefined);

      if (!targetAccount) return null;

      return (
        <InlineAccountStatementCard
          account={targetAccount}
          transactions={snapshot.ledger_transactions}
          currencyFilter={uiAction.currency}
          language={lang}
          onOpenFullStatement={(accId) => {
            setIsOpen(false);
            openAccountStatement(accId);
          }}
        />
      );
    }

    if (uiAction.type === 'SHOW_VOUCHER') {
      const vouchers = snapshot.vouchers ?? [];
      const matchedVoucher =
        (uiAction.voucherId ? vouchers.find((v) => v.id === uiAction.voucherId) : undefined) ||
        (uiAction.transactionId
          ? vouchers.find((v) => v.transactionId === uiAction.transactionId)
          : undefined) ||
        (uiAction.accountId
          ? vouchers.find((v) => v.accountId === uiAction.accountId)
          : undefined) ||
        (uiAction.accountName
          ? vouchers.find((v) => {
              const normA = normalizeArabicName(v.accountName);
              const normQ = normalizeArabicName(uiAction.accountName || '');
              return (
                normA === normQ ||
                (normQ.length >= 2 && (normA.includes(normQ) || normQ.includes(normA)))
              );
            })
          : undefined) ||
        vouchers[0];

      const txId = uiAction.transactionId || matchedVoucher?.transactionId;
      const matchedTx =
        (txId ? snapshot.ledger_transactions.find((t) => t.id === txId && !t.deletedAt) : undefined) ||
        (uiAction.accountId
          ? [...snapshot.ledger_transactions]
              .filter((t) => !t.deletedAt && t.accountId === uiAction.accountId)
              .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))[0]
          : undefined) ||
        [...snapshot.ledger_transactions]
          .filter((t) => !t.deletedAt)
          .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))[0];

      if (!matchedTx) return null;

      const acc = matchedTx.accountId
        ? snapshot.accounts.find((a) => a.id === matchedTx.accountId)
        : undefined;
      const remainingMinor = acc
        ? calculateAccountBalancesByCurrency(acc.id, snapshot.ledger_transactions)[
            matchedTx.currency
          ] ?? 0
        : 0;

      return (
        <InlineVoucherCard
          transaction={matchedTx}
          voucher={matchedVoucher}
          account={acc}
          remainingBalanceMinor={remainingMinor}
          language={lang}
          onViewFullVoucher={() => setActiveVoucherModalTx(matchedTx)}
        />
      );
    }

    return null;
  };

  const activeModalVoucher = activeVoucherModalTx
    ? (snapshot.vouchers ?? []).find((v) => v.transactionId === activeVoucherModalTx.id)
    : undefined;
  const activeModalAccount = activeVoucherModalTx?.accountId
    ? snapshot.accounts.find((a) => a.id === activeVoucherModalTx.accountId)
    : undefined;
  const activeModalRemainingMinor =
    activeModalAccount && activeVoucherModalTx
      ? calculateAccountBalancesByCurrency(activeModalAccount.id, snapshot.ledger_transactions)[
          activeVoucherModalTx.currency
        ] ?? 0
      : 0;

  return (
    <>
      {/* Floating Action Buttons on Home Screen: مساعد وفّي beside التواصل والدعم */}
      {showFloatingTriggers && !isOpen && (
        <div
          dir="rtl"
          className="no-print fixed bottom-20 lg:bottom-6 left-4 sm:left-6 z-40 flex items-center gap-2"
        >
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            aria-label="مساعد وفّي"
            title="مساعد وفّي الذكي"
            className="h-12 px-4 rounded-2xl bg-[#0B3D2E] hover:bg-[#082d22] text-white border-2 border-[#C9A227] shadow-lg shadow-[#0B3D2E]/30 flex items-center gap-2 cursor-pointer transition-transform active:scale-95"
          >
            <span className="relative flex items-center justify-center">
              <Bot className="w-5 h-5 text-[#C9A227]" />
              <Sparkles className="w-3 h-3 text-white absolute -top-1.5 -right-1.5" />
            </span>
            <span className="text-xs font-extrabold whitespace-nowrap">مساعد وفّي</span>
          </button>

          <button
            type="button"
            onClick={onOpenSupport}
            aria-label="التواصل والدعم"
            title="التواصل والدعم"
            className="h-12 px-3.5 rounded-2xl bg-white/95 dark:bg-slate-900/95 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#0B3D2E] dark:text-[#C9A227] border border-[#C9A227]/70 shadow-lg flex items-center gap-1.5 cursor-pointer transition-transform active:scale-95"
          >
            <Headphones className="w-4 h-4 text-[#C9A227]" />
            <span className="text-xs font-bold hidden sm:inline whitespace-nowrap">
              التواصل والدعم
            </span>
          </button>
        </div>
      )}

      {/* Bottom Sheet Chat Drawer */}
      {isOpen && (
        <div
          dir="rtl"
          role="dialog"
          aria-modal="true"
          aria-label="مساعد وفّي"
          className="no-print fixed inset-0 z-50 flex flex-col justify-end bg-slate-950/60 backdrop-blur-xs"
          onClick={() => setIsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl mx-auto h-[86dvh] sm:h-[78dvh] bg-[#F4F7FB] dark:bg-slate-950 rounded-t-3xl border-t-2 border-x border-[#C9A227]/70 shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Drag Handle & Waffi Header */}
            <div className="bg-[#0B3D2E] text-white px-4 pt-2.5 pb-3 border-b-2 border-[#C9A227] shrink-0 space-y-2.5">
              <div className="w-10 h-1 rounded-full bg-white/30 mx-auto" />
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-white/10 border border-[#C9A227] flex items-center justify-center shrink-0">
                    <Bot className="w-5 h-5 text-[#C9A227]" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h2 className="text-sm sm:text-base font-extrabold text-white truncate">
                        مساعد وفّي
                      </h2>
                      <Sparkles className="w-3.5 h-3.5 text-[#C9A227] shrink-0" />
                    </div>
                    <p className="text-[11px] text-emerald-100/85 truncate">
                      مساعدك الذكي والصوتي للديون والحسابات
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleClearChat}
                    title="مسح المحادثة"
                    className="h-9 px-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-[#C9A227]" />
                    <span className="hidden sm:inline">مسح المحادثة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    aria-label="إغلاق مساعد وفّي"
                    className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Voice Reply Controls Bar: Auto Voice Reply Toggle + Stop Audio Button */}
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/15">
                <button
                  type="button"
                  onClick={() => {
                    if (!isSpeechSynthesisSupported()) {
                      return;
                    }
                    setAutoVoiceReply((prev) => {
                      const next = !prev;
                      if (!next) stopSpeaking();
                      return next;
                    });
                  }}
                  aria-pressed={autoVoiceReply}
                  className={`h-8 px-3 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors border ${
                    autoVoiceReply
                      ? 'bg-[#C9A227] text-[#0B3D2E] border-[#C9A227]'
                      : 'bg-white/10 hover:bg-white/20 text-white border-white/20'
                  }`}
                >
                  {autoVoiceReply ? (
                    <Volume2 className="w-3.5 h-3.5" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5 text-[#C9A227]" />
                  )}
                  <span>رد صوتي تلقائي</span>
                  <span className="text-[10px] opacity-85">
                    ({autoVoiceReply ? 'مفعّل' : 'متوقف'})
                  </span>
                </button>

                {speakingMessageId && (
                  <button
                    type="button"
                    onClick={stopSpeaking}
                    className="h-8 px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors border border-red-300/60"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    <span>إيقاف الصوت</span>
                  </button>
                )}
              </div>
            </div>

            {/* Missing API Key Warning Banner */}
            {statusChecked && !isConfigured && (
              <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800 flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200 shrink-0">
                <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>{statusMessage || 'المساعد غير مفعل، أضف مفتاح Gemini في الإعدادات'}</span>
              </div>
            )}

            {/* Friendly 429 Auto-Retry Countdown Banner (No scary red error) */}
            {retryState && (
              <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-300/70 dark:border-amber-800 flex items-center justify-between gap-2 text-xs font-bold text-amber-900 dark:text-amber-200 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 animate-pulse shrink-0" />
                  <span className="truncate">
                    {BUSY_429_MESSAGE} (إعادة المحاولة تلقائياً خلال {retryState.secondsLeft} ث)
                  </span>
                </div>
                <span className="text-[10.5px] font-extrabold text-amber-700 dark:text-amber-300 shrink-0">
                  محاولة {retryState.attempt}/{MAX_429_FAILURES_BEFORE_OFFLINE}
                </span>
              </div>
            )}

            {/* Temporary Offline ("الوضع بدون ذكاء") Mode + Pending Queue Banner */}
            {(isOfflineMode || queuedRequests.length > 0) && !retryState && (
              <div className="px-4 py-2.5 bg-[#F3F8F5] dark:bg-slate-900 border-b border-[#C9A227]/60 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <WifiOff className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227] shrink-0" />
                  <div className="min-w-0">
                    <div className="font-extrabold text-[#0B3D2E] dark:text-[#C9A227]">
                      {isOfflineMode
                        ? 'الوضع بدون ذكاء مفعّل مؤقتاً (تسجيل، سداد، كشف حساب، سندات جاهزة)'
                        : 'طلبات محفوظة في قائمة الانتظار'}
                    </div>
                    {queuedRequests.length > 0 && (
                      <div className="text-[11px] text-slate-600 dark:text-slate-300">
                        في قائمة الانتظار: {queuedRequests.length}{' '}
                        {queuedRequests.length === 1 ? 'طلب' : 'طلبات'} — سيتم تنفيذها فور عودة الخدمة
                      </div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isFlushingQueue}
                  onClick={() => void flushQueuedRequests(true)}
                  className="h-8 px-2.5 rounded-lg bg-[#0B3D2E] hover:bg-[#082d22] disabled:opacity-60 text-white text-[11px] font-bold inline-flex items-center gap-1.5 border border-[#C9A227]/70 cursor-pointer shrink-0 transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-[#C9A227] ${isFlushingQueue ? 'animate-spin' : ''}`} />
                  <span>{isFlushingQueue ? 'جارٍ التحديث...' : 'إعادة المحاولة الآن'}</span>
                </button>
              </div>
            )}

            {/* Voice Support / Permission Notice Banner */}
            {voiceNotice && (
              <div className="px-4 py-2 bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200 dark:border-rose-800 flex items-center justify-between gap-2 text-xs font-bold text-rose-800 dark:text-rose-200 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <MicOff className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span className="truncate">{voiceNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setVoiceNotice(null)}
                  aria-label="إغلاق التنبيه"
                  className="p-1 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900/50 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Chat Messages Stream (RTL: User on Right = justify-start, Assistant on Left = justify-end) */}
            <div className="flex-1 overflow-y-auto px-3.5 sm:px-5 py-4 space-y-3">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                const isMsgSpeaking = speakingMessageId === msg.id;

                return (
                  <div
                    key={msg.id}
                    className={`flex ${isUser ? 'justify-start' : 'justify-end'}`}
                  >
                    <div
                      className={`max-w-[88%] sm:max-w-[82%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed shadow-xs ${
                        isUser
                          ? 'bg-[#0B3D2E] text-white rounded-tr-sm border border-[#C9A227]/40'
                          : msg.isNotice
                          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-100 border border-[#C9A227]/60 rounded-tl-sm'
                          : msg.isError
                          ? 'bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200 border border-red-200 dark:border-red-800 rounded-tl-sm'
                          : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-[#C9A227]/35 rounded-tl-sm'
                      }`}
                    >
                      {!isUser && (
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <div className="flex items-center gap-1.5 text-[10.5px] font-extrabold text-[#0B3D2E] dark:text-[#C9A227]">
                            <Bot className="w-3.5 h-3.5" />
                            <span>مساعد وفّي</span>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              if (isMsgSpeaking) {
                                stopSpeaking();
                              } else {
                                speakArabicText(msg.id, msg.text);
                              }
                            }}
                            aria-label={isMsgSpeaking ? 'إيقاف الصوت' : 'قراءة الرد صوتياً'}
                            title={isMsgSpeaking ? 'إيقاف الصوت' : 'قراءة الرد صوتياً'}
                            className={`h-7 px-2 rounded-lg inline-flex items-center gap-1 text-[10.5px] font-bold cursor-pointer transition-colors ${
                              isMsgSpeaking
                                ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-300 dark:border-red-800'
                                : 'bg-[#F3F8F5] dark:bg-slate-800 text-[#0B3D2E] dark:text-[#C9A227] hover:bg-emerald-100/70 dark:hover:bg-slate-700 border border-[#C9A227]/40'
                            }`}
                          >
                            {isMsgSpeaking ? (
                              <>
                                <Square className="w-3 h-3 fill-current" />
                                <span>إيقاف</span>
                              </>
                            ) : (
                              <>
                                <Volume2 className="w-3.5 h-3.5" />
                                <span>استماع</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}

                      <div className="whitespace-pre-wrap break-words">{msg.text}</div>
                      {!isUser && renderProposedActionCard(msg)}
                      {!isUser && renderProposedErpActionCard(msg)}
                      {!isUser && renderUiActionCard(msg)}
                    </div>
                  </div>
                );
              })}

              {/* Quick Suggestions when conversation is fresh */}
              {messages.length === 1 && !isSending && (
                <div className="pt-1 flex flex-wrap gap-1.5 justify-end">
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void handleSend(prompt)}
                      className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-[#F3F8F5] dark:hover:bg-slate-800 text-[#0B3D2E] dark:text-[#C9A227] border border-[#C9A227]/50 text-xs font-bold cursor-pointer transition-colors"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              )}

              {/* Loading / Thinking Bubble on the Left */}
              {isSending && (
                <div className="flex justify-end">
                  <div className="rounded-2xl rounded-tl-sm px-4 py-2.5 bg-white dark:bg-slate-900 border border-[#C9A227]/35 text-xs text-slate-600 dark:text-slate-300 inline-flex items-center gap-2 shadow-xs">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0B3D2E] dark:text-[#C9A227]" />
                    <span>مساعد وفّي يجهّز الرد...</span>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Active Voice Listening Indicator with Animated Sound Waves */}
            {isListening && (
              <div className="px-4 py-2.5 bg-red-50 dark:bg-red-950/40 border-t border-red-200 dark:border-red-900 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  {/* Animated Sound Waves */}
                  <div className="flex items-center gap-1 h-6 shrink-0" aria-hidden="true">
                    <span
                      className="w-1 h-3 rounded-full bg-red-600 waffi-voice-bar"
                      style={{ animationDelay: '0ms' }}
                    />
                    <span
                      className="w-1 h-5 rounded-full bg-red-600 waffi-voice-bar"
                      style={{ animationDelay: '120ms' }}
                    />
                    <span
                      className="w-1 h-6 rounded-full bg-red-600 waffi-voice-bar"
                      style={{ animationDelay: '240ms' }}
                    />
                    <span
                      className="w-1 h-4 rounded-full bg-red-600 waffi-voice-bar"
                      style={{ animationDelay: '360ms' }}
                    />
                    <span
                      className="w-1 h-3 rounded-full bg-red-600 waffi-voice-bar"
                      style={{ animationDelay: '480ms' }}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-red-700 dark:text-red-300">
                      أسمعك... تكلم الآن
                    </div>
                    <div className="text-[10.5px] text-red-600/85 dark:text-red-400 truncate">
                      تحدّث بوضوح، وعند الانتهاء يظهر النص في مربع الكتابة
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={stopListening}
                  className="h-9 px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 shadow-xs"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>إيقاف التسجيل</span>
                </button>
              </div>
            )}

            {isTranscribingAudio && !isListening && (
              <div className="px-4 py-2 bg-[#F3F8F5] dark:bg-slate-900 border-t border-[#C9A227]/40 flex items-center gap-2 text-xs font-bold text-[#0B3D2E] dark:text-[#C9A227] shrink-0">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>جارٍ تحويل الصوت إلى نص عربي...</span>
              </div>
            )}

            {/* Brief Auto-Send Countdown Hint (clicking input cancels auto-send for manual editing) */}
            {pendingAutoSend && !isListening && (
              <div className="px-4 py-1.5 bg-[#F3F8F5] dark:bg-slate-900 border-t border-[#C9A227]/40 flex items-center justify-between gap-2 text-[11px] font-bold text-[#0B3D2E] dark:text-[#C9A227] shrink-0">
                <span>جارٍ إرسال النص تلقائياً... يمكنك النقر للتعديل</span>
                <button
                  type="button"
                  onClick={() => {
                    clearAutoSendTimer();
                    inputRef.current?.focus();
                  }}
                  className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-[#C9A227]/50 text-[#0B3D2E] dark:text-[#C9A227] cursor-pointer"
                >
                  تعديل النص
                </button>
              </div>
            )}

            {/* Bottom Input Composer with Large Prominent Microphone Button beside Send */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
              className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 shrink-0"
            >
              <input
                ref={inputRef}
                type="text"
                dir="rtl"
                value={inputValue}
                onFocus={() => {
                  if (pendingAutoSend) clearAutoSendTimer();
                }}
                onChange={(e) => {
                  if (pendingAutoSend) clearAutoSendTimer();
                  setInputValue(e.target.value);
                }}
                disabled={isSending}
                placeholder={
                  isListening
                    ? 'أسمعك... تكلم الآن'
                    : isTranscribingAudio
                    ? 'جارٍ تحويل الصوت لنص...'
                    : 'اكتب أو اضغط الميكروفون وتحدث...'
                }
                className="flex-1 min-h-[46px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0B3D2E] dark:focus:border-[#C9A227]"
              />

              {/* Prominent Microphone Button (Red while recording) */}
              <button
                type="button"
                onClick={() => void startVoiceListening()}
                disabled={isSending || isTranscribingAudio}
                aria-label={isListening ? 'أسمعك... تكلم الآن — اضغط للإيقاف' : 'التحدث بالميكروفون'}
                title={isListening ? 'أسمعك... تكلم الآن' : 'تحدث بالصوت'}
                className={`min-w-[54px] min-h-[48px] px-3.5 rounded-xl flex items-center justify-center gap-1.5 text-xs font-extrabold cursor-pointer transition-all shrink-0 border-2 ${
                  isListening
                    ? 'bg-red-600 hover:bg-red-700 text-white border-red-300 shadow-md shadow-red-600/35 animate-pulse'
                    : 'bg-[#F3F8F5] dark:bg-slate-800 hover:bg-[#0B3D2E] hover:text-white text-[#0B3D2E] dark:text-[#C9A227] border-[#C9A227]'
                }`}
              >
                <Mic className="w-5 h-5" />
                {isListening && <span className="hidden sm:inline">أسمعك... تكلم الآن</span>}
              </button>

              {/* Send Button */}
              <button
                type="submit"
                disabled={!inputValue.trim() || isSending}
                aria-label="إرسال"
                className="min-w-[46px] min-h-[46px] px-3.5 rounded-xl bg-[#0B3D2E] hover:bg-[#082d22] disabled:opacity-50 text-white border border-[#C9A227]/70 flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer transition-colors shrink-0"
              >
                <Send className="w-4 h-4 text-[#C9A227]" />
                <span className="hidden sm:inline">إرسال</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Full Official QR Voucher Modal launched from Assistant Chat */}
      <TransactionVoucherModal
        transaction={activeVoucherModalTx}
        voucher={activeModalVoucher}
        account={activeModalAccount}
        remainingBalanceMinor={activeModalRemainingMinor}
        language={lang}
        onClose={() => setActiveVoucherModalTx(null)}
      />
    </>
  );
};
