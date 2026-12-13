import QRCode from 'qrcode';
import { Currency, Language } from '../../domain/model/types';
import {
  ErpInvoice,
  PurchaseReturnRecord,
  SALE_UNIT_CONFIG,
  SalesReturnRecord,
  SaleUnit,
} from '../../domain/model/erpTypes';
import { amountMinorToArabicWords } from '../formatting/arabicWords';
import {
  formatDateDisplay,
  formatMinorAmount,
  sanitizePhoneForLink,
} from '../formatting/formatters';
import { buildCode39SvgMarkup } from './barcodeSvg';

export type ErpDocumentFormat = 'A4' | 'THERMAL';

export interface StorePrintBranding {
  businessName?: string;
  businessSubtitle?: string;
  businessPhone?: string;
  businessAddress?: string;
  sellerNameFallback?: string;
  itemBarcodeLookup?: Record<string, string | undefined>;
}

export type ErpPrintableDoc =
  | { kind: 'SALE'; invoice: ErpInvoice }
  | { kind: 'PURCHASE'; invoice: ErpInvoice }
  | { kind: 'SALE_RETURN'; record: SalesReturnRecord }
  | { kind: 'PURCHASE_RETURN'; record: PurchaseReturnRecord };

export function escapeDocHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function getPaymentMethodLabel(
  method: ErpInvoice['paymentMethod'],
  isAr: boolean
): string {
  switch (method) {
    case 'CREDIT':
      return isAr ? 'آجل' : 'Credit';
    case 'CARD':
      return isAr ? 'تحويل' : 'Transfer';
    case 'CASH':
    default:
      return isAr ? 'كاش' : 'Cash';
  }
}

export function formatClassicArabicWordsOnly(
  amountMinor: number,
  currency: Currency
): string {
  const raw = amountMinorToArabicWords(amountMinor, currency).trim();
  const stripped = raw.replace(/\s*فقط\s*لا\s*غير\s*$/, '').trim();
  return `فقط ${stripped} لا غير`;
}

function getUnitLabel(unit: SaleUnit | undefined, isAr: boolean): string {
  if (!unit || !SALE_UNIT_CONFIG[unit]) {
    return isAr ? 'حبة' : 'Piece';
  }
  return isAr ? SALE_UNIT_CONFIG[unit].labelAr : SALE_UNIT_CONFIG[unit].labelEn;
}

export interface NormalizedDocMeta {
  docNumber: string;
  titleAr: string;
  titleEn: string;
  isSaleDoc: boolean;
  partyRoleAr: string;
  partyRoleEn: string;
  partyName: string;
  partyPhone: string;
  sellerName: string;
  date: string;
  currency: Currency;
  isCancelled: boolean;
  isCredit: boolean;
  paymentMethodLabel: string;
  secondaryRefLabelAr?: string;
  secondaryRefValue?: string;
  notes?: string;
  qrPayload: string;
  subtotalText: string;
  discountText: string;
  taxMinor: number;
  taxText: string;
  finalTotalMinor: number;
  finalTotalText: string;
  paidText: string;
  remainingMinor: number;
  remainingText: string;
  amountWordsAr: string;
  rows: Array<{
    index: number;
    name: string;
    barcode?: string;
    unit: string;
    quantity: number;
    returnedQty?: number;
    unitPriceText: string;
    lineTotalText: string;
  }>;
}

