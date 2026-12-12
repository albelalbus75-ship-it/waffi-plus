import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, Coins, RefreshCw } from 'lucide-react';
import { Currency, Language } from '../../../domain/model/types';
import {
  ALL_CURRENCIES,
  CURRENCY_CONFIGS,
  formatMinorAmount,
  normalizeArabicDigits,
} from '../../../core/formatting/formatters';
import { AppButton, AppCard } from '../../../core/designsystem/components';
import {
  createDefaultCurrencySettings,
  saveCurrencySettings,
  useErpData,
} from '../../../data/local/erpStore';
import { convertMinorBySettings } from '../../../core/erp/currencyUtils';
import { useLedger } from '../../../state/LedgerContext';

export const CurrencySettingsSection: React.FC = () => {
  const { snapshot, showToast } = useLedger();
  const { currencySettings, items } = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  const [primaryCurrency, setPrimaryCurrency] = useState<Currency>(
    currencySettings.primaryCurrency
  );
  const [secondaryCurrencies, setSecondaryCurrencies] = useState<Currency[]>(
    currencySettings.secondaryCurrencies
  );
  const [ratesInput, setRatesInput] = useState<Record<Currency, string>>({
    [Currency.YER]: String(currencySettings.exchangeRates[Currency.YER] ?? 1),
    [Currency.SAR]: String(currencySettings.exchangeRates[Currency.SAR] ?? 140),
    [Currency.USD]: String(currencySettings.exchangeRates[Currency.USD] ?? 530),
  });

  useEffect(() => {
    setPrimaryCurrency(currencySettings.primaryCurrency);
    setSecondaryCurrencies(currencySettings.secondaryCurrencies);
    setRatesInput({
      [Currency.YER]: String(currencySettings.exchangeRates[Currency.YER] ?? 1),
      [Currency.SAR]: String(currencySettings.exchangeRates[Currency.SAR] ?? 140),
      [Currency.USD]: String(currencySettings.exchangeRates[Currency.USD] ?? 530),
    });
  }, [currencySettings]);

  const otherCurrencies = ALL_CURRENCIES.filter((c) => c !== primaryCurrency);

  const handlePrimaryChange = (nextPrimary: Currency) => {
    setPrimaryCurrency(nextPrimary);
    setSecondaryCurrencies(ALL_CURRENCIES.filter((c) => c !== nextPrimary));
  };

  const toggleSecondary = (curr: Currency) => {
    setSecondaryCurrencies((prev) =>
      prev.includes(curr) ? prev.filter((c) => c !== curr) : [...prev, curr]
    );
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedRates: Record<Currency, number> = {
      [Currency.YER]: 1,
      [Currency.SAR]: 1,
      [Currency.USD]: 1,
    };

    for (const curr of ALL_CURRENCIES) {
      if (curr === primaryCurrency) {
        parsedRates[curr] = 1;
        continue;
      }
      const normalized = normalizeArabicDigits(ratesInput[curr] || '').trim();
      const val = Number(normalized);
      if (!Number.isFinite(val) || val <= 0) {
        showToast(
          isAr
            ? `أدخل سعر صرف صحيحاً وأكبر من صفر لعملة ${CURRENCY_CONFIGS[curr].nameAr}`
            : `Enter a valid positive exchange rate for ${curr}`,
          'error'
        );
        return;
      }
      parsedRates[curr] = val;
    }

    saveCurrencySettings({
      primaryCurrency,
      secondaryCurrencies,
      exchangeRates: parsedRates,
    });
    showToast(
      isAr ? 'تم حفظ إعدادات عملة المخزون وأسعار الصرف' : 'Currency & exchange rates saved',
      'success'
    );
  };

  const handleResetDefaults = () => {
    const def = createDefaultCurrencySettings();
    setPrimaryCurrency(def.primaryCurrency);
    setSecondaryCurrencies(def.secondaryCurrencies);
    setRatesInput({
      [Currency.YER]: String(def.exchangeRates[Currency.YER]),
      [Currency.SAR]: String(def.exchangeRates[Currency.SAR]),
      [Currency.USD]: String(def.exchangeRates[Currency.USD]),
    });
  };

  const previewSettings = {
    primaryCurrency,
    secondaryCurrencies,
    exchangeRates: {
      [Currency.YER]: Number(normalizeArabicDigits(ratesInput[Currency.YER])) || 1,
      [Currency.SAR]: Number(normalizeArabicDigits(ratesInput[Currency.SAR])) || 1,
      [Currency.USD]: Number(normalizeArabicDigits(ratesInput[Currency.USD])) || 1,
      [primaryCurrency]: 1,
    },
    updatedAt: currencySettings.updatedAt,
  };

  const totalStockPrimaryMinor = items.reduce(
    (sum, item) =>
      sum +
      convertMinorBySettings(
        Math.round(item.purchasePriceMinor * item.quantity),
        item.currency,
        primaryCurrency,
        previewSettings
      ),
    0
  );

  return (
    <div className="space-y-5">
      <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <AppCard className="lg:col-span-7 space-y-5">
          <div className="flex items-center gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="w-10 h-10 rounded-xl bg-[#0B3D2E] text-[#C9A227] flex items-center justify-center shrink-0">
              <Coins className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {isAr ? 'إعدادات عملة المخزون وأسعار الصرف' : 'Inventory Currency & Exchange Rates'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'جميع تقارير المخزون تُحسب بالعملة الرئيسية مع إمكانية العرض بالعملات الثانوية'
                  : 'All inventory reports default to the primary currency with instant conversion'}
              </p>
            </div>
          </div>

          {/* Primary Currency */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
              {isAr ? 'العملة الرئيسية للمخزون (الافتراضية: ريال يمني)' : 'Primary Currency'}
            </label>
            <div className="grid grid-cols-3 gap-2.5">
              {ALL_CURRENCIES.map((curr) => {
                const cfg = CURRENCY_CONFIGS[curr];
                const active = primaryCurrency === curr;
                return (
                  <button
                    key={curr}
                    type="button"
                    onClick={() => handlePrimaryChange(curr)}
                    className={`p-3 rounded-xl border text-start transition-all cursor-pointer ${
                      active
                        ? 'bg-[#0B3D2E] text-white border-[#C9A227] shadow-sm'
                        : 'bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-[#0B3D2E]/50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold">{cfg.code}</span>
                      {active && <CheckCircle2 className="w-4 h-4 text-[#C9A227]" />}
                    </div>
                    <div className="text-xs font-bold mt-1">
                      {isAr ? cfg.nameAr : cfg.nameEn}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Secondary Currencies & Exchange Rates */}
          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {isAr
                ? 'العملات الثانوية وأسعار الصرف (قابل للتعديل)'
                : 'Secondary Currencies & Editable Exchange Rates'}
            </div>

            <div className="space-y-3">
              {otherCurrencies.map((curr) => {
                const cfg = CURRENCY_CONFIGS[curr];
                const primaryCfg = CURRENCY_CONFIGS[primaryCurrency];
                const enabled = secondaryCurrencies.includes(curr);

                return (
                  <div
                    key={curr}
                    className={`p-3.5 rounded-xl border transition-colors ${
                      enabled
                        ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-800/60'
                        : 'bg-slate-50/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 opacity-75'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={() => toggleSecondary(curr)}
                          className="w-4 h-4 accent-[#0B3D2E] rounded cursor-pointer"
                        />
                        <span className="text-sm font-bold text-slate-900 dark:text-white">
                          {isAr ? `${cfg.nameAr} (${cfg.code})` : `${cfg.nameEn} (${cfg.code})`}
                        </span>
                      </label>

                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 font-num whitespace-nowrap">
                          1 {isAr ? cfg.symbolAr : cfg.symbolEn} =
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={ratesInput[curr]}
                          onChange={(e) =>
                            setRatesInput((prev) => ({ ...prev, [curr]: e.target.value }))
                          }
                          className="w-28 min-h-[38px] px-3 py-1 text-sm font-bold font-num bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2E]"
                        />
                        <span className="text-xs font-bold text-[#0B3D2E] dark:text-[#C9A227] whitespace-nowrap">
                          {isAr ? primaryCfg.symbolAr : primaryCfg.symbolEn}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <AppButton type="submit" variant="primary">
              {isAr ? 'حفظ إعدادات العملة' : 'Save Currency Settings'}
            </AppButton>
            <AppButton
              type="button"
              variant="outline"
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={handleResetDefaults}
            >
              {isAr ? 'الافتراضي (ريال يمني)' : 'Reset Defaults'}
            </AppButton>
          </div>
        </AppCard>

        {/* Live Conversion Preview */}
        <AppCard className="lg:col-span-5 space-y-4">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-800">
            <ArrowLeftRight className="w-5 h-5 text-[#C9A227]" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {isAr ? 'معاينة التحويل الفوري لقيمة المخزون' : 'Live Stock Valuation Conversion'}
            </h3>
          </div>

          <div className="p-4 rounded-2xl bg-[#0B3D2E] text-white border border-[#C9A227]/60 space-y-1">
            <div className="text-xs text-[#E2C15A] font-semibold">
              {isAr ? 'إجمالي قيمة المخزون بالعملة الرئيسية' : 'Total Inventory Value (Primary)'}
            </div>
            <div dir="ltr" className="text-2xl font-extrabold font-num tabular-nums w-fit">
              {formatMinorAmount(totalStockPrimaryMinor, primaryCurrency, lang)}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-xs font-bold text-slate-500 dark:text-slate-400">
              {isAr ? 'المعادل بالعملات الثانوية:' : 'Equivalent in Secondary Currencies:'}
            </div>
            {secondaryCurrencies.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'لم يتم تفعيل عملات ثانوية حالياً.'
                  : 'No secondary currencies enabled.'}
              </p>
            ) : (
              secondaryCurrencies.map((sec) => {
                const converted = convertMinorBySettings(
                  totalStockPrimaryMinor,
                  primaryCurrency,
                  sec,
                  previewSettings
                );
                const cfg = CURRENCY_CONFIGS[sec];
                return (
                  <div
                    key={sec}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between"
                  >
                    <div>
                      <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                        {isAr ? cfg.nameAr : cfg.nameEn}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-num">
                        1 {cfg.symbolAr} = {previewSettings.exchangeRates[sec]}{' '}
                        {CURRENCY_CONFIGS[primaryCurrency].symbolAr}
                      </div>
                    </div>
                    <div
                      dir="ltr"
                      className="text-base font-extrabold font-num text-[#0B3D2E] dark:text-[#E2C15A]"
                    >
                      {formatMinorAmount(converted, sec, lang)}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </AppCard>
      </form>
    </div>
  );
};
