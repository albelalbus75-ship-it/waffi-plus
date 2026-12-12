import React, { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, AlertCircle, Keyboard } from 'lucide-react';
import { Language } from '../../domain/model/types';
import { AppButton, AppModal } from '../../core/designsystem/components';

export const BarcodeScannerModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onDetected: (barcode: string) => void;
  language: Language;
}> = ({ open, onClose, onDetected, language }) => {
  const isAr = language === Language.AR;
  const rawId = useId();
  const readerId = `waffi-qr-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const manualInputRef = useRef<HTMLInputElement | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [cameras, setCameras] = useState<Array<{ id: string; label: string }>>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('AUTO');

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setCameraError(null);
    setStarting(true);
    setManualCode('');

    const stopCurrent = async () => {
      const activeScanner = scannerRef.current;
      scannerRef.current = null;
      if (activeScanner) {
        try {
          await activeScanner.stop();
        } catch {
          // ignore
        }
        try {
          activeScanner.clear();
        } catch {
          // ignore
        }
      }
    };

    const startScanner = async () => {
      try {
        await new Promise((r) => setTimeout(r, 140));
        if (cancelled) return;

        await stopCurrent();
        if (cancelled) return;

        let availableCameras: Array<{ id: string; label: string }> = [];
        try {
          availableCameras = await Html5Qrcode.getCameras();
          if (!cancelled) {
            setCameras(availableCameras);
          }
        } catch {
          availableCameras = [];
        }

        if (cancelled) return;

        const scanner = new Html5Qrcode(readerId);
        scannerRef.current = scanner;

        const onDecode = (decodedText: string) => {
          if (cancelled) return;
          const clean = decodedText.trim();
          if (clean) {
            onDetected(clean);
            onClose();
          }
        };

        const config = { fps: 10, qrbox: { width: 240, height: 140 } };

        if (selectedCameraId !== 'AUTO') {
          await scanner.start(selectedCameraId, config, onDecode, () => {});
        } else {
          try {
            await scanner.start({ facingMode: 'environment' }, config, onDecode, () => {});
          } catch {
            // Windows desktop/laptop webcams often reject facingMode: 'environment'; fallback to first camera deviceId
            if (availableCameras.length > 0) {
              await scanner.start(availableCameras[0].id, config, onDecode, () => {});
            } else {
              throw new Error('لم يتم العثور على كاميرا متصلة بالجهاز');
            }
          }
        }

        if (!cancelled) setStarting(false);
      } catch (err) {
        if (cancelled) return;
        setStarting(false);
        const msg = err instanceof Error ? err.message : '';
        setCameraError(
          isAr
            ? `تعذر تشغيل الكاميرا (${msg || 'تأكد من توصيل الكاميرا ومنح الصلاحية'}). يمكنك استخدام قارئ الباركود USB أو الإدخال اليدوي بالأسفل مباشرة.`
            : `Unable to start camera (${msg || 'check camera connection/permission'}). Use a USB scanner or manual entry below.`
        );
        window.setTimeout(() => manualInputRef.current?.focus(), 80);
      }
    };

    void startScanner();

    return () => {
      cancelled = true;
      void stopCurrent();
    };
  }, [open, readerId, selectedCameraId, isAr, onDetected, onClose]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = manualCode.trim();
    if (!clean) return;
    onDetected(clean);
    onClose();
  };

  return (
    <AppModal
      open={open}
      onClose={onClose}
      title={isAr ? 'مسح الباركود بالكاميرا أو USB' : 'Scan Barcode (Camera / USB)'}
      subtitle={
        isAr
          ? 'وجّه الكاميرا نحو الباركود أو امسح بجهاز باركود USB مباشرة'
          : 'Point camera or scan with a USB barcode reader'
      }
      size="md"
    >
      <div className="space-y-4">
        {cameras.length > 1 && (
          <div className="flex items-center gap-2 text-xs">
            <label className="font-bold text-slate-600 dark:text-slate-300 shrink-0">
              {isAr ? 'الكاميرا:' : 'Camera:'}
            </label>
            <select
              value={selectedCameraId}
              onChange={(e) => setSelectedCameraId(e.target.value)}
              className="flex-1 min-h-[36px] px-2.5 py-1 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl"
            >
              <option value="AUTO">{isAr ? 'تلقائي (الافتراضية)' : 'Auto'}</option>
              {cameras.map((cam, idx) => (
                <option key={cam.id} value={cam.id}>
                  {cam.label || `${isAr ? 'كاميرا' : 'Camera'} ${idx + 1}`}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-950 min-h-[210px] flex items-center justify-center">
          <div id={readerId} className="w-full" />
          {starting && !cameraError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white bg-slate-950/75">
              <Camera className="w-6 h-6 text-[#C9A227] animate-pulse" />
              <span className="text-xs font-semibold">
                {isAr ? 'جارٍ تشغيل الكاميرا...' : 'Starting camera...'}
              </span>
            </div>
          )}
        </div>

        {cameraError && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{cameraError}</span>
          </div>
        )}

        <form
          onSubmit={handleManualSubmit}
          className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800"
        >
          <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
            <Keyboard className="w-3.5 h-3.5 text-[#0B3D2E] dark:text-[#C9A227]" />
            <span>
              {isAr
                ? 'أدخل الباركود يدوياً أو امسح بجهاز باركود USB:'
                : 'Enter barcode manually or scan with USB scanner:'}
            </span>
          </label>
          <div className="flex items-center gap-2">
            <input
              ref={manualInputRef}
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder={isAr ? 'اكتب أو امسح رقم الباركود ثم Enter...' : 'Enter or scan barcode...'}
              className="flex-1 min-h-[40px] px-3 py-1.5 text-sm font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
            />
            <AppButton type="submit" size="md" variant="primary" disabled={!manualCode.trim()}>
              {isAr ? 'اعتماد' : 'Use'}
            </AppButton>
          </div>
        </form>
      </div>
    </AppModal>
  );
};