export function normalizeErpDocument(
  doc: ErpPrintableDoc,
  language: Language,
  branding?: StorePrintBranding
): NormalizedDocMeta {
  const isAr = language === Language.AR;
  const barcodeMap = branding?.itemBarcodeLookup ?? {};

  if (doc.kind === 'SALE' || doc.kind === 'PURCHASE') {
    const inv = doc.invoice;
    const isSale = doc.kind === 'SALE';
    const isCancelled = inv.status === 'CANCELLED';
    const isCredit = inv.paymentMethod === 'CREDIT' || inv.remainingMinor > 0;
    const taxMinor = inv.taxMinor ?? 0;

    return {
      docNumber: inv.invoiceNumber,
      titleAr: isSale ? 'فاتورة مبيعات' : 'فاتورة مشتريات',
      titleEn: isSale ? 'Sales Invoice' : 'Purchase Invoice',
      isSaleDoc: isSale,
      partyRoleAr: isSale ? 'الزبون' : 'المورد',
      partyRoleEn: isSale ? 'Customer' : 'Supplier',
      partyName: inv.partyName || (isSale ? 'زبون نقدي' : 'مورد نقدي'),
      partyPhone: inv.partyPhone || '—',
      sellerName: inv.sellerName || branding?.sellerNameFallback || 'مدير النظام',
      date: inv.date,
      currency: inv.currency,
      isCancelled,
      isCredit,
      paymentMethodLabel: getPaymentMethodLabel(inv.paymentMethod, isAr),
      notes: inv.notes,
      qrPayload: `WAFFI-PLUS|${inv.type}|${inv.invoiceNumber}|${inv.date}|${inv.totalMinor}|${inv.currency}`,
      subtotalText: formatMinorAmount(inv.subtotalMinor, inv.currency, language),
      discountText: formatMinorAmount(inv.discountMinor, inv.currency, language),
      taxMinor,
      taxText: formatMinorAmount(taxMinor, inv.currency, language),
      finalTotalMinor: inv.totalMinor,
      finalTotalText: formatMinorAmount(inv.totalMinor, inv.currency, language),
      paidText: formatMinorAmount(inv.paidMinor, inv.currency, language),
      remainingMinor: inv.remainingMinor,
      remainingText: formatMinorAmount(inv.remainingMinor, inv.currency, language),
      amountWordsAr: formatClassicArabicWordsOnly(inv.totalMinor, inv.currency),
      rows: inv.items.map((line, idx) => ({
        index: idx + 1,
        name: line.itemName,
        barcode: line.barcode || barcodeMap[line.itemId],
        unit: getUnitLabel(line.unit, isAr),
        quantity: line.quantity,
        returnedQty: line.returnedQty,
        unitPriceText: formatMinorAmount(line.unitPriceMinor, inv.currency, language),
        lineTotalText: formatMinorAmount(line.lineTotalMinor, inv.currency, language),
      })),
    };
  }

  const ret = doc.record;
  const isSaleReturn = doc.kind === 'SALE_RETURN';
  const baseQty = isSaleReturn
    ? (ret as SalesReturnRecord).baseQtyRestored
    : (ret as PurchaseReturnRecord).baseQtyDeducted;

  return {
    docNumber: ret.returnNumber,
    titleAr: isSaleReturn ? 'إشعار مرتجع مبيعات' : 'إشعار مرتجع مشتريات',
    titleEn: isSaleReturn ? 'Sales Return Credit Note' : 'Purchase Return Debit Note',
    isSaleDoc: isSaleReturn,
    partyRoleAr: isSaleReturn ? 'الزبون' : 'المورد',
    partyRoleEn: isSaleReturn ? 'Customer' : 'Supplier',
    partyName: ret.partyName || (isSaleReturn ? 'زبون نقدي' : 'مورد نقدي'),
    partyPhone: '—',
    sellerName: ret.userName || branding?.sellerNameFallback || 'مدير النظام',
    date: ret.date,
    currency: ret.currency,
    isCancelled: false,
    isCredit: false,
    secondaryRefLabelAr: isAr ? 'رقم الفاتورة الأصلية' : 'Original Invoice',
    secondaryRefValue: ret.invoiceNumber,
    paymentMethodLabel: isSaleReturn
      ? isAr
        ? 'مرتجع للمخزون / تسوية حساب'
        : 'Restored / Credit'
      : isAr
      ? 'مرتجع للمورد / خصم مخزون'
      : 'Deducted / Debit',
    notes: ret.notes,
    qrPayload: `WAFFI-PLUS|${doc.kind}|${ret.returnNumber}|${ret.invoiceNumber}|${ret.date}|${ret.refundTotalMinor}|${ret.currency}`,
    subtotalText: formatMinorAmount(ret.refundTotalMinor, ret.currency, language),
    discountText: formatMinorAmount(0, ret.currency, language),
    taxMinor: 0,
    taxText: formatMinorAmount(0, ret.currency, language),
    finalTotalMinor: ret.refundTotalMinor,
    finalTotalText: formatMinorAmount(ret.refundTotalMinor, ret.currency, language),
    paidText: formatMinorAmount(ret.refundTotalMinor, ret.currency, language),
    remainingMinor: 0,
    remainingText: formatMinorAmount(0, ret.currency, language),
    amountWordsAr: formatClassicArabicWordsOnly(ret.refundTotalMinor, ret.currency),
    rows: [
      {
        index: 1,
        name: ret.itemName,
        barcode: barcodeMap[ret.itemId],
        unit: `${getUnitLabel(ret.unit, isAr)} (${isSaleReturn ? `+${baseQty}` : `-${baseQty}`} حبة)`,
        quantity: ret.returnedQty,
        unitPriceText: formatMinorAmount(ret.unitPriceMinor, ret.currency, language),
        lineTotalText: formatMinorAmount(ret.refundTotalMinor, ret.currency, language),
      },
    ],
  };
}

