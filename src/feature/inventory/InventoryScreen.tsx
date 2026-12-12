import React, { useEffect, useMemo, useState } from 'react';
import {
  ClipboardCheck,
  ClipboardEdit,
  Coins,
  FolderKanban,
  Lock,
  Package,
  Tags,
} from 'lucide-react';
import { Currency, Language } from '../../domain/model/types';
import { CURRENCY_CONFIGS } from '../../core/formatting/formatters';
import { useErpData } from '../../data/local/erpStore';
import { useLedger } from '../../state/LedgerContext';
import { CurrencySettingsSection } from './sections/CurrencySettingsSection';
import { CategoriesSection } from './sections/CategoriesSection';
import { ItemsSection } from './sections/ItemsSection';
import { PricingSection } from './sections/PricingSection';
import { OpeningBalancesSection } from './sections/OpeningBalancesSection';
import { AdjustmentSection } from './sections/AdjustmentSection';
import { StocktakeReportsSection } from './sections/StocktakeReportsSection';

type InventoryTabId =
  | 'currency'
  | 'categories'
  | 'items'
  | 'pricing'
  | 'opening'
  | 'adjustment'
  | 'stocktake';

export const InventoryScreen: React.FC = () => {
  const { snapshot } = useLedger();
  const { currencySettings, items, categories } = useErpData();
  const lang = snapshot.app_settings.language;
  const isAr = lang === Language.AR;

  const [activeSection, setActiveSection] = useState<InventoryTabId>('items');
  const [itemsCategoryFilter, setItemsCategoryFilter] = useState<string>('ALL');
  const [displayCurrency, setDisplayCurrency] = useState<Currency>(
    currencySettings.primaryCurrency
  );

  const availableDisplayCurrencies = useMemo(() => {
    return Array.from(
      new Set([currencySettings.primaryCurrency, ...currencySettings.secondaryCurrencies])
    );
  }, [currencySettings.primaryCurrency, currencySettings.secondaryCurrencies]);

  useEffect(() => {
    if (!availableDisplayCurrencies.includes(displayCurrency)) {
      setDisplayCurrency(currencySettings.primaryCurrency);
    }
  }, [availableDisplayCurrencies, displayCurrency, currencySettings.primaryCurrency]);

  const sections: Array<{
    id: InventoryTabId;
    labelAr: string;
    labelEn: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    {
      id: 'currency',
      labelAr: 'عملة المخزون',
      labelEn: 'Currency',
      icon: <Coins className="w-4 h-4" />,
    },
    {
      id: 'categories',
      labelAr: 'التصنيفات',
      labelEn: 'Categories',
      icon: <FolderKanban className="w-4 h-4" />,
      badge: categories.length,
    },
    {
      id: 'items',
      labelAr: 'الأصناف',
      labelEn: 'Items',
      icon: <Package className="w-4 h-4" />,
      badge: items.length,
    },
    {
      id: 'pricing',
      labelAr: 'التسعيرة',
      labelEn: 'Pricing',
      icon: <Tags className="w-4 h-4" />,
    },
    {
      id: 'opening',
      labelAr: 'الأرصدة الافتتاحية',
      labelEn: 'Opening Balances',
      icon: <Lock className="w-4 h-4" />,
    },
    {
      id: 'adjustment',
      labelAr: 'التسوية',
      labelEn: 'Adjustments',
      icon: <ClipboardEdit className="w-4 h-4" />,
    },
    {
      id: 'stocktake',
      labelAr: 'الجرد والتقارير',
      labelEn: 'Stocktake & Reports',
      icon: <ClipboardCheck className="w-4 h-4" />,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Top Banner + Display Currency Converter */}
      <div className="rounded-2xl bg-gradient-to-l from-[#0B3D2E] via-[#0F523E] to-[#082E22] text-white border border-[#C9A227]/70 p-4 sm:p-5 shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                {isAr ? 'نظام المخزون والمحاسبة' : 'Inventory & Accounting System'}
              </h1>
              <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-[#C9A227] text-[#0B3D2E]">
                {isAr ? '7 أقسام متكاملة' : '7 Modules'}
              </span>
            </div>
            <p className="text-xs text-emerald-100/85">
              {isAr
                ? `العملة الرئيسية: ${CURRENCY_CONFIGS[currencySettings.primaryCurrency].nameAr} · يمكنك التحويل الفوري لعرض القيم بأي عملة مفعّلة`
                : `Primary currency: ${CURRENCY_CONFIGS[currencySettings.primaryCurrency].nameEn}`}
            </p>
          </div>

          {/* Display Currency Switcher */}
          <div className="flex flex-wrap items-center gap-1.5 bg-black/20 p-1.5 rounded-xl border border-white/15 shrink-0">
            <span className="text-[11px] font-bold text-[#E2C15A] px-2">
              {isAr ? 'عرض القيم بـ:' : 'Display in:'}
            </span>
            {availableDisplayCurrencies.map((curr) => {
              const cfg = CURRENCY_CONFIGS[curr];
              const active = displayCurrency === curr;
              const isPrimary = curr === currencySettings.primaryCurrency;
              return (
                <button
                  key={curr}
                  type="button"
                  onClick={() => setDisplayCurrency(curr)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                    active
                      ? 'bg-[#C9A227] text-[#0B3D2E] shadow-xs'
                      : 'text-white/85 hover:bg-white/10'
                  }`}
                >
                  {isAr ? cfg.nameAr : cfg.code}
                  {isPrimary && (
                    <span className="ms-1 text-[10px] opacity-80">
                      ({isAr ? 'رئيسية' : 'Primary'})
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 7 Sections Navigation Strip */}
      <div
        role="tablist"
        aria-label={isAr ? 'أقسام المخزون' : 'Inventory sections'}
        className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2"
      >
        {sections.map((sec) => {
          const active = activeSection === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveSection(sec.id)}
              className={`min-h-[44px] px-3 py-2 rounded-xl flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer glass-6d-base ${
                active ? 'glass-6d-primary' : 'glass-6d-surface'
              }`}
            >
              <span className={active ? 'text-[#C9A227]' : 'text-[#0B3D2E] dark:text-[#C9A227]'}>
                {sec.icon}
              </span>
              <span className="truncate">{isAr ? sec.labelAr : sec.labelEn}</span>
              {typeof sec.badge === 'number' && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-num ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {sec.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Section Content */}
      <div>
        {activeSection === 'currency' && <CurrencySettingsSection />}
        {activeSection === 'categories' && (
          <CategoriesSection
            onViewLinkedItems={(categoryId) => {
              setItemsCategoryFilter(categoryId);
              setActiveSection('items');
            }}
          />
        )}
        {activeSection === 'items' && (
          <ItemsSection
            displayCurrency={displayCurrency}
            selectedCategoryFilter={itemsCategoryFilter}
            onCategoryFilterChange={setItemsCategoryFilter}
          />
        )}
        {activeSection === 'pricing' && <PricingSection displayCurrency={displayCurrency} />}
        {activeSection === 'opening' && (
          <OpeningBalancesSection displayCurrency={displayCurrency} />
        )}
        {activeSection === 'adjustment' && (
          <AdjustmentSection displayCurrency={displayCurrency} />
        )}
        {activeSection === 'stocktake' && (
          <StocktakeReportsSection displayCurrency={displayCurrency} />
        )}
      </div>
    </div>
  );
};
