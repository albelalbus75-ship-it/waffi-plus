import {
  AccountEntity,
  Currency,
  DatabaseSnapshot,
  LedgerTransactionEntity,
  TransactionDirection,
  TransactionType,
} from '../../domain/model/types';
import {
  ALL_CURRENCIES,
  CURRENCY_CONFIGS,
  normalizeArabicDigits,
} from '../formatting/formatters';
import {
  calculateAccountBalancesByCurrency,
  calculateCurrencySummaries,
} from '../../domain/calculator/ledgerCalculator';
import { convertSpokenArabicNumbersToDigits } from './arabicSpeechHelper';
import { tryHandleErpAssistantQuery } from './waffiErpAssistant';
import {
  AssistantChatResponse,
  AssistantTransactionRef,
  AssistantVoucherRef,
  ProposedAssistantAction,
  normalizeArabicName,
} from './waffiAssistantService';

const CLARIFY_AMOUNT_AND_PERSON_MESSAGE = 'كم المبلغ بالضبط؟ ومن هو الشخص؟';

export interface LocalEngineResult {
  handled: boolean;
  response?: AssistantChatResponse;
  reason?:
    | 'statement'
    | 'voucher'
    | 'totals'
    | 'correction'
    | 'debt'
    | 'payment'
    | 'erp'
    | 'clarify';
}

