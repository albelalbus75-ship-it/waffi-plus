import {
  Currency,
  DatabaseSnapshot,
  Language,
} from '../../domain/model/types';
import {
  ErpInvoice,
  ErpParty,
  ErpSnapshot,
  InventoryItem,
  LOW_STOCK_THRESHOLD,
} from '../../domain/model/erpTypes';
import {
  getErpSnapshot,
  recordCustomerPayment,
  saveInventoryItem,
} from '../../data/local/erpStore';
import {
  CURRENCY_CONFIGS,
  formatMinorAmount,
} from '../formatting/formatters';

const majorToMinor = (major: number): number => Math.round(major * 100);
const minorToMajor = (minor: number): number => Number((minor / 100).toFixed(2));
import { convertMinorBySettings, getItemPricingMinor } from '../erp/currencyUtils';
import { calculateAccountBalancesByCurrency } from '../../domain/calculator/ledgerCalculator';
import { getWaffiDesktopBridge } from '../sync/desktopSyncBridge';
import { convertSpokenArabicNumbersToDigits } from './arabicSpeechHelper';

export const GEMINI_API_KEY_STORAGE_KEY = 'gemini_api_key';
export const GEMINI_FLASH_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent';

export type GeminiTestStatus = 'connected' | 'invalid' | 'offline' | 'rate_limited' | 'error';

export interface GeminiConnectionTestResult {
  status: GeminiTestStatus;
  ok: boolean;
  message: string;
}

export type ProposedErpAction =
  | {
      actionType: 'UPDATE_ITEM_PRICE';
      itemId: string;
      itemName: string;
      priceTier: 'RETAIL' | 'WHOLESALE' | 'SPECIAL' | 'PURCHASE';
      currentPriceMinor: number;
      newPriceMinor: number;
      currency: Currency;
      note?: string;
    }
  | {
      actionType: 'RECORD_ERP_CUSTOMER_PAYMENT';
      customerId: string;
      customerName: string;
      amountMinor: number;
      currency: Currency;
      currentDebtMinor: number;
      customerCurrency: Currency;
      note?: string;
    };

export interface ErpAssistantExecutionResult {
  confirmationText: string;
  itemName?: string;
  customerName?: string;
}

export function getStoredGeminiApiKey(): string {
  try {
    return (localStorage.getItem(GEMINI_API_KEY_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export async function hydrateGeminiApiKeyFromDesktop(): Promise<string> {
  const localKey = getStoredGeminiApiKey();
  if (localKey) return localKey;

  const bridge = getWaffiDesktopBridge();
  if (!bridge?.loadGeminiApiKey) return '';

  try {
    const res = await bridge.loadGeminiApiKey();
    const key = (res?.key || '').trim();
    if (key) {
      try {
        localStorage.setItem(GEMINI_API_KEY_STORAGE_KEY, key);
      } catch {
        // ignore storage errors
      }
      return key;
    }
  } catch (err) {
    console.log('[Waffi Assistant] loadGeminiApiKey desktop fallback:', err);
  }
  return '';
}

export async function saveGeminiApiKey(rawKey: string): Promise<{ ok: boolean; error?: string }> {
  const cleanKey = (rawKey || '').trim();
  try {
    if (cleanKey) {
      localStorage.setItem(GEMINI_API_KEY_STORAGE_KEY, cleanKey);
    } else {
      localStorage.removeItem(GEMINI_API_KEY_STORAGE_KEY);
    }
  } catch (err) {
    console.log('[Waffi Assistant] localStorage save key error:', err);
  }

  const bridge = getWaffiDesktopBridge();
  if (bridge?.saveGeminiApiKey) {
    try {
      const res = await bridge.saveGeminiApiKey(cleanKey);
      if (!res?.ok) {
        return { ok: false, error: res?.error || 'تعذر حفظ المفتاح في الملف المحلي' };
      }
    } catch (err) {
      console.log('[Waffi Assistant] desktop saveGeminiApiKey error:', err);
      return { ok: false, error: 'تعذر حفظ المفتاح في الملف المحلي' };
    }
  }

  return { ok: true };
}

export async function testGeminiApiConnection(rawKey?: string): Promise<GeminiConnectionTestResult> {
  const key = (rawKey ?? (await hydrateGeminiApiKeyFromDesktop())).trim();
  if (!key) {
    return {
      status: 'invalid',
      ok: false,
      message: 'المفتاح خاطئ، انسخ المفتاح من aistudio.google.com',
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      status: 'offline',
      ok: false,
      message: 'تحقق من الانترنت',
    };
  }

  try {
    const url = `${GEMINI_FLASH_ENDPOINT}?key=${encodeURIComponent(key)}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: 'مرحبا' }] }],
      }),
    });

    if (response.status === 200) {
      return {
        status: 'connected',
        ok: true,
        message: 'متصل ✅',
      };
    }

    if (response.status === 400 || response.status === 403 || response.status === 401) {
      return {
        status: 'invalid',
        ok: false,
        message: 'المفتاح خاطئ، انسخ المفتاح من aistudio.google.com',
      };
    }

    if (response.status === 429) {
      return {
        status: 'rate_limited',
        ok: true,
        message: 'متصل (الخدمة مضغوطة مؤقتاً 429)',
      };
    }

    return {
      status: 'error',
      ok: false,
      message: `فشل الاتصال بخدمة Gemini (رمز الاستجابة: ${response.status})`,
    };
  } catch (err) {
    console.log('[Waffi Assistant] testGeminiApiConnection error:', err);
    return {
      status: 'offline',
      ok: false,
      message: 'تحقق من الانترنت',
    };
  }
}

export async function transcribeAudioWithGemini(params: {
  base64Audio: string;
  mimeType: string;
}): Promise<{ ok: true; text: string } | { ok: false; message: string }> {
  const key = (await hydrateGeminiApiKeyFromDesktop()).trim();
  if (!key) {
    return {
      ok: false,
      message: 'لتفريغ الصوت في هذا الجهاز أضف مفتاح Gemini في الإعدادات > المساعد الذكي، أو استخدم الكتابة.',
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      message: 'تحقق من الانترنت لتفريغ التسجيل الصوتي، أو اكتب طلبك مباشرة.',
    };
  }

  try {
    const url = `${GEMINI_FLASH_ENDPOINT}?key=${encodeURIComponent(key)}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: 'حوّل هذا الصوت لنص عربي يمني بدقة. اكتب النص المنطوق فقط بدون علامات اقتباس أو أي إضافات.',
              },
              {
                inlineData: {
                  mimeType: params.mimeType || 'audio/webm',
                  data: params.base64Audio,
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
        },
      }),
    });

    if (response.status === 400 || response.status === 403) {
      return {
        ok: false,
        message: 'المفتاح خاطئ، انسخ المفتاح من aistudio.google.com',
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        message: `تعذر تفريغ الصوت حالياً (رمز ${response.status})، جرب الكتابة أو أعد المحاولة.`,
      };
    }

    const json = await response.json();
    const textPart = json?.candidates?.[0]?.content?.parts
      ?.map((p: { text?: string }) => p.text || '')
      .join(' ')
      .trim();

    if (!textPart) {
      return {
        ok: false,
        message: 'ما سمعتك واضح، ممكن تعيد؟',
      };
    }

    return {
      ok: true,
      text: convertSpokenArabicNumbersToDigits(textPart),
    };
  } catch (err) {
    console.log('[Waffi Assistant] transcribeAudioWithGemini error:', err);
    return {
      ok: false,
      message: 'تحقق من الانترنت لتفريغ التسجيل الصوتي.',
    };
  }
}

