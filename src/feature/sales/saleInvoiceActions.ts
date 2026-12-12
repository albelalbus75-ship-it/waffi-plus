import { Language } from '../../domain/model/types';
import { ErpInvoice, SALE_UNIT_CONFIG } from '../../domain/model/erpTypes';
import {
  formatDateDisplay,
  formatMinorAmount,
  sanitizePhoneForLink,
} from '../../core/formatting/formatters';

function escapeHtml(str: string): string {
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
      return isAr ? 'آجل (على الحساب)' : 'Credit';
    case 'CARD':
      return isAr ? 'شبكة / تحويل' : 'Card / Transfer';
    case 'CASH':
    default:
      return isAr ? 'كاش (نقداً)' : 'Cash';
  }
}

export function printSaleInvoice(
  invoice: ErpInvoice,
  businessName: string,
  language: Language
): boolean {
  const isAr = language === Language.AR;
  const rowsHtml = invoice.items
    .map((line) => {
      const unitLabel = line.unit
        ? isAr
          ? SALE_UNIT_CONFIG[line.unit].labelAr
          : SALE_UNIT_CONFIG[line.unit].labelEn
        : isAr
        ? 'حبة'
        : 'Piece';
      return `<tr>
        <td>${escapeHtml(line.itemName)}</td>
        <td>${escapeHtml(unitLabel)}</td>
        <td>${line.quantity}</td>
        <td>${escapeHtml(formatMinorAmount(line.unitPriceMinor, invoice.currency, language))}</td>
        <td><strong>${escapeHtml(formatMinorAmount(line.lineTotalMinor, invoice.currency, language))}</strong></td>
      </tr>`;
    })
    .join('');

  const html = `<!doctype html>
<html lang="${isAr ? 'ar' : 'en'}" dir="${isAr ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(invoice.invoiceNumber)} — وَفّي</title>
<style>
  body { font-family: Tahoma, Arial, sans-serif; padding: 24px; color: #0f172a; max-width: 720px; margin: 0 auto; }
  .head { border-bottom: 3px solid #C9A227; padding-bottom: 12px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: flex-start; }
  .brand { font-size: 20px; font-weight: bold; color: #0B3D2E; }
  .meta { font-size: 12px; color: #475569; margin-top: 4px; }
  .info-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; margin-bottom: 16px; font-size: 12px; background: #f8fafc; padding: 10px 12px; border-radius: 8px; border: 1px solid #e2e8f0; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 16px; }
  th { background: #0B3D2E; color: #fff; padding: 8px; text-align: ${isAr ? 'right' : 'left'}; }
  td { border-bottom: 1px solid #e2e8f0; padding: 8px; }
  .totals { width: 280px; margin-inline-start: auto; font-size: 13px; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; }
  .totals .row { display: flex; justify-content: space-between; padding: 4px 0; }
  .totals .final { border-top: 2px solid #0B3D2E; margin-top: 6px; padding-top: 6px; font-weight: bold; font-size: 15px; color: #0B3D2E; }
</style>
</head>
<body>
  <div class="head">
    <div>
      <div class="brand">${escapeHtml(businessName || 'وَفّي - Waffi')}</div>
      <div class="meta">${isAr ? 'فاتورة مبيعات' : 'Sales Invoice'}: <strong>${escapeHtml(invoice.invoiceNumber)}</strong></div>
    </div>
    <div class="meta">${escapeHtml(formatDateDisplay(invoice.date, language))}</div>
  </div>
  <div class="info-grid">
    <div>${isAr ? 'الزبون:' : 'Customer:'} <strong>${escapeHtml(invoice.partyName || 'زبون نقدي')}</strong></div>
    <div>${isAr ? 'طريقة الدفع:' : 'Payment:'} <strong>${escapeHtml(getPaymentMethodLabel(invoice.paymentMethod, isAr))}</strong></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>${isAr ? 'الصنف' : 'Item'}</th>
        <th>${isAr ? 'الوحدة' : 'Unit'}</th>
        <th>${isAr ? 'الكمية' : 'Qty'}</th>
        <th>${isAr ? 'السعر' : 'Price'}</th>
        <th>${isAr ? 'الإجمالي' : 'Total'}</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <div class="totals">
    <div class="row"><span>${isAr ? 'الإجمالي قبل الخصم' : 'Subtotal'}</span><span>${escapeHtml(formatMinorAmount(invoice.subtotalMinor, invoice.currency, language))}</span></div>
    <div class="row"><span>${isAr ? 'الخصم' : 'Discount'}</span><span>${escapeHtml(formatMinorAmount(invoice.discountMinor, invoice.currency, language))}</span></div>
    <div class="row final"><span>${isAr ? 'الإجمالي النهائي' : 'Final Total'}</span><span>${escapeHtml(formatMinorAmount(invoice.totalMinor, invoice.currency, language))}</span></div>
    <div class="row"><span>${isAr ? 'المدفوع' : 'Paid'}</span><span>${escapeHtml(formatMinorAmount(invoice.paidMinor, invoice.currency, language))}</span></div>
    <div class="row"><span>${isAr ? 'المتبقي' : 'Remaining'}</span><span>${escapeHtml(formatMinorAmount(invoice.remainingMinor, invoice.currency, language))}</span></div>
  </div>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=840,height=720');
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  window.setTimeout(() => win.print(), 250);
  return true;
}

export function shareSaleInvoiceWhatsApp(
  invoice: ErpInvoice,
  businessName: string,
  language: Language
): void {
  const isAr = language === Language.AR;
  const linesText = invoice.items
    .map((line, i) => {
      const unitLabel = line.unit
        ? SALE_UNIT_CONFIG[line.unit].labelAr
        : 'حبة';
      return `${i + 1}. ${line.itemName} (${line.quantity} ${unitLabel}) = ${formatMinorAmount(
        line.lineTotalMinor,
        invoice.currency,
        language
      )}`;
    })
    .join('\n');

  const msg = isAr
    ? `*فاتورة مبيعات - ${businessName || 'وفّي'}*\nرقم الفاتورة: ${invoice.invoiceNumber}\nالتاريخ: ${invoice.date}\nالزبون: ${invoice.partyName || 'زبون نقدي'}\nطريقة الدفع: ${getPaymentMethodLabel(invoice.paymentMethod, true)}\n\n*الأصناف:*\n${linesText}\n\nالإجمالي قبل الخصم: ${formatMinorAmount(invoice.subtotalMinor, invoice.currency, language)}\nالخصم: ${formatMinorAmount(invoice.discountMinor, invoice.currency, language)}\n*الإجمالي النهائي: ${formatMinorAmount(invoice.totalMinor, invoice.currency, language)}*\nالمدفوع: ${formatMinorAmount(invoice.paidMinor, invoice.currency, language)} | المتبقي: ${formatMinorAmount(invoice.remainingMinor, invoice.currency, language)}`
    : `Sales Invoice ${invoice.invoiceNumber}\nTotal: ${formatMinorAmount(invoice.totalMinor, invoice.currency, language)}`;

  const cleanedPhone = invoice.partyPhone
    ? sanitizePhoneForLink(invoice.partyPhone).replace(/^\+/, '')
    : '';
  const url = cleanedPhone
    ? `https://wa.me/${cleanedPhone}?text=${encodeURIComponent(msg)}`
    : `https://wa.me/?text=${encodeURIComponent(msg)}`;

  window.open(url, '_blank', 'noopener,noreferrer');
}
