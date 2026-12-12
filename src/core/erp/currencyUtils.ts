import { Currency, Language } from '../../domain/model/types';
import { InventoryCurrencySettings, InventoryItem } from '../../domain/model/erpTypes';
import { formatMinorAmount } from '../formatting/formatters';

/**
 * Converts an amount in minor units from `fromCurrency` to `toCurrency`
 * using the configured inventory exchange rates (expressed as units of primaryCurrency per 1 unit of foreign currency).
 */
export function convertMinorBySettings(
  amountMinor: number,
  fromCurrency: Currency,
  toCurrency: Currency,
  settings: InventoryCurrencySettings
): number {
  if (fromCurrency === toCurrency || amountMinor === 0) {
    return Math.round(amountMinor);
  }
  const primary = settings.primaryCurrency;
  const fromRate = fromCurrency === primary ? 1 : Math.max(0.0001, settings.exchangeRates[fromCurrency] || 1);
  const toRate = toCurrency === primary ? 1 : Math.max(0.0001, settings.exchangeRates[toCurrency] || 1);

  const inPrimary = amountMinor * fromRate;
  return Math.round(inPrimary / toRate);
}

export function formatConvertedMinor(
  amountMinor: number,
  fromCurrency: Currency,
  displayCurrency: Currency,
  settings: InventoryCurrencySettings,
  language: Language = Language.AR,
  options?: { showSign?: boolean; hideSymbol?: boolean }
): string {
  const converted = convertMinorBySettings(amountMinor, fromCurrency, displayCurrency, settings);
  return formatMinorAmount(converted, displayCurrency, language, options);
}

export function getItemPricingMinor(item: InventoryItem): {
  purchaseMinor: number;
  wholesaleMinor: number;
  retailMinor: number;
  specialMinor: number;
} {
  return {
    purchaseMinor: item.purchasePriceMinor,
    wholesaleMinor: item.wholesalePriceMinor ?? item.salePriceMinor,
    retailMinor: item.salePriceMinor,
    specialMinor: item.specialPriceMinor ?? item.salePriceMinor,
  };
}