export function normalizeErpSearchText(input: string): string {
  return (input || '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[؟?!.,،:؛"'()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getTodayDateStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDaysAgoDateStr(days: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() - days);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatQty(val: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(val);
}

function formatCurrNum(minor: number, currency: Currency): string {
  return formatMinorAmount(minor, currency, Language.AR);
}

export function findBestMatchingInventoryItem(
  rawQuery: string,
  items: InventoryItem[]
): InventoryItem | null {
  const normQuery = normalizeErpSearchText(rawQuery);
  if (!normQuery || items.length === 0) return null;

  const active = items.filter((i) => !i.archived);
  const pool = active.length > 0 ? active : items;

  // 1. Exact full item name or barcode contained inside message
  const byLongestName = [...pool].sort((a, b) => b.name.length - a.name.length);
  for (const item of byLongestName) {
    const normItem = normalizeErpSearchText(item.name);
    if (normItem && normQuery.includes(normItem)) {
      return item;
    }
    if (item.barcode && normQuery.includes(item.barcode.trim().toLowerCase())) {
      return item;
    }
  }

  // 2. Token overlap scoring for natural queries ("كم باقي من آيفون 13؟" matching "آيفون 13 برو")
  const stopWords = new Set([
    'كم',
    'باقي',
    'من',
    'في',
    'سعر',
    'بكم',
    'الجمله',
    'جمله',
    'تجزئه',
    'خاص',
    'الصنف',
    'صنف',
    'غير',
    'عدل',
    'خلي',
    'اجعل',
    'الى',
    'ل',
    'هل',
    'عندنا',
    'معانا',
    'موجود',
    'بالمخزن',
    'المخزون',
    'وش',
    'ايش',
  ]);
  const queryTokens = normQuery
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !stopWords.has(t) && !/^\d{4,}$/.test(t));

  if (queryTokens.length === 0) return null;

  let bestItem: InventoryItem | null = null;
  let bestScore = 0;

  for (const item of pool) {
    const normItem = normalizeErpSearchText(item.name);
    const itemTokens = normItem.split(/\s+/).filter(Boolean);
    let score = 0;

    for (const qt of queryTokens) {
      if (itemTokens.some((it) => it === qt)) {
        score += 3;
      } else if (itemTokens.some((it) => it.includes(qt) || qt.includes(it))) {
        score += 1.5;
      }
    }

    if (score > bestScore && score >= 3) {
      bestScore = score;
      bestItem = item;
    }
  }

  return bestItem;
}

function findMatchingErpCustomer(
  rawQuery: string,
  customers: ErpParty[]
): ErpParty | null {
  const normMsg = normalizeErpSearchText(rawQuery);
  if (!normMsg || customers.length === 0) return null;

  const sorted = [...customers]
    .filter((c) => !c.archived)
    .sort((a, b) => b.name.length - a.name.length);

  for (const cust of sorted) {
    const normName = normalizeErpSearchText(cust.name);
    if (!normName) continue;
    if (normMsg.includes(normName)) return cust;
    const firstWord = normName.split(' ')[0];
    if (
      firstWord &&
      firstWord.length >= 3 &&
      new RegExp(`(?:^|\\s|ل|ب|عن|من)${firstWord}(?:$|\\s)`).test(normMsg)
    ) {
      return cust;
    }
  }
  return null;
}

function getActiveSaleInvoices(erp: ErpSnapshot): ErpInvoice[] {
  return erp.invoices.filter((inv) => inv.type === 'SALE' && inv.status !== 'CANCELLED');
}

export function tryHandleErpAssistantQuery(params: {
  rawMessage: string;
  normalizedMessage: string;
  snapshot: DatabaseSnapshot;
  erpSnapshot?: ErpSnapshot;
}): {
  handled: boolean;
  reply?: string;
  proposedErpAction?: ProposedErpAction | null;
} {
  const erp = params.erpSnapshot ?? getErpSnapshot();
  const norm = normalizeErpSearchText(params.normalizedMessage);
  const { currencySettings } = erp;
  const primaryCurr = currencySettings.primaryCurrency;

  // ---------------------------------------------------------------------------
  // A. CURRENCY QUERIES ("سعر صرف الدولار", "حوّل 100 دولار لليمني", "المبيعات بالدولار وبالسعودي")
  // ---------------------------------------------------------------------------
  const isSalesByForeignCurrencies =
    /(مبيعات|بعت)/.test(norm) && /(دولار|سعودي|بالعملات|عملات)/.test(norm);

  if (isSalesByForeignCurrencies) {
    const sales = getActiveSaleInvoices(erp);
    const totalInPrimary = sales.reduce(
      (sum, inv) => sum + convertMinorBySettings(inv.totalMinor, inv.currency, primaryCurr, currencySettings),
      0
    );
    const totalInUsd = convertMinorBySettings(totalInPrimary, primaryCurr, Currency.USD, currencySettings);
    const totalInSar = convertMinorBySettings(totalInPrimary, primaryCurr, Currency.SAR, currencySettings);

    const usdRate = currencySettings.exchangeRates[Currency.USD] || 1;
    const sarRate = currencySettings.exchangeRates[Currency.SAR] || 1;

    return {
      handled: true,
      reply: [
        `إجمالي المبيعات (${sales.length} فاتورة) حسب أسعار الصرف الحالية:`,
        `• بالعملة الرئيسية: ${formatCurrNum(totalInPrimary, primaryCurr)}`,
        `• بالدولار: ${formatCurrNum(totalInUsd, Currency.USD)} (سعر الصرف: 1$ = ${formatQty(usdRate)} ${CURRENCY_CONFIGS[primaryCurr].nameAr})`,
        `• بالريال السعودي: ${formatCurrNum(totalInSar, Currency.SAR)} (سعر الصرف: 1 ر.س = ${formatQty(sarRate)} ${CURRENCY_CONFIGS[primaryCurr].nameAr})`,
      ].join('\n'),
    };
  }

  const convertMatch = norm.match(
    /(?:حول|تحويل|كم يساوي|كم تساوي|صرف)\s+(\d[\d,]*(?:\.\d+)?)\s*(دولار|سعودي|يمني|usd|sar|yer|\$)?\s*(?:ل|الى|على|ب)?\s*(دولار|سعودي|يمني|usd|sar|yer)?/
  );
  const inlineConvertMatch = norm.match(
    /(\d[\d,]*(?:\.\d+)?)\s*(دولار|سعودي|يمني)\s*(?:ل|الى|ب|كم)\s*(?:دولار|سعودي|يمني)?/
  );
  const convHit = convertMatch || inlineConvertMatch;

  if (
    convHit &&
    /(حول|تحويل|كم يساوي|كم تساوي|صرف|باليمني|لليمني|للسعودي|بالسعودي|للدولار|بالدولار)/.test(norm)
  ) {
    const amountVal = Number((convHit[1] || '0').replace(/,/g, ''));
    if (Number.isFinite(amountVal) && amountVal > 0) {
      const parseCurrToken = (tok?: string): Currency | null => {
        if (!tok) return null;
        if (/دولار|usd|\$/.test(tok)) return Currency.USD;
        if (/سعودي|sar/.test(tok)) return Currency.SAR;
        if (/يمني|yer/.test(tok)) return Currency.YER;
        return null;
      };
      const fromCurr = parseCurrToken(convHit[2]) ?? Currency.USD;
      const toCurr =
        parseCurrToken(convHit[3]) ??
        (fromCurr === primaryCurr ? Currency.USD : primaryCurr);
      const minorIn = majorToMinor(amountVal);
      const minorOut = convertMinorBySettings(minorIn, fromCurr, toCurr, currencySettings);
      return {
        handled: true,
        reply: `تحويل ${formatQty(amountVal)} ${CURRENCY_CONFIGS[fromCurr].nameAr} = ${formatCurrNum(minorOut, toCurr)} (حسب آخر سعر صرف محفوظ).`,
      };
    }
  }

  if (
    /(سعر الصرف|سعر صرف|صرف الدولار|صرف السعودي|كم الدولار|كم السعودي)/.test(norm) &&
    !/كم سعر\s+\S+/.test(norm.replace(/سعر صرف|سعر الصرف/, ''))
  ) {
    const usdRate = currencySettings.exchangeRates[Currency.USD] || 1;
    const sarRate = currencySettings.exchangeRates[Currency.SAR] || 1;
    const primaryLabel = CURRENCY_CONFIGS[primaryCurr].nameAr;
    return {
      handled: true,
      reply: [
        `أسعار الصرف المحفوظة في الإعدادات (العملة الرئيسية: ${primaryLabel}):`,
        `• 1 دولار أمريكي = ${formatQty(usdRate)} ${primaryLabel}`,
        `• 1 ريال سعودي = ${formatQty(sarRate)} ${primaryLabel}`,
        `(يعمل 100% بدون إنترنت من آخر سعر صرف محفوظ)`,
      ].join('\n'),
    };
  }

  // ---------------------------------------------------------------------------
  // B. INVENTORY QUERIES ("خلصت", "قربت تخلص", "قيمة المخزون", "كم باقي من الصنف")
  // ---------------------------------------------------------------------------
  if (/(خلصت|انتهت|نفذت|نفدت|صفر في المخزون|كميته صفر)/.test(norm)) {
    const outItems = erp.items.filter((i) => !i.archived && i.quantity <= 0);
    if (outItems.length === 0) {
      return {
        handled: true,
        reply: 'ممتاز! لا توجد أي أصناف خلصت (كميتها صفر) في المخزون حالياً.',
      };
    }
    const listText = outItems
      .slice(0, 15)
      .map((i, idx) => `${idx + 1}. ${i.name} (المتبقي: 0 ${i.unit || 'حبة'})`)
      .join('\n');
    return {
      handled: true,
      reply: `الأصناف التي خلصت من المخزون (${outItems.length} صنف):\n${listText}`,
    };
  }

  if (/(قربت تخلص|قرب يخلص|توشك على الانتهاء|نواقص|اقل من 5|اقل من خمسه)/.test(norm)) {
    const lowItems = erp.items.filter(
      (i) => !i.archived && i.quantity > 0 && i.quantity < LOW_STOCK_THRESHOLD
    );
    const outCount = erp.items.filter((i) => !i.archived && i.quantity <= 0).length;

    if (lowItems.length === 0 && outCount === 0) {
      return {
        handled: true,
        reply: 'كل الأصناف متوفرة بكميات جيدة (أكثر من 5 حبات).',
      };
    }

    const lines = lowItems
      .slice(0, 15)
      .map((i, idx) => `${idx + 1}. ${i.name} — المتبقي: ${formatQty(i.quantity)} ${i.unit || 'حبة'}`);
    return {
      handled: true,
      reply: [
        `الأصناف التي قربت تخلص (أقل من ${LOW_STOCK_THRESHOLD}): ${lowItems.length} صنف${outCount > 0 ? ` (+ ${outCount} صنف مخلص)` : ''}`,
        ...lines,
      ].join('\n'),
    };
  }

  if (/(قيمه المخزون|قيمة المخزون|راس مال المخزون|قيمة البضاعة|كم المخزون كامل|كم قيمة المخزون)/.test(norm)) {
    const activeItems = erp.items.filter((i) => !i.archived && i.quantity > 0);
    let totalCostPrimary = 0;
    let totalRetailPrimary = 0;
    let totalUnits = 0;

    for (const item of activeItems) {
      totalUnits += item.quantity;
      const costInCurr = Math.round(item.quantity * item.purchasePriceMinor);
      const retailInCurr = Math.round(item.quantity * item.salePriceMinor);
      totalCostPrimary += convertMinorBySettings(costInCurr, item.currency, primaryCurr, currencySettings);
      totalRetailPrimary += convertMinorBySettings(retailInCurr, item.currency, primaryCurr, currencySettings);
    }

    const costUsd = convertMinorBySettings(totalCostPrimary, primaryCurr, Currency.USD, currencySettings);
    const costSar = convertMinorBySettings(totalCostPrimary, primaryCurr, Currency.SAR, currencySettings);

    return {
      handled: true,
      reply: [
        `تقرير قيمة المخزون الحالية (${activeItems.length} صنف متوفر • إجمالي ${formatQty(totalUnits)} وحدة):`,
        `• القيمة بسعر الشراء: ${formatCurrNum(totalCostPrimary, primaryCurr)}`,
        `• القيمة المتوقعة بسعر البيع: ${formatCurrNum(totalRetailPrimary, primaryCurr)}`,
        `• المعادل: ${formatCurrNum(costUsd, Currency.USD)} | ${formatCurrNum(costSar, Currency.SAR)}`,
      ].join('\n'),
    };
  }

  // ---------------------------------------------------------------------------
  // C. SALES REPORTS ("كم بعت اليوم", "هذا الأسبوع", "أكثر صنف انباع", "آخر 5 فواتير")
  // ---------------------------------------------------------------------------
  if (/(اخر 5 فواتير|اخر خمس فواتير|اخر فواتير|احدث الفواتير|فواتير اليوم)/.test(norm)) {
    const sales = [...getActiveSaleInvoices(erp)]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 5);
    if (sales.length === 0) {
      return { handled: true, reply: 'لا توجد فواتير بيع مسجلة حتى الآن.' };
    }
    const rows = sales.map(
      (inv, idx) =>
        `${idx + 1}. #${inv.invoiceNumber} — ${inv.partyName || 'زبون نقدي'} — ${formatCurrNum(inv.totalMinor, inv.currency)} (${inv.date}) ${inv.paymentMethod === 'CREDIT' ? '[آجل]' : '[كاش]'}`
    );
    return {
      handled: true,
      reply: `آخر ${sales.length} فواتير بيع:\n${rows.join('\n')}`,
    };
  }

  if (/(اكثر صنف انباع|الاكثر مبيعا|افضل صنف مبيعا|اكثر مبيعا|ايش انباع كثير)/.test(norm)) {
    const sales = getActiveSaleInvoices(erp);
    const itemStats = new Map<string, { name: string; qty: number; revPrimary: number }>();

    for (const inv of sales) {
      for (const line of inv.items) {
        const netLineQty = Math.max(0, line.quantity - (line.returnedQty || 0)) * (line.unitMultiplier || 1);
        if (netLineQty <= 0) continue;
        const revPrim = convertMinorBySettings(line.lineTotalMinor, inv.currency, primaryCurr, currencySettings);
        const existing = itemStats.get(line.itemId) || {
          name: line.itemName,
          qty: 0,
          revPrimary: 0,
        };
        existing.qty += netLineQty;
        existing.revPrimary += revPrim;
        itemStats.set(line.itemId, existing);
      }
    }

    const ranked = [...itemStats.values()].sort((a, b) => b.qty - a.qty).slice(0, 5);
    if (ranked.length === 0) {
      return { handled: true, reply: 'لا توجد مبيعات كافية لتحديد أكثر الأصناف مبيعاً بعد.' };
    }
    const listText = ranked
      .map(
        (r, idx) =>
          `${idx + 1}. ${r.name} — بيع ${formatQty(r.qty)} حبة (${formatCurrNum(r.revPrimary, primaryCurr)})`
      )
      .join('\n');
    return {
      handled: true,
      reply: `أكثر الأصناف مبيعاً:\n${listText}`,
    };
  }

  if (/(كم بعت|مبيعات اليوم|مبيعات هذا الاسبوع|مبيعات الاسبوع)/.test(norm)) {
    const sales = getActiveSaleInvoices(erp);
    const todayStr = getTodayDateStr();
    const weekStartStr = getDaysAgoDateStr(6);
    const isWeek = /(اسبوع|سبعه ايام|7 ايام)/.test(norm);

    const filtered = sales.filter((inv) =>
      isWeek ? inv.date >= weekStartStr && inv.date <= todayStr : inv.date === todayStr
    );

    const totalPrimary = filtered.reduce(
      (sum, inv) => sum + convertMinorBySettings(inv.totalMinor, inv.currency, primaryCurr, currencySettings),
      0
    );
    const cashPrimary = filtered.reduce(
      (sum, inv) => sum + convertMinorBySettings(inv.paidMinor, inv.currency, primaryCurr, currencySettings),
      0
    );
    const creditPrimary = Math.max(0, totalPrimary - cashPrimary);

    const label = isWeek ? 'هذا الأسبوع (آخر 7 أيام)' : `اليوم (${todayStr})`;
    return {
      handled: true,
      reply: [
        `ملخص مبيعات ${label}:`,
        `• عدد الفواتير: ${filtered.length} فاتورة`,
        `• إجمالي المبيعات: ${formatCurrNum(totalPrimary, primaryCurr)}`,
        `• المقبوض (كاش/شبكة): ${formatCurrNum(cashPrimary, primaryCurr)}`,
        `• الآجل: ${formatCurrNum(creditPrimary, primaryCurr)}`,
      ].join('\n'),
    };
  }

  // ---------------------------------------------------------------------------
  // D. PRICE UPDATE WITH CONFIRMATION ("غيّر سعر الصنف X إلى 50000")
  // ---------------------------------------------------------------------------
  const isPriceUpdateCmd =
    /(غير سعر|عدل سعر|تعديل سعر|تحديث سعر|خلي سعر|اجعل سعر)/.test(norm);

  if (isPriceUpdateCmd) {
    const numMatches = params.normalizedMessage.match(/\d[\d,]*(?:\.\d+)?/g) ?? [];
    const targetItem = findBestMatchingInventoryItem(params.normalizedMessage, erp.items);
    const lastNumToken = numMatches.length > 0 ? (numMatches[numMatches.length - 1] ?? '') : '';
    const lastNumber = lastNumToken ? Number(lastNumToken.replace(/,/g, '')) : NaN;

    if (!targetItem) {
      return {
        handled: true,
        reply: 'ما لقيت هذا الصنف في المخزون. اكتب اسم الصنف بالكامل والسعر الجديد، مثال: غيّر سعر آيفون 13 إلى 50000',
      };
    }
    if (!Number.isFinite(lastNumber) || lastNumber <= 0) {
      return {
        handled: true,
        reply: `كم السعر الجديد لصنف «${targetItem.name}»؟ اكتب مثلاً: غيّر سعر ${targetItem.name} إلى 50000`,
      };
    }

    const tier: 'RETAIL' | 'WHOLESALE' | 'SPECIAL' | 'PURCHASE' =
      /(جمله|جملة)/.test(norm)
        ? 'WHOLESALE'
        : /(خاص|مميز)/.test(norm)
        ? 'SPECIAL'
        : /(شراء|تكلفه)/.test(norm)
        ? 'PURCHASE'
        : 'RETAIL';

    const pricing = getItemPricingMinor(targetItem);
    const currentPriceMinor =
      tier === 'WHOLESALE'
        ? pricing.wholesaleMinor
        : tier === 'SPECIAL'
        ? pricing.specialMinor
        : tier === 'PURCHASE'
        ? pricing.purchaseMinor
        : pricing.retailMinor;
    const newPriceMinor = majorToMinor(lastNumber);
    const tierLabel =
      tier === 'WHOLESALE'
        ? 'سعر الجملة'
        : tier === 'SPECIAL'
        ? 'السعر الخاص'
        : tier === 'PURCHASE'
        ? 'سعر الشراء'
        : 'سعر التجزئة';

    return {
      handled: true,
      proposedErpAction: {
        actionType: 'UPDATE_ITEM_PRICE',
        itemId: targetItem.id,
        itemName: targetItem.name,
        priceTier: tier,
        currentPriceMinor,
        newPriceMinor,
        currency: targetItem.currency,
      },
      reply: [
        `تفاصيل تعديل السعر (${tierLabel}):`,
        `• الصنف: ${targetItem.name}`,
        `• السعر الحالي: ${formatCurrNum(currentPriceMinor, targetItem.currency)}`,
        `• السعر الجديد: ${formatCurrNum(newPriceMinor, targetItem.currency)}`,
        `هل أأكد؟ اكتب «نعم» أو اضغط «تأكيد».`,
      ].join('\n'),
    };
  }

  // ---------------------------------------------------------------------------
  // E. ITEM STOCK OR PRICE INQUIRY ("كم باقي من آيفون 13؟", "كم سعر سامسونج A15؟", "سعر الجملة")
  // ---------------------------------------------------------------------------
  const isItemStockQuery = /(كم باقي|كم متوفر|كم موجود|كم حبه|في المخزون|رصيد الصنف)/.test(norm);
  const isItemPriceQuery = /(كم سعر|سعر الجمله|سعر التجزئه|بكم |وش سعر|ايش سعر)/.test(norm);

  if (isItemStockQuery || isItemPriceQuery) {
    const matchedItem = findBestMatchingInventoryItem(params.normalizedMessage, erp.items);
    if (matchedItem) {
      const pricing = getItemPricingMinor(matchedItem);
      const statusText =
        matchedItem.quantity <= 0
          ? 'نفد من المخزون ❌'
          : matchedItem.quantity < LOW_STOCK_THRESHOLD
          ? 'قرب يخلص ⚠️'
          : 'متوفر ✅';
      const catName =
        erp.categories.find((c) => c.id === matchedItem.categoryId)?.name || 'بدون تصنيف';

      return {
        handled: true,
        reply: [
          `بيانات الصنف «${matchedItem.name}» (${catName}):`,
          `• الكمية المتوفرة: ${formatQty(matchedItem.quantity)} ${matchedItem.unit || 'حبة'} (${statusText})`,
          `• سعر البيع تجزئة: ${formatCurrNum(pricing.retailMinor, matchedItem.currency)}`,
          `• سعر البيع جملة: ${formatCurrNum(pricing.wholesaleMinor, matchedItem.currency)}`,
          `• السعر الخاص: ${formatCurrNum(pricing.specialMinor, matchedItem.currency)}`,
          `• سعر الشراء: ${formatCurrNum(pricing.purchaseMinor, matchedItem.currency)}`,
        ].join('\n'),
      };
    }
  }

  // ---------------------------------------------------------------------------
  // F. CUSTOMERS & DEBTS ACROSS ERP + LEDGER ("من عليه أكبر دين؟", "كم دين عثمان؟", "سجّل سداد 20000 على عثمان")
  // ---------------------------------------------------------------------------
  if (/(اكبر دين|اعلى دين|اكبر مديون|اكثر واحد عليه)/.test(norm)) {
    type DebtorRow = { name: string; amountPrimary: number; label: string };
    const rows: DebtorRow[] = [];

    for (const cust of erp.customers.filter((c) => !c.archived && c.debtMinor > 0)) {
      const amtPrimary = convertMinorBySettings(cust.debtMinor, cust.currency, primaryCurr, currencySettings);
      rows.push({
        name: cust.name,
        amountPrimary: amtPrimary,
        label: `${cust.name} — ${formatCurrNum(cust.debtMinor, cust.currency)} (مبيعات المتجر)`,
      });
    }

    for (const acc of params.snapshot.accounts.filter((a) => !a.archived)) {
      const bals = calculateAccountBalancesByCurrency(acc.id, params.snapshot.ledger_transactions);
      for (const curr of [Currency.YER, Currency.SAR, Currency.USD]) {
        const minor = bals[curr] || 0;
        if (minor > 0) {
          const amtPrimary = convertMinorBySettings(minor, curr, primaryCurr, currencySettings);
          rows.push({
            name: acc.name,
            amountPrimary: amtPrimary,
            label: `${acc.name} — ${formatCurrNum(minor, curr)} (دفتر الديون)`,
          });
        }
      }
    }

    const sorted = rows.sort((a, b) => b.amountPrimary - a.amountPrimary).slice(0, 5);
    if (sorted.length === 0) {
      return { handled: true, reply: 'الحمد لله، لا توجد ديون قائمة على أي عميل حالياً.' };
    }
    return {
      handled: true,
      reply: [
        `أكبر المديونين حالياً:`,
        ...sorted.map((r, i) => `${i + 1}. ${r.label}`),
      ].join('\n'),
    };
  }

  // Payment command on ERP customer ("سجّل سداد 20000 على عثمان" / "سدد عثمان 20000")
  const isPaymentCmd = /(سجل سداد|سدد|دفع|قبض|استلمت)/.test(norm);
  const erpCustomer = findMatchingErpCustomer(params.normalizedMessage, erp.customers);

  if (isPaymentCmd && erpCustomer) {
    const nums = params.normalizedMessage.match(/\d[\d,]*(?:\.\d+)?/g) ?? [];
    const firstNumToken = nums.length > 0 ? (nums[0] ?? '') : '';
    const amountNum = firstNumToken ? Number(firstNumToken.replace(/,/g, '')) : NaN;
    if (Number.isFinite(amountNum) && amountNum > 0 && erpCustomer.debtMinor > 0) {
      const amountMinor = majorToMinor(amountNum);
      const payCurrency =
        /(دولار|usd)/.test(norm)
          ? Currency.USD
          : /(سعودي|sar)/.test(norm)
          ? Currency.SAR
          : /(يمني|yer)/.test(norm)
          ? Currency.YER
          : erpCustomer.currency;

      return {
        handled: true,
        proposedErpAction: {
          actionType: 'RECORD_ERP_CUSTOMER_PAYMENT',
          customerId: erpCustomer.id,
          customerName: erpCustomer.name,
          amountMinor,
          currency: payCurrency,
          currentDebtMinor: erpCustomer.debtMinor,
          customerCurrency: erpCustomer.currency,
          note: `سداد عبر مساعد وفّي`,
        },
        reply: [
          `تفاصيل تسجيل السداد للعميل:`,
          `• العميل: ${erpCustomer.name}`,
          `• مبلغ السداد: ${formatCurrNum(amountMinor, payCurrency)}`,
          `• الدين الحالي على العميل: ${formatCurrNum(erpCustomer.debtMinor, erpCustomer.currency)}`,
          `هل أأكد؟ اكتب «نعم» أو اضغط «تأكيد».`,
        ].join('\n'),
      };
    }
  }

  // Combined debt inquiry when customer is in ERP store customers (if also in ledger, show both!)
  const isDebtQuery =
    !isPaymentCmd &&
    /(كم دين|كم عليه|عليه كم|رصيد|حساب|كشف)/.test(norm) &&
    erpCustomer !== null;

  if (isDebtQuery && erpCustomer) {
    const ledgerAcc = params.snapshot.accounts.find(
      (a) =>
        !a.archived &&
        (a.id === erpCustomer.ledgerAccountId ||
          normalizeErpSearchText(a.name) === normalizeErpSearchText(erpCustomer.name))
    );
    const lines = [
      `ملخص مديونية العميل «${erpCustomer.name}»:`,
      `• رصيد فواتير المتجر (الآجل): ${formatCurrNum(erpCustomer.debtMinor, erpCustomer.currency)}`,
    ];
    if (ledgerAcc) {
      const bals = calculateAccountBalancesByCurrency(ledgerAcc.id, params.snapshot.ledger_transactions);
      const ledgerParts: string[] = [];
      for (const c of [Currency.YER, Currency.SAR, Currency.USD]) {
        const m = bals[c] || 0;
        if (m !== 0) {
          ledgerParts.push(`${formatCurrNum(Math.abs(m), c)} (${m > 0 ? 'عليه' : 'له'})`);
        }
      }
      if (ledgerParts.length > 0) {
        lines.push(`• رصيد دفتر الديون: ${ledgerParts.join(' و ')}`);
      }
    }
    return {
      handled: true,
      reply: lines.join('\n'),
    };
  }

  return { handled: false };
}