function normalizeTextForMatching(input: string): string {
  return (input || '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

function normalizeDigitsAndSpoken(input: string): string {
  return convertSpokenArabicNumbersToDigits(normalizeArabicDigits(input)).trim();
}

function parseExactNumberToken(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim();
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const val = Number(cleaned);
  return Number.isFinite(val) && val > 0 ? val : null;
}

function currencyNameAr(currency: Currency): string {
  return CURRENCY_CONFIGS[currency]?.nameAr ?? 'ريال يمني';
}

function formatNum(value: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);
}

function detectExplicitCurrency(normalizedMessage: string): Currency | null {
  if (/(دولار|usd|\$)/i.test(normalizedMessage)) return Currency.USD;
  if (/(سعودي|سعودى|sar|ر\.س)/i.test(normalizedMessage)) return Currency.SAR;
  if (/(يمني|يمنى|yer|ر\.ي)/i.test(normalizedMessage)) return Currency.YER;
  return null;
}

function detectPaymentMethod(normalizedMessage: string): 'CASH' | 'TRANSFER' {
  if (/(تحويل|حواله|حوالة|بنك|محفظه|محفظة|كريمي|جيب|فلوسك)/i.test(normalizedMessage)) {
    return 'TRANSFER';
  }
  return 'CASH';
}

function findAccountInMessage(
  normalizedMessage: string,
  accounts: AccountEntity[]
): AccountEntity | null {
  const normMsg = normalizeTextForMatching(normalizedMessage);
  if (!normMsg || accounts.length === 0) return null;

  const active = accounts
    .filter((a) => !a.archived)
    .sort((a, b) => b.name.length - a.name.length);

  for (const acc of active) {
    const normAcc = normalizeTextForMatching(acc.name);
    if (!normAcc) continue;
    if (normMsg.includes(normAcc)) return acc;

    const firstWord = normAcc.split(' ')[0];
    if (
      firstWord &&
      firstWord.length >= 3 &&
      new RegExp(`(?:^|\\s|ل|ب|عن|من)${firstWord}(?:$|\\s|؟|\\?|،|,)`).test(normMsg)
    ) {
      return acc;
    }
  }
  return null;
}

function buildConfirmationText(params: {
  actionType: 'ADD_DEBT' | 'RECORD_PAYMENT' | 'EDIT_TRANSACTION';
  accountName: string;
  amount: number;
  currency: Currency;
  debtDirection?: 'FOR_ME' | 'ON_ME';
  paymentDirection?: 'IN' | 'OUT';
  sequenceNumber?: number;
  previousAmount?: number;
}): string {
  const formattedAmt = formatNum(params.amount);
  const currAr = currencyNameAr(params.currency);

  if (params.actionType === 'EDIT_TRANSACTION') {
    const prevStr =
      typeof params.previousAmount === 'number'
        ? ` (بدلاً من ${formatNum(params.previousAmount)} ${currAr})`
        : '';
    const refPart = params.sequenceNumber ? ` #${params.sequenceNumber}` : '';
    return [
      `تعديل القيد السابق${refPart}:`,
      `الشخص: ${params.accountName}`,
      `المبلغ الجديد: ${formattedAmt} ${currAr}${prevStr}`,
      `هل أعتمد التعديل؟ نعم / لا`,
    ].join('\n');
  }

  const typeLabel =
    params.actionType === 'ADD_DEBT'
      ? params.debtDirection === 'FOR_ME'
        ? 'دين لك (على العميل)'
        : 'دين عليك (للعميل)'
      : params.paymentDirection === 'IN'
      ? 'سداد مستلم (سند قبض)'
      : 'سداد مدفوع (سند صرف)';

  return [
    `الشخص: ${params.accountName}`,
    `النوع: ${typeLabel}`,
    `المبلغ: ${formattedAmt} ${currAr}`,
    `هل أأكد؟ نعم / لا`,
  ].join('\n');
}

function formatAccountBalanceSummary(
  account: AccountEntity,
  transactions: LedgerTransactionEntity[]
): string {
  const byCurr = calculateAccountBalancesByCurrency(account.id, transactions);
  const parts: string[] = [];

  for (const c of ALL_CURRENCIES) {
    const minor = byCurr[c] ?? 0;
    if (minor === 0) continue;
    const major = Number((Math.abs(minor) / 100).toFixed(2));
    const dir = minor > 0 ? 'عليه لك' : 'له عليك';
    parts.push(`${formatNum(major)} ${currencyNameAr(c)} (${dir})`);
  }

  if (parts.length === 0) {
    return `حساب ${account.name} مسدّد بالكامل (المتبقي 0).`;
  }
  return `ملخص حساب ${account.name}: المتبقي ${parts.join(' و ')}.`;
}

function analyzeCorrection(normalizedMessage: string): {
  isCorrection: boolean;
  intendedAmount: number | null;
  rejectedAmount: number | null;
  explicitNumbers: number[];
} {
  const allMatches = normalizedMessage.match(/\d[\d,]*(?:\.\d+)?/g) ?? [];
  const explicitNumbers = allMatches
    .map(parseExactNumberToken)
    .filter((n): n is number => n !== null);

  const correctionKeywordRegex =
    /(وليس|ليس|مو|مش|مب|غلط|خطأ|خطا|أقصد|اقصد|قصدت|صحح|تصحيح|عدّل|عدل|تعديل|بدل|بدلاً|بدلا|الصحيح|المفروض)/;
  const isCorrection = correctionKeywordRegex.test(normalizedMessage);

  // Pattern A: "5000 وليس 50"
  const mA = normalizedMessage.match(
    /(\d[\d,]*(?:\.\d+)?)\s*(?:ريال(?:\s+(?:يمني|سعودي))?|دولار|ر\.ي|ر\.س|\$)?\s*(?:و?\s*ليس|مش|مو|مب|بدل(?:اً|ا)?\s*(?:عن|من)?|لا)\s*(\d[\d,]*(?:\.\d+)?)/
  );
  if (mA) {
    return {
      isCorrection: true,
      intendedAmount: parseExactNumberToken(mA[1]),
      rejectedAmount: parseExactNumberToken(mA[2]),
      explicitNumbers,
    };
  }

  // Pattern B: "ليس 50 أقصد 5000"
  const mB = normalizedMessage.match(
    /(?:و?\s*ليس|مش|مو|مب|غلط|خطأ|خطا)\s*(\d[\d,]*(?:\.\d+)?)\s*(?:ريال(?:\s+(?:يمني|سعودي))?|دولار)?\s*(?:بل|أقصد|اقصد|الصحيح|المفروض|إنما|انما|،|,|\s)\s*(?:هو|هي)?\s*(\d[\d,]*(?:\.\d+)?)/
  );
  if (mB) {
    return {
      isCorrection: true,
      intendedAmount: parseExactNumberToken(mB[2]),
      rejectedAmount: parseExactNumberToken(mB[1]),
      explicitNumbers,
    };
  }

  // Pattern C: "أقصد 5000" / "صحح إلى 5000"
  const mC = normalizedMessage.match(
    /(?:أقصد|اقصد|قصدت|الصحيح|المفروض|صحح(?:ها|ه)?(?:\s+(?:إلى|الى|ل))?|عدّ?ل(?:ها|ه)?(?:\s+(?:إلى|الى|ل))?)\s*(?:هو|هي)?\s*(\d[\d,]*(?:\.\d+)?)/
  );
  if (mC) {
    return {
      isCorrection: true,
      intendedAmount: parseExactNumberToken(mC[1]),
      rejectedAmount: null,
      explicitNumbers,
    };
  }

  if (isCorrection && explicitNumbers.length === 1) {
    return {
      isCorrection: true,
      intendedAmount: explicitNumbers[0],
      rejectedAmount: null,
      explicitNumbers,
    };
  }

  return {
    isCorrection,
    intendedAmount: null,
    rejectedAmount: null,
    explicitNumbers,
  };
}

function getLatestVouchersFromSnapshot(snapshot: DatabaseSnapshot): AssistantVoucherRef[] {
  const activeTxMap = new Map(
    snapshot.ledger_transactions.filter((t) => !t.deletedAt).map((t) => [t.id, t])
  );
  const accountMap = new Map(snapshot.accounts.map((a) => [a.id, a]));
  const seenTxIds = new Set<string>();
  const list: AssistantVoucherRef[] = [];

  const sortedVouchers = [...(snapshot.vouchers ?? [])].sort(
    (a, b) => b.date.localeCompare(a.date) || b.sequenceNumber - a.sequenceNumber
  );

  for (const v of sortedVouchers) {
    if (!activeTxMap.has(v.transactionId)) continue;
    seenTxIds.add(v.transactionId);
    list.push({
      voucherId: v.id,
      voucherNumber: v.voucherNumber,
      sequenceNumber: v.sequenceNumber,
      voucherType: v.voucherType,
      transactionId: v.transactionId,
      accountId: v.accountId,
      accountName: v.accountName,
      amount: Number((v.amountMinor / 100).toFixed(2)),
      currency: v.currency,
      date: v.date,
      paymentMethod: v.paymentMethod,
    });
  }

  const legacyTxs = snapshot.ledger_transactions
    .filter(
      (t) =>
        !t.deletedAt &&
        !seenTxIds.has(t.id) &&
        (t.type === TransactionType.DEBT || t.type === TransactionType.PAYMENT)
    )
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  for (const tx of legacyTxs.slice(0, 30)) {
    const acc = tx.accountId ? accountMap.get(tx.accountId) : undefined;
    const voucherType: 'RECEIPT' | 'DISBURSEMENT' =
      tx.type === TransactionType.PAYMENT
        ? tx.direction === TransactionDirection.IN
          ? 'RECEIPT'
          : 'DISBURSEMENT'
        : tx.direction === TransactionDirection.ON_ME
        ? 'RECEIPT'
        : 'DISBURSEMENT';

    list.push({
      voucherId: `legacy_${tx.id}`,
      voucherNumber: `WF-${tx.sequenceNumber}`,
      sequenceNumber: tx.sequenceNumber,
      voucherType,
      transactionId: tx.id,
      accountId: tx.accountId,
      accountName: acc?.name ?? 'حركة عامة',
      amount: Number((tx.amountMinor / 100).toFixed(2)),
      currency: tx.currency,
      date: tx.occurredAt,
      paymentMethod: tx.paymentMethod ?? 'CASH',
    });
  }

  return list;
}

const PERSON_STOP_WORDS = new Set([
  'دين',
  'سداد',
  'سلف',
  'سلفه',
  'سلفة',
  'سلفني',
  'سلفت',
  'سجل',
  'اضف',
  'اضافة',
  'اضافه',
  'قيد',
  'مبلغ',
  'ريال',
  'يمني',
  'سعودي',
  'دولار',
  'نقد',
  'كاش',
  'تحويل',
  'حوالة',
  'حواله',
  'على',
  'علي',
  'عليه',
  'عنده',
  'عندي',
  'له',
  'لي',
  'من',
  'الى',
  'إلى',
  'عن',
  'في',
  'منه',
  'مني',
  'سدد',
  'سددت',
  'دفع',
  'دفعت',
  'وفى',
  'وفي',
  'وفت',
  'خلص',
  'خلصت',
  'يطلبني',
  'اطلب',
  'أطلب',
  'حساب',
  'كشف',
  'سند',
  'وصل',
  'جديد',
  'قديم',
  'اليوم',
  'امس',
  'أمس',
  'العميل',
  'شخص',
  'عميل',
  'فلان',
  'هذا',
  'هذه',
  'انا',
  'أنا',
  'هو',
  'هي',
]);

/**
 * Extracts a new customer name cleanly from explicit Arabic/Hadrami patterns
 * without ever guessing random words.
 */
function extractNewPersonName(normalizedMessage: string): string | null {
  // Remove numbers, currencies, and punctuation to inspect structural patterns
  const clean = normalizedMessage.replace(/[؟?!.,،]/g, ' ').replace(/\s+/g, ' ').trim();

  const patterns: RegExp[] = [
    // "علي دين 5000 لعثمان" or "سددت 2000 لعثمان" or "دين لـ عثمان"
    /(?:^|\s)ل(?:ـ|\s+)?([\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,})?)(?=\s|$|\d)/,
    // "من دين عثمان" or "من عثمان" or "على عثمان" or "عن عثمان"
    /(?:من\s+دين|على\s+دين|دين\s+على|دين\s+من|سلفني|سلفت|سلف|دفع\s+لي|سدد\s+لي|من|على|عند|لحساب)\s+([\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,})?)(?=\s|$|\d)/,
    // "عثمان عليه 5000" / "عثمان له 5000" / "عثمان سدد 5000" / "عثمان وفّى 500" / "عثمان يطلبني 5000"
    /^([\u0621-\u064A]{2,}(?:\s+[\u0621-\u064A]{2,})?)\s+(?:عليه|عنده|له|يطلبني|سدد|دفع|وفّ?ى|وفّ?ي|خلّ?ص|سلفني)/,
  ];

  for (const regex of patterns) {
    const match = clean.match(regex);
    if (!match?.[1]) continue;
    const rawCandidate = match[1].trim();
    const tokens = rawCandidate
      .split(/\s+/)
      .filter((t) => {
        const norm = normalizeTextForMatching(t);
        return norm.length >= 2 && !PERSON_STOP_WORDS.has(norm);
      });
    if (tokens.length > 0) {
      return tokens.slice(0, 2).join(' ');
    }
  }

  return null;
}