export async function generateDocumentQrDataUrl(qrPayload: string): Promise<string> {
  try {
    return await QRCode.toDataURL(qrPayload, {
      width: 112,
      margin: 1,
      color: { dark: '#0B3D2E', light: '#FFFFFF' },
    });
  } catch {
    return '';
  }
}

export async function buildErpDocumentPrintHtml(
  doc: ErpPrintableDoc,
  businessNameOrBranding: string | StorePrintBranding,
  language: Language,
  format: ErpDocumentFormat = 'A4'
): Promise<string> {
  const branding: StorePrintBranding =
    typeof businessNameOrBranding === 'string'
      ? { businessName: businessNameOrBranding }
      : businessNameOrBranding;

  const rawName = branding.businessName?.trim();
  const storeName = rawName && rawName !== 'مدير النظام' ? rawName : 'waffi-plus';
  const storeSubtitle = branding.businessSubtitle?.trim() || 'للجوالات والإكسسوارات';
  const storePhone = branding.businessPhone?.trim() || '—';
  const storeAddress = branding.businessAddress?.trim() || '—';

  const isAr = language === Language.AR;
  const meta = normalizeErpDocument(doc, language, branding);
  const barcodeSvg = buildCode39SvgMarkup(meta.docNumber, format === 'THERMAL' ? 30 : 38);
  const title = isAr ? meta.titleAr : meta.titleEn;
  const partyRole = isAr ? meta.partyRoleAr : meta.partyRoleEn;

  if (format === 'THERMAL') {
    const qrDataUrl = await generateDocumentQrDataUrl(meta.qrPayload);
    const thermalRows = meta.rows
      .map(
        (r) => `<tr>
          <td>
            <strong>${escapeDocHtml(r.name)}</strong>
            ${r.barcode ? `<div class="sub">${escapeDocHtml(r.barcode)}</div>` : ''}
            <div class="sub">${escapeDocHtml(r.unit)} × ${r.quantity}</div>
          </td>
          <td class="num">${r.quantity}</td>
          <td class="num" dir="ltr">${escapeDocHtml(r.unitPriceText)}</td>
          <td class="num" dir="ltr"><strong>${escapeDocHtml(r.lineTotalText)}</strong></td>
        </tr>`
      )
      .join('');

    return `<!doctype html>
<html lang="${isAr ? 'ar' : 'en'}" dir="${isAr ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8" />
<title>${escapeDocHtml(meta.docNumber)} — ${escapeDocHtml(storeName)}</title>
<style>
  * { box-sizing: border-box; }
  @page { size: 80mm auto; margin: 4mm; }
  body { font-family: Tahoma, Arial, sans-serif; max-width: 76mm; margin: 0 auto; padding: 8px; color: #0f172a; font-size: 11px; background: #fff; }
  .num { font-variant-numeric: tabular-nums; }
  .head { background: #0B3D2E; color: #fff; padding: 10px 8px; text-align: center; border-bottom: 3px solid #C9A227; border-radius: 6px; margin-bottom: 8px; }
  .brand { font-size: 15px; font-weight: 800; }
  .subhead { font-size: 10px; color: #e2e8f0; margin-top: 2px; }
  .info { font-size: 10.5px; border: 1px solid #e2e8f0; padding: 6px 8px; border-radius: 6px; margin-bottom: 8px; }
  table { width: 100%; border-collapse: collapse; font-size: 10px; margin-bottom: 8px; }
  th { border-bottom: 2px solid #0B3D2E; padding: 4px 2px; text-align: ${isAr ? 'right' : 'left'}; color: #0B3D2E; }
  td { padding: 4px 2px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
  .sub { font-size: 9px; color: #64748b; }
  .tot { border: 1px solid #cbd5e1; padding: 6px 8px; border-radius: 6px; font-size: 11px; }
  .row { display: flex; justify-content: space-between; padding: 2px 0; }
  .final { background: #ECFDF5; color: #0B3D2E; font-weight: 800; padding: 4px 6px; border-radius: 4px; margin-top: 4px; font-size: 12px; }
  .due { color: #DC2626; font-weight: 800; margin-top: 4px; }
  .foot { text-align: center; margin-top: 8px; font-size: 9.5px; color: #475569; }
</style>
</head>
<body>
  <div class="head">
    <div class="brand">${escapeDocHtml(storeName)}</div>
    <div class="subhead">${escapeDocHtml(storeSubtitle)}</div>
    <div style="margin-top:4px;font-size:10px;color:#C9A227;font-weight:700;">${escapeDocHtml(title)} #${escapeDocHtml(meta.docNumber)}</div>
  </div>
  <div class="info">
    <div>${escapeDocHtml(partyRole)}: <strong>${escapeDocHtml(meta.partyName)}</strong></div>
    <div>${isAr ? 'التاريخ:' : 'Date:'} <span class="num">${escapeDocHtml(formatDateDisplay(meta.date, language))}</span> · ${escapeDocHtml(meta.paymentMethodLabel)}</div>
  </div>
  <table>
    <thead><tr><th>${isAr ? 'الصنف' : 'Item'}</th><th>${isAr ? 'الكمية' : 'Qty'}</th><th>${isAr ? 'السعر' : 'Price'}</th><th>${isAr ? 'الإجمالي' : 'Total'}</th></tr></thead>
    <tbody>${thermalRows}</tbody>
  </table>
  <div class="tot">
    <div class="row"><span>${isAr ? 'قبل الخصم' : 'Subtotal'}</span><span class="num" dir="ltr">${escapeDocHtml(meta.subtotalText)}</span></div>
    <div class="row"><span>${isAr ? 'الخصم' : 'Discount'}</span><span class="num" dir="ltr">${escapeDocHtml(meta.discountText)}</span></div>
    <div class="row final"><span>${isAr ? 'الإجمالي النهائي' : 'Final Total'}</span><span class="num" dir="ltr">${escapeDocHtml(meta.finalTotalText)}</span></div>
    ${meta.isCredit && meta.remainingMinor > 0 ? `<div class="row due"><span>${isAr ? 'المتبقي على الزبون' : 'Due'}</span><span class="num" dir="ltr">${escapeDocHtml(meta.remainingText)}</span></div>` : ''}
  </div>
  <div class="foot">
    <div style="margin:6px 0;">${barcodeSvg}</div>
    ${qrDataUrl ? `<img src="${qrDataUrl}" width="64" height="64" alt="QR" />` : ''}
    <div>شكراً لزيارتكم - البضاعة المباعة لا ترد ولا تستبدل إلا بفاتورة</div>
  </div>
</body>
</html>`;
  }

  // CLASSIC A4 OFFICIAL GREEN & WHITE RTL INVOICE
  const rowsHtml = meta.rows
    .map(
      (r, idx) => `<tr class="${idx % 2 === 1 ? 'alt-row' : ''}">
        <td class="num col-idx">${r.index}</td>
        <td>
          <div class="item-name">${escapeDocHtml(r.name)}</div>
          ${r.barcode ? `<div class="item-barcode">${isAr ? 'باركود:' : 'Barcode:'} ${escapeDocHtml(r.barcode)}</div>` : ''}
        </td>
        <td class="num">${r.quantity} <span class="unit-sub">${escapeDocHtml(r.unit)}</span></td>
        <td class="num" dir="ltr">${escapeDocHtml(r.unitPriceText)}</td>
        <td class="num total-cell" dir="ltr">${escapeDocHtml(r.lineTotalText)}</td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="${isAr ? 'ar' : 'en'}" dir="${isAr ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8" />
<title>${escapeDocHtml(meta.docNumber)} — ${escapeDocHtml(storeName)}</title>
<style>
  * { box-sizing: border-box; }
  @page { size: A4; margin: 10mm; }
  body {
    font-family: Tahoma, 'Segoe UI', Arial, sans-serif;
    margin: 0 auto;
    padding: 18px;
    max-width: 794px;
    color: #0f172a;
    background: #ffffff;
    font-size: 13px;
  }
  .num { font-variant-numeric: tabular-nums; }
  .sheet {
    border: 1.5px solid #cbd5e1;
    border-radius: 12px;
    overflow: hidden;
    background: #ffffff;
  }
  .classic-header {
    background: #0B3D2E;
    color: #ffffff;
    padding: 18px 22px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    border-bottom: 3px solid #C9A227;
  }
  .header-contact {
    font-size: 11.5px;
    line-height: 1.7;
    color: #E2E8F0;
    min-width: 170px;
  }
  .header-center {
    text-align: center;
    flex: 1;
  }
  .store-title {
    font-size: 26px;
    font-weight: 900;
    letter-spacing: 0.4px;
    color: #ffffff;
  }
  .store-subtitle {
    font-size: 13px;
    font-weight: 700;
    color: #E2C15A;
    margin-top: 3px;
  }
  .doc-pill {
    display: inline-block;
    margin-top: 6px;
    padding: 2px 12px;
    border-radius: 999px;
    background: rgba(255,255,255,0.14);
    border: 1px solid #C9A227;
    color: #ffffff;
    font-size: 11.5px;
    font-weight: 700;
  }
  .header-logo {
    width: 62px;
    height: 62px;
    border-radius: 14px;
    background: #ffffff;
    border: 2px solid #C9A227;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #0B3D2E;
    font-weight: 900;
    font-size: 26px;
    flex-shrink: 0;
  }
  .body-pad { padding: 18px 22px; }
  .cancelled-banner {
    margin-bottom: 14px;
    padding: 8px 12px;
    border: 2px dashed #DC2626;
    background: #FEF2F2;
    color: #B91C1C;
    border-radius: 8px;
    text-align: center;
    font-weight: 800;
  }
  .info-box {
    background: #ffffff;
    border: 1.5px solid #cbd5e1;
    border-radius: 10px;
    padding: 12px 16px;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 10px 16px;
    margin-bottom: 16px;
    font-size: 12.5px;
  }
  .info-item span { color: #64748b; display: block; font-size: 11px; }
  .info-item strong { color: #0f172a; font-weight: 700; }
  table {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 18px;
    font-size: 12.5px;
  }
  thead th {
    background: #ffffff;
    color: #0B3D2E;
    padding: 10px 10px;
    text-align: ${isAr ? 'right' : 'left'};
    font-weight: 800;
    border-top: 1px solid #e2e8f0;
    border-bottom: 2.5px solid #0B3D2E;
  }
  tbody td {
    padding: 9px 10px;
    border-bottom: 1px solid #e2e8f0;
    vertical-align: top;
  }
  tbody tr { background: #ffffff; }
  tbody tr.alt-row { background: #F8FAFC; }
  .col-idx { width: 42px; color: #64748b; font-weight: 700; }
  .item-name { font-weight: 700; color: #0f172a; }
  .item-barcode { font-size: 10.5px; color: #64748b; font-family: monospace; margin-top: 2px; }
  .unit-sub { font-size: 11px; color: #64748b; }
  .total-cell { font-weight: 800; color: #0B3D2E; }
  .summary-outer {
    display: flex;
    justify-content: flex-end;
    margin-bottom: 18px;
  }
  .summary-box {
    width: 330px;
    border: 1.5px solid #cbd5e1;
    border-radius: 10px;
    padding: 12px 14px;
    background: #ffffff;
  }
  .sum-row {
    display: flex;
    justify-content: space-between;
    padding: 4px 0;
    font-size: 12.5px;
  }
  .final-green-box {
    margin-top: 8px;
    padding: 10px 12px;
    border-radius: 8px;
    background: #ECFDF5;
    border: 1.5px solid #0B3D2E;
    display: flex;
    justify-content: space-between;
    align-items: center;
    color: #0B3D2E;
    font-weight: 900;
    font-size: 16px;
  }
  .words-line {
    margin-top: 8px;
    padding: 6px 10px;
    border-radius: 6px;
    background: #F8FAFC;
    border: 1px dashed #cbd5e1;
    font-size: 11.5px;
    font-weight: 700;
    color: #0B3D2E;
    text-align: center;
  }
  .credit-due-row {
    margin-top: 8px;
    padding: 7px 10px;
    border-radius: 6px;
    background: #FEF2F2;
    border: 1px solid #FECACA;
    display: flex;
    justify-content: space-between;
    color: #DC2626;
    font-weight: 800;
    font-size: 13px;
  }
  .signatures {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 36px;
    margin-top: 22px;
    padding-top: 14px;
    border-top: 1px dashed #cbd5e1;
    text-align: center;
    font-size: 12px;
    font-weight: 700;
    color: #334155;
  }
  .sign-line {
    margin: 30px auto 0;
    width: 75%;
    border-bottom: 1.5px solid #64748b;
  }
  .classic-footer {
    margin-top: 18px;
    padding-top: 12px;
    border-top: 2px solid #0B3D2E;
    text-align: center;
  }
  .footer-policy {
    font-size: 12px;
    font-weight: 700;
    color: #0B3D2E;
    margin-bottom: 8px;
  }
</style>
</head>
<body>
  <div class="sheet">
    <div class="classic-header">
      <div class="header-contact">
        <div>${isAr ? 'جوال المحل:' : 'Phone:'} <strong class="num">${escapeDocHtml(storePhone)}</strong></div>
        <div>${isAr ? 'العنوان:' : 'Address:'} <strong>${escapeDocHtml(storeAddress)}</strong></div>
      </div>
      <div class="header-center">
        <div class="store-title">${escapeDocHtml(storeName)}</div>
        <div class="store-subtitle">${escapeDocHtml(storeSubtitle)}</div>
        <div class="doc-pill">${escapeDocHtml(title)}</div>
      </div>
      <div class="header-logo">W</div>
    </div>

    <div class="body-pad">
      ${
        meta.isCancelled
          ? `<div class="cancelled-banner">${isAr ? 'مستند ملغى بقيد عكسي — أُرجعت الكميات للمخزون' : 'CANCELLED BY REVERSAL ENTRY'}</div>`
          : ''
      }

      <div class="info-box">
        <div class="info-item"><span>${isAr ? 'رقم الفاتورة' : 'Invoice #'}</span><strong class="num">${escapeDocHtml(meta.docNumber)}</strong></div>
        <div class="info-item"><span>${isAr ? 'التاريخ' : 'Date'}</span><strong class="num">${escapeDocHtml(formatDateDisplay(meta.date, language))}</strong></div>
        <div class="info-item"><span>${escapeDocHtml(partyRole)}</span><strong>${escapeDocHtml(meta.partyName)}</strong></div>
        <div class="info-item"><span>${isAr ? 'جوال الزبون' : 'Phone'}</span><strong class="num">${escapeDocHtml(meta.partyPhone)}</strong></div>
        <div class="info-item"><span>${isAr ? 'طريقة الدفع' : 'Payment Method'}</span><strong>${escapeDocHtml(meta.paymentMethodLabel)}</strong></div>
        <div class="info-item"><span>${isAr ? 'اسم البائع' : 'Seller'}</span><strong>${escapeDocHtml(meta.sellerName)}</strong></div>
      </div>

      <table>
        <thead>
          <tr>
            <th class="col-idx">م</th>
            <th>${isAr ? 'الصنف' : 'Item'}</th>
            <th>${isAr ? 'الكمية' : 'Qty'}</th>
            <th>${isAr ? 'سعر الوحدة' : 'Unit Price'}</th>
            <th>${isAr ? 'الإجمالي' : 'Total'}</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <div class="summary-outer">
        <div class="summary-box">
          <div class="sum-row">
            <span>${isAr ? 'الإجمالي قبل الخصم:' : 'Subtotal:'}</span>
            <strong class="num" dir="ltr">${escapeDocHtml(meta.subtotalText)}</strong>
          </div>
          <div class="sum-row">
            <span>${isAr ? 'الخصم:' : 'Discount:'}</span>
            <strong class="num" dir="ltr">${escapeDocHtml(meta.discountText)}</strong>
          </div>
          ${
            meta.taxMinor > 0
              ? `<div class="sum-row"><span>${isAr ? 'الضريبة:' : 'Tax:'}</span><strong class="num" dir="ltr">${escapeDocHtml(meta.taxText)}</strong></div>`
              : ''
          }
          <div class="final-green-box">
            <span>${isAr ? 'الإجمالي النهائي' : 'Final Total'}</span>
            <span class="num" dir="ltr">${escapeDocHtml(meta.finalTotalText)}</span>
          </div>
          <div class="words-line">${escapeDocHtml(meta.amountWordsAr)}</div>
          ${
            meta.isCredit && meta.remainingMinor > 0
              ? `<div class="credit-due-row"><span>${isAr ? 'المتبقي على الزبون' : 'Customer Balance Due'}</span><span class="num" dir="ltr">${escapeDocHtml(meta.remainingText)}</span></div>`
              : ''
          }
        </div>
      </div>

      <div class="signatures">
        <div>
          <div>${isAr ? 'توقيع البائع' : 'Seller Signature'}</div>
          <div class="sign-line"></div>
        </div>
        <div>
          <div>${isAr ? 'توقيع العميل' : 'Customer Signature'}</div>
          <div class="sign-line"></div>
        </div>
      </div>

      <div class="classic-footer">
        <div class="footer-policy">شكراً لزيارتكم - البضاعة المباعة لا ترد ولا تستبدل إلا بفاتورة</div>
        <div>${barcodeSvg}</div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

export async function printErpDocument(
  doc: ErpPrintableDoc,
  businessNameOrBranding: string | StorePrintBranding,
  language: Language,
  format: ErpDocumentFormat = 'A4'
): Promise<boolean> {
  const win = window.open(
    '',
    '_blank',
    format === 'THERMAL' ? 'width=420,height=720' : 'width=880,height=840'
  );
  if (!win) return false;
  const html = await buildErpDocumentPrintHtml(
    doc,
    businessNameOrBranding,
    language,
    format
  );
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  window.setTimeout(() => win.print(), 300);
  return true;
}

export function buildWhatsAppTextForDoc(
  doc: ErpPrintableDoc,
  businessNameOrBranding: string | StorePrintBranding,
  language: Language
): string {
  const branding: StorePrintBranding =
    typeof businessNameOrBranding === 'string'
      ? { businessName: businessNameOrBranding }
      : businessNameOrBranding;
  const rawName = branding.businessName?.trim();
  const storeName = rawName && rawName !== 'مدير النظام' ? rawName : 'waffi-plus';
  const isAr = language === Language.AR;
  const meta = normalizeErpDocument(doc, language, branding);
  const linesText = meta.rows
    .map((r) => `${r.index}. ${r.name} (${r.quantity} ${r.unit}) = ${r.lineTotalText}`)
    .join('\n');

  const statusLine = meta.isCancelled ? `\n⚠️ *${isAr ? 'ملغية' : 'CANCELLED'}*` : '';
  const dueLine =
    meta.isCredit && meta.remainingMinor > 0
      ? `\n🔴 *المتبقي على الزبون: ${meta.remainingText}*`
      : '';

  return `*${isAr ? meta.titleAr : meta.titleEn} - ${storeName}*${statusLine}\nرقم الفاتورة: ${meta.docNumber}\nالتاريخ: ${meta.date}\n${meta.partyRoleAr}: ${meta.partyName}\nطريقة الدفع: ${meta.paymentMethodLabel}\n\n*الأصناف:*\n${linesText}\n\nالإجمالي قبل الخصم: ${meta.subtotalText}\nالخصم: ${meta.discountText}\n*الإجمالي النهائي: ${meta.finalTotalText}*\n(${meta.amountWordsAr})${dueLine}`;
}

export function shareErpDocumentWhatsApp(
  doc: ErpPrintableDoc,
  businessNameOrBranding: string | StorePrintBranding,
  language: Language
): void {
  const branding: StorePrintBranding =
    typeof businessNameOrBranding === 'string'
      ? { businessName: businessNameOrBranding }
      : businessNameOrBranding;
  const meta = normalizeErpDocument(doc, language, branding);
  const msg = buildWhatsAppTextForDoc(doc, branding, language);

  const cleanedPhone =
    meta.partyPhone && meta.partyPhone !== '—'
      ? sanitizePhoneForLink(meta.partyPhone).replace(/^\+/, '')
      : '';
  const url = cleanedPhone
    ? `https://wa.me/${cleanedPhone}?text=${encodeURIComponent(msg)}`
    : `https://wa.me/?text=${encodeURIComponent(msg)}`;

  window.open(url, '_blank', 'noopener,noreferrer');
}