export function executeErpAssistantAction(
  action: ProposedErpAction,
  userName: string
): ErpAssistantExecutionResult {
  if (action.actionType === 'UPDATE_ITEM_PRICE') {
    const erp = getErpSnapshot();
    const item = erp.items.find((i) => i.id === action.itemId);
    if (!item) {
      throw new Error('الصنف لم يعد موجوداً في المخزون.');
    }

    const pricing = getItemPricingMinor(item);
    saveInventoryItem({
      id: item.id,
      name: item.name,
      barcode: item.barcode,
      categoryId: item.categoryId,
      unit: item.unit,
      imageDataUrl: item.imageDataUrl,
      quantity: item.quantity,
      purchasePriceMinor:
        action.priceTier === 'PURCHASE' ? action.newPriceMinor : pricing.purchaseMinor,
      wholesalePriceMinor:
        action.priceTier === 'WHOLESALE' ? action.newPriceMinor : pricing.wholesaleMinor,
      salePriceMinor:
        action.priceTier === 'RETAIL' ? action.newPriceMinor : pricing.retailMinor,
      specialPriceMinor:
        action.priceTier === 'SPECIAL' ? action.newPriceMinor : pricing.specialMinor,
      currency: item.currency,
      notes: item.notes,
    });

    const tierLabel =
      action.priceTier === 'WHOLESALE'
        ? 'سعر الجملة'
        : action.priceTier === 'SPECIAL'
        ? 'السعر الخاص'
        : action.priceTier === 'PURCHASE'
        ? 'سعر الشراء'
        : 'سعر التجزئة';

    return {
      itemName: item.name,
      confirmationText: [
        'تم تحديث السعر بنجاح ✅:',
        `• الصنف: ${item.name}`,
        `• ${tierLabel}: ${formatCurrNum(action.newPriceMinor, item.currency)}`,
      ].join('\n'),
    };
  }

  // RECORD_ERP_CUSTOMER_PAYMENT
  const payment = recordCustomerPayment({
    customerId: action.customerId,
    amountMinor: action.amountMinor,
    currency: action.currency,
    userName,
    notes: action.note || 'سداد عبر مساعد وفّي',
  });

  const freshErp = getErpSnapshot();
  const updatedCustomer = freshErp.customers.find((c) => c.id === action.customerId);
  const remainingText = updatedCustomer
    ? formatCurrNum(updatedCustomer.debtMinor, updatedCustomer.currency)
    : '0';

  return {
    customerName: action.customerName,
    confirmationText: [
      'تم تسجيل سداد العميل بنجاح ✅:',
      `• السند: ${payment.paymentNumber}`,
      `• العميل: ${action.customerName}`,
      `• المبلغ المدفوع: ${formatCurrNum(action.amountMinor, action.currency)}`,
      `• المتبقي عليه: ${remainingText}`,
    ].join('\n'),
  };
}

