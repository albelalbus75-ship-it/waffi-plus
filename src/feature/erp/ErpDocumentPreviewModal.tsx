import React, { useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  Ban,
  FileDown,
  FileText,
  Lock,
  MessageCircle,
  PlusCircle,
  Printer,
  Receipt,
  ShieldAlert,
} from 'lucide-react';
import { Language } from '../../domain/model/types';
import {
  buildWhatsAppTextForDoc,
  ErpDocumentFormat,
  ErpPrintableDoc,
  normalizeErpDocument,
  printErpDocument,
  shareErpDocumentWhatsApp,
  StorePrintBranding,
} from '../../core/erp/erpDocumentPrinter';
import { buildCode39Bars } from '../../core/erp/barcodeSvg';
import {
  generateElementPdfAndPngBlobs,
  triggerBlobDownload,
} from '../../core/export/reportExporter';
import { formatDateDisplay } from '../../core/formatting/formatters';
import { AppButton, AppModal, WaffiLogoMark } from '../../core/designsystem/components';
import { useErpData } from '../../data/local/erpStore';
import { useLedger } from '../../state/LedgerContext';

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export const ErpDocumentPreviewModal: React.FC<{
  doc: ErpPrintableDoc | null;
  onClose: () => void;
  onNewSale?: () => void;
  onRequestCancel?: () => void;
}> = ({ doc, onClose, onNewSale, onRequestCancel }) => {
  const { snapshot, activeUser, showToast } = useLedger();
  const { items } = useErpData();
  const settings = snapshot.app_settings;
  const lang = settings.language;
  const isAr = lang === Language.AR;

  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [format, setFormat] = useState<ErpDocumentFormat>('A4');
  const [busyAction, setBusyAction] = useState<'print' | 'pdf' | 'whatsapp' | null>(null);

  const itemBarcodeLookup = useMemo(() => {
    const map: Record<string, string | undefined> = {};
    for (const it of items) {
      if (it.barcode) map[it.id] = it.barcode;
    }
    return map;
  }, [items]);

  const branding: StorePrintBranding = useMemo(() => {
    const rawName = settings.businessName?.trim();
    return {
      businessName: rawName && rawName !== 'مدير النظام' ? rawName : 'waffi-plus',
      businessSubtitle: settings.businessSubtitle?.trim() || 'للجوالات والإكسسوارات',
      businessPhone: settings.businessPhone?.trim() || '—',
      businessAddress: settings.businessAddress?.trim() || '—',
      sellerNameFallback: activeUser?.name || 'مدير النظام',
      itemBarcodeLookup,
    };
  }, [settings, activeUser?.name, itemBarcodeLookup]);

  const meta = useMemo(
    () => (doc ? normalizeErpDocument(doc, lang, branding) : null),
    [doc, lang, branding]
  );

  const barcodeData = useMemo(
    () => (meta ? buildCode39Bars(meta.docNumber) : null),
    [meta]
  );

  if (!doc || !meta) return null;

  const handlePrintA4 = async () => {
    if (busyAction) return;
    setBusyAction('print');
    try {
      const ok = await printErpDocument(doc, branding, lang, format);
      if (!ok) {
        showToast(
          isAr ? 'يرجى السماح بالنوافذ المنبثقة لإتمام الطباعة' : 'Allow popups to print',
          'error'
        );
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadPdf = async () => {
    if (busyAction || !sheetRef.current) return;
    setBusyAction('pdf');
    try {
      const { pdfBlob } = await generateElementPdfAndPngBlobs(sheetRef.current, {
        widthPx: 794,
        scale: 2,
      });
      const fileName = `فاتورة-${meta.docNumber}.pdf`;
      if (Capacitor.isNativePlatform()) {
        const b64 = await blobToBase64(pdfBlob);
        await Filesystem.writeFile({
          path: fileName,
          data: b64,
          directory: Directory.Cache,
        });
        const uri = await Filesystem.getUri({ path: fileName, directory: Directory.Cache });
        await Share.share({ title: fileName, url: uri.uri });
      } else {
        triggerBlobDownload(pdfBlob, fileName);
      }
      showToast(
        isAr ? `تم تحميل ملف PDF للفاتورة (${fileName})` : `Downloaded ${fileName}`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'تعذر إنشاء ملف PDF',
        'error'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendWhatsApp = async () => {
    if (busyAction) return;
    setBusyAction('whatsapp');
    try {
      const textMsg = buildWhatsAppTextForDoc(doc, branding, lang);

      if (sheetRef.current) {
        const { pngBlob, pdfBlob } = await generateElementPdfAndPngBlobs(sheetRef.current, {
          widthPx: 794,
          scale: 2,
        });
        const fileBlob = pngBlob ?? pdfBlob;
        const ext = pngBlob ? 'png' : 'pdf';
        const mime = pngBlob ? 'image/png' : 'application/pdf';
        const fileName = `فاتورة-${meta.docNumber}.${ext}`;

        if (Capacitor.isNativePlatform()) {
          const b64 = await blobToBase64(fileBlob);
          await Filesystem.writeFile({
            path: fileName,
            data: b64,
            directory: Directory.Cache,
          });
          const uri = await Filesystem.getUri({ path: fileName, directory: Directory.Cache });
          await Share.share({
            title: fileName,
            text: textMsg,
            url: uri.uri,
            dialogTitle: 'إرسال الفاتورة عبر واتساب',
          });
          return;
        }

        const file = new File([fileBlob], fileName, { type: mime });
        if (
          typeof navigator !== 'undefined' &&
          typeof navigator.share === 'function' &&
          typeof navigator.canShare === 'function' &&
          navigator.canShare({ files: [file] })
        ) {
          await navigator.share({
            title: `فاتورة ${meta.docNumber}`,
            text: textMsg,
            files: [file],
          });
          return;
        }

        // Desktop browser fallback: download invoice image + open WhatsApp chat
        triggerBlobDownload(fileBlob, fileName);
        shareErpDocumentWhatsApp(doc, branding, lang);
        showToast(
          isAr
            ? `تم تحميل صورة الفاتورة (${fileName}) وفتح واتساب لإرفاقها`
            : 'Invoice image downloaded and WhatsApp opened',
          'info'
        );
        return;
      }

      shareErpDocumentWhatsApp(doc, branding, lang);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      shareErpDocumentWhatsApp(doc, branding, lang);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <AppModal
      open={Boolean(doc)}
      onClose={onClose}
      title={`${isAr ? meta.titleAr : meta.titleEn} · #${meta.docNumber}`}
      size="xl"
    >
      <div className="space-y-4">
        {/* Format Selector + Protection Notice (hidden on print) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFormat('A4')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                format === 'A4'
                  ? 'bg-[#0B3D2E] text-white'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
              }`}
            >
              <FileText className="w-3.5 h-3.5 text-[#C9A227]" />
              <span>{isAr ? 'التصميم الكلاسيكي A4' : 'Classic A4'}</span>
            </button>
            <button
              type="button"
              onClick={() => setFormat('THERMAL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                format === 'THERMAL'
                  ? 'bg-[#0B3D2E] text-white'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Receipt className="w-3.5 h-3.5 text-[#C9A227]" />
              <span>{isAr ? 'إيصال 80mm' : '80mm Thermal'}</span>
            </button>
          </div>

          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
            <Lock className="w-3.5 h-3.5 text-[#0B3D2E] dark:text-[#C9A227]" />
            <span>
              {isAr
                ? 'لا يمكن تعديل الفاتورة بعد الحفظ — الإلغاء بقيد عكسي فقط'
                : 'Read-only after save'}
            </span>
          </div>
        </div>

        {/* CLASSIC GREEN & WHITE RTL INVOICE SHEET */}
        <div
          ref={sheetRef}
          dir="rtl"
          className={`mx-auto bg-white text-slate-900 rounded-2xl border border-slate-300 shadow-lg overflow-hidden ${
            format === 'THERMAL' ? 'max-w-[360px]' : 'w-full'
          }`}
        >
          {/* Dark Green Top Header Rectangle + Thin Gold Underline */}
          <div className="bg-[#0B3D2E] text-white px-4 sm:px-6 py-4 border-b-[3px] border-[#C9A227] flex flex-col sm:flex-row items-center justify-between gap-3">
            {/* Right (RTL start): Store Phone & Address */}
            <div className="text-[11.5px] leading-relaxed text-slate-200 text-center sm:text-start sm:min-w-[165px]">
              <div>
                {isAr ? 'جوال المحل:' : 'Phone:'}{' '}
                <strong className="font-num text-white">{branding.businessPhone}</strong>
              </div>
              <div>
                {isAr ? 'العنوان:' : 'Address:'}{' '}
                <strong className="text-white">{branding.businessAddress}</strong>
              </div>
            </div>

            {/* Center: Shop Name & Subtitle */}
            <div className="text-center flex-1">
              <div className="text-2xl font-black tracking-tight text-white">
                {branding.businessName}
              </div>
              <div className="text-xs font-bold text-[#E2C15A] mt-0.5">
                {branding.businessSubtitle}
              </div>
              <span className="inline-block mt-1.5 px-3 py-0.5 rounded-full bg-white/15 border border-[#C9A227] text-[11px] font-bold text-white">
                {isAr ? meta.titleAr : meta.titleEn}
              </span>
            </div>

            {/* Left (RTL end): Shop Logo */}
            <div className="shrink-0 bg-white rounded-2xl p-1 border-2 border-[#C9A227]">
              <WaffiLogoMark size={48} />
            </div>
          </div>

          <div className="p-4 sm:p-6 space-y-4">
            {meta.isCancelled && (
              <div className="p-2.5 rounded-xl border-2 border-dashed border-red-500 bg-red-50 text-red-700 text-xs font-extrabold flex items-center justify-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>
                  {isAr
                    ? 'فاتورة ملغية بقيد عكسي — أُرجعت الكميات للمخزون ولا تُحتسب في الرصيد'
                    : 'CANCELLED BY REVERSAL ENTRY'}
                </span>
              </div>
            )}

            {/* White Box: Invoice Metadata */}
            <div
              className={`bg-white border border-slate-300 rounded-xl p-3.5 grid gap-2.5 text-xs ${
                format === 'THERMAL' ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'
              }`}
            >
              <div>
                <span className="block text-[11px] text-slate-500">
                  {isAr ? 'رقم الفاتورة' : 'Invoice #'}
                </span>
                <strong className="font-num text-slate-900">{meta.docNumber}</strong>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500">
                  {isAr ? 'التاريخ' : 'Date'}
                </span>
                <strong className="font-num text-slate-900">
                  {formatDateDisplay(meta.date, lang)}
                </strong>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500">
                  {isAr ? `اسم ${meta.partyRoleAr}` : meta.partyRoleEn}
                </span>
                <strong className="text-slate-900">{meta.partyName}</strong>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500">
                  {isAr ? `جوال ${meta.partyRoleAr}` : 'Phone'}
                </span>
                <strong className="font-num text-slate-900">{meta.partyPhone}</strong>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500">
                  {isAr ? 'طريقة الدفع' : 'Payment'}
                </span>
                <strong className="text-slate-900">{meta.paymentMethodLabel}</strong>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500">
                  {isAr ? 'اسم البائع' : 'Seller'}
                </span>
                <strong className="text-slate-900">{meta.sellerName}</strong>
              </div>
            </div>

            {/* 5-Column Items Table with Green Header Divider & Alternating White/Light Gray Rows */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-start border-collapse text-xs">
                <thead>
                  <tr className="bg-white text-[#0B3D2E] border-b-[2.5px] border-[#0B3D2E]">
                    <th className="px-3 py-2.5 text-start font-extrabold w-10">م</th>
                    <th className="px-3 py-2.5 text-start font-extrabold">
                      {isAr ? 'الصنف' : 'Item'}
                    </th>
                    <th className="px-3 py-2.5 text-start font-extrabold">
                      {isAr ? 'الكمية' : 'Qty'}
                    </th>
                    <th className="px-3 py-2.5 text-start font-extrabold">
                      {isAr ? 'سعر الوحدة' : 'Unit Price'}
                    </th>
                    <th className="px-3 py-2.5 text-start font-extrabold">
                      {isAr ? 'الإجمالي' : 'Total'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {meta.rows.map((r, idx) => (
                    <tr
                      key={`${r.index}_${r.name}`}
                      className={idx % 2 === 1 ? 'bg-slate-50' : 'bg-white'}
                    >
                      <td className="px-3 py-2.5 font-num font-bold text-slate-500">{r.index}</td>
                      <td className="px-3 py-2.5">
                        <div className="font-bold text-slate-900">{r.name}</div>
                        {r.barcode && (
                          <div className="text-[10.5px] font-mono text-slate-500 mt-0.5">
                            {isAr ? `باركود: ${r.barcode}` : r.barcode}
                          </div>
                        )}
                        {typeof r.returnedQty === 'number' && r.returnedQty > 0 && (
                          <div className="text-[10px] font-bold text-amber-700 mt-0.5">
                            {isAr ? `مرتجع: ${r.returnedQty}` : `Returned: ${r.returnedQty}`}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-num font-bold text-slate-800 whitespace-nowrap">
                        {r.quantity}{' '}
                        <span className="text-[10.5px] font-normal text-slate-500">
                          {r.unit}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-num text-slate-800 whitespace-nowrap">
                        <span dir="ltr">{r.unitPriceText}</span>
                      </td>
                      <td className="px-3 py-2.5 font-num font-extrabold text-[#0B3D2E] whitespace-nowrap">
                        <span dir="ltr">{r.lineTotalText}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Bottom-Left Summary Box (in RTL `justify-end` aligns on the left side!) */}
            <div className="flex justify-end">
              <div
                className={`border border-slate-300 rounded-xl p-3.5 bg-white space-y-2 text-xs ${
                  format === 'THERMAL' ? 'w-full' : 'w-full sm:w-80'
                }`}
              >
                <div className="flex items-center justify-between text-slate-700">
                  <span>{isAr ? 'الإجمالي قبل الخصم:' : 'Subtotal:'}</span>
                  <strong dir="ltr" className="font-num">
                    {meta.subtotalText}
                  </strong>
                </div>
                <div className="flex items-center justify-between text-slate-700">
                  <span>{isAr ? 'الخصم:' : 'Discount:'}</span>
                  <strong dir="ltr" className="font-num">
                    {meta.discountText}
                  </strong>
                </div>
                {meta.taxMinor > 0 && (
                  <div className="flex items-center justify-between text-slate-700">
                    <span>{isAr ? 'الضريبة:' : 'Tax:'}</span>
                    <strong dir="ltr" className="font-num">
                      {meta.taxText}
                    </strong>
                  </div>
                )}

                {/* Final Total Inside Light Green Box */}
                <div className="p-2.5 rounded-lg bg-[#ECFDF5] border-[1.5px] border-[#0B3D2E] flex items-center justify-between text-[#0B3D2E]">
                  <span className="text-sm font-black">
                    {isAr ? 'الإجمالي النهائي' : 'Final Total'}
                  </span>
                  <span dir="ltr" className="text-base font-black font-num">
                    {meta.finalTotalText}
                  </span>
                </div>

                {/* Amount in Arabic Words */}
                <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-dashed border-slate-300 text-[11px] font-bold text-[#0B3D2E] text-center">
                  {meta.amountWordsAr}
                </div>

                {/* Remaining Balance in Red when Credit Invoice */}
                {meta.isCredit && meta.remainingMinor > 0 && (
                  <div className="p-2 rounded-lg bg-red-50 border border-red-200 flex items-center justify-between text-red-600 font-extrabold text-xs">
                    <span>{isAr ? 'المتبقي على الزبون' : 'Customer Due Balance'}</span>
                    <span dir="ltr" className="font-num">
                      {meta.remainingText}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Signatures Row: Seller on Right (start), Customer on Left (end) */}
            {format === 'A4' && (
              <div className="pt-4 mt-4 border-t border-dashed border-slate-300 grid grid-cols-2 gap-8 text-center text-xs font-bold text-slate-700">
                <div>
                  <div>{isAr ? 'توقيع البائع' : 'Seller Signature'}</div>
                  <div className="mt-7 border-b border-slate-400 w-3/4 mx-auto" />
                </div>
                <div>
                  <div>{isAr ? 'توقيع العميل' : 'Customer Signature'}</div>
                  <div className="mt-7 border-b border-slate-400 w-3/4 mx-auto" />
                </div>
              </div>
            )}

            {/* Footer: Policy Phrase & Centered Invoice Number Barcode */}
            <div className="pt-3 mt-2 border-t-2 border-[#0B3D2E] text-center space-y-2">
              <div className="text-xs font-bold text-[#0B3D2E]">
                شكراً لزيارتكم - البضاعة المباعة لا ترد ولا تستبدل إلا بفاتورة
              </div>
              {barcodeData && (
                <div className="flex justify-center">
                  <svg
                    viewBox={`0 0 ${barcodeData.totalWidth} 52`}
                    className="h-12 max-w-[230px]"
                    role="img"
                    aria-label={barcodeData.normalized}
                  >
                    <rect
                      x="0"
                      y="0"
                      width={barcodeData.totalWidth}
                      height={52}
                      fill="#ffffff"
                    />
                    {barcodeData.rects.map((r, i) => (
                      <rect
                        key={i}
                        x={r.x}
                        y={0}
                        width={r.width}
                        height={38}
                        fill="#0f172a"
                      />
                    ))}
                    <text
                      x={barcodeData.totalWidth / 2}
                      y={49}
                      textAnchor="middle"
                      fontFamily="monospace"
                      fontSize="10"
                      fontWeight="700"
                      fill="#0B3D2E"
                    >
                      {barcodeData.normalized}
                    </text>
                  </svg>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Action Buttons Bar (excluded from captured sheetRef & print!) */}
        <div className="no-print grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
          <AppButton
            variant="primary"
            disabled={busyAction !== null}
            icon={<Printer className="w-4 h-4 text-[#C9A227]" />}
            onClick={() => void handlePrintA4()}
          >
            {busyAction === 'print'
              ? isAr
                ? 'جارٍ الطباعة...'
                : 'Printing...'
              : isAr
              ? 'طباعة A4'
              : 'Print A4'}
          </AppButton>

          <AppButton
            variant="success"
            disabled={busyAction !== null}
            icon={<MessageCircle className="w-4 h-4" />}
            onClick={() => void handleSendWhatsApp()}
          >
            {busyAction === 'whatsapp'
              ? isAr
                ? 'جارٍ التجهيز...'
                : 'Preparing...'
              : isAr
              ? 'إرسال واتساب'
              : 'WhatsApp'}
          </AppButton>

          <AppButton
            variant="outline"
            disabled={busyAction !== null}
            icon={<FileDown className="w-4 h-4 text-[#0B3D2E] dark:text-[#C9A227]" />}
            onClick={() => void handleDownloadPdf()}
          >
            {busyAction === 'pdf'
              ? isAr
                ? 'جارٍ الحفظ...'
                : 'Generating...'
              : isAr
              ? 'تحميل PDF'
              : 'Download PDF'}
          </AppButton>

          <AppButton
            variant="secondary"
            disabled={busyAction !== null}
            icon={<PlusCircle className="w-4 h-4 text-[#0B3D2E]" />}
            onClick={() => {
              if (onNewSale) {
                onNewSale();
              } else {
                onClose();
              }
            }}
          >
            {isAr ? 'فاتورة جديدة' : 'New Invoice'}
          </AppButton>
        </div>

        {onRequestCancel && !meta.isCancelled && (
          <div className="no-print flex justify-end">
            <AppButton
              size="sm"
              variant="danger"
              icon={<Ban className="w-3.5 h-3.5" />}
              onClick={onRequestCancel}
            >
              {isAr ? 'إلغاء الفاتورة بقيد عكسي' : 'Cancel Invoice (Reversal)'}
            </AppButton>
          </div>
        )}
      </div>
    </AppModal>
  );
};
