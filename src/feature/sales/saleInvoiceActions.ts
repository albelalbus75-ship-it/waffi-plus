import { Language } from '../../domain/model/types';
import { ErpInvoice } from '../../domain/model/erpTypes';
import {
  getPaymentMethodLabel,
  printErpDocument,
  shareErpDocumentWhatsApp,
} from '../../core/erp/erpDocumentPrinter';

export { getPaymentMethodLabel };

export async function printSaleInvoice(
  invoice: ErpInvoice,
  businessName: string,
  language: Language
): Promise<boolean> {
  return printErpDocument({ kind: 'SALE', invoice }, businessName, language, 'A4');
}

export function shareSaleInvoiceWhatsApp(
  invoice: ErpInvoice,
  businessName: string,
  language: Language
): void {
  shareErpDocumentWhatsApp({ kind: 'SALE', invoice }, businessName, language);
}