export function buildFullErpAndLedgerContext(snapshot: DatabaseSnapshot): Record<string, unknown> {
  const erp = getErpSnapshot();
  const primaryCurr = erp.currencySettings.primaryCurrency;
  const activeSales = getActiveSaleInvoices(erp);
  const todayStr = getTodayDateStr();
  const weekStartStr = getDaysAgoDateStr(6);

  const todayTotalPrimary = activeSales
    .filter((i) => i.date === todayStr)
    .reduce(
      (s, i) => s + convertMinorBySettings(i.totalMinor, i.currency, primaryCurr, erp.currencySettings),
      0
    );

  const weekTotalPrimary = activeSales
    .filter((i) => i.date >= weekStartStr && i.date <= todayStr)
    .reduce(
      (s, i) => s + convertMinorBySettings(i.totalMinor, i.currency, primaryCurr, erp.currencySettings),
      0
    );

  const ledgerBalances = snapshot.accounts
    .filter((a) => !a.archived)
    .map((a) => {
      const bals = calculateAccountBalancesByCurrency(a.id, snapshot.ledger_transactions);
      return {
        id: a.id,
        name: a.name,
        balancesMajor: {
          YER: minorToMajor(bals[Currency.YER] || 0),
          SAR: minorToMajor(bals[Currency.SAR] || 0),
          USD: minorToMajor(bals[Currency.USD] || 0),
        },
      };
    });

  return {
    currencySettings: {
      primaryCurrency: erp.currencySettings.primaryCurrency,
      exchangeRates: erp.currencySettings.exchangeRates,
      updatedAt: erp.currencySettings.updatedAt,
    },
    inventorySummary: {
      totalActiveItems: erp.items.filter((i) => !i.archived).length,
      outOfStockItems: erp.items.filter((i) => !i.archived && i.quantity <= 0).map((i) => i.name),
      lowStockItems: erp.items
        .filter((i) => !i.archived && i.quantity > 0 && i.quantity < LOW_STOCK_THRESHOLD)
        .map((i) => ({ name: i.name, quantity: i.quantity, unit: i.unit })),
      items: erp.items
        .filter((i) => !i.archived)
        .slice(0, 80)
        .map((i) => {
          const p = getItemPricingMinor(i);
          return {
            id: i.id,
            name: i.name,
            quantity: i.quantity,
            unit: i.unit,
            retailPrice: minorToMajor(p.retailMinor),
            wholesalePrice: minorToMajor(p.wholesaleMinor),
            specialPrice: minorToMajor(p.specialMinor),
            purchasePrice: minorToMajor(p.purchaseMinor),
            currency: i.currency,
          };
        }),
    },
    salesSummary: {
      todaySalesPrimary: minorToMajor(todayTotalPrimary),
      weekSalesPrimary: minorToMajor(weekTotalPrimary),
      totalInvoicesCount: activeSales.length,
      last5Invoices: [...activeSales]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 5)
        .map((inv) => ({
          invoiceNumber: inv.invoiceNumber,
          date: inv.date,
          customer: inv.partyName || 'زبون نقدي',
          total: minorToMajor(inv.totalMinor),
          currency: inv.currency,
          paymentMethod: inv.paymentMethod,
        })),
    },
    erpCustomers: erp.customers
      .filter((c) => !c.archived)
      .slice(0, 60)
      .map((c) => ({
        id: c.id,
        name: c.name,
        debt: minorToMajor(c.debtMinor),
        currency: c.currency,
      })),
    erpSuppliers: erp.suppliers
      .filter((s) => !s.archived)
      .slice(0, 40)
      .map((s) => ({
        id: s.id,
        name: s.name,
        debtOnUs: minorToMajor(s.debtMinor),
        currency: s.currency,
      })),
    ledgerAccounts: ledgerBalances.slice(0, 60),
  };
}