/**
 * Pure local accountant engine.
 * - Handles straightforward queries & structured Hadrami/Arabic commands directly from
 *   the local database with ZERO Gemini API calls.
 * - Also serves as the full "الوضع بدون ذكاء" (Offline Mode) engine when Gemini hits 429 limits.
 * - Strictly enforces NO number guessing and ALWAYS requires confirmation before saving.
 */
export function tryHandleMessageLocally(params: {
  rawMessage: string;
  snapshot: DatabaseSnapshot;
  lastSavedTransaction?: AssistantTransactionRef | null;
  pendingProposal?: ProposedAssistantAction | null;
  offlineMode?: boolean;
}): LocalEngineResult {
  const {
    rawMessage,
    snapshot,
    lastSavedTransaction = null,
    pendingProposal = null,
    offlineMode = false,
  } = params;

  const normalizedMessage = normalizeDigitsAndSpoken(rawMessage);
  const normAr = normalizeTextForMatching(normalizedMessage);
  const explicitCurrency = detectExplicitCurrency(normalizedMessage);
  const paymentMethod = detectPaymentMethod(normalizedMessage);
  const defaultCurrency = snapshot.app_settings.defaultCurrency;
  const correction = analyzeCorrection(normalizedMessage);
  const mentionedAccount = findAccountInMessage(normalizedMessage, snapshot.accounts);

  // ===========================================================================
  // 0. FULL ERP STORE & ACCOUNTING QUERIES (Inventory, Sales, Pricing, Currencies, Store Customers)
  // Runs cleanly 100% offline directly from erpStore + LedgerDatabase
  // ===========================================================================
  const erpResult = tryHandleErpAssistantQuery({
    rawMessage,
    normalizedMessage,
    snapshot,
  });
  if (erpResult.handled && erpResult.reply) {
    return {
      handled: true,
      reason: 'erp',
      response: {
        reply: erpResult.reply,
        proposedAction: null,
        proposedErpAction: erpResult.proposedErpAction ?? null,
        uiAction: null,
      },
    };
  }

  // ===========================================================================
  // 1. TOTAL DEBTS / PORTFOLIO SUMMARY ("كم مجموع ديوني؟", "كم لي وكم علي")
  // ===========================================================================
  const isTotalDebtsIntent =
    correction.explicitNumbers.length === 0 &&
    !mentionedAccount &&
    /(مجموع ديون|اجمالي ديون|كل ديون|كم ديون|كم مجموع الديون|كم لي وكم علي|كم علي وكم لي|ملخص الديون|ملخص حساباتي|ارصدتي|كم اجمالي)/.test(
      normAr
    );

  if (isTotalDebtsIntent) {
    const summaries = calculateCurrencySummaries(
      snapshot.accounts,
      snapshot.ledger_transactions,
      defaultCurrency
    );

    if (summaries.length === 0) {
      return {
        handled: true,
        reason: 'totals',
        response: {
          reply: 'دفترك نظيف حالياً يا غالي، ما في أي ديون مسجّلة بعد.',
          proposedAction: null,
          uiAction: null,
        },
      };
    }

    const lines = summaries.map((cs) => {
      const curr = currencyNameAr(cs.currency);
      const forMe = formatNum(Number((cs.totalForMeMinor / 100).toFixed(2)));
      const onMe = formatNum(Number((cs.totalOnMeMinor / 100).toFixed(2)));
      const netAbs = formatNum(Number((Math.abs(cs.netPositionMinor) / 100).toFixed(2)));
      const netSide =
        cs.netPositionMinor === 0 ? 'متوازن' : cs.netPositionMinor > 0 ? 'صافي لك' : 'صافي عليك';
      return `• ${curr}:\n  - لك عند الناس: ${forMe} ${curr}\n  - عليك للناس: ${onMe} ${curr}\n  - الصافي: ${netAbs} ${curr} (${netSide})`;
    });

    return {
      handled: true,
      reason: 'totals',
      response: {
        reply: `هذا ملخص ديونك الحالي يا غالي (كل عملة مستقلة):\n${lines.join('\n')}`,
        proposedAction: null,
        uiAction: null,
      },
    };
  }

  // ===========================================================================
  // 2. ACCOUNT STATEMENT / BALANCE INQUIRY ("اعرض كشف حساب عثمان", "كم حسابه")
  // ===========================================================================
  const isStatementIntent =
    correction.explicitNumbers.length === 0 &&
    /(كشف حساب|جهز كشف|اعرض كشف|اعرض حساب|حساب |كم حساب|كم باقي|باقي عليه|باقي له|كم عليه|كم له|رصيد )/.test(
      normAr
    ) &&
    !/(مجموع ديون|كل ديون|اجمالي ديون)/.test(normAr);

  if (isStatementIntent) {
    let targetAccount = mentionedAccount;
    if (!targetAccount && /(حسابه|عليه|له|باقي)/.test(normAr) && lastSavedTransaction?.accountId) {
      targetAccount =
        snapshot.accounts.find((a) => a.id === lastSavedTransaction.accountId && !a.archived) ??
        null;
    }

    if (targetAccount) {
      return {
        handled: true,
        reason: 'statement',
        response: {
          reply: `أبشر يا غالي، هذا كشف حساب ${targetAccount.name}:\n${formatAccountBalanceSummary(
            targetAccount,
            snapshot.ledger_transactions
          )}`,
          proposedAction: null,
          uiAction: {
            type: 'SHOW_STATEMENT',
            accountId: targetAccount.id,
            accountName: targetAccount.name,
            currency: explicitCurrency ?? undefined,
          },
        },
      };
    }

    if (offlineMode) {
      return {
        handled: true,
        reason: 'clarify',
        response: {
          reply: 'ما لقيت عميل بهذا الاسم في الدفتر. اكتب اسم العميل بالضبط عشان أجهّز لك كشف حسابه.',
          proposedAction: null,
          uiAction: null,
        },
      };
    }
  }

  // ===========================================================================
  // 3. SHOW VOUCHER ("اعرض السند", "اعرض سند عثمان", "وصل عثمان", "آخر سند")
  // ===========================================================================
  const isVoucherIntent =
    correction.explicitNumbers.length === 0 &&
    /(اعرض السند|اعرض سند|عرض السند|عرض سند|ارني السند|وريني السند|السند الاخير|اخر سند|اخر وصل|اعرض الوصل|اعرض وصل|سند قبض|سند صرف|وصل )/.test(
      normAr
    );

  if (isVoucherIntent) {
    const vouchers = getLatestVouchersFromSnapshot(snapshot);
    let matchedVoucher: AssistantVoucherRef | undefined;

    if (mentionedAccount) {
      matchedVoucher = vouchers.find((v) => v.accountId === mentionedAccount.id);
    } else if (lastSavedTransaction) {
      matchedVoucher =
        vouchers.find((v) => v.transactionId === lastSavedTransaction.transactionId) ?? vouchers[0];
    } else {
      matchedVoucher = vouchers[0];
    }

    if (matchedVoucher) {
      return {
        handled: true,
        reason: 'voucher',
        response: {
          reply: `تفضل يا غالي، هذا ${
            matchedVoucher.voucherType === 'RECEIPT' ? 'سند القبض' : 'سند الصرف'
          } رقم ${matchedVoucher.voucherNumber} للعميل ${matchedVoucher.accountName}:`,
          proposedAction: null,
          uiAction: {
            type: 'SHOW_VOUCHER',
            voucherId: matchedVoucher.voucherId,
            transactionId: matchedVoucher.transactionId,
            accountId: matchedVoucher.accountId,
            accountName: matchedVoucher.accountName,
          },
        },
      };
    }

    return {
      handled: true,
      reason: 'voucher',
      response: {
        reply: mentionedAccount
          ? `لا يوجد سند مسجّل حالياً لحساب ${mentionedAccount.name}.`
          : 'لا يوجد سند مسجّل حالياً، سجّل أي دين أو سداد وسأصدر لك السند تلقائياً.',
        proposedAction: null,
        uiAction: null,
      },
    };
  }

  // ===========================================================================
  // 4. NUMERIC CORRECTIONS ("5000 وليس 50", "أقصد 5000", "غلط")
  // ===========================================================================
  if (correction.isCorrection) {
    if (correction.intendedAmount === null && correction.explicitNumbers.length === 0) {
      return {
        handled: true,
        reason: 'correction',
        response: {
          reply:
            pendingProposal || lastSavedTransaction
              ? 'تمام يا غالي، ما سجّلنا شي. كم المبلغ الصحيح بالضبط؟'
              : CLARIFY_AMOUNT_AND_PERSON_MESSAGE,
          proposedAction: null,
          uiAction: null,
        },
      };
    }

    if (correction.intendedAmount !== null) {
      const correctedAmount = correction.intendedAmount;
      if (pendingProposal) {
        const updatedCurrency = explicitCurrency ?? pendingProposal.currency;
        const updated: ProposedAssistantAction = {
          ...pendingProposal,
          amount: correctedAmount,
          currency: updatedCurrency,
          accountName: mentionedAccount?.name ?? pendingProposal.accountName,
          matchedAccountId: mentionedAccount?.id ?? pendingProposal.matchedAccountId,
        };
        return {
          handled: true,
          reason: 'correction',
          response: {
            reply: buildConfirmationText({
              actionType: updated.actionType,
              accountName: updated.accountName,
              amount: updated.amount,
              currency: updated.currency,
              debtDirection: updated.debtDirection,
              paymentDirection: updated.paymentDirection,
              sequenceNumber: updated.sequenceNumber,
              previousAmount: updated.previousAmount,
            }),
            proposedAction: updated,
            uiAction: null,
          },
        };
      }

      if (lastSavedTransaction) {
        const updatedCurrency = explicitCurrency ?? lastSavedTransaction.currency;
        const editProposal: ProposedAssistantAction = {
          actionType: 'EDIT_TRANSACTION',
          editTransactionId: lastSavedTransaction.transactionId,
          sequenceNumber: lastSavedTransaction.sequenceNumber,
          previousAmount: lastSavedTransaction.amount,
          transactionType: lastSavedTransaction.type,
          occurredAt: lastSavedTransaction.occurredAt,
          accountName: lastSavedTransaction.accountName,
          matchedAccountId: lastSavedTransaction.accountId,
          amount: correctedAmount,
          currency: updatedCurrency,
          debtDirection: lastSavedTransaction.direction === 'FOR_ME' ? 'FOR_ME' : 'ON_ME',
          paymentDirection: lastSavedTransaction.direction === 'IN' ? 'IN' : 'OUT',
          paymentMethod,
          note: lastSavedTransaction.note || `تعديل قيد (${lastSavedTransaction.accountName})`,
        };
        return {
          handled: true,
          reason: 'correction',
          response: {
            reply: buildConfirmationText({
              actionType: 'EDIT_TRANSACTION',
              accountName: editProposal.accountName,
              amount: editProposal.amount,
              currency: editProposal.currency,
              sequenceNumber: editProposal.sequenceNumber,
              previousAmount: editProposal.previousAmount,
            }),
            proposedAction: editProposal,
            uiAction: null,
          },
        };
      }
    }
  }

  // ===========================================================================
  // 5. STRUCTURED HADRAMI / ARABIC DEBT & PAYMENT PARSER (ZERO GEMINI NEEDED!)
  // ===========================================================================
  const isPaymentIntent = /(سدد|سددت|سداد|دفع|دفعت|وفي|وفى|وفت|خلص|خلصت|استلمت|قبضت|سند قبض|سند صرف)/.test(
    normAr
  );
  const isDebtIntent =
    !isPaymentIntent &&
    /(دين|سلف|سلفني|سلفت|عليه|عنده|يطلبني|اطلب منه|لي عند|علي له|له عندي|له )/.test(normAr);

  if (isPaymentIntent || isDebtIntent) {
    // Only act locally if there is EXACTLY ONE unambiguous amount (never guess!)
    if (correction.explicitNumbers.length === 1) {
      const exactAmount = correction.explicitNumbers[0];
      const personName = mentionedAccount?.name ?? extractNewPersonName(normalizedMessage);

      if (personName) {
        const resolvedCurrency =
          explicitCurrency ?? mentionedAccount?.currency ?? defaultCurrency;

        if (isPaymentIntent) {
          // Determine direction: did user pay customer (OUT) or did customer pay user (IN)?
          const userPaid =
            /(سددت|دفعت|خلصت|اعطيت|عطيت|سند صرف|من دين |حولت ل|دفعت ل|سددت ل)/.test(normAr) &&
            !/(دفع لي|سدد لي|استلمت|قبضت|حول لي|سند قبض)/.test(normAr);
          const paymentDirection: 'IN' | 'OUT' = userPaid ? 'OUT' : 'IN';

          const proposal: ProposedAssistantAction = {
            actionType: 'RECORD_PAYMENT',
            accountName: personName,
            matchedAccountId: mentionedAccount?.id,
            amount: exactAmount,
            currency: resolvedCurrency,
            debtDirection: paymentDirection === 'IN' ? 'FOR_ME' : 'ON_ME',
            paymentDirection,
            paymentMethod,
            note:
              paymentDirection === 'IN'
                ? `سداد مستلم من ${personName}`
                : `سداد مدفوع إلى ${personName}`,
          };

          return {
            handled: true,
            reason: 'payment',
            response: {
              reply: buildConfirmationText({
                actionType: 'RECORD_PAYMENT',
                accountName: proposal.accountName,
                amount: proposal.amount,
                currency: proposal.currency,
                paymentDirection: proposal.paymentDirection,
              }),
              proposedAction: proposal,
              uiAction: null,
            },
          };
        }

        // Debt direction (Hadrami + Standard Arabic):
        // ON_ME (عليك / للعميل): "علي دين", "سلفني", "يطلبني", "له عندي", "عثمان له 5000", "دين لعثمان"
        // FOR_ME (لك / على العميل): "عليه", "عنده", "لي عنده", "اطلب منه", "سلفت", "دين على عثمان"
        const isOnMe =
          /(علي دين|عليّ دين|سلفني|يطلبني|له عندي|علي له|مطلوب مني|استلفت|تسلفت)/.test(normAr) ||
          (/(?:^|\s)له(?:\s|$)/.test(normAr) && !/(عليه|عنده|لي عند|اطلب منه|سلفت)/.test(normAr)) ||
          (/(?:دين|سلف)\s+\d[\d,]*(?:\.\d+)?(?:\s+\S+)?\s+ل[\u0621-\u064A]/.test(normAr) &&
            !/(عليه|عنده|سلفت|لي عند)/.test(normAr));

        const debtDirection: 'FOR_ME' | 'ON_ME' = isOnMe ? 'ON_ME' : 'FOR_ME';

        const proposal: ProposedAssistantAction = {
          actionType: 'ADD_DEBT',
          accountName: personName,
          matchedAccountId: mentionedAccount?.id,
          amount: exactAmount,
          currency: resolvedCurrency,
          debtDirection,
          paymentDirection: debtDirection === 'FOR_ME' ? 'OUT' : 'IN',
          paymentMethod,
          note:
            debtDirection === 'FOR_ME'
              ? `دين جديد على ${personName}`
              : `دين جديد لـ ${personName}`,
        };

        return {
          handled: true,
          reason: 'debt',
          response: {
            reply: buildConfirmationText({
              actionType: 'ADD_DEBT',
              accountName: proposal.accountName,
              amount: proposal.amount,
              currency: proposal.currency,
              debtDirection: proposal.debtDirection,
            }),
            proposedAction: proposal,
            uiAction: null,
          },
        };
      }
    }

    // In Offline Mode, if the user wrote a debt/payment intent missing amount or person, ask directly!
    if (offlineMode) {
      return {
        handled: true,
        reason: 'clarify',
        response: {
          reply: CLARIFY_AMOUNT_AND_PERSON_MESSAGE,
          proposedAction: null,
          uiAction: null,
        },
      };
    }
  }

  return { handled: false };
}
