function normalizeArabicDigitsLocal(input: string): string {
  if (!input) return '';
  const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
  const extendedArabic = '۰۱۲۳۴۵۶۷۸۹';
  let result = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const idx1 = arabicIndic.indexOf(ch);
    if (idx1 !== -1) {
      result += String(idx1);
      continue;
    }
    const idx2 = extendedArabic.indexOf(ch);
    if (idx2 !== -1) {
      result += String(idx2);
      continue;
    }
    if (ch === '٫') result += '.';
    else if (ch === '٬') result += ',';
    else result += ch;
  }
  return result;
}

export interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      length: number;
      [altIndex: number]: {
        transcript: string;
        confidence: number;
      };
    };
  };
}

export interface BrowserSpeechRecognitionErrorEvent {
  error: string;
  message?: string;
}

export interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onaudiostart?: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onnomatch: (() => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

export function getSpeechRecognitionConstructor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionConstructor() !== null;
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function isMediaRecorderSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

export function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'audio/webm';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return 'audio/webm';
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('تعذر قراءة الملف الصوتي.'));
    reader.readAsDataURL(blob);
  });
}

function normalizeArabicWord(word: string): string {
  return word
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .trim();
}

const UNITS_MAP: Record<string, number> = {
  واحد: 1,
  احد: 1,
  واحده: 1,
  احدي: 1,
  اثنين: 2,
  اثنان: 2,
  اتنين: 2,
  ثنتين: 2,
  اثنتين: 2,
  اثنتان: 2,
  ثلاث: 3,
  ثلاثه: 3,
  تلات: 3,
  تلاته: 3,
  اربع: 4,
  اربعه: 4,
  خمس: 5,
  خمسه: 5,
  ست: 6,
  سته: 6,
  سبع: 7,
  سبعه: 7,
  ثمان: 8,
  ثماني: 8,
  ثمانيه: 8,
  تمان: 8,
  تمانيه: 8,
  تسع: 9,
  تسعه: 9,
};

const TEENS_MAP: Record<string, number> = {
  عشر: 10,
  عشره: 10,
  احدعشر: 11,
  احدعش: 11,
  احداشر: 11,
  حداشر: 11,
  اثناعشر: 12,
  اثنيعشر: 12,
  اثنعش: 12,
  اطنعش: 12,
  اتناشر: 12,
  ثلاثطعش: 13,
  ثلاثتاشر: 13,
  تلاتاشر: 13,
  اربعطعش: 14,
  اربعتاشر: 14,
  خمسطعش: 15,
  خمستاشر: 15,
  ستطعش: 16,
  ستاشر: 16,
  سبعطعش: 17,
  سبعتاشر: 17,
  ثمانطعش: 18,
  تمنتاشر: 18,
  تسعطعش: 19,
  تسعتاشر: 19,
};

const TENS_MAP: Record<string, number> = {
  عشرين: 20,
  عشرون: 20,
  ثلاثين: 30,
  ثلاثون: 30,
  تلاتين: 30,
  اربعين: 40,
  اربعون: 40,
  خمسين: 50,
  خمسون: 50,
  ستين: 60,
  ستون: 60,
  سبعين: 70,
  سبعون: 70,
  ثمانين: 80,
  ثمانون: 80,
  تمانين: 80,
  تسعين: 90,
  تسعون: 90,
};

const HUNDREDS_MAP: Record<string, number> = {
  ميه: 100,
  مئه: 100,
  مائه: 100,
  مايه: 100,
  ميتين: 200,
  مئتين: 200,
  مئتان: 200,
  مائتين: 200,
  مائتان: 200,
  ثلاثميه: 300,
  ثلاثمئه: 300,
  ثلاثمائه: 300,
  ثلثميه: 300,
  تلاتميه: 300,
  اربعميه: 400,
  اربعمئه: 400,
  اربعمائه: 400,
  خمسميه: 500,
  خمسمئه: 500,
  خمسمائه: 500,
  ستميه: 600,
  ستمئه: 600,
  ستمائه: 600,
  سبعميه: 700,
  سبعمئه: 700,
  سبعمائه: 700,
  ثمانميه: 800,
  ثمانمئه: 800,
  ثمانمائه: 800,
  تمانميه: 800,
  تسعميه: 900,
  تسعمئه: 900,
  تسعمائه: 900,
};

