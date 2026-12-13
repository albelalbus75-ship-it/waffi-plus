/**
 * Pure TypeScript Code39 1D SVG Barcode generator (supports A-Z, 0-9, -, ., space, $, /, +, %).
 * Used for printing crisp scannable invoice-number barcodes on A4 & thermal documents offline.
 */

const CODE39_PATTERNS: Record<string, string> = {
  '0': 'nnnwwnwnn',
  '1': 'wnnwnnnnw',
  '2': 'nnwwnnnnw',
  '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn',
  '6': 'nnwwwnnnn',
  '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn',
  '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw',
  B: 'nnwnnwnnw',
  C: 'wnwnnwnnn',
  D: 'nnnnwwnnw',
  E: 'wnnnwwnnn',
  F: 'nnwnwwnnn',
  G: 'nnnnnwwnw',
  H: 'wnnnnwwnn',
  I: 'nnwnnwwnn',
  J: 'nnnnwwwnn',
  K: 'wnnnnnnww',
  L: 'nnwnnnnww',
  M: 'wnwnnnnwn',
  N: 'nnnnwnnww',
  O: 'wnnnwnnwn',
  P: 'nnwnwnnwn',
  Q: 'nnnnnnwww',
  R: 'wnnnnnwwn',
  S: 'nnwnnnwwn',
  T: 'nnnnwnwwn',
  U: 'wwnnnnnnw',
  V: 'nwwnnnnnw',
  W: 'wwwnnnnnn',
  X: 'nwnnwnnnw',
  Y: 'wwnnwnnnn',
  Z: 'nwwnwnnnn',
  '-': 'nwnnnnwnw',
  '.': 'wwnnnnwnn',
  ' ': 'nwwnnnwnn',
  $: 'nwnwnwnnn',
  '/': 'nwnwnnnwn',
  '+': 'nwnnnwnwn',
  '%': 'nnnwnwnwn',
  '*': 'nwnnwnwnn',
};

export interface BarcodeBarRect {
  x: number;
  width: number;
}

export function buildCode39Bars(rawValue: string): {
  rects: BarcodeBarRect[];
  totalWidth: number;
  normalized: string;
} {
  const sanitized = (rawValue || 'SAL-1001')
    .toUpperCase()
    .replace(/[^A-Z0-9\-. $/+%]/g, '-');
  const full = `*${sanitized}*`;

  const narrow = 1.6;
  const wide = 3.8;
  const gap = 1.6;
  const rects: BarcodeBarRect[] = [];
  let cursor = 4;

  for (let c = 0; c < full.length; c += 1) {
    const pattern = CODE39_PATTERNS[full[c]] ?? CODE39_PATTERNS['-'];
    for (let i = 0; i < pattern.length; i += 1) {
      const w = pattern[i] === 'w' ? wide : narrow;
      // Even indices are black bars, odd indices are white spaces
      if (i % 2 === 0) {
        rects.push({ x: cursor, width: w });
      }
      cursor += w;
    }
    cursor += gap;
  }

  return {
    rects,
    totalWidth: Math.ceil(cursor + 4),
    normalized: sanitized,
  };
}

export function buildCode39SvgMarkup(rawValue: string, heightPx = 38): string {
  const { rects, totalWidth, normalized } = buildCode39Bars(rawValue);
  const barsSvg = rects
    .map(
      (r) =>
        `<rect x="${r.x.toFixed(1)}" y="0" width="${r.width.toFixed(1)}" height="${heightPx}" fill="#0f172a" />`
    )
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${heightPx + 14}" width="${Math.min(240, totalWidth)}" height="${heightPx + 14}" role="img" aria-label="${normalized}">
    <rect x="0" y="0" width="${totalWidth}" height="${heightPx + 14}" fill="#ffffff" />
    ${barsSvg}
    <text x="${totalWidth / 2}" y="${heightPx + 11}" text-anchor="middle" font-family="monospace" font-size="10" font-weight="700" fill="#0B3D2E">${normalized}</text>
  </svg>`;
}