const THOUSAND_WORDS = new Set(['الف', 'الاف', 'الفا']);
const TWO_THOUSAND_WORDS = new Set(['الفين', 'الفان']);
const MILLION_WORDS = new Set(['مليون', 'ملايين', 'مليونا']);
const TWO_MILLION_WORDS = new Set(['مليونين', 'مليونان']);
const HALF_WORDS = new Set(['نص', 'نصف']);
const QUARTER_WORDS = new Set(['ربع']);

interface ParsedNumToken {
  kind: 'num' | 'thousand' | 'twoThousand' | 'million' | 'twoMillion' | 'half' | 'quarter';
  value: number;
  hasLeadingWaw: boolean;
  isUnitOne: boolean;
}

function classifyArabicNumberWord(rawWord: string): ParsedNumToken | null {
  const norm = normalizeArabicWord(rawWord);
  if (!norm) return null;

  const tryWord = (w: string, hasLeadingWaw: boolean): ParsedNumToken | null => {
    if (!w) return null;
    if (/^\d[\d,]*(?:\.\d+)?$/.test(w)) {
      const n = Number(w.replace(/,/g, ''));
      if (Number.isFinite(n) && n > 0) {
        return { kind: 'num', value: n, hasLeadingWaw, isUnitOne: false };
      }
    }
    if (UNITS_MAP[w] !== undefined) {
      return {
        kind: 'num',
        value: UNITS_MAP[w],
        hasLeadingWaw,
        isUnitOne: UNITS_MAP[w] === 1 && !hasLeadingWaw,
      };
    }
    if (TEENS_MAP[w] !== undefined) {
      return { kind: 'num', value: TEENS_MAP[w], hasLeadingWaw, isUnitOne: false };
    }
    if (TENS_MAP[w] !== undefined) {
      return { kind: 'num', value: TENS_MAP[w], hasLeadingWaw, isUnitOne: false };
    }
    if (HUNDREDS_MAP[w] !== undefined) {
      return { kind: 'num', value: HUNDREDS_MAP[w], hasLeadingWaw, isUnitOne: false };
    }
    if (THOUSAND_WORDS.has(w)) {
      return { kind: 'thousand', value: 1000, hasLeadingWaw, isUnitOne: false };
    }
    if (TWO_THOUSAND_WORDS.has(w)) {
      return { kind: 'twoThousand', value: 2000, hasLeadingWaw, isUnitOne: false };
    }
    if (MILLION_WORDS.has(w)) {
      return { kind: 'million', value: 1000000, hasLeadingWaw, isUnitOne: false };
    }
    if (TWO_MILLION_WORDS.has(w)) {
      return { kind: 'twoMillion', value: 2000000, hasLeadingWaw, isUnitOne: false };
    }
    if (HALF_WORDS.has(w)) {
      return { kind: 'half', value: 0.5, hasLeadingWaw, isUnitOne: false };
    }
    if (QUARTER_WORDS.has(w)) {
      return { kind: 'quarter', value: 0.25, hasLeadingWaw, isUnitOne: false };
    }
    return null;
  };

  const direct = tryWord(norm, false);
  if (direct) return direct;

  // Handle attached conjunction "و" (e.g., "وعشرين", "وخمسمية", "ونص")
  if (norm.startsWith('و') && norm.length > 2) {
    const withoutWaw = norm.slice(1);
    const attached = tryWord(withoutWaw, true);
    if (attached) return attached;
  }

  return null;
}

/**
 * Deterministically converts spoken Arabic number phrases into exact ASCII digits.
 * Examples:
 * - "خمسة آلاف" -> "5000"
 * - "خمسين" -> "50"
 * - "خمسة آلاف وليس خمسين" -> "5000 وليس 50"
 * - "عشرين ألف وخمسمية" -> "20500"
 * - "ألف ونص" -> "1500"
 * - "نص مليون" -> "500000"
 * Never guesses or alters non-number words.
 */
export function convertSpokenArabicNumbersToDigits(input: string): string {
  const asciiDigits = normalizeArabicDigitsLocal(input);
  const rawTokens = asciiDigits.split(/(\s+)/);

  // Extract word positions (non-whitespace tokens)
  const wordIndices: number[] = [];
  for (let i = 0; i < rawTokens.length; i++) {
    if (rawTokens[i] && !/^\s+$/.test(rawTokens[i])) {
      wordIndices.push(i);
    }
  }

  const out: string[] = [];
  let wPtr = 0;

  while (wPtr < wordIndices.length) {
    const startRawIdx = wordIndices[wPtr];
    const startWord = rawTokens[startRawIdx];

    // Preserve any whitespace before this word
    if (wPtr === 0 && startRawIdx > 0) {
      out.push(rawTokens.slice(0, startRawIdx).join(''));
    }

    const firstClassified = classifyArabicNumberWord(startWord);

    // Don't convert standalone "نص"/"ربع" unless followed by a scale (ألف/مليون)
    if (
      firstClassified &&
      (firstClassified.kind === 'half' || firstClassified.kind === 'quarter')
    ) {
      const nextWord = wPtr + 1 < wordIndices.length ? rawTokens[wordIndices[wPtr + 1]] : '';
      const nextCls = nextWord ? classifyArabicNumberWord(nextWord) : null;
      if (nextCls && (nextCls.kind === 'thousand' || nextCls.kind === 'million')) {
        const val = firstClassified.value * nextCls.value;
        out.push(String(val));
        const afterIdx = wordIndices[wPtr + 1] + 1;
        const nextStartIdx = wPtr + 2 < wordIndices.length ? wordIndices[wPtr + 2] : rawTokens.length;
        if (afterIdx < nextStartIdx) {
          out.push(rawTokens.slice(afterIdx, nextStartIdx).join(''));
        }
        wPtr += 2;
        continue;
      }
      // Not a scale fraction -> keep original word as-is
      const nextStartIdx = wPtr + 1 < wordIndices.length ? wordIndices[wPtr + 1] : rawTokens.length;
      out.push(rawTokens.slice(startRawIdx, nextStartIdx).join(''));
      wPtr += 1;
      continue;
    }

    if (!firstClassified) {
      const nextStartIdx = wPtr + 1 < wordIndices.length ? wordIndices[wPtr + 1] : rawTokens.length;
      out.push(rawTokens.slice(startRawIdx, nextStartIdx).join(''));
      wPtr += 1;
      continue;
    }

    // Collect a contiguous Arabic number phrase
    const phraseTokens: ParsedNumToken[] = [firstClassified];
    let endWPtr = wPtr;

    // Handle two-word teens like "أحد عشر" / "خمسة عشر" / "ثلاثة مئة"
    while (endWPtr + 1 < wordIndices.length) {
      const nextWordRaw = rawTokens[wordIndices[endWPtr + 1]];
      const nextNorm = normalizeArabicWord(nextWordRaw);

      // Standalone "و" connector between two number words (e.g. "خمسة و عشرين")
      if (nextNorm === 'و' && endWPtr + 2 < wordIndices.length) {
        const afterWawRaw = rawTokens[wordIndices[endWPtr + 2]];
        const afterWawCls = classifyArabicNumberWord(afterWawRaw);
        if (afterWawCls && !afterWawCls.hasLeadingWaw) {
          phraseTokens.push({ ...afterWawCls, hasLeadingWaw: true });
          endWPtr += 2;
          continue;
        }
        break;
      }

      const nextCls = classifyArabicNumberWord(nextWordRaw);
      if (!nextCls) break;

      const prev = phraseTokens[phraseTokens.length - 1];

      // Prevent merging two separate pure digit numbers unless a multiplier follows (e.g. "5000 50")
      if (
        prev.kind === 'num' &&
        nextCls.kind === 'num' &&
        !nextCls.hasLeadingWaw &&
        !(prev.value >= 1 && prev.value <= 9 && nextCls.value === 10) && // e.g., "خمسة عشر"
        !(prev.value >= 3 && prev.value <= 9 && nextCls.value === 100) // e.g., "خمس مئة"
      ) {
        break;
      }

      phraseTokens.push(nextCls);
      endWPtr += 1;
    }

    // Don't convert a lone "واحد" / "أحد" (e.g., "أخذت من واحد") or lone already-ASCII digit
    const isSinglePlainDigit =
      phraseTokens.length === 1 && /^\d[\d,]*(?:\.\d+)?$/.test(normalizeArabicWord(startWord));
    const isLoneUnitOne = phraseTokens.length === 1 && phraseTokens[0].isUnitOne;

    if (isSinglePlainDigit || isLoneUnitOne) {
      const nextStartIdx = wPtr + 1 < wordIndices.length ? wordIndices[wPtr + 1] : rawTokens.length;
      out.push(rawTokens.slice(startRawIdx, nextStartIdx).join(''));
      wPtr += 1;
      continue;
    }

    // Evaluate phraseTokens into exact number
    let total = 0;
    let current = 0;
    let lastScale = 0;

    for (let i = 0; i < phraseTokens.length; i++) {
      const tok = phraseTokens[i];
      if (tok.kind === 'num') {
        // Two-word teen: "خمسة عشر" => 5 + 10 = 15
        if (
          tok.value === 10 &&
          !tok.hasLeadingWaw &&
          current >= 1 &&
          current <= 9
        ) {
          current += 10;
        } else if (
          tok.value === 100 &&
          !tok.hasLeadingWaw &&
          current >= 3 &&
          current <= 9
        ) {
          // Two-word hundred: "خمس مئة" => 5 * 100 = 500
          current *= 100;
        } else {
          current += tok.value;
        }
      } else if (tok.kind === 'thousand') {
        total += (current > 0 ? current : 1) * 1000;
        current = 0;
        lastScale = 1000;
      } else if (tok.kind === 'twoThousand') {
        total += 2000;
        current = 0;
        lastScale = 1000;
      } else if (tok.kind === 'million') {
        total += (current > 0 ? current : 1) * 1000000;
        current = 0;
        lastScale = 1000000;
      } else if (tok.kind === 'twoMillion') {
        total += 2000000;
        current = 0;
        lastScale = 1000000;
      } else if (tok.kind === 'half' || tok.kind === 'quarter') {
        if (lastScale >= 1000) {
          total += lastScale * tok.value;
        } else if (current >= 100) {
          current += 100 * tok.value;
        } else {
          current += tok.value;
        }
      }
    }

    const finalValue = total + current;
    if (Number.isFinite(finalValue) && finalValue > 0) {
      const prefixWaw = firstClassified.hasLeadingWaw ? 'و' : '';
      out.push(`${prefixWaw}${finalValue}`);
    } else {
      out.push(rawTokens.slice(startRawIdx, wordIndices[endWPtr] + 1).join(''));
    }

    const afterLastWordIdx = wordIndices[endWPtr] + 1;
    const nextStartIdx =
      endWPtr + 1 < wordIndices.length ? wordIndices[endWPtr + 1] : rawTokens.length;
    if (afterLastWordIdx < nextStartIdx) {
      out.push(rawTokens.slice(afterLastWordIdx, nextStartIdx).join(''));
    }
    wPtr = endWPtr + 1;
  }

  return out.join('');
}

export function pickBestArabicVoice(): SpeechSynthesisVoice | null {
  if (!isSpeechSynthesisSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;

  const preferredLangs = ['ar-YE', 'ar-SA', 'ar-AE', 'ar-EG', 'ar'];
  for (const pref of preferredLangs) {
    const match = voices.find((v) => v.lang.toLowerCase().startsWith(pref.toLowerCase()));
    if (match) return match;
  }
  return voices.find((v) => v.lang.toLowerCase().includes('ar')) ?? null;
}

/**
 * Prepares assistant text so Arabic SpeechSynthesis reads currency codes and numbers clearly.
 */
export function prepareTextForArabicSpeech(text: string): string {
  return text
    .replace(/#(\d+)/g, 'رقم $1')
    .replace(/ر\.ي/g, 'ريال يمني')
    .replace(/ر\.س/g, 'ريال سعودي')
    .replace(/\bYER\b/g, 'ريال يمني')
    .replace(/\bSAR\b/g, 'ريال سعودي')
    .replace(/\bUSD\b/g, 'دولار أمريكي')
    .replace(/\$/g, 'دولار')
    .replace(/[•|*_`]/g, ' ')
    .replace(/\n+/g, '، ')
    .replace(/\s+/g, ' ')
    .trim();
}
