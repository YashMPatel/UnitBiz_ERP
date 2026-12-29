import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { LocalQrImage } from './LocalQrImage';

export type PrintCurrency = 'INR' | 'CAD' | 'USD';
export type PrintPaymentStatus = 'PAID' | 'UNPAID';

export interface PrintCompany {
  name: string;
  state?: string;
  registrationId?: string;
  address?: string;
  factoryAddress?: string;
  phone?: string;
  email?: string;
  taxId?: string;
  msmeNo?: string;
  cinNo?: string;
  logoDataUrl?: string;
  bankName?: string;
  bankBranch?: string;
  bankAccountName?: string;
  bankAccountNo?: string;
  bankIfsc?: string;
  upiId?: string;
}

export interface PrintParty {
  name: string;
  state?: string;
  address?: string;
  phone?: string;
  email?: string;
  taxId?: string;
  panNo?: string;
  contactPerson?: string;
  printPrefs?: {
    show_phone?: boolean;
    show_email?: boolean;
    show_pan?: boolean;
    show_contact_person?: boolean;
  };
}

export interface InvoiceDisplayPrefs {
  invoice_style?: 'classic' | 'modern';
  inv_show_logo?: boolean;
  inv_show_phone_email?: boolean;
  inv_show_factory_address?: boolean;
  inv_show_pan?: boolean;
  inv_show_msme?: boolean;
  inv_show_cin?: boolean;
  inv_show_bank_qr?: boolean;
  inv_show_hsn_summary?: boolean;
  hsn_digits?: 4 | 6 | 8;
}

export interface InvoiceLine {
  description: string;
  quantity: number;
  unit?: string;
  unitPrice: number;
  discount?: number;
  taxAmount?: number;
  grossAmount?: number;
  lineTotal?: number;
  hsnCode?: string;
  discountPct?: number;
  weightKg?: number;
  altUnit?: string;
  altUnitFactor?: number;
  pkgsText?: string;
  pieceNos?: string;
  gstRate?: number;
}

export interface SalesInvoicePrintProps {
  company: PrintCompany;
  customer: PrintParty;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate?: string;
  currency: PrintCurrency;
  lines: InvoiceLine[];
  grossAmount?: number;
  baseAmount?: number;
  taxAmount?: number;
  otherCuts?: number;
  otherCutsLabel?: string;
  roundOff?: number;
  grandTotal?: number;
  amountPaid?: number;
  balanceDue?: number;
  status?: PrintPaymentStatus;
  notes?: string;
  locale?: string;
  authorizedSignatory?: string;
  taxRate?: number;
  taxType?: string;
  approvalStatus?: string;
  onClose?: () => void;
  supplierInvoiceNo?: string;
  deliveryNote?: string;
  paymentTerms?: string;
  referenceNo?: string;
  buyerOrderNo?: string;
  buyerOrderDate?: string;
  dispatchDocNo?: string;
  deliveryNoteDate?: string;
  dispatchedThrough?: string;
  destination?: string;
  termsOfDelivery?: string;
  totalParcels?: string;
  shipTo?: { name?: string; address?: string; taxId?: string; state?: string };
  displayPrefs?: InvoiceDisplayPrefs;
  transportMode?: string;
  transportRef?: string;
}

export interface PayslipPrintData {
  employee: PrintParty;
  employeeNumber?: string;
  payPeriod: string;
  paymentDate: string;
  currency: PrintCurrency;
  grossAmount: number;
  baseAmount: number;
  taxAmount?: number;
  otherCuts?: number;
  otherCutsLabel?: string;
  vacationPay?: number;
  pf?: number;
  pt?: number;
  esi?: number;
  ded1Label?: string;
  ded2Label?: string;
  ded3Label?: string;
  advanceDeduction?: number;
  payoutMode?: string;
  accountDetails?: string;
  workNote?: string;
  netPay?: number;
  amountPaid?: number;
  status?: PrintPaymentStatus;
}

export interface PurchaseBillPrintProps {
  company: PrintCompany;
  supplier: PrintParty;
  billNumber: string;
  billDate: string;
  dueDate?: string;
  currency: PrintCurrency;
  lines: (InvoiceLine & { lotNumber?: string; batchSpecs?: string })[];
  baseAmount: number;
  taxAmount: number;
  grandTotal: number;
  status?: PrintPaymentStatus;
  notes?: string;
  locale?: string;
  authorizedSignatory?: string;
  taxRate?: number;
  taxType?: string;
  approvalStatus?: string;
  onClose?: () => void;
  supplierInvoiceNo?: string;
  transportMode?: string;
  transportRef?: string;
  displayPrefs?: InvoiceDisplayPrefs;
}

export interface PaymentVoucherPrintProps {
  company: PrintCompany;
  voucherNumber: string;
  date: string;
  voucherTitle: string;
  partyName: string;
  costCentre: string;
  paymentMode: string;
  currency: PrintCurrency;
  amountValue: number;
  narration?: string;
  utrOrCheque?: string;
  clearedDate?: string;
  locale?: string;
  authorizedSignatory?: string;
  taxRate?: number;
  taxType?: string;
  approvalStatus?: string;
  onClose?: () => void;
  supplierInvoiceNo?: string;
  transportMode?: string;
  transportRef?: string;
}

export interface PayslipPrintProps {
  company: PrintCompany;
  slips: PayslipPrintData[];
  locale?: string;
  authorizedSignatory?: string;
  taxRate?: number;
  taxType?: string;
  approvalStatus?: string;
  onClose?: () => void;
  supplierInvoiceNo?: string;
  transportMode?: string;
  transportRef?: string;
}

export interface LedgerPrintEntry {
  date: string;
  voucherNumber: string;
  description: string;
  party?: string;
  grossAmount?: number;
  baseAmount?: number;
  taxAmount?: number;
  otherCuts?: number;
  debit: number;
  credit: number;
  balance?: number;
  status?: PrintPaymentStatus;
}

export interface LedgerStatementPrintProps {
  company: PrintCompany;
  accountName: string;
  period: string;
  currency: PrintCurrency;
  entries: LedgerPrintEntry[];
  openingBalance?: number;
  closingBalance?: number;
  locale?: string;
  authorizedSignatory?: string;
  taxRate?: number;
  taxType?: string;
  approvalStatus?: string;
  onClose?: () => void;
  supplierInvoiceNo?: string;
  transportMode?: string;
  transportRef?: string;
}

export interface ReturnNotePrintProps {
  company: PrintCompany;
  party: PrintParty;
  noteType: 'CREDIT' | 'DEBIT';
  noteNumber: string;
  noteDate: string;
  currency: PrintCurrency;
  lines: InvoiceLine[];
  baseAmount: number;
  taxAmount: number;
  grandTotal: number;
  reason?: string;
  locale?: string;
  authorizedSignatory?: string;
  taxRate?: number;
  taxType?: string;
  approvalStatus?: string;
  onClose?: () => void;
  supplierInvoiceNo?: string;
  transportMode?: string;
  transportRef?: string;
}

const DEFAULT_LOCALE: Record<PrintCurrency, string> = {
  INR: 'en-IN',
  CAD: 'en-CA',
  USD: 'en-US',
};

const ONES = [
  'Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitWords(value: number): string {
  if (value < 20) return ONES[value];
  return `${TENS[Math.floor(value / 10)]}${value % 10 ? ` ${ONES[value % 10]}` : ''}`;
}

function threeDigitWords(value: number): string {
  const hundreds = Math.floor(value / 100);
  const remainder = value % 100;
  return [
    hundreds ? `${ONES[hundreds]} Hundred` : '',
    remainder ? twoDigitWords(remainder) : '',
  ].filter(Boolean).join(' ');
}

function indianIntegerWords(value: number): string {
  if (value < 1000) return threeDigitWords(value);
  const scales: [number, string][] = [
    [1_000_000_000_000, 'Kharab'],
    [10_000_000_000, 'Arab'],
    [10_000_000, 'Crore'],
    [100_000, 'Lakh'],
    [1_000, 'Thousand'],
  ];
  for (const [scale, label] of scales) {
    if (value >= scale) {
      const quotient = Math.floor(value / scale);
      const remainder = value % scale;
      return `${indianIntegerWords(quotient)} ${label}${remainder ? ` ${indianIntegerWords(remainder)}` : ''}`;
    }
  }
  return threeDigitWords(value);
}

function internationalIntegerWords(value: number): string {
  if (value < 1000) return threeDigitWords(value);
  const scales: [number, string][] = [
    [1_000_000_000_000_000, 'Quadrillion'],
    [1_000_000_000_000, 'Trillion'],
    [1_000_000_000, 'Billion'],
    [1_000_000, 'Million'],
    [1_000, 'Thousand'],
  ];
  for (const [scale, label] of scales) {
    if (value >= scale) {
      const quotient = Math.floor(value / scale);
      const remainder = value % scale;
      return `${internationalIntegerWords(quotient)} ${label}${remainder ? ` ${internationalIntegerWords(remainder)}` : ''}`;
    }
  }
  return threeDigitWords(value);
}

/** Convert an amount to English words using the selected currency's scale and minor unit. */
export function amountToWords(amount: number, currency: PrintCurrency = 'INR'): string {
  if (!Number.isFinite(amount)) throw new Error('Amount must be a finite number.');
  const minorUnits = Math.round(Math.abs(amount) * 100);
  if (!Number.isSafeInteger(minorUnits)) throw new Error('Amount is outside the supported range.');

  const major = Math.floor(minorUnits / 100);
  const minor = minorUnits % 100;
  const integerWords = currency === 'INR' ? indianIntegerWords : internationalIntegerWords;
  const majorName = currency === 'INR' ? 'Rupee' : 'Dollar';
  const minorName = currency === 'INR' ? 'Paise' : 'Cent';
  const majorPart = `${major === 0 ? 'Zero' : integerWords(major)} ${major === 1 ? majorName : `${majorName}s`}`;
  const minorPart = minor ? ` and ${twoDigitWords(minor)} ${minorName}${minor === 1 ? '' : 's'}` : '';
  return `${amount < 0 ? 'Minus ' : ''}${majorPart}${minorPart} Only`;
}

/** Escape text for callers that need to place it in an HTML string. Components below use JSX text nodes. */
export function escapePrintText(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] ?? character);
}

export function formatPrintCurrency(
  amount: number,
  currency: PrintCurrency,
  locale = DEFAULT_LOCALE[currency],
): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
}

const PRINT_STYLES = `
  @page { size: A4 portrait; margin: 6mm; }
  @page ledger-sheet { size: A4 landscape; margin: 6mm; }
  .print-suite-root, .print-suite-root * { box-sizing: border-box; }
  .print-suite-root {
    color: #172033;
    font: 12px/1.45 Arial, Helvetica, sans-serif;
    background: #eef1f5;
    min-height: 100vh;
    padding: 18px;
  }
  .ps-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    max-width: 900px;
    margin: 0 auto 14px;
    padding: 12px 16px;
    border: 1px solid #dce2e9;
    border-radius: 8px;
    background: #fff;
  }
  .ps-toolbar-title { color: #25364b; font-size: 14px; font-weight: 700; }
  .ps-print-button {
    border: 0;
    border-radius: 5px;
    padding: 8px 14px;
    background: #187b6c;
    color: white;
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }
  .ps-sheet {
    width: 100%;
    max-width: 210mm;
    min-height: 274mm;
    margin: 0 auto 14px;
    padding: 8mm;
    background: #fff;
    box-shadow: 0 3px 16px #1720331a;
  }
  .ps-sheet.ledger-sheet { page: ledger-sheet; width: 297mm; min-height: 210mm; padding: 10mm; }
  .ps-company-header {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    padding-bottom: 12px;
    border-bottom: 2px solid #187b6c;
  }
  .ps-company-header h1 { margin: 0 0 3px; color: #173c38; font-size: 21px; line-height: 1.2; }
  .ps-company-contact { color: #657185; font-size: 10px; white-space: pre-line; }
  .ps-document-title { color: #187b6c; font-size: 16px; font-weight: 800; letter-spacing: .8px; text-align: right; }
  .ps-document-meta { margin-top: 5px; color: #59667a; font-size: 10px; text-align: right; }
  .ps-parties { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 14px 0; }
  .ps-party-card { min-height: 67px; padding: 9px 11px; border: 1px solid #dfe5eb; border-radius: 5px; }
  .ps-label { display: block; margin-bottom: 3px; color: #7a8595; font-size: 9px; font-weight: 700; letter-spacing: .7px; text-transform: uppercase; }
  .ps-party-card strong { display: block; color: #25364b; font-size: 12px; }
  .ps-party-details { margin-top: 3px; color: #647184; font-size: 10px; white-space: pre-line; }
  .ps-table { width: 100%; border-collapse: collapse; }
  .ps-table th { padding: 7px 6px; border-bottom: 1px solid #aeb8c4; background: #f3f6f8; color: #596579; font-size: 9px; font-weight: 700; text-align: left; text-transform: uppercase; }
  .ps-table td { padding: 7px 6px; border-bottom: 1px solid #e8ecf0; color: #344156; font-size: 10px; vertical-align: top; }
  .ps-table .ps-right { text-align: right; white-space: nowrap; }
  .ps-summary-wrap { display: flex; justify-content: space-between; gap: 20px; margin-top: 14px; }
  .ps-words { flex: 1; align-self: flex-start; padding: 10px; border: 1px solid #e2e8ee; border-radius: 5px; color: #526074; font-size: 10px; }
  .ps-words strong { display: block; margin-bottom: 3px; color: #25364b; }
  .ps-summary { width: min(280px, 42%); }
  .ps-summary-row { display: flex; justify-content: space-between; gap: 10px; padding: 4px 0; border-bottom: 1px solid #edf0f3; color: #566276; font-size: 10px; }
  .ps-summary-row strong { color: #25364b; white-space: nowrap; }
  .ps-summary-row.total { margin-top: 4px; padding: 8px 0; border-top: 2px solid #25364b; border-bottom: 0; color: #25364b; font-size: 12px; font-weight: 800; }
  .ps-status { display: inline-block; padding: 3px 7px; border-radius: 20px; font-size: 9px; font-weight: 800; letter-spacing: .5px; }
  .ps-status.paid { background: #e5f5ee; color: #167052; }
  .ps-status.unpaid { background: #fff0ed; color: #b44436; }
  .ps-footer { display: flex; justify-content: space-between; gap: 24px; align-items: flex-end; margin-top: 28px; padding-top: 12px; border-top: 1px solid #dfe5eb; color: #667286; font-size: 9px; }
  .ps-signature { min-width: 170px; margin-top: 24px; padding-top: 5px; border-top: 1px solid #546174; border-bottom: 0; color: #566276; text-align: center; }
  .ps-signature span { display: block; line-height: 1.25; }
  .ps-note { max-width: 56%; }
  .ps-status-line { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 12px 0; }
  .ps-section-heading { margin: 14px 0 6px; color: #334258; font-size: 11px; font-weight: 800; }
  .ps-ledger-table { margin-top: 15px; }
  .ps-ledger-table th, .ps-ledger-table td { padding: 6px 5px; font-size: 8.5px; }
  .ps-ledger-total td { border-top: 2px solid #9aa6b5; background: #f5f7f9; font-weight: 800; }
  .ps-ledger-summary { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-top: 12px; }
  .ps-metric { padding: 8px; border: 1px solid #e2e7ed; border-radius: 4px; }
  .ps-metric strong { display: block; margin-top: 3px; color: #25364b; font-size: 11px; text-align: right; }
  .ps-empty { padding: 18px 6px !important; color: #7b8695 !important; text-align: center; }
  .ps-payslip-page {
    display: flex;
    flex-direction: column;
    gap: 5mm;
    width: 210mm;
    max-width: 100%;
    margin: 0 auto 18px;
    padding: 6mm 10mm;
    background: #fff;
    box-shadow: 0 3px 16px #1720331a;
    page-break-after: always;
    break-after: page;
  }
  .ps-payslip-page.ps-single-copy {
    page-break-after: auto;
    break-after: auto;
  }
  .ps-payslip-page:last-child { page-break-after: auto; break-after: auto; }
  .ps-payslip {
    position: relative;
    display: flex;
    flex: 0 0 auto;
    flex-direction: column;
    overflow: hidden;
    width: 190mm;
    max-width: 100%;
    height: 85mm;
    padding: 3.5mm 5mm;
    border: 1px solid #495568;
    border-radius: 4px;
    background: #fff;
  }
  .ps-payslip-page.ps-single-copy .ps-payslip {
    height: auto;
    min-height: 76mm;
  }
  .ps-payslip-header { display: flex; justify-content: space-between; gap: 12px; padding-bottom: 2mm; border-bottom: 1px solid #9ba6b3; }
  .ps-payslip-header h2 { margin: 0; color: #173c38; font-size: 14px; }
  .ps-payslip-header .ps-document-title { font-size: 11px; }
  .ps-payslip-meta { color: #647184; font-size: 9px; text-align: right; }
  .ps-payslip-person { display: flex; justify-content: space-between; gap: 12px; padding: 3mm 0 2mm; }
  .ps-payslip-person strong { color: #25364b; font-size: 11px; }
  .ps-pay-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 5px; margin: 1mm 0 2mm; }
  .ps-pay-grid > div { padding: 5px 6px; border: 1px solid #e3e8ed; border-radius: 3px; }
  .ps-pay-grid strong { display: block; color: #25364b; font-size: 9px; text-align: right; }
  .ps-pay-grid .net { border-color: #9dc9bd; background: #f0f8f5; }
  .ps-payslip-bottom { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; margin-top: auto; padding-top: 2mm; border-top: 1px solid #e3e8ed; }
  .ps-payslip-bottom .ps-words { flex: 1; min-width: 0; white-space: normal; overflow-wrap: break-word; line-height: 1.35; padding: 5px 7px; font-size: 8px; }
  .ps-payslip-bottom .ps-words strong { display: inline; margin-right: 4px; }
  .ps-payslip-signatures { display: flex; align-items: flex-end; flex-shrink: 0; gap: 10mm; }
  .ps-payslip-signatures .ps-signature { min-width: 34mm; margin-top: 7mm; padding-top: 3px; font-size: 8px; }
  .ps-cut-guide { position: absolute; right: 0; bottom: -1px; left: 0; border-top: 1px dashed #b5bdc8; }
  .ps-cut-guide span { position: absolute; right: 5px; top: -8px; padding: 0 3px; background: #fff; color: #8993a2; font-size: 7px; }
  .ps-copy-tabs {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px;
    border-radius: 7px;
    background: #f1f5f9;
    border: 1px solid #e2e8f0;
  }
  .ps-copy-tabs button {
    border: 0;
    border-radius: 5px;
    padding: 5px 10px;
    font: inherit;
    font-size: 11.5px;
    font-weight: 700;
    color: #475569;
    background: transparent;
    cursor: pointer;
  }
  .ps-copy-tabs button.active {
    background: #0f172a;
    color: #ffffff;
  }
  .print-suite-root table.ps-classic-tbl { width: 100%; border-collapse: collapse; table-layout: fixed; background: #fff !important; }
  .print-suite-root table.ps-classic-tbl thead th,
  .print-suite-root table.ps-classic-tbl th {
    padding: 7px 6px !important;
    font-size: 9.8px !important;
    font-weight: 800 !important;
    text-transform: uppercase;
    letter-spacing: 0.02em;
    white-space: normal !important;
    line-height: 1.25;
    background: #f1f5f9 !important;
    color: #0f172a !important;
    border-bottom: 1px solid #334155 !important;
    text-align: left;
  }
  .print-suite-root table.ps-classic-tbl tbody tr,
  .print-suite-root table.ps-classic-tbl tbody tr:nth-child(even),
  .print-suite-root table.ps-classic-tbl tbody tr:hover {
    background: #fff !important;
  }
  .print-suite-root table.ps-classic-tbl tbody td,
  .print-suite-root table.ps-classic-tbl td {
    padding: 7px 7px !important;
    font-size: 11px !important;
    font-weight: 500;
    color: #0f172a !important;
    line-height: 1.35;
    border-bottom: none;
    vertical-align: top;
    font-variant-numeric: tabular-nums lining-nums;
    font-family: 'Segoe UI', Arial, sans-serif;
  }
  .print-suite-root table.ps-classic-tbl tbody tr.ps-pad-row td {
    padding: 0 7px !important;
    height: 32px;
  }
  .print-suite-root table.ps-classic-tbl tbody tr.ps-subtotal td {
    font-size: 11px !important;
    padding: 5px 7px !important;
    vertical-align: middle;
    background: #fff !important;
  }
  .print-suite-root table.ps-classic-tbl tbody tr.ps-grand,
  .print-suite-root table.ps-classic-tbl tbody tr.ps-grand:nth-child(even),
  .print-suite-root table.ps-classic-tbl tbody tr.ps-grand:hover {
    background: #f1f5f9 !important;
  }
  .print-suite-root table.ps-classic-tbl tbody tr.ps-grand td {
    font-size: 11px !important;
    font-weight: 800 !important;
    padding: 7px 7px !important;
    background: #f1f5f9 !important;
    vertical-align: middle;
  }
  .print-suite-root table.ps-classic-tbl th.ps-num,
  .print-suite-root table.ps-classic-tbl td.ps-num {
    text-align: right !important;
    white-space: nowrap !important;
    font-variant-numeric: tabular-nums lining-nums !important;
    font-feature-settings: "tnum" 1, "lnum" 1 !important;
  }
  .print-suite-root table.ps-classic-tbl th.ps-ctr,
  .print-suite-root table.ps-classic-tbl td.ps-ctr { text-align: center !important; }

  .print-suite-root table.ps-hsn-tbl { width: 100%; border-collapse: collapse; table-layout: fixed; background: #fff !important; }
  .print-suite-root table.ps-hsn-tbl thead th,
  .print-suite-root table.ps-hsn-tbl th {
    padding: 5px 6px !important;
    font-size: 9.2px !important;
    font-weight: 800 !important;
    text-transform: uppercase;
    letter-spacing: 0.02em;
    white-space: normal !important;
    line-height: 1.2;
    background: #f1f5f9 !important;
    color: #0f172a !important;
    border-bottom: 1px solid #64748b !important;
  }
  .print-suite-root table.ps-hsn-tbl tbody tr,
  .print-suite-root table.ps-hsn-tbl tbody tr:nth-child(even),
  .print-suite-root table.ps-hsn-tbl tbody tr:hover {
    background: #fff !important;
  }
  .print-suite-root table.ps-hsn-tbl tbody td,
  .print-suite-root table.ps-hsn-tbl td {
    padding: 5px 6px !important;
    font-size: 10.5px !important;
    font-weight: 500;
    color: #0f172a !important;
    line-height: 1.3;
    border-bottom: 1px solid #e2e8f0;
    vertical-align: middle;
    font-variant-numeric: tabular-nums lining-nums !important;
    font-feature-settings: "tnum" 1, "lnum" 1 !important;
    font-family: 'Segoe UI', Arial, sans-serif;
  }
  .print-suite-root table.ps-hsn-tbl tbody tr.ps-hsn-total,
  .print-suite-root table.ps-hsn-tbl tbody tr.ps-hsn-total td {
    background: #f1f5f9 !important;
    font-weight: 800 !important;
    font-size: 10.5px !important;
    border-bottom: none !important;
  }
  .print-suite-root table.ps-hsn-tbl th.ps-num,
  .print-suite-root table.ps-hsn-tbl td.ps-num {
    text-align: right !important;
    white-space: nowrap !important;
    font-variant-numeric: tabular-nums lining-nums !important;
    font-feature-settings: "tnum" 1, "lnum" 1 !important;
  }
  .print-suite-root table.ps-hsn-tbl th.ps-ctr,
  .print-suite-root table.ps-hsn-tbl td.ps-ctr { text-align: center !important; }
  .ps-classic-frame {
    border: 1px solid #334155;
    font-size: 10.6px;
    line-height: 1.4;
  }
  .ps-classic-bottom-anchor {
    /* sits directly below Total with continuous borders */
  }
  @media screen {
    .ps-sheet.ledger-sheet { overflow: auto; }
    .print-suite-root { min-height: auto; border-radius: 10px; width: min(940px, 100%); margin: 0 auto; }
  }
  @media print {
    html, body { width: 100%; height: auto !important; min-width: 0; min-height: 0 !important; margin: 0 !important; padding: 0 !important; background: #fff !important; overflow: visible !important; }
    body.print-suite-printing .workspace-bar,
    body.print-suite-printing .workspace-intro,
    body.print-suite-printing .panel,
    body.print-suite-printing .notice,
    body.print-suite-printing .modal-backdrop,
    body.print-suite-printing .print-preview > .button,
    body.print-suite-printing .ps-toolbar { display: none !important; }
    body.print-suite-printing .workspace-body { display: block !important; padding: 0 !important; margin: 0 !important; max-width: none !important; }
    body.print-suite-printing .print-preview {
      position: static !important;
      inset: auto !important;
      display: block !important;
      padding: 0 !important;
      margin: 0 !important;
      background: #fff !important;
      overflow: visible !important;
    }
    body.print-suite-printing .print-suite-root { display: none !important; }
    body.print-suite-printing .print-suite-root[data-print-active="true"] {
      position: static !important;
      display: block !important;
      width: auto !important;
      min-height: 0 !important;
      margin: 0 !important;
      padding: 0 !important;
      background: #fff !important;
    }
    .ps-sheet, .ps-payslip-page {
      width: 100% !important;
      max-width: 100% !important;
      min-height: 268mm !important;
      height: auto !important;
      margin: 0 auto !important;
      padding: 5mm !important;
      border: 0.35mm solid #cbd5e1 !important;
      box-shadow: none !important;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .ps-sheet { page-break-after: always; break-after: page; }
    .ps-sheet:last-child { page-break-after: auto; break-after: auto; }
    .ps-sheet.ledger-sheet { page: ledger-sheet; }
    .ps-payslip-page { page: auto; padding: 4mm 10mm; gap: 4mm; }
    .ps-payslip { border-radius: 0; }
  }
`;

function PrintStyles(): ReactNode {
  return <style>{PRINT_STYLES}
</style>;
}

function usePrintRoot(fileName?: string) {
  const rootRef = useRef<HTMLElement>(null);

  const print = () => {
    const root = rootRef.current;
    if (!root) return;
    const prevTitle = document.title;
    if (fileName) {
      document.title = fileName;
    }
    document.querySelectorAll<HTMLElement>('.print-suite-root').forEach((item) => {
      item.removeAttribute('data-print-active');
    });
    root.setAttribute('data-print-active', 'true');
    document.body.classList.add('print-suite-printing');

    const finish = () => {
      document.title = prevTitle;
      root.removeAttribute('data-print-active');
      document.body.classList.remove('print-suite-printing');
      window.removeEventListener('afterprint', finish);
    };
    window.addEventListener('afterprint', finish);
    window.print();
  };

  return { rootRef, print };
}

function PrintToolbar({ title, onPrint, onClose, controls }: { title: string; onPrint: () => void; onClose?: () => void; controls?: ReactNode }): ReactNode {
  return (
    <div className="ps-toolbar" style={{ flexWrap: 'wrap' }}>
      <span className="ps-toolbar-title">{title}</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        {controls}
        <button className="ps-print-button" type="button" onClick={onPrint}>Print / Save as PDF</button>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            style={{ background: '#dc2626', color: '#ffffff', border: 'none', borderRadius: '6px', padding: '8px 14px', fontWeight: 700, fontSize: '12.5px', cursor: 'pointer' }}
          >
            ✕ Close
          </button>
        )}
      </div>
    </div>
  );
}

function CompanyHeader({
  company,
  title,
  meta,
}: {
  company: PrintCompany;
  title: string;
  meta: ReactNode;
}): ReactNode {
  const contact = [company.address, company.phone, company.email]
    .filter((value): value is string => Boolean(value))
    .join('\n');

  return (
    <header className="ps-company-header">
      <div>
        <h1>{company.name}</h1>
        <div className="ps-company-contact">{contact}</div>
        {company.taxId && <div className="ps-company-contact">Tax ID: {company.taxId}</div>}
      </div>
      <div>
        <div className="ps-document-title">{title}</div>
        <div className="ps-document-meta">{meta}</div>
      </div>
    </header>
  );
}

function PartyCard({ label, party }: { label: string; party: PrintParty }): ReactNode {
  const details = [party.address, party.phone, party.taxId ? `Tax ID: ${party.taxId}` : undefined]
    .filter((value): value is string => Boolean(value))
    .join('\n');
  return (
    <div className="ps-party-card">
      <span className="ps-label">{label}</span>
      <strong>{party.name}</strong>
      {details && <div className="ps-party-details">{details}</div>}
    </div>
  );
}

function SignatureFooter({
  note,
  receiverLabel,
  signatory,
}: {
  note?: ReactNode;
  receiverLabel: string;
  signatory: string;
}): ReactNode {
  return (
    <footer className="ps-footer">
      <div className="ps-note">{note}</div>
      <div className="ps-signature"><span>{receiverLabel}</span></div>
      <div className="ps-signature"><span>{signatory}</span></div>
    </footer>
  );
}

function PaymentStatus({ status }: { status: PrintPaymentStatus }): ReactNode {
  return <span className={`ps-status ${status.toLowerCase()}`}>{status}</span>;
}

function amount(value: number | undefined): number {
  return Number.isFinite(value) ? value ?? 0 : 0;
}

function printDate(value: string, locale: string): string {
  if (!value) return '—';
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date);
}

function metric(label: string, value: number, currency: PrintCurrency, locale: string): ReactNode {
  return (
    <div className="ps-metric">
      <span className="ps-label">{label}</span>
      <strong>{formatPrintCurrency(value, currency, locale)}</strong>
    </div>
  );
}

export function SalesInvoicePrint({
  company,
  customer,
  invoiceNumber,
  invoiceDate,
  dueDate,
  currency,
  lines,
  grossAmount,
  baseAmount,
  taxAmount,
  otherCuts = 0,
  otherCutsLabel = 'Other deductions',
  roundOff = 0,
  grandTotal,
  amountPaid = 0,
  balanceDue: _balanceDue,
  status: _status = 'UNPAID',
  notes,
  locale = 'en-IN',
  authorizedSignatory = 'Authorized Signatory',
  taxRate = 18,
  taxType = 'CGST_SGST',
  approvalStatus: _approvalStatus = 'POSTED',
  onClose,
  transportRef,
  deliveryNote,
  paymentTerms,
  referenceNo,
  buyerOrderNo,
  buyerOrderDate,
  dispatchDocNo,
  deliveryNoteDate,
  dispatchedThrough,
  destination,
  termsOfDelivery,
  totalParcels,
  shipTo,
  displayPrefs,
}: SalesInvoicePrintProps): ReactNode {
  const noteStr = String(notes || '');
  const initiallyProforma = noteStr.includes('[PROFORMA INVOICE]') || String(invoiceNumber || '').trim().toUpperCase().startsWith('PI-');
  const [viewAsProforma, setViewAsProforma] = useState(initiallyProforma);
  const [copyMode, setCopyMode] = useState<'ORIGINAL' | 'DUPLICATE' | 'TRIPLICATE' | 'ALL'>('ORIGINAL');
  const isProforma = viewAsProforma;
  const cleanDocNo = String(invoiceNumber || '0001').replace(/^#/, '').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const cleanCust = String(customer.name || 'Customer').trim().replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const pdfFileName = `${isProforma ? 'Proforma_Invoice' : 'Invoice'}_${cleanDocNo}_${cleanCust}`;
  const { rootRef, print } = usePrintRoot(pdfFileName);
  const copyLabels = copyMode === 'ALL'
    ? ['Original for Recipient', 'Duplicate for Transporter', 'Triplicate for Supplier']
    : [copyMode === 'DUPLICATE' ? 'Duplicate for Transporter' : copyMode === 'TRIPLICATE' ? 'Triplicate for Supplier' : 'Original for Recipient'];
  const base = amount(baseAmount ?? lines.reduce((sum, l) => sum + amount(l.grossAmount ?? l.quantity * l.unitPrice) - amount(l.discount), 0));
  const tax = amount(taxAmount ?? lines.reduce((sum, l) => sum + amount(l.taxAmount), 0));
  const gross = amount(grossAmount ?? base + tax);
  const cuts = amount(otherCuts);
  const total = amount(grandTotal ?? gross - cuts);
  const paid = amount(amountPaid);
  void _status;
  void _approvalStatus;
  void paid;
  const isInterState = String(taxType || '').toUpperCase() === 'IGST';
  const halfRate = Number((Number(taxRate || 0) / 2).toFixed(2));
  const halfTax = Number((tax / 2).toFixed(2));
  const badgeTitle = isProforma
    ? 'PROFORMA INVOICE'
    : noteStr.includes('[DELIVERY CHALLAN]')
      ? 'DELIVERY CHALLAN'
      : noteStr.includes('[JOB WORK INVOICE')
        ? 'JOB WORK INVOICE (SAC 9988)'
        : 'TAX INVOICE';
  const getLineWeightKg = (l: InvoiceLine): number => {
    if (l.weightKg && l.weightKg > 0) return l.weightKg;
    const u = String(l.unit || '').trim().toLowerCase();
    const q = Number(l.quantity || 0);
    if (['kg', 'kgs', 'kilogram', 'kilograms'].includes(u)) return q;
    if (['g', 'gm', 'gms', 'gram', 'grams'].includes(u)) return q * 0.001;
    if (['ton', 'tons', 'mt'].includes(u)) return q * 1000;
    const au = String(l.altUnit || '').trim().toLowerCase();
    const factor = Number(l.altUnitFactor || 0);
    if (factor > 0) {
      if (['kg', 'kgs', 'kilogram', 'kilograms'].includes(au)) return q * factor;
      if (['g', 'gm', 'gms', 'gram', 'grams'].includes(au)) return q * factor * 0.001;
      if (['ton', 'tons', 'mt'].includes(au)) return q * factor * 1000;
    }
    return 0;
  };
  const totalWeightKg = lines.reduce((sum, l) => sum + getLineWeightKg(l), 0);
  const totalNetWeightDisplay = (kg: number) => (kg > 0 ? `${Number(kg.toFixed(2))} Kg` : '');
  const formatParcelsLabel = (raw?: string): string => {
    const t = String(raw || '').trim();
    if (!t) return '';
    if (/^\d+(\.\d+)?$/.test(t)) return Number(t) === 1 ? '1 Parcel' : `${t} Parcels`;
    return t;
  };
  const formattedParcels = formatParcelsLabel(totalParcels);
  const hasPkgsCol = lines.some((l) => Boolean(l.pkgsText && l.pkgsText.trim()));
  const hasCustomShipTo = Boolean(shipTo && (shipTo.name || shipTo.address || shipTo.taxId || shipTo.state));
  const shipParty = hasCustomShipTo
    ? {
        name: shipTo?.name || customer.name,
        address: shipTo?.address || customer.address,
        taxId: shipTo?.taxId || customer.taxId,
        state: shipTo?.state || customer.state,
        panNo: customer.panNo,
        contactPerson: customer.contactPerson,
        phone: customer.phone,
        email: customer.email,
      }
    : customer;
  const dispatchFields = [
    ['Delivery Note', deliveryNote],
    ['Mode / Terms of Payment', paymentTerms],
    ['Reference No. & Date', referenceNo],
    ['Buyer\'s Order No.', buyerOrderNo],
    ['Order Dated', buyerOrderDate],
    ['Dispatch Doc No.', dispatchDocNo],
    ['Delivery Note Date', deliveryNoteDate],
    ['Dispatched through', dispatchedThrough],
    ['Destination', destination],
    ['Terms of Delivery', termsOfDelivery],
    ['Total Parcels', totalParcels],
  ].filter(([, v]) => Boolean(v && String(v).trim())) as [string, string][];

  const toolbarControls = (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
      {!isProforma && (
        <div style={{ display: 'inline-flex', border: '1px solid #cbd5e1', borderRadius: '6px', overflow: 'hidden', background: '#fff' }}>
          {(['ORIGINAL', 'DUPLICATE', 'TRIPLICATE', 'ALL'] as const).map((cm) => (
            <button
              key={cm}
              type="button"
              onClick={() => setCopyMode(cm)}
              style={{
                border: 'none', padding: '5px 9px', fontSize: '11px', fontWeight: 700, cursor: 'pointer',
                background: copyMode === cm ? '#0284c7' : '#fff',
                color: copyMode === cm ? '#fff' : '#334155',
              }}
            >
              {cm === 'ALL' ? 'All 3 Copies' : cm.charAt(0) + cm.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={() => setViewAsProforma((v) => !v)}
        style={{ background: '#1e293b', color: '#fff', border: 'none', borderRadius: '6px', padding: '6px 12px', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
      >
        {isProforma ? 'View as Tax Invoice' : 'View as Proforma'}
      </button>
    </div>
  );

  const prefs = {
    style: displayPrefs?.invoice_style || 'classic',
    showLogo: displayPrefs?.inv_show_logo ?? true,
    showPhoneEmail: displayPrefs?.inv_show_phone_email ?? true,
    showFactory: displayPrefs?.inv_show_factory_address ?? false,
    showCoPan: displayPrefs?.inv_show_pan ?? false,
    showMsme: displayPrefs?.inv_show_msme ?? false,
    showCin: displayPrefs?.inv_show_cin ?? false,
    showBankQr: displayPrefs?.inv_show_bank_qr ?? true,
    showHsnSummary: displayPrefs?.inv_show_hsn_summary ?? true,
    hsnDigits: (displayPrefs?.hsn_digits || 8) as 4 | 6 | 8,
  };
  const formatHsn = (code?: string): string => {
    const raw = String(code || '').trim();
    if (!raw || raw === '-') return '-';
    const digitsOnly = raw.replace(/\s+/g, '');
    return digitsOnly.length > prefs.hsnDigits ? digitsOnly.slice(0, prefs.hsnDigits) : digitsOnly;
  };
  const cPrefs = {
    showPhone: customer.printPrefs?.show_phone ?? true,
    showEmail: customer.printPrefs?.show_email ?? false,
    showPan: customer.printPrefs?.show_pan ?? false,
    showContact: customer.printPrefs?.show_contact_person ?? false,
  };

  // Split transportRef safely into LR/Doc vs Vehicle when combined
  const parsedVehicle = (() => {
    const raw = String(transportRef || '').trim();
    const match = /\b([A-Z]{2}[-\s]?\d{2}[-\s]?[A-Z]{1,2}[-\s]?\d{4})\b/i.exec(raw);
    if (match) {
      return {
        vehicle: match[1].toUpperCase(),
        docNo: dispatchDocNo || raw.replace(match[0], '').trim(),
      };
    }
    return { vehicle: '', docNo: dispatchDocNo || raw };
  })();

  // Grouped HSN/SAC summary (merges identical HSN + GST rate cleanly)
  const hsnSummary = (() => {
    const map = new Map<string, { hsn: string; taxable: number; rate: number; taxAmt: number }>();
    const totalBaseFallback = base > 0 ? base : 1;
    lines.forEach((l) => {
      const hsn = (l.hsnCode && l.hsnCode !== '-') ? formatHsn(l.hsnCode) : 'NA';
      const lBase = amount(l.lineTotal ?? l.grossAmount ?? l.quantity * l.unitPrice);
      const lRate = Number(l.gstRate ?? taxRate ?? 0);
      const lTax = l.taxAmount && l.taxAmount > 0
        ? amount(l.taxAmount)
        : amount((lBase / totalBaseFallback) * tax);
      const key = `${hsn}|${lRate}`;
      const cur = map.get(key) || { hsn, taxable: 0, rate: lRate, taxAmt: 0 };
      cur.taxable += lBase;
      cur.taxAmt += lTax;
      map.set(key, cur);
    });
    return Array.from(map.values()).sort((a, b) => a.hsn.localeCompare(b.hsn));
  })();

  if (prefs.style === 'classic') {
    const bdr = '1px solid #334155';
    const bdrLight = '1px solid #64748b';
    const fmtNum = (n: number) =>
      new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number.isFinite(n) ? n : 0);

    return (
      <section ref={rootRef} className="print-suite-root print-suite-invoice">
        <PrintStyles />
        <PrintToolbar title={`${badgeTitle} · ${invoiceNumber}`} onPrint={print} onClose={onClose} controls={toolbarControls} />
        {copyLabels.map((copyLabel, copyIdx) => (
          <article
            key={copyLabel}
            className="ps-sheet"
            style={{
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              fontFamily: "'Segoe UI', Arial, sans-serif",
              color: '#0f172a',
              pageBreakAfter: copyIdx < copyLabels.length - 1 ? 'always' : 'auto',
            }}
          >
            <div>
              {/* Centered Title */}
              <div style={{ textAlign: 'center', marginBottom: '7px' }}>
                <div style={{ fontSize: '17px', fontWeight: 800, letterSpacing: '0.06em', color: '#0f172a' }}>{badgeTitle}</div>
                {!isProforma && (
                  <div style={{ fontSize: '10.5px', color: '#475569', fontStyle: 'italic' }}>({copyLabel})</div>
                )}
              </div>

              {/* OUTER HAIRLINE GRID */}
              <div className="ps-classic-frame">
                {/* Row 1: Seller Info | Invoice Meta Grid */}
                <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 1fr', borderBottom: bdr }}>
                  <div style={{ padding: '8px 10px', borderRight: bdr, display: 'flex', gap: '12px', alignItems: 'center' }}>
                    {prefs.showLogo && (
                      company.logoDataUrl ? (
                        <img src={company.logoDataUrl} alt={company.name} style={{ width: '80px', height: '80px', objectFit: 'contain', flexShrink: 0 }} />
                      ) : String(company.name || '').toLowerCase().includes('unitbiz') ? (
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="24 22 192 204" width="76" height="80" style={{ flexShrink: 0, display: 'block' }} aria-label="UnitBiz Logo">
                          <defs>
                            <linearGradient id={`ubNavyC-${copyIdx}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#1e3a8a" /><stop offset="100%" stopColor="#0f172a" /></linearGradient>
                            <linearGradient id={`ubBlueC-${copyIdx}`} x1="0" y1="1" x2="1" y2="0"><stop offset="0%" stopColor="#0369a1" /><stop offset="100%" stopColor="#0ea5e9" /></linearGradient>
                            <linearGradient id={`ubArrowC-${copyIdx}`} x1="0" y1="1" x2="1" y2="0"><stop offset="0%" stopColor="#0284c7" /><stop offset="100%" stopColor="#38bdf8" /></linearGradient>
                          </defs>
                          <rect width="240" height="240" fill="#ffffff" />
                          <rect x="64" y="96" width="20" height="48" rx="4" fill="#bae6fd" />
                          <rect x="92" y="74" width="20" height="70" rx="4" fill="#7dd3fc" />
                          <rect x="120" y="52" width="20" height="92" rx="4" fill="#38bdf8" />
                          <path d="M36 42 H66 V108 C66 130 80 142 98 142 C116 142 126 131 126 112 V42 H154 V114 C154 148 132 168 96 168 C58 168 36 146 36 110 Z" fill={`url(#ubNavyC-${copyIdx})`} />
                          <path d="M122 42 H166 C192 42 206 54 206 74 C206 87 199 97 186 101 C202 105 212 117 212 134 C212 156 195 168 166 168 H122 V42 Z M150 66 V93 H164 C174 93 179 88 179 79 C179 71 174 66 164 66 H150 Z M150 115 V144 H166 C177 144 184 139 184 129 C184 120 177 115 166 115 H150 Z" fill={`url(#ubBlueC-${copyIdx})`} />
                          <path d="M38 140 C78 132 126 98 176 44 L162 40 L204 28 L194 70 L185 56 C138 112 88 146 42 152 Z" fill={`url(#ubArrowC-${copyIdx})`} stroke="#ffffff" strokeWidth="4" strokeLinejoin="round" />
                          <text x="120" y="216" textAnchor="middle" fontFamily="Segoe UI, Arial, sans-serif" fontSize="48" fontWeight="900" fontStyle="italic" letterSpacing="-1">
                            <tspan fill="#0f172a">Unit</tspan><tspan fill="#0284c7">Biz</tspan>
                          </text>
                        </svg>
                      ) : null
                    )}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '15px', fontWeight: 800, color: '#0f172a', marginBottom: '3px' }}>{company.name}</div>
                      {company.address && <div>{company.address}</div>}
                      {prefs.showFactory && company.factoryAddress && <div><strong>Factory:</strong> {company.factoryAddress}</div>}
                      {prefs.showPhoneEmail && company.phone && <div><strong>Ph:</strong> {company.phone}</div>}
                      {prefs.showPhoneEmail && company.email && <div><strong>Email:</strong> {company.email}</div>}
                      {company.taxId && <div><strong>GSTIN/UIN:</strong> <span style={{ fontWeight: 700 }}>{company.taxId}</span></div>}
                      {prefs.showCoPan && company.registrationId && <div><strong>PAN:</strong> {company.registrationId}</div>}
                      {company.state && <div><strong>State Name:</strong> {company.state}</div>}
                      {prefs.showMsme && company.msmeNo && <div><strong>MSME:</strong> {company.msmeNo}</div>}
                      {prefs.showCin && company.cinNo && <div><strong>CIN/LLP:</strong> {company.cinNo}</div>}
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
                    <div style={{ padding: '5px 8px', borderRight: bdrLight, borderBottom: bdrLight }}>
                      <div style={{ fontSize: '9px', color: '#475569' }}>{isProforma ? 'Proforma No.' : 'Invoice No.'}</div>
                      <div style={{ fontWeight: 800, fontSize: '11.2px' }}>{invoiceNumber}</div>
                    </div>
                    <div style={{ padding: '5px 8px', borderBottom: bdrLight }}>
                      <div style={{ fontSize: '9px', color: '#475569' }}>Dated</div>
                      <div style={{ fontWeight: 800, fontSize: '11.2px' }}>{printDate(invoiceDate, locale)}</div>
                    </div>
                    <div style={{ padding: '5px 8px', borderRight: bdrLight, borderBottom: bdrLight }}>
                      <div style={{ fontSize: '9px', color: '#475569' }}>Reverse Charge</div>
                      <div style={{ fontWeight: 700 }}>No</div>
                    </div>
                    <div style={{ padding: '5px 8px', borderBottom: bdrLight }}>
                      <div style={{ fontSize: '9px', color: '#475569' }}>Mode/Terms of Payment</div>
                      <div style={{ fontWeight: 700 }}>{paymentTerms || (dueDate ? `Due: ${printDate(dueDate, locale)}` : 'Advance / Credit')}</div>
                    </div>
                    <div style={{ padding: '5px 8px', borderRight: bdrLight, borderBottom: (buyerOrderNo || deliveryNote || dispatchedThrough || destination || termsOfDelivery) ? bdrLight : 'none' }}>
                      <div style={{ fontSize: '9px', color: '#475569' }}>Dispatch Doc / LR No.</div>
                      <div style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{parsedVehicle.docNo || '—'}</div>
                    </div>
                    <div style={{ padding: '5px 8px', borderBottom: (buyerOrderNo || deliveryNote || dispatchedThrough || destination || termsOfDelivery) ? bdrLight : 'none' }}>
                      <div style={{ fontSize: '9px', color: '#475569' }}>Motor Vehicle No.</div>
                      <div style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{parsedVehicle.vehicle || '—'}</div>
                    </div>
                    {(buyerOrderNo || deliveryNote || dispatchedThrough || destination || termsOfDelivery) && (
                      <>
                        <div style={{ padding: '5px 8px', borderRight: bdrLight }}>
                          <div style={{ fontSize: '9px', color: '#475569' }}>{buyerOrderNo ? "Buyer's Order No." : 'Delivery Note'}</div>
                          <div style={{ fontWeight: 700 }}>{buyerOrderNo || deliveryNote || '—'}{buyerOrderDate ? ` (${buyerOrderDate})` : ''}</div>
                        </div>
                        <div style={{ padding: '5px 8px' }}>
                          <div style={{ fontSize: '9px', color: '#475569' }}>{destination ? 'Destination' : (termsOfDelivery ? 'Terms of Delivery' : 'Dispatched through')}</div>
                          <div style={{ fontWeight: 700 }}>{destination || termsOfDelivery || dispatchedThrough || '—'}</div>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Row 2: Buyer (Bill to) | Consignee (Ship to) */}
                <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 1fr', borderBottom: bdr }}>
                  <div style={{ padding: '7px 10px', borderRight: bdr }}>
                    <div style={{ fontSize: '9px', color: '#475569', fontWeight: 700 }}>Buyer (Bill to)</div>
                    <div style={{ fontSize: '12.5px', fontWeight: 800, marginTop: '2px' }}>{customer.name}</div>
                    {customer.address && <div>{customer.address}</div>}
                    <div><strong>GSTIN/UIN:</strong> <span style={{ fontWeight: 700 }}>{customer.taxId || 'Unregistered'}</span></div>
                    {cPrefs.showPan && customer.panNo && <div><strong>PAN/IT No:</strong> {customer.panNo}</div>}
                    {(customer.state || company.state) && <div><strong>State Name:</strong> {customer.state || company.state}</div>}
                    {cPrefs.showContact && customer.contactPerson && <div><strong>Contact Person:</strong> {customer.contactPerson}</div>}
                    {cPrefs.showPhone && customer.phone && <div><strong>Contact:</strong> {customer.phone}</div>}
                    {cPrefs.showEmail && customer.email && <div><strong>Email:</strong> {customer.email}</div>}
                  </div>
                  <div style={{ padding: '7px 10px' }}>
                    <div style={{ fontSize: '9px', color: '#475569', fontWeight: 700 }}>Consignee (Ship to)</div>
                    {hasCustomShipTo ? (
                      <>
                        <div style={{ fontSize: '12.5px', fontWeight: 800, marginTop: '2px' }}>{shipParty.name}</div>
                        {shipParty.address && <div>{shipParty.address}</div>}
                        <div><strong>GSTIN/UIN:</strong> <span style={{ fontWeight: 700 }}>{shipParty.taxId || 'Unregistered'}</span></div>
                        {shipParty.state && <div><strong>State Name:</strong> {shipParty.state}</div>}
                      </>
                    ) : (
                      <div style={{ fontSize: '12px', fontWeight: 700, marginTop: '2px' }}>Same as Bill To</div>
                    )}
                    <div style={{ marginTop: '5px', color: '#334155' }}>
                      <strong>Place of Supply:</strong> {isInterState ? 'Inter-State (IGST)' : (customer.state || company.state || 'Local GST')}
                    </div>
                    {totalNetWeightDisplay(totalWeightKg) && (
                      <div style={{ marginTop: '2px' }}><strong>Total Net Weight:</strong> {totalNetWeightDisplay(totalWeightKg)}</div>
                    )}
                    {formattedParcels && (
                      <div style={{ marginTop: '2px' }}><strong>Total Parcels:</strong> {formattedParcels}</div>
                    )}
                  </div>
                </div>

                {/* Row 3: Line Items Table */}
                <table className="ps-classic-tbl">
                  <thead>
                    <tr style={{ borderBottom: bdr }}>
                      <th className="ps-ctr" style={{ borderRight: bdrLight, width: hasPkgsCol ? '4%' : '5%' }}>Sl<br />No.</th>
                      {hasPkgsCol && <th className="ps-ctr" style={{ borderRight: bdrLight, width: '9%' }}>No. &amp; Kind<br />of Pkgs.</th>}
                      <th style={{ borderRight: bdrLight, width: hasPkgsCol ? '26%' : '32%' }}>Description of Goods</th>
                      <th className="ps-ctr" style={{ borderRight: bdrLight, width: '11%' }}>HSN/SAC</th>
                      <th className="ps-num" style={{ borderRight: bdrLight, width: hasPkgsCol ? '10%' : '11%' }}>Quantity</th>
                      <th className="ps-num" style={{ borderRight: bdrLight, width: '9%' }}>Rate</th>
                      <th className="ps-ctr" style={{ borderRight: bdrLight, width: '6%' }}>per</th>
                      <th className="ps-ctr" style={{ borderRight: bdrLight, width: '7%' }}>Disc<br />%</th>
                      <th className="ps-num" style={{ width: '19%' }}>Amount ({currency === 'INR' ? '₹' : currency})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((line, idx) => {
                      const lineBase = amount(line.lineTotal ?? line.grossAmount ?? line.quantity * line.unitPrice);
                      const lineKg = getLineWeightKg(line);
                      const isDirectKg = ['kg', 'kgs', 'kilogram', 'kilograms', 'g', 'gm', 'gms', 'gram', 'grams', 'ton', 'tons', 'mt'].includes(String(line.unit || '').trim().toLowerCase());
                      return (
                        <tr key={`${line.description}-${idx}`} style={{ borderBottom: '1px solid #e2e8f0' }}>
                          <td className="ps-ctr" style={{ borderRight: bdrLight }}>{idx + 1}</td>
                          {hasPkgsCol && <td className="ps-ctr" style={{ borderRight: bdrLight }}>{line.pkgsText || ''}</td>}
                          <td style={{ borderRight: bdrLight }}>
                            <strong>{line.description}</strong>
                            {!isDirectKg && lineKg > 0 && <span style={{ color: '#475569', fontSize: '9.5px' }}> ({Number(lineKg.toFixed(2))} Kg)</span>}
                            {line.unitPrice === 0 && <span style={{ marginLeft: '5px', fontSize: '8.5px', fontWeight: 700, border: '1px solid #64748b', padding: '0 3px' }}>FOC</span>}
                            {line.pieceNos && <div style={{ fontSize: '9px', color: '#475569' }}>Pcs: {line.pieceNos}</div>}
                          </td>
                          <td className="ps-ctr" style={{ borderRight: bdrLight }}>{formatHsn(line.hsnCode)}</td>
                          <td className="ps-num" style={{ borderRight: bdrLight, fontWeight: 700 }}>{fmtNum(line.quantity)}</td>
                          <td className="ps-num" style={{ borderRight: bdrLight }}>{fmtNum(line.unitPrice)}</td>
                          <td className="ps-ctr" style={{ borderRight: bdrLight }}>{line.unit || ''}</td>
                          <td className="ps-ctr" style={{ borderRight: bdrLight }}>{line.discountPct && line.discountPct > 0 ? `${line.discountPct}%` : '-'}</td>
                          <td className="ps-num" style={{ fontWeight: 600 }}>{fmtNum(lineBase)}</td>
                        </tr>
                      );
                    })}
                    {Array.from({ length: Math.max(0, 7 - lines.length) }).map((_, si) => (
                      <tr key={`pad-s-${si}`} className="ps-pad-row">
                        <td style={{ borderRight: bdrLight }} />
                        {hasPkgsCol && <td style={{ borderRight: bdrLight }} />}
                        <td style={{ borderRight: bdrLight }} />
                        <td style={{ borderRight: bdrLight }} />
                        <td style={{ borderRight: bdrLight }} />
                        <td style={{ borderRight: bdrLight }} />
                        <td style={{ borderRight: bdrLight }} />
                        <td style={{ borderRight: bdrLight }} />
                        <td />
                      </tr>
                    ))}
                    {/* Subtotals inside grid */}
                    <tr className="ps-subtotal" style={{ borderTop: bdrLight }}>
                      <td style={{ borderRight: bdrLight }} colSpan={hasPkgsCol ? 2 : 1} />
                      <td style={{ borderRight: bdrLight, textAlign: 'right', fontWeight: 700 }}>Taxable Value (Net)</td>
                      <td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} />
                      <td className="ps-num" style={{ fontWeight: 700 }}>{fmtNum(base)}</td>
                    </tr>
                    {tax > 0 && (isInterState ? (
                      <tr className="ps-subtotal">
                        <td style={{ borderRight: bdrLight }} colSpan={hasPkgsCol ? 2 : 1} />
                        <td style={{ borderRight: bdrLight, textAlign: 'right', fontStyle: 'italic' }}>Outward IGST ({taxRate}%)</td>
                        <td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} />
                        <td className="ps-num">{fmtNum(tax)}</td>
                      </tr>
                    ) : (
                      <>
                        <tr className="ps-subtotal">
                          <td style={{ borderRight: bdrLight }} colSpan={hasPkgsCol ? 2 : 1} />
                          <td style={{ borderRight: bdrLight, textAlign: 'right', fontStyle: 'italic' }}>Outward CGST ({halfRate}%)</td>
                          <td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} />
                          <td className="ps-num">{fmtNum(halfTax)}</td>
                        </tr>
                        <tr className="ps-subtotal">
                          <td style={{ borderRight: bdrLight }} colSpan={hasPkgsCol ? 2 : 1} />
                          <td style={{ borderRight: bdrLight, textAlign: 'right', fontStyle: 'italic' }}>Outward SGST ({halfRate}%)</td>
                          <td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} />
                          <td className="ps-num">{fmtNum(amount(tax - halfTax))}</td>
                        </tr>
                      </>
                    ))}
                    {Math.abs(roundOff) >= 0.005 && (
                      <tr className="ps-subtotal">
                        <td style={{ borderRight: bdrLight }} colSpan={hasPkgsCol ? 2 : 1} />
                        <td style={{ borderRight: bdrLight, textAlign: 'right', fontStyle: 'italic' }}>Round Off / Adjust</td>
                        <td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} />
                        <td className="ps-num">{roundOff > 0 ? '' : '−'}{fmtNum(Math.abs(roundOff))}</td>
                      </tr>
                    )}
                    <tr className="ps-grand" style={{ borderTop: bdr, borderBottom: bdr }}>
                      <td style={{ borderRight: bdrLight }} colSpan={hasPkgsCol ? 2 : 1} />
                      <td style={{ borderRight: bdrLight }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                          <span style={{ whiteSpace: 'nowrap' }}>
                            {[formattedParcels, totalNetWeightDisplay(totalWeightKg)].filter(Boolean).join(' · ')}
                          </span>
                          <span>Total</span>
                        </div>
                      </td>
                      <td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} />
                      <td className="ps-num">
                        <span>{currency === 'INR' ? '₹' : `${currency} `}</span>
                        <span>{fmtNum(total)}</span>
                      </td>
                    </tr>
                  </tbody>
                </table>

                <div className="ps-classic-bottom-anchor">
                {/* Amount Chargeable in words */}
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', borderTop: bdr, borderBottom: bdr, fontSize: '10px', marginTop: '-1px' }}>
                  <span>Amount Chargeable (in words): <strong>{amountToWords(total, currency)}</strong></span>
                  <span style={{ fontStyle: 'italic' }}>E. &amp; O.E</span>
                </div>

                {/* Grouped HSN/SAC Tax Summary Table (optional via Company Profile checkbox) */}
                {prefs.showHsnSummary && tax > 0 && hsnSummary.length > 0 && (
                  <>
                    <table className="ps-hsn-tbl" style={{ borderBottom: bdr }}>
                      <thead>
                        <tr style={{ borderBottom: bdrLight }}>
                          <th rowSpan={2} style={{ borderRight: bdrLight, width: isInterState ? '18%' : '14%', textAlign: 'left' }}>HSN/SAC</th>
                          <th rowSpan={2} className="ps-num" style={{ borderRight: bdrLight, width: isInterState ? '24%' : '18%' }}>Taxable Value</th>
                          {isInterState ? (
                            <th colSpan={2} className="ps-ctr" style={{ borderRight: bdrLight, borderBottom: bdrLight, width: '32%' }}>IGST</th>
                          ) : (
                            <>
                              <th colSpan={2} className="ps-ctr" style={{ borderRight: bdrLight, borderBottom: bdrLight, width: '23%' }}>CGST</th>
                              <th colSpan={2} className="ps-ctr" style={{ borderRight: bdrLight, borderBottom: bdrLight, width: '23%' }}>SGST/UTGST</th>
                            </>
                          )}
                          <th rowSpan={2} className="ps-num" style={{ width: isInterState ? '26%' : '22%' }}>Total Tax Amount</th>
                        </tr>
                        <tr style={{ borderBottom: bdrLight }}>
                          {isInterState ? (
                            <><th className="ps-num" style={{ borderRight: bdrLight, width: '10%' }}>Rate</th><th className="ps-num" style={{ borderRight: bdrLight, width: '22%' }}>Amount</th></>
                          ) : (
                            <>
                              <th className="ps-num" style={{ borderRight: bdrLight, width: '8%' }}>Rate</th><th className="ps-num" style={{ borderRight: bdrLight, width: '15%' }}>Amount</th>
                              <th className="ps-num" style={{ borderRight: bdrLight, width: '8%' }}>Rate</th><th className="ps-num" style={{ borderRight: bdrLight, width: '15%' }}>Amount</th>
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {hsnSummary.map((row) => {
                          const rHalf = Number((row.taxAmt / 2).toFixed(2));
                          const rHalfRate = Number((row.rate / 2).toFixed(2));
                          return (
                            <tr key={`${row.hsn}-${row.rate}`}>
                              <td style={{ borderRight: bdrLight, fontFamily: 'monospace' }}>{row.hsn}</td>
                              <td className="ps-num" style={{ borderRight: bdrLight }}>{fmtNum(row.taxable)}</td>
                              {isInterState ? (
                                <><td className="ps-num" style={{ borderRight: bdrLight }}>{row.rate}%</td><td className="ps-num" style={{ borderRight: bdrLight }}>{fmtNum(row.taxAmt)}</td></>
                              ) : (
                                <>
                                  <td className="ps-num" style={{ borderRight: bdrLight }}>{rHalfRate}%</td><td className="ps-num" style={{ borderRight: bdrLight }}>{fmtNum(rHalf)}</td>
                                  <td className="ps-num" style={{ borderRight: bdrLight }}>{rHalfRate}%</td><td className="ps-num" style={{ borderRight: bdrLight }}>{fmtNum(amount(row.taxAmt - rHalf))}</td>
                                </>
                              )}
                              <td className="ps-num" style={{ fontWeight: 700 }}>{fmtNum(row.taxAmt)}</td>
                            </tr>
                          );
                        })}
                        <tr className="ps-hsn-total" style={{ borderTop: bdrLight }}>
                          <td style={{ borderRight: bdrLight, textAlign: 'right' }}>Total</td>
                          <td className="ps-num" style={{ borderRight: bdrLight }}>{fmtNum(base)}</td>
                          {isInterState ? (
                            <><td style={{ borderRight: bdrLight }} /><td className="ps-num" style={{ borderRight: bdrLight }}>{fmtNum(tax)}</td></>
                          ) : (
                            <>
                              <td style={{ borderRight: bdrLight }} /><td className="ps-num" style={{ borderRight: bdrLight }}>{fmtNum(halfTax)}</td>
                              <td style={{ borderRight: bdrLight }} /><td className="ps-num" style={{ borderRight: bdrLight }}>{fmtNum(amount(tax - halfTax))}</td>
                            </>
                          )}
                          <td className="ps-num">{fmtNum(tax)}</td>
                        </tr>
                      </tbody>
                    </table>
                    <div style={{ padding: '5px 10px', borderBottom: bdr, fontSize: '9.8px' }}>
                      Tax Amount (in words): <strong>{amountToWords(tax, currency)}</strong>
                    </div>
                  </>
                )}

                {/* Bottom Box: Bank Details + Declaration | QR | Authorised Signatory */}
                <div style={{ display: 'grid', gridTemplateColumns: prefs.showBankQr && company.upiId ? '1.45fr 0.6fr 0.95fr' : '1.7fr 1fr', minHeight: '110px' }}>
                  <div style={{ padding: '8px 10px', borderRight: bdrLight, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', fontSize: '9.8px' }}>
                    {prefs.showBankQr && (
                      <div>
                        <strong>Company&apos;s Bank Details</strong><br />
                        {company.bankName && <>Bank Name: <strong>{company.bankName}{company.bankBranch ? ` (${company.bankBranch})` : ''}</strong><br /></>}
                        {company.bankAccountNo && <>A/c No.: <strong>{company.bankAccountNo}</strong><br /></>}
                        {company.bankIfsc && <>IFSC Code: <strong>{company.bankIfsc}</strong><br /></>}
                        {company.upiId && <>UPI ID: <strong>{company.upiId}</strong></>}
                      </div>
                    )}
                    <div style={{ marginTop: '8px', fontSize: '9.2px', color: '#334155' }}>
                      <strong>Declaration:</strong> We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.
                    </div>
                  </div>
                  {prefs.showBankQr && company.upiId && (
                    <div style={{ padding: '7px', borderRight: bdrLight, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '3px' }}>
                      <LocalQrImage
                        value={`upi://pay?pa=${company.upiId}&pn=${company.bankAccountName || company.name}&am=${total.toFixed(2)}&cu=${currency}`}
                        size={74}
                        alt="UPI QR"
                      />
                      <span style={{ fontSize: '8px', fontWeight: 700, color: '#334155' }}>SCAN &amp; PAY</span>
                    </div>
                  )}
                  <div style={{ padding: '8px 10px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'flex-end', textAlign: 'right' }}>
                    <strong style={{ fontSize: '10.2px' }}>for {company.name}</strong>
                    <div style={{ borderTop: '1px solid #94a3b8', paddingTop: '4px', width: '140px', textAlign: 'center', fontSize: '9.8px', fontWeight: 700 }}>
                      {authorizedSignatory || 'Authorised Signatory'}
                    </div>
                  </div>
                </div>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9.2px', color: '#64748b', marginTop: '6px' }}>
              <span>This is a Computer Generated Invoice</span>
              <span>Page {copyIdx + 1} of {copyLabels.length}</span>
            </div>
          </article>
        ))}
      </section>
    );
  }

  return (
    <section ref={rootRef} className="print-suite-root print-suite-invoice">
      <PrintStyles />
      <PrintToolbar title={`${badgeTitle} · ${invoiceNumber}`} onPrint={print} onClose={onClose} controls={toolbarControls} />
      {copyLabels.map((copyLabel, copyIdx) => (
      <article key={copyLabel} className="ps-sheet" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', pageBreakAfter: copyIdx < copyLabels.length - 1 ? 'always' : 'auto' }}>
        <div>
          {/* 1. TOP COMPANY HEADER */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '14px', paddingBottom: '8px', borderBottom: '2px solid #0284c7', marginBottom: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', width: '100%' }}>
              {company.logoDataUrl ? (
                <img
                  src={company.logoDataUrl}
                  alt={company.name}
                  style={{ width: '92px', height: '92px', objectFit: 'contain', borderRadius: '6px', background: '#fff', flexShrink: 0 }}
                />
              ) : String(company.name || '').toLowerCase().includes('unitbiz') ? (
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="24 22 192 204" width="88" height="92" style={{ flexShrink: 0, display: 'block' }} aria-label="UnitBiz Logo">
                  <defs>
                    <linearGradient id={`ubNavy-${copyIdx}`} x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#1e3a8a" />
                      <stop offset="100%" stopColor="#0f172a" />
                    </linearGradient>
                    <linearGradient id={`ubBlue-${copyIdx}`} x1="0" y1="1" x2="1" y2="0">
                      <stop offset="0%" stopColor="#0369a1" />
                      <stop offset="100%" stopColor="#0ea5e9" />
                    </linearGradient>
                    <linearGradient id={`ubArrow-${copyIdx}`} x1="0" y1="1" x2="1" y2="0">
                      <stop offset="0%" stopColor="#0284c7" />
                      <stop offset="100%" stopColor="#38bdf8" />
                    </linearGradient>
                  </defs>
                  <rect width="240" height="240" fill="#ffffff" />
                  <rect x="64" y="96" width="20" height="48" rx="4" fill="#bae6fd" />
                  <rect x="92" y="74" width="20" height="70" rx="4" fill="#7dd3fc" />
                  <rect x="120" y="52" width="20" height="92" rx="4" fill="#38bdf8" />
                  <path d="M36 42 H66 V108 C66 130 80 142 98 142 C116 142 126 131 126 112 V42 H154 V114 C154 148 132 168 96 168 C58 168 36 146 36 110 Z" fill={`url(#ubNavy-${copyIdx})`} />
                  <path d="M122 42 H166 C192 42 206 54 206 74 C206 87 199 97 186 101 C202 105 212 117 212 134 C212 156 195 168 166 168 H122 V42 Z M150 66 V93 H164 C174 93 179 88 179 79 C179 71 174 66 164 66 H150 Z M150 115 V144 H166 C177 144 184 139 184 129 C184 120 177 115 166 115 H150 Z" fill={`url(#ubBlue-${copyIdx})`} />
                  <path d="M38 140 C78 132 126 98 176 44 L162 40 L204 28 L194 70 L185 56 C138 112 88 146 42 152 Z" fill={`url(#ubArrow-${copyIdx})`} stroke="#ffffff" strokeWidth="4" strokeLinejoin="round" />
                  <text x="120" y="216" textAnchor="middle" fontFamily="Segoe UI, Arial, sans-serif" fontSize="48" fontWeight="900" fontStyle="italic" letterSpacing="-1">
                    <tspan fill="#0f172a">Unit</tspan>
                    <tspan fill="#0284c7">Biz</tspan>
                  </text>
                </svg>
              ) : (
                <div style={{ width: '112px', height: '112px', borderRadius: '12px', background: 'linear-gradient(135deg, #0284c7, #0f172a)', color: '#ffffff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: '38px', letterSpacing: '0.04em', flexShrink: 0, padding: '8px' }}>
                  <span>{(company.name || 'UB').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</span>
                  <span style={{ fontSize: '11px', fontWeight: 700, opacity: 0.92, marginTop: '3px', textAlign: 'center', lineHeight: 1.1, maxWidth: '96px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {(company.name || '').split(' ')[0]}
                  </span>
                </div>
              )}
              <div style={{ flex: 1 }}>
                <h1 style={{ margin: '0 0 2px 0', fontSize: '20px', fontWeight: 800, color: '#0284c7' }}>{company.name}</h1>
                <p style={{ margin: 0, fontSize: '9.8px', color: '#475569', lineHeight: 1.4 }}>
                  {company.address && <>{company.address}<br /></>}
                  {company.factoryAddress && <><strong>Factory:</strong> {company.factoryAddress}<br /></>}
                  {(company.phone || company.email) && <>
                    {company.phone && <><strong>Ph:</strong> {company.phone} </>}
                    {company.email && <>| <strong>Email:</strong> {company.email}</>}
                    <br />
                  </>}
                  {company.taxId && <><strong>GSTIN:</strong> {company.taxId} </>}
                  {company.registrationId && <>| <strong>PAN:</strong> {company.registrationId} </>}
                  {company.state && <>| <strong>State:</strong> {company.state}</>}
                  {(company.msmeNo || company.cinNo) && (
                    <><br />
                      {company.msmeNo && <><strong>MSME:</strong> {company.msmeNo} </>}
                      {company.cinNo && <>| <strong>CIN/LLP:</strong> {company.cinNo}</>}
                    </>
                  )}
                </p>
              </div>
            </div>
          </div>

          {/* 2. BUYER (BILL TO), CONSIGNEE (SHIP TO) & INVOICE META */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 242px', gap: '10px', marginBottom: '12px', alignItems: 'stretch' }}>
            <div style={{ padding: '8px 11px', background: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
              <span style={{ fontSize: '9.2px', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#64748b', fontWeight: 700 }}>
                BUYER (BILL TO)
              </span>
              <h3 style={{ margin: '3px 0 2px 0', fontSize: '13px', color: '#0f172a' }}>{customer.name}</h3>
              <p style={{ margin: 0, fontSize: '9.8px', color: '#475569', lineHeight: 1.4 }}>
                {customer.address ? <>{customer.address}<br /></> : <>Registered Customer Address<br /></>}
                <strong>GSTIN/UIN:</strong> <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>{customer.taxId || 'Unregistered'}</span><br />
                {customer.panNo && <><strong>PAN/IT No:</strong> <span style={{ fontFamily: 'monospace' }}>{customer.panNo}</span><br /></>}
                <strong>Place of Supply:</strong> {isInterState ? 'Inter-State (IGST)' : (customer.state || company.state || 'Local GST')} | <strong>RC:</strong> No
                {customer.contactPerson && <><br /><strong>Contact Person:</strong> {customer.contactPerson}</>}
                {customer.phone && <><br /><strong>Contact:</strong> {customer.phone}</>}
                {customer.email && <><br /><strong>Email:</strong> {customer.email}</>}
              </p>
            </div>
            <div style={{ padding: '8px 11px', background: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
              <span style={{ fontSize: '9.2px', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#64748b', fontWeight: 700 }}>
                CONSIGNEE (SHIP TO){!hasCustomShipTo ? ' · SAME AS BILL TO' : ''}
              </span>
              <h3 style={{ margin: '3px 0 2px 0', fontSize: '13px', color: '#0f172a' }}>{shipParty.name}</h3>
              <p style={{ margin: 0, fontSize: '9.8px', color: '#475569', lineHeight: 1.4 }}>
                {shipParty.address ? <>{shipParty.address}<br /></> : <>Same as Billing Address<br /></>}
                <strong>GSTIN/UIN:</strong> <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>{shipParty.taxId || 'Unregistered'}</span>
                {shipParty.panNo && <><br /><strong>PAN/IT No:</strong> <span style={{ fontFamily: 'monospace' }}>{shipParty.panNo}</span></>}
                {shipParty.state && <><br /><strong>State:</strong> {shipParty.state}</>}
                {shipParty.contactPerson && <><br /><strong>Contact Person:</strong> {shipParty.contactPerson}</>}
                {shipParty.phone && <><br /><strong>Contact:</strong> {shipParty.phone}</>}
                {shipParty.email && <><br /><strong>Email:</strong> {shipParty.email}</>}
              </p>
            </div>
            <div style={{ padding: '8px 11px', background: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0', textAlign: 'right', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'flex-end' }}>
              <span style={{ display: 'inline-block', background: isProforma ? '#fef3c7' : '#e0f2fe', color: isProforma ? '#b45309' : '#0369a1', padding: '4px 10px', borderRadius: '4px', fontWeight: 800, fontSize: '11.5px', marginBottom: '4px' }}>
                {badgeTitle}
              </span>
              {!isProforma && (
                <div style={{ fontSize: '9.8px', color: '#334155', fontWeight: 600, fontStyle: 'italic', marginBottom: '4px' }}>
                  ({copyLabel})
                </div>
              )}
              <p style={{ margin: 0, fontSize: '10px', color: '#334155', lineHeight: 1.48 }}>
                <strong>{isProforma ? 'Proforma No:' : 'Invoice No:'}</strong> <span style={{ whiteSpace: 'nowrap' }}>{invoiceNumber}</span><br />
                <strong>Date:</strong> <span style={{ whiteSpace: 'nowrap' }}>{printDate(invoiceDate, locale)}</span>
                {dueDate && <><br /><strong>Due Date:</strong> <span style={{ whiteSpace: 'nowrap' }}>{printDate(dueDate, locale)}</span></>}
                {transportRef && (
                  <>
                    <br /><strong>Dispatch / LR:</strong><br />
                    <span style={{ fontFamily: 'monospace', fontSize: '9.4px', fontWeight: 700, whiteSpace: 'nowrap', display: 'inline-block' }}>
                      {transportRef}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          {/* 2B. OPTIONAL ORDER / DISPATCH METADATA GRID (Matches Tally / GST Invoice format) */}
          {dispatchFields.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', border: '1px solid #cbd5e1', borderRadius: '6px', overflow: 'hidden', marginBottom: '12px', fontSize: '10px', background: '#f8fafc' }}>
              {dispatchFields.map(([lbl, val]) => (
                <div key={lbl} style={{ padding: '5px 8px', borderRight: '1px solid #e2e8f0', borderBottom: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '8.5px', textTransform: 'uppercase', color: '#64748b', fontWeight: 700 }}>{lbl}</div>
                  <div style={{ color: '#0f172a', fontWeight: 700 }}>{val}</div>
                </div>
              ))}
            </div>
          )}

          {/* 3. CLEAN ITEMS TABLE */}
          <div style={{ marginBottom: '8px' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
              <thead>
                <tr style={{ background: '#f1f5f9', borderTop: '1px solid #cbd5e1', borderBottom: '2px solid #cbd5e1' }}>
                  <th style={{ padding: '6px 7px', textAlign: 'left', width: '30px', color: '#334155' }}>#</th>
                  {hasPkgsCol && <th style={{ padding: '6px 6px', textAlign: 'center', width: '88px', color: '#334155' }}>No. &amp; Kind of Pkgs.</th>}
                  <th style={{ padding: '6px 7px', textAlign: 'left', color: '#334155' }}>Description of Goods</th>
                  <th style={{ padding: '6px 7px', textAlign: 'right', width: '102px', color: '#334155' }}>Qty</th>
                  <th style={{ padding: '6px 7px', textAlign: 'right', width: '88px', color: '#334155' }}>Rate</th>
                  <th style={{ padding: '6px 6px', textAlign: 'center', width: '50px', color: '#334155' }}>Disc %</th>
                  <th style={{ padding: '6px 7px', textAlign: 'right', width: '106px', color: '#334155' }}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {lines.length ? lines.map((line, index) => {
                  const lineBase = amount(line.lineTotal ?? line.grossAmount ?? line.quantity * line.unitPrice);
                  const lineKg = getLineWeightKg(line);
                  const isDirectKg = ['kg', 'kgs', 'kilogram', 'kilograms', 'g', 'gm', 'gms', 'gram', 'grams', 'ton', 'tons', 'mt'].includes(String(line.unit || '').trim().toLowerCase());
                  const hasAltKgConv = !isDirectKg && line.altUnit && Number(line.altUnitFactor || 0) > 0 && ['kg', 'kgs', 'kilogram', 'kilograms', 'g', 'gm', 'gms', 'gram', 'grams'].includes(String(line.altUnit).trim().toLowerCase());
                  return (
                    <tr key={`${line.description}-${index}`} style={{ borderBottom: '1px solid #e2e8f0' }}>
                      <td style={{ padding: '6px 7px', verticalAlign: 'top' }}>{index + 1}</td>
                      {hasPkgsCol && (
                        <td style={{ padding: '6px 5px', textAlign: 'center', verticalAlign: 'top', fontSize: '10px', fontWeight: 600, color: '#334155' }}>
                          {line.pkgsText || '—'}
                        </td>
                      )}
                      <td style={{ padding: '6px 7px', verticalAlign: 'top' }}>
                        <strong style={{ fontSize: '11.5px', color: '#0f172a' }}>{line.description}</strong>
                        {line.unitPrice === 0 && (
                          <span style={{ marginLeft: '6px', background: '#fef3c7', color: '#b45309', padding: '1px 6px', borderRadius: '4px', fontSize: '9.5px', fontWeight: 700 }}>FOC</span>
                        )}
                        <div style={{ fontSize: '9.6px', color: '#64748b', marginTop: '1px' }}>
                          HSN/SAC: {formatHsn(line.hsnCode)} | Unit: {line.unit || 'Nos'}
                          {hasAltKgConv ? ` | 1 ${line.unit} = ${Number(line.altUnitFactor)} ${line.altUnit}` : ''}
                          {line.pieceNos ? ` | Pcs: ${line.pieceNos}` : ''}
                        </div>
                      </td>
                      <td style={{ padding: '6px 7px', textAlign: 'right', verticalAlign: 'top', fontWeight: 600 }}>
                        {line.quantity} {line.unit || ''}
                        {!isDirectKg && lineKg > 0 && (
                          <div style={{ fontSize: '9.5px', color: '#0369a1', fontWeight: 700 }}>
                            ({Number(lineKg.toFixed(2))} Kg)
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '6px 7px', textAlign: 'right', verticalAlign: 'top' }}>
                        {formatPrintCurrency(line.unitPrice, currency, locale)}
                      </td>
                      <td style={{ padding: '6px 6px', textAlign: 'center', verticalAlign: 'top' }}>
                        {line.discountPct && line.discountPct > 0 ? `${line.discountPct}%` : '-'}
                      </td>
                      <td style={{ padding: '6px 7px', textAlign: 'right', fontWeight: 700, verticalAlign: 'top', color: '#0f172a' }}>
                        {formatPrintCurrency(lineBase, currency, locale)}
                      </td>
                    </tr>
                  );
                }) : <tr><td className="ps-empty" colSpan={hasPkgsCol ? 7 : 6}>No invoice lines supplied.</td></tr>}
              </tbody>
              {(totalWeightKg > 0 || Boolean(formattedParcels)) && (
                <tfoot>
                  <tr style={{ background: '#f8fafc', borderTop: '1.5px solid #cbd5e1', borderBottom: '1px solid #cbd5e1', fontSize: '11px' }}>
                    <td colSpan={hasPkgsCol ? 7 : 6} style={{ padding: '7px 10px', textAlign: 'left', fontWeight: 700, color: '#0f172a' }}>
                      {formattedParcels && (
                        <span style={{ marginRight: '14px' }}>
                          Total Packages:{' '}
                          <span style={{ color: '#92400e', background: '#fef3c7', border: '1px solid #fcd34d', padding: '1px 8px', borderRadius: '4px' }}>
                            {formattedParcels}
                          </span>
                        </span>
                      )}
                      {totalWeightKg > 0 && (
                        <span>
                          Total Net Weight:{' '}
                          <span style={{ color: '#0369a1', background: '#e0f2fe', border: '1px solid #bae6fd', padding: '1px 8px', borderRadius: '4px' }}>
                            {Number(totalWeightKg.toFixed(3))} Kg
                          </span>
                        </span>
                      )}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>

        {/* 4. BOTTOM SECTION: BANK DETAILS, TERMS, TAX SUMMARY & SIGNATORY BOX */}
        <div>
          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', borderTop: '1px solid #cbd5e1' }}>
            <tbody>
              <tr>
                <td style={{ verticalAlign: 'top', width: '52%', padding: '10px 14px 0 0' }}>
                  <div style={{ background: '#f8fafc', padding: '10px 12px', borderRadius: '6px', border: '1px solid #e2e8f0', marginBottom: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                    <div style={{ flex: 1 }}>
                      <p style={{ margin: '0 0 4px 0', fontWeight: 700, color: '#334155', fontSize: '11px' }}>
                        BANK PAYMENT DETAILS:
                      </p>
                      <div style={{ fontSize: '10.5px', color: '#475569', lineHeight: 1.45 }}>
                        {company.bankName && (
                          <div>
                            <strong>Bank:</strong> {company.bankName}
                            {company.bankBranch ? ` (${company.bankBranch})` : ''}
                          </div>
                        )}
                        <div><strong>A/c Name:</strong> {company.bankAccountName || company.name}</div>
                        {company.bankAccountNo && <div><strong>A/c No:</strong> {company.bankAccountNo}</div>}
                        {company.bankIfsc && <div><strong>IFSC:</strong> {company.bankIfsc}</div>}
                        {company.upiId && <div><strong>UPI ID:</strong> {company.upiId}</div>}
                        {!company.bankName && !company.bankAccountNo && !company.upiId && (
                          <div><strong>Mode:</strong> NEFT / RTGS / IMPS / UPI</div>
                        )}
                      </div>
                    </div>
                    {company.upiId && (
                      <div style={{ textAlign: 'center', background: '#ffffff', padding: '5px', borderRadius: '6px', border: '1px solid #cbd5e1', flexShrink: 0 }}>
                        <LocalQrImage
                          value={`upi://pay?pa=${company.upiId}&pn=${company.bankAccountName || company.name}&am=${total.toFixed(2)}&cu=${currency}`}
                          size={74}
                          alt="UPI QR"
                        />
                        <div style={{ fontSize: '8.5px', fontWeight: 700, color: '#0369a1', marginTop: '2px' }}>
                          Scan &amp; Pay (UPI)
                        </div>
                      </div>
                    )}
                  </div>
                  <div style={{ fontSize: '10px', color: '#64748b', lineHeight: 1.4 }}>
                    <strong style={{ color: '#334155' }}>Terms &amp; Conditions:</strong><br />
                    1. Subject to local Jurisdiction.<br />
                    2. Our Responsibility Ceases as soon as goods leave our Premises.<br />
                    3. Goods once sold will not be taken back.<br />
                    4. Interest @18% p.a. will be charged if payment is delayed.
                  </div>
                  {isProforma && (
                    <div style={{ marginTop: '8px', padding: '6px 8px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '4px', fontSize: '10px', color: '#92400e' }}>
                      <strong>Note:</strong> This is a Proforma Invoice / Estimate issued for order confirmation and advance payment only. Official Tax Invoice will be issued upon final approval.
                    </div>
                  )}
                </td>
                <td style={{ verticalAlign: 'top', width: '48%', padding: '10px 0 0 0' }}>
                  <table style={{ width: '100%', fontSize: '11px', borderCollapse: 'collapse' }}>
                    <tbody>
                      <tr>
                        <td style={{ padding: '4px 0', color: '#475569' }}>Taxable Value (Net):</td>
                        <td style={{ padding: '4px 0', textAlign: 'right', fontWeight: 600 }}>{formatPrintCurrency(base, currency, locale)}</td>
                      </tr>
                      {tax > 0 && (isInterState ? (
                        <tr>
                          <td style={{ padding: '4px 0', color: '#475569' }}>IGST ({taxRate.toFixed(2)}%):</td>
                          <td style={{ padding: '4px 0', textAlign: 'right', fontWeight: 600 }}>{formatPrintCurrency(tax, currency, locale)}</td>
                        </tr>
                      ) : (
                        <>
                          <tr>
                            <td style={{ padding: '4px 0', color: '#475569' }}>CGST ({halfRate.toFixed(2)}%):</td>
                            <td style={{ padding: '4px 0', textAlign: 'right', fontWeight: 600 }}>{formatPrintCurrency(halfTax, currency, locale)}</td>
                          </tr>
                          <tr>
                            <td style={{ padding: '4px 0', color: '#475569' }}>SGST ({halfRate.toFixed(2)}%):</td>
                            <td style={{ padding: '4px 0', textAlign: 'right', fontWeight: 600 }}>{formatPrintCurrency(amount(tax - halfTax), currency, locale)}</td>
                          </tr>
                        </>
                      ))}
                      <tr>
                        <td style={{ padding: '4px 0', color: '#0369a1', fontWeight: 700 }}>Total Tax ({taxRate.toFixed(2)}%):</td>
                        <td style={{ padding: '4px 0', textAlign: 'right', color: '#0369a1', fontWeight: 700 }}>{formatPrintCurrency(tax, currency, locale)}</td>
                      </tr>
                      {cuts > 0 && (
                        <tr>
                          <td style={{ padding: '4px 0', color: '#475569' }}>{otherCutsLabel}:</td>
                          <td style={{ padding: '4px 0', textAlign: 'right' }}>−{formatPrintCurrency(cuts, currency, locale)}</td>
                        </tr>
                      )}
                      {Math.abs(roundOff) >= 0.005 && (
                        <tr>
                          <td style={{ padding: '4px 0', color: '#475569' }}>Round-Off / Adj:</td>
                          <td style={{ padding: '4px 0', textAlign: 'right', fontWeight: 600 }}>
                            {roundOff > 0 ? '+' : '−'}{formatPrintCurrency(Math.abs(roundOff), currency, locale)}
                          </td>
                        </tr>
                      )}
                      <tr>
                        <td colSpan={2} style={{ borderTop: '2px solid #0284c7', paddingTop: '6px' }}></td>
                      </tr>
                      <tr style={{ fontSize: '14px', fontWeight: 700 }}>
                        <td style={{ color: '#0f172a' }}>Grand Total:</td>
                        <td style={{ textAlign: 'right', color: '#0284c7', fontSize: '15px' }}>{formatPrintCurrency(total, currency, locale)}</td>
                      </tr>
                    </tbody>
                  </table>
                  <div style={{ marginTop: '8px', padding: '7px 10px', background: '#f8fafc', borderRadius: '4px', border: '1px solid #e2e8f0', fontSize: '10px', color: '#334155' }}>
                    <strong style={{ color: '#0369a1' }}>Amount in Words:</strong><br />
                    <strong style={{ color: '#0f172a' }}>{amountToWords(total, currency)}</strong>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: '16px', width: '100%' }}>
            <div style={{ fontSize: '9.5px', color: '#94a3b8' }}>This is a computer-generated invoice.</div>
            <div style={{ textAlign: 'center', width: '215px', border: '1px solid #cbd5e1', borderRadius: '6px', padding: '7px 12px', marginRight: 0 }}>
              <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#0f172a', marginBottom: '26px' }}>For, {company.name}</div>
              <div style={{ borderTop: '1px dashed #64748b', paddingTop: '4px', fontSize: '10.5px', fontWeight: 700, color: '#334155' }}>
                {authorizedSignatory || 'Authorised Signatory & Stamp'}
              </div>
            </div>
          </div>
        </div>
      </article>
      ))}
    </section>
  );
}

export function PayslipPrint({ company, slips, locale = 'en-IN', authorizedSignatory = 'Authorized Signatory' }: PayslipPrintProps): ReactNode {
  const firstPeriod = String(slips[0]?.payPeriod || 'Payslips').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const { rootRef, print } = usePrintRoot(`Payslips_${firstPeriod}`);
  return (
    <section ref={rootRef} className="print-suite-root">
      <PrintStyles />
      <PrintToolbar title="Payslips" onPrint={print} />
      {slips.map((slip, idx) => (
        <article key={idx} className="ps-sheet">
          <CompanyHeader company={company} title="PAYSLIP" meta={<>Period: <strong>{slip.payPeriod}</strong><br />Date: {printDate(slip.paymentDate, locale)}</>} />
          <PartyCard label="Employee" party={slip.employee} />
          <SignatureFooter note={slip.workNote || 'System generated payslip.'} receiverLabel="Employee" signatory={authorizedSignatory} />
        </article>
      ))}
    </section>
  );
}

export function LedgerStatementPrint({
  company,
  accountName,
  period,
  currency,
  entries,
  openingBalance = 0,
  closingBalance,
  locale = DEFAULT_LOCALE[currency],
  authorizedSignatory = 'Authorized Signatory',
}: LedgerStatementPrintProps): ReactNode {
  const cleanAcc = String(accountName || 'Ledger').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const { rootRef, print } = usePrintRoot(`Ledger_${cleanAcc}`);
  const totals = entries.reduce((result, entry) => ({
    gross: result.gross + amount(entry.grossAmount),
    base: result.base + amount(entry.baseAmount),
    tax: result.tax + amount(entry.taxAmount),
    cuts: result.cuts + amount(entry.otherCuts),
    debit: result.debit + amount(entry.debit),
    credit: result.credit + amount(entry.credit),
  }), { gross: 0, base: 0, tax: 0, cuts: 0, debit: 0, credit: 0 });
  let runningBalance = openingBalance;
  const finalBalance = amount(closingBalance ?? (openingBalance + totals.debit - totals.credit));

  return (
    <section ref={rootRef} className="print-suite-root print-suite-ledger">
      <PrintStyles />
      <PrintToolbar title={`Ledger Statement · ${accountName}`} onPrint={print} />
      <article className="ps-sheet ledger-sheet">
        <CompanyHeader
          company={company}
          title="LEDGER STATEMENT"
          meta={<>Account: <strong>{accountName}</strong><br />Period: {period}<br />Currency: {currency}</>}
        />
        <div className="ps-ledger-summary">
          {metric('Gross', totals.gross, currency, locale)}
          {metric('Base', totals.base, currency, locale)}
          {metric('Tax', totals.tax, currency, locale)}
          {metric('Other cuts', totals.cuts, currency, locale)}
          {metric('Closing balance', finalBalance, currency, locale)}
        </div>
        <table className="ps-table ps-ledger-table">
          <thead>
            <tr>
              <th>Date</th><th>Voucher</th><th>Status</th><th>Particulars</th>
              <th className="ps-right">Gross / Base</th><th className="ps-right">Tax</th>
              <th className="ps-right">Other cuts</th><th className="ps-right">Debit</th>
              <th className="ps-right">Credit</th><th className="ps-right">Balance</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td colSpan={9}><strong>Opening balance</strong></td>
              <td className="ps-right"><strong>{formatPrintCurrency(openingBalance, currency, locale)}</strong></td>
            </tr>
            {entries.length ? entries.map((entry, index) => {
              runningBalance += amount(entry.debit) - amount(entry.credit);
              return (
                <tr key={`${entry.voucherNumber}-${index}`}>
                  <td>{printDate(entry.date, locale)}</td>
                  <td>{entry.voucherNumber}</td>
                  <td>{entry.status ? <PaymentStatus status={entry.status} /> : '—'}</td>
                  <td>{entry.description}{entry.party && <div className="ps-party-details">{entry.party}</div>}</td>
                  <td className="ps-right">{formatPrintCurrency(amount(entry.grossAmount ?? entry.baseAmount), currency, locale)}</td>
                  <td className="ps-right">{formatPrintCurrency(amount(entry.taxAmount), currency, locale)}</td>
                  <td className="ps-right">{formatPrintCurrency(amount(entry.otherCuts), currency, locale)}</td>
                  <td className="ps-right">{amount(entry.debit) ? formatPrintCurrency(entry.debit, currency, locale) : '—'}</td>
                  <td className="ps-right">{amount(entry.credit) ? formatPrintCurrency(entry.credit, currency, locale) : '—'}</td>
                  <td className="ps-right">{formatPrintCurrency(entry.balance ?? runningBalance, currency, locale)}</td>
                </tr>
              );
            }) : <tr><td className="ps-empty" colSpan={10}>No ledger transactions for this period.</td></tr>}
            <tr className="ps-ledger-total">
              <td colSpan={4}>TOTALS ({entries.length} entries)</td>
              <td className="ps-right">{formatPrintCurrency(totals.gross, currency, locale)}</td>
              <td className="ps-right">{formatPrintCurrency(totals.tax, currency, locale)}</td>
              <td className="ps-right">{formatPrintCurrency(totals.cuts, currency, locale)}</td>
              <td className="ps-right">{formatPrintCurrency(totals.debit, currency, locale)}</td>
              <td className="ps-right">{formatPrintCurrency(totals.credit, currency, locale)}</td>
              <td className="ps-right">{formatPrintCurrency(finalBalance, currency, locale)}</td>
            </tr>
          </tbody>
        </table>
        <SignatureFooter
          note={<>Debit total: {formatPrintCurrency(totals.debit, currency, locale)} · Credit total: {formatPrintCurrency(totals.credit, currency, locale)}</>}
          receiverLabel="Received by"
          signatory={authorizedSignatory}
        />
      </article>
    </section>
  );
}

export function ReturnNotePrint({
  company,
  party,
  noteType,
  noteNumber,
  noteDate,
  currency,
  lines,
  baseAmount,
  taxAmount,
  grandTotal,
  reason,
  locale = DEFAULT_LOCALE[currency],
  authorizedSignatory = 'Authorized Signatory',
}: ReturnNotePrintProps): ReactNode {
  const cleanNoteNo = String(noteNumber || '0001').replace(/^#/, '').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const cleanParty = String(party?.name || 'Party').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const { rootRef, print } = usePrintRoot(`${noteType === 'CREDIT' ? 'Credit_Note' : 'Debit_Note'}_${cleanNoteNo}_${cleanParty}`);
  const isCredit = noteType === 'CREDIT';
  const title = isCredit ? 'CREDIT NOTE (SALES RETURN)' : 'DEBIT NOTE (PURCHASE RETURN)';

  return (
    <section ref={rootRef} className="print-suite-root print-suite-invoice">
      <PrintStyles />
      <PrintToolbar title={`${isCredit ? 'Credit Note' : 'Debit Note'} · ${noteNumber}`} onPrint={print} />
      <article className="ps-sheet">
        <CompanyHeader
          company={company}
          title={title}
          meta={<>Note No: <strong>{noteNumber}</strong><br />Date: {printDate(noteDate, locale)}<br />Currency: {currency}</>}
        />
        <div className="ps-parties">
          <PartyCard label={isCredit ? 'Customer (Credit To)' : 'Supplier (Debit To)'} party={party} />
          <div className="ps-party-card">
            <span className="ps-label">Adjustment Summary</span>
            <strong>{isCredit ? 'Sales Return / Stock Inward' : 'Purchase Return / Stock Outward'}</strong>
            <div className="ps-party-details">
              {reason || 'Stock & ledger reversal on Maker-Checker approval.'}
            </div>
          </div>
        </div>

        <table className="ps-table">
          <thead>
            <tr>
              <th>#</th><th>Item Description</th><th className="ps-right">Qty</th>
              <th className="ps-right">Unit Rate</th><th className="ps-right">Tax</th><th className="ps-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {lines.length ? lines.map((line, index) => {
              const lineTax = amount(line.taxAmount);
              const lineTotal = amount(line.lineTotal ?? line.quantity * line.unitPrice + lineTax);
              return (
                <tr key={`${line.description}-${index}`}>
                  <td>{index + 1}</td>
                  <td>{line.description}</td>
                  <td className="ps-right">{line.quantity} {line.unit}</td>
                  <td className="ps-right">{formatPrintCurrency(line.unitPrice, currency, locale)}</td>
                  <td className="ps-right">{formatPrintCurrency(lineTax, currency, locale)}</td>
                  <td className="ps-right">{formatPrintCurrency(lineTotal, currency, locale)}</td>
                </tr>
              );
            }) : <tr><td className="ps-empty" colSpan={6}>No return lines supplied.</td></tr>}
          </tbody>
        </table>

        <div className="ps-summary-wrap">
          <div className="ps-words">
            <strong>Amount in words</strong>
            {amountToWords(grandTotal, currency)}
          </div>
          <div className="ps-summary">
            <div className="ps-summary-row"><span>Taxable base</span><strong>{formatPrintCurrency(baseAmount, currency, locale)}</strong></div>
            <div className="ps-summary-row"><span>Total tax</span><strong>{formatPrintCurrency(taxAmount, currency, locale)}</strong></div>
            <div className="ps-summary-row total"><span>Note total</span><strong>{formatPrintCurrency(grandTotal, currency, locale)}</strong></div>
          </div>
        </div>
        <SignatureFooter
          note={reason || 'Issued subject to Maker-Checker verification.'}
          receiverLabel="Party Acknowledgement"
          signatory={authorizedSignatory}
        />
      </article>
    </section>
  );
}

export function PurchaseBillPrint({
  company,
  supplier,
  billNumber,
  billDate,
  dueDate,
  currency,
  lines,
  baseAmount,
  taxAmount,
  grandTotal,
  status = 'UNPAID',
  notes,
  locale = 'en-IN',
  authorizedSignatory = 'Verified & Authorized Signatory',
  taxRate = 18,
  taxType = 'CGST_SGST',
  approvalStatus = 'POSTED',
  displayPrefs,
  onClose,
  supplierInvoiceNo,
  transportMode,
  transportRef,
}: PurchaseBillPrintProps): ReactNode {
  const cleanBillNo = String(billNumber || '0001').replace(/^#/, '').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const cleanSupp = String(supplier?.name || 'Supplier').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const { rootRef, print } = usePrintRoot(`Purchase_Bill_${cleanBillNo}_${cleanSupp}`);
  const base = amount(baseAmount);
  const tax = amount(taxAmount);
  const total = amount(grandTotal);
  const isInterState = String(taxType || '').toUpperCase() === 'IGST';
  const halfRate = Number((Number(taxRate || 0) / 2).toFixed(2));
  const halfTax = Number((tax / 2).toFixed(2));

  const prefs = {
    style: displayPrefs?.invoice_style || 'classic',
    showLogo: displayPrefs?.inv_show_logo ?? true,
    showPhoneEmail: displayPrefs?.inv_show_phone_email ?? true,
    showFactory: displayPrefs?.inv_show_factory_address ?? false,
    showCoPan: displayPrefs?.inv_show_pan ?? false,
    showMsme: displayPrefs?.inv_show_msme ?? false,
    showCin: displayPrefs?.inv_show_cin ?? false,
    showHsnSummary: displayPrefs?.inv_show_hsn_summary ?? true,
    hsnDigits: (displayPrefs?.hsn_digits || 8) as 4 | 6 | 8,
  };
  const fmtHsn = (code?: string): string => {
    const raw = String(code || '').trim().replace(/\s+/g, '');
    if (!raw || raw === '-') return '-';
    return raw.length > prefs.hsnDigits ? raw.slice(0, prefs.hsnDigits) : raw;
  };
  const fmtNum = (n: number) =>
    new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number.isFinite(n) ? n : 0);

  if (prefs.style === 'classic') {
    const bdr = '1px solid #334155';
    const bdrLight = '1px solid #64748b';
    const hsnSummary = (() => {
      const map = new Map<string, { hsn: string; taxable: number; rate: number; taxAmt: number }>();
      const baseFallback = base > 0 ? base : 1;
      lines.forEach((l) => {
        const hsn = (l.hsnCode && l.hsnCode !== '-') ? fmtHsn(l.hsnCode) : 'NA';
        const lBase = amount(l.lineTotal ?? l.quantity * l.unitPrice);
        const lRate = Number(l.gstRate ?? taxRate ?? 0);
        const lTax = amount((lBase / baseFallback) * tax);
        const key = `${hsn}|${lRate}`;
        const cur = map.get(key) || { hsn, taxable: 0, rate: lRate, taxAmt: 0 };
        cur.taxable += lBase;
        cur.taxAmt += lTax;
        map.set(key, cur);
      });
      return Array.from(map.values()).sort((a, b) => a.hsn.localeCompare(b.hsn));
    })();

    return (
      <section ref={rootRef} className="print-suite-root print-suite-invoice">
        <PrintStyles />
        <PrintToolbar title={`PURCHASE BILL · ${billNumber}`} onPrint={print} onClose={onClose} />
        <article
          className="ps-sheet"
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            fontFamily: "'Segoe UI', Arial, sans-serif",
            color: '#0f172a',
          }}
        >
          <div>
            <div style={{ textAlign: 'center', marginBottom: '7px' }}>
              <div style={{ fontSize: '17px', fontWeight: 800, letterSpacing: '0.06em', color: '#0f172a' }}>
                PURCHASE BILL / INWARD VOUCHER
              </div>
              <div style={{ fontSize: '10.5px', color: '#475569', fontStyle: 'italic' }}>
                ({approvalStatus} · {status})
              </div>
            </div>

            <div className="ps-classic-frame">
              {/* Row 1: Company | Bill Meta */}
              <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 1fr', borderBottom: bdr }}>
                <div style={{ padding: '8px 10px', borderRight: bdr, display: 'flex', gap: '12px', alignItems: 'center' }}>
                  {prefs.showLogo && (
                    company.logoDataUrl ? (
                      <img src={company.logoDataUrl} alt={company.name} style={{ width: '80px', height: '80px', objectFit: 'contain', flexShrink: 0 }} />
                    ) : String(company.name || '').toLowerCase().includes('unitbiz') ? (
                      <svg xmlns="http://www.w3.org/2000/svg" viewBox="24 22 192 204" width="76" height="80" style={{ flexShrink: 0, display: 'block' }} aria-label="UnitBiz Logo">
                        <defs>
                          <linearGradient id="ubNavyP" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#1e3a8a" /><stop offset="100%" stopColor="#0f172a" /></linearGradient>
                          <linearGradient id="ubBlueP" x1="0" y1="1" x2="1" y2="0"><stop offset="0%" stopColor="#0369a1" /><stop offset="100%" stopColor="#0ea5e9" /></linearGradient>
                          <linearGradient id="ubArrowP" x1="0" y1="1" x2="1" y2="0"><stop offset="0%" stopColor="#0284c7" /><stop offset="100%" stopColor="#38bdf8" /></linearGradient>
                        </defs>
                        <rect width="240" height="240" fill="#ffffff" />
                        <rect x="64" y="96" width="20" height="48" rx="4" fill="#bae6fd" />
                        <rect x="92" y="74" width="20" height="70" rx="4" fill="#7dd3fc" />
                        <rect x="120" y="52" width="20" height="92" rx="4" fill="#38bdf8" />
                        <path d="M36 42 H66 V108 C66 130 80 142 98 142 C116 142 126 131 126 112 V42 H154 V114 C154 148 132 168 96 168 C58 168 36 146 36 110 Z" fill="url(#ubNavyP)" />
                        <path d="M122 42 H166 C192 42 206 54 206 74 C206 87 199 97 186 101 C202 105 212 117 212 134 C212 156 195 168 166 168 H122 V42 Z M150 66 V93 H164 C174 93 179 88 179 79 C179 71 174 66 164 66 H150 Z M150 115 V144 H166 C177 144 184 139 184 129 C184 120 177 115 166 115 H150 Z" fill="url(#ubBlueP)" />
                        <path d="M38 140 C78 132 126 98 176 44 L162 40 L204 28 L194 70 L185 56 C138 112 88 146 42 152 Z" fill="url(#ubArrowP)" stroke="#ffffff" strokeWidth="4" strokeLinejoin="round" />
                        <text x="120" y="216" textAnchor="middle" fontFamily="Segoe UI, Arial, sans-serif" fontSize="48" fontWeight="900" fontStyle="italic" letterSpacing="-1">
                          <tspan fill="#0f172a">Unit</tspan><tspan fill="#0284c7">Biz</tspan>
                        </text>
                      </svg>
                    ) : null
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '15px', fontWeight: 800, marginBottom: '3px' }}>{company.name}</div>
                    {company.address && <div>{company.address}</div>}
                    {prefs.showFactory && company.factoryAddress && <div><strong>Factory:</strong> {company.factoryAddress}</div>}
                    {prefs.showPhoneEmail && company.phone && <div><strong>Ph:</strong> {company.phone}</div>}
                    {prefs.showPhoneEmail && company.email && <div><strong>Email:</strong> {company.email}</div>}
                    {company.taxId && <div><strong>GSTIN/UIN:</strong> <strong>{company.taxId}</strong></div>}
                    {prefs.showCoPan && company.registrationId && <div><strong>PAN:</strong> {company.registrationId}</div>}
                    {company.state && <div><strong>State Name:</strong> {company.state}</div>}
                    {prefs.showMsme && company.msmeNo && <div><strong>MSME:</strong> {company.msmeNo}</div>}
                    {prefs.showCin && company.cinNo && <div><strong>CIN/LLP:</strong> {company.cinNo}</div>}
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
                  <div style={{ padding: '5px 8px', borderRight: bdrLight, borderBottom: bdrLight }}>
                    <div style={{ fontSize: '9px', color: '#475569' }}>Voucher No.</div>
                    <div style={{ fontWeight: 800, fontSize: '11.2px' }}>{billNumber}</div>
                  </div>
                  <div style={{ padding: '5px 8px', borderBottom: bdrLight }}>
                    <div style={{ fontSize: '9px', color: '#475569' }}>Bill Date</div>
                    <div style={{ fontWeight: 800, fontSize: '11.2px' }}>{printDate(billDate, locale)}</div>
                  </div>
                  <div style={{ padding: '5px 8px', borderRight: bdrLight, borderBottom: bdrLight }}>
                    <div style={{ fontSize: '9px', color: '#475569' }}>Supplier Inv #</div>
                    <div style={{ fontWeight: 700 }}>{supplierInvoiceNo || '—'}</div>
                  </div>
                  <div style={{ padding: '5px 8px', borderBottom: bdrLight }}>
                    <div style={{ fontSize: '9px', color: '#475569' }}>Due Date</div>
                    <div style={{ fontWeight: 700 }}>{dueDate ? printDate(dueDate, locale) : '—'}</div>
                  </div>
                  <div style={{ padding: '5px 8px', borderRight: bdrLight }}>
                    <div style={{ fontSize: '9px', color: '#475569' }}>Receipt Mode</div>
                    <div style={{ fontWeight: 700 }}>{transportMode || '—'}</div>
                  </div>
                  <div style={{ padding: '5px 8px' }}>
                    <div style={{ fontSize: '9px', color: '#475569' }}>Dispatch / LR / Vehicle</div>
                    <div style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{transportRef || '—'}</div>
                  </div>
                </div>
              </div>

              {/* Row 2: Supplier | ITC & Place of Supply */}
              <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 1fr', borderBottom: bdr }}>
                <div style={{ padding: '7px 10px', borderRight: bdr }}>
                  <div style={{ fontSize: '9px', color: '#475569', fontWeight: 700 }}>Supplier / Vendor (Billed From)</div>
                  <div style={{ fontSize: '12.5px', fontWeight: 800, marginTop: '2px' }}>{supplier.name}</div>
                  {supplier.address && <div>{supplier.address}</div>}
                  <div><strong>GSTIN/UIN:</strong> <strong>{supplier.taxId || 'Unregistered'}</strong></div>
                  {supplier.state && <div><strong>State Name:</strong> {supplier.state}</div>}
                  {supplier.phone && <div><strong>Contact:</strong> {supplier.phone}</div>}
                </div>
                <div style={{ padding: '7px 10px' }}>
                  <div style={{ fontSize: '9px', color: '#475569', fontWeight: 700 }}>Place of Supply &amp; ITC Status</div>
                  <div style={{ fontWeight: 700, marginTop: '3px' }}>
                    {isInterState ? 'Inter-State Supply (IGST)' : `Intra-State (${company.state || 'Local GST'})`}
                  </div>
                  <div style={{ marginTop: '3px', fontWeight: 700, color: supplier.taxId ? '#15803d' : '#475569' }}>
                    {supplier.taxId ? 'Eligible for GSTR-2B Input Tax Credit' : 'Unregistered Purchase (No ITC)'}
                  </div>
                  <div style={{ marginTop: '3px' }}>
                    <strong>Payment Status:</strong> {status} · <strong>Voucher:</strong> {approvalStatus}
                  </div>
                </div>
              </div>

              {/* Row 3: Line Items */}
              <table className="ps-classic-tbl">
                <thead>
                  <tr style={{ borderBottom: bdr }}>
                    <th className="ps-ctr" style={{ borderRight: bdrLight, width: '5%' }}>Sl<br />No.</th>
                    <th style={{ borderRight: bdrLight, width: '32%' }}>Description of Goods</th>
                    <th className="ps-ctr" style={{ borderRight: bdrLight, width: '11%' }}>HSN/SAC</th>
                    <th className="ps-num" style={{ borderRight: bdrLight, width: '11%' }}>Quantity</th>
                    <th className="ps-num" style={{ borderRight: bdrLight, width: '9%' }}>Rate</th>
                    <th className="ps-ctr" style={{ borderRight: bdrLight, width: '6%' }}>per</th>
                    <th className="ps-ctr" style={{ borderRight: bdrLight, width: '7%' }}>Disc<br />%</th>
                    <th className="ps-num" style={{ width: '19%' }}>Amount ({currency === 'INR' ? '₹' : currency})</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.length ? lines.map((line, idx) => {
                    const ltAmt = amount(line.lineTotal ?? line.quantity * line.unitPrice);
                    return (
                      <tr key={`${line.description}-${idx}`} style={{ borderBottom: '1px solid #e2e8f0' }}>
                        <td className="ps-ctr" style={{ borderRight: bdrLight }}>{idx + 1}</td>
                        <td style={{ borderRight: bdrLight }}>
                          <strong>{line.description}</strong>
                          {line.unitPrice === 0 && <span style={{ marginLeft: '5px', fontSize: '8.5px', fontWeight: 700, border: '1px solid #64748b', padding: '0 3px' }}>FOC</span>}
                          {(line.lotNumber || line.batchSpecs) && (
                            <div style={{ fontSize: '8.8px', color: '#475569' }}>
                              {line.lotNumber ? `Lot: ${line.lotNumber}` : ''}{line.batchSpecs ? ` | ${line.batchSpecs}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="ps-ctr" style={{ borderRight: bdrLight }}>{fmtHsn(line.hsnCode)}</td>
                        <td className="ps-num" style={{ borderRight: bdrLight, fontWeight: 700 }}>{fmtNum(line.quantity)}</td>
                        <td className="ps-num" style={{ borderRight: bdrLight }}>{fmtNum(line.unitPrice)}</td>
                        <td className="ps-ctr" style={{ borderRight: bdrLight }}>{line.unit || ''}</td>
                        <td className="ps-ctr" style={{ borderRight: bdrLight }}>{line.discountPct && line.discountPct > 0 ? `${line.discountPct}%` : '-'}</td>
                        <td className="ps-num" style={{ fontWeight: 600 }}>{fmtNum(ltAmt)}</td>
                      </tr>
                    );
                  }) : <tr><td colSpan={8} style={{ padding: '12px', textAlign: 'center' }}>No purchase lines supplied.</td></tr>}
                  {Array.from({ length: Math.max(0, 9 - lines.length) }).map((_, si) => (
                    <tr key={`pad-${si}`} className="ps-pad-row">
                      <td style={{ borderRight: bdrLight }} />
                      <td style={{ borderRight: bdrLight }} />
                      <td style={{ borderRight: bdrLight }} />
                      <td style={{ borderRight: bdrLight }} />
                      <td style={{ borderRight: bdrLight }} />
                      <td style={{ borderRight: bdrLight }} />
                      <td style={{ borderRight: bdrLight }} />
                      <td />
                    </tr>
                  ))}
                  <tr className="ps-subtotal" style={{ borderTop: bdrLight }}>
                    <td style={{ borderRight: bdrLight }} />
                    <td style={{ borderRight: bdrLight, textAlign: 'right', fontWeight: 700 }}>Taxable Subtotal</td>
                    <td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} />
                    <td className="ps-num" style={{ fontWeight: 700 }}>{fmtNum(base)}</td>
                  </tr>
                  {tax > 0 && (isInterState ? (
                    <tr className="ps-subtotal">
                      <td style={{ borderRight: bdrLight }} />
                      <td style={{ borderRight: bdrLight, textAlign: 'right', fontStyle: 'italic' }}>Input IGST ITC ({taxRate}%)</td>
                      <td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} />
                      <td className="ps-num">{fmtNum(tax)}</td>
                    </tr>
                  ) : (
                    <>
                      <tr className="ps-subtotal">
                        <td style={{ borderRight: bdrLight }} />
                        <td style={{ borderRight: bdrLight, textAlign: 'right', fontStyle: 'italic' }}>Input CGST ITC ({halfRate}%)</td>
                        <td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} />
                        <td className="ps-num">{fmtNum(halfTax)}</td>
                      </tr>
                      <tr className="ps-subtotal">
                        <td style={{ borderRight: bdrLight }} />
                        <td style={{ borderRight: bdrLight, textAlign: 'right', fontStyle: 'italic' }}>Input SGST ITC ({halfRate}%)</td>
                        <td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} /><td style={{ borderRight: bdrLight }} />
                        <td className="ps-num">{fmtNum(amount(tax - halfTax))}</td>
                      </tr>
                    </>
                  ))}
                  <tr className="ps-grand" style={{ borderTop: bdr, borderBottom: bdr }}>
                    <td style={{ borderRight: bdrLight }} />
                    <td style={{ borderRight: bdrLight, textAlign: 'right' }}>Grand Total Payable</td>
                    <td colSpan={5} style={{ borderRight: bdrLight }} />
                    <td className="ps-num">
                      <span>{currency === 'INR' ? '₹' : `${currency} `}</span>
                      <span>{fmtNum(total)}</span>
                    </td>
                  </tr>
                </tbody>
              </table>

              <div className="ps-classic-bottom-anchor">
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', borderTop: bdr, borderBottom: bdr, fontSize: '10px', marginTop: '-1px' }}>
                <span>Bill Total (in words): <strong>{amountToWords(total, currency)}</strong></span>
                <span style={{ fontStyle: 'italic' }}>E. &amp; O.E</span>
              </div>

              {/* Grouped HSN/SAC Input Tax Summary */}
              {prefs.showHsnSummary && tax > 0 && hsnSummary.length > 0 && (
                <>
                  <table className="ps-hsn-tbl" style={{ borderBottom: bdr }}>
                    <thead>
                      <tr style={{ borderBottom: bdrLight }}>
                        <th rowSpan={2} style={{ borderRight: bdrLight, width: isInterState ? '18%' : '14%', textAlign: 'left' }}>HSN/SAC</th>
                        <th rowSpan={2} className="ps-num" style={{ borderRight: bdrLight, width: isInterState ? '24%' : '18%' }}>Taxable Value</th>
                        {isInterState ? (
                          <th colSpan={2} className="ps-ctr" style={{ borderRight: bdrLight, borderBottom: bdrLight, width: '32%' }}>IGST</th>
                        ) : (
                          <>
                            <th colSpan={2} className="ps-ctr" style={{ borderRight: bdrLight, borderBottom: bdrLight, width: '23%' }}>CGST</th>
                            <th colSpan={2} className="ps-ctr" style={{ borderRight: bdrLight, borderBottom: bdrLight, width: '23%' }}>SGST/UTGST</th>
                          </>
                        )}
                        <th rowSpan={2} className="ps-num" style={{ width: isInterState ? '26%' : '22%' }}>Total Tax Amount</th>
                      </tr>
                      <tr style={{ borderBottom: bdrLight }}>
                        {isInterState ? (
                          <><th className="ps-num" style={{ borderRight: bdrLight, width: '10%' }}>Rate</th><th className="ps-num" style={{ borderRight: bdrLight, width: '22%' }}>Amount</th></>
                        ) : (
                          <>
                            <th className="ps-num" style={{ borderRight: bdrLight, width: '8%' }}>Rate</th><th className="ps-num" style={{ borderRight: bdrLight, width: '15%' }}>Amount</th>
                            <th className="ps-num" style={{ borderRight: bdrLight, width: '8%' }}>Rate</th><th className="ps-num" style={{ borderRight: bdrLight, width: '15%' }}>Amount</th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {hsnSummary.map((row) => {
                        const rHalf = Number((row.taxAmt / 2).toFixed(2));
                        const rHalfRate = Number((row.rate / 2).toFixed(2));
                        return (
                          <tr key={`${row.hsn}-${row.rate}`}>
                            <td style={{ borderRight: bdrLight, fontFamily: 'monospace' }}>{row.hsn}</td>
                            <td className="ps-num" style={{ borderRight: bdrLight }}>{fmtNum(row.taxable)}</td>
                            {isInterState ? (
                              <><td className="ps-num" style={{ borderRight: bdrLight }}>{row.rate}%</td><td className="ps-num" style={{ borderRight: bdrLight }}>{fmtNum(row.taxAmt)}</td></>
                            ) : (
                              <>
                                <td className="ps-num" style={{ borderRight: bdrLight }}>{rHalfRate}%</td><td className="ps-num" style={{ borderRight: bdrLight }}>{fmtNum(rHalf)}</td>
                                <td className="ps-num" style={{ borderRight: bdrLight }}>{rHalfRate}%</td><td className="ps-num" style={{ borderRight: bdrLight }}>{fmtNum(amount(row.taxAmt - rHalf))}</td>
                              </>
                            )}
                            <td className="ps-num" style={{ fontWeight: 700 }}>{fmtNum(row.taxAmt)}</td>
                          </tr>
                        );
                      })}
                      <tr className="ps-hsn-total" style={{ borderTop: bdrLight }}>
                        <td style={{ borderRight: bdrLight, textAlign: 'right' }}>Total</td>
                        <td className="ps-num" style={{ borderRight: bdrLight }}>{fmtNum(base)}</td>
                        {isInterState ? (
                          <><td style={{ borderRight: bdrLight }} /><td className="ps-num" style={{ borderRight: bdrLight }}>{fmtNum(tax)}</td></>
                        ) : (
                          <>
                            <td style={{ borderRight: bdrLight }} /><td className="ps-num" style={{ borderRight: bdrLight }}>{fmtNum(halfTax)}</td>
                            <td style={{ borderRight: bdrLight }} /><td className="ps-num" style={{ borderRight: bdrLight }}>{fmtNum(amount(tax - halfTax))}</td>
                          </>
                        )}
                        <td className="ps-num">{fmtNum(tax)}</td>
                      </tr>
                    </tbody>
                  </table>
                  <div style={{ padding: '5px 10px', borderBottom: bdr, fontSize: '9.8px' }}>
                    Total Input Tax Credit (in words): <strong>{amountToWords(tax, currency)}</strong>
                  </div>
                </>
              )}

              {/* Bottom Verification & Signatures */}
              <div style={{ display: 'grid', gridTemplateColumns: '1.35fr 0.75fr 0.9fr', minHeight: '108px' }}>
                <div style={{ padding: '8px 10px', borderRight: bdrLight, fontSize: '9.6px', color: '#334155', lineHeight: 1.5 }}>
                  <strong>Internal Verification &amp; Audit Note:</strong><br />
                  1. Goods inspected and inwarded into FIFO warehouse stock ledger.<br />
                  2. Input Tax Credit (ITC) reconciled under GST Section 16.<br />
                  {notes ? `3. Ref: ${notes}` : '3. Posted to Supplier Creditors & Input GST Ledgers.'}
                </div>
                <div style={{ padding: '8px 10px', borderRight: bdrLight, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center' }}>
                  <div style={{ borderTop: '1px solid #94a3b8', paddingTop: '4px', width: '130px', textAlign: 'center', fontSize: '9.5px', fontWeight: 700 }}>
                    Store / Inward Receiver
                  </div>
                </div>
                <div style={{ padding: '8px 10px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'flex-end', textAlign: 'right' }}>
                  <strong style={{ fontSize: '10.2px' }}>for {company.name}</strong>
                  <div style={{ borderTop: '1px solid #94a3b8', paddingTop: '4px', width: '140px', textAlign: 'center', fontSize: '9.5px', fontWeight: 700 }}>
                    {authorizedSignatory || 'Authorised Signatory'}
                  </div>
                </div>
              </div>
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9.2px', color: '#64748b', marginTop: '6px' }}>
            <span>This is a Computer Generated Purchase Voucher</span>
            <span>Page 1 of 1</span>
          </div>
        </article>
      </section>
    );
  }

  return (
    <section ref={rootRef} className="print-suite-root print-suite-invoice">
      <PrintStyles />
      <PrintToolbar title={`Purchase Voucher & ITC Bill Preview — ${billNumber}`} onPrint={print} onClose={onClose} />
      <article className="ps-sheet">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', paddingBottom: '14px', borderBottom: '2px solid #0f172a' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
            <div style={{ width: '46px', height: '46px', borderRadius: '10px', background: 'linear-gradient(135deg, #0284c7, #0f172a)', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: '18px', letterSpacing: '0.04em', flexShrink: 0, boxShadow: '0 2px 6px rgba(2,132,199,0.25)' }}>
              {(company.name || 'UB').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()}
            </div>
            <div>
            <h1 style={{ margin: '0 0 4px 0', fontSize: '21px', fontWeight: 800, color: '#0f172a' }}>{company.name}</h1>
            <p style={{ margin: 0, fontSize: '11.5px', color: '#475569', lineHeight: 1.5 }}>
              {company.address && <>{company.address}<br /></>}
              {company.taxId && <><strong>GSTIN:</strong> {company.taxId} </>}
              {company.registrationId && <>| <strong>PAN/Reg:</strong> {company.registrationId} </>}
              {company.state && <>| <strong>State:</strong> {company.state}</>}
              {(company.phone || company.email) && <><br />{[company.phone, company.email].filter(Boolean).join(' | ')}</>}
            </p>
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <span className="ps-doc-title" style={{ marginBottom: '6px' }}>PURCHASE BILL / INWARD VOUCHER</span>
            <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#1e293b', lineHeight: 1.55 }}>
              <strong>Voucher #:</strong> {billNumber}<br />
              {supplierInvoiceNo && <><strong>Supplier Inv #:</strong> {supplierInvoiceNo}<br /></>}
              <strong>Bill Date:</strong> {printDate(billDate, locale)}<br />
              {dueDate && <><strong>Due Date:</strong> {printDate(dueDate, locale)}<br /></>}
              {transportRef && <><strong>Dispatch / LR:</strong> {transportRef}<br /></>}
              <strong>Status:</strong> <span style={{ color: '#15803d', fontWeight: 700 }}>{approvalStatus}</span> · <strong>{status}</strong>
            </p>
          </div>
        </div>

        <div style={{ margin: '14px 0', padding: '12px 16px', background: '#f8fafc', borderRadius: '6px', border: '1px solid #cbd5e1', display: 'flex', justifyContent: 'space-between', gap: '16px' }}>
          <div>
            <span style={{ fontSize: '10.5px', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#64748b', fontWeight: 700 }}>Supplier / Vendor (Billed From)</span>
            <h3 style={{ margin: '3px 0', fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>{supplier.name}</h3>
            <p style={{ margin: 0, fontSize: '11.5px', color: '#475569', lineHeight: 1.45 }}>
              {supplier.address ? <>{supplier.address}<br /></> : <>Registered Vendor Address<br /></>}
              <strong>Supplier GSTIN:</strong> <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>{supplier.taxId || 'Unregistered'}</span>
              {supplier.state && <> | <strong>State:</strong> {supplier.state}</>}
            </p>
          </div>
          <div style={{ textAlign: 'right', fontSize: '11.5px', color: '#334155' }}>
            <span style={{ fontSize: '10.5px', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#64748b', fontWeight: 700 }}>Place of Supply &amp; ITC</span>
            <div style={{ marginTop: '4px', fontWeight: 700 }}>
              {isInterState ? 'Inter-State Supply (IGST)' : `Intra-State (${company.state || 'Local GST'})`}
            </div>
            <div style={{ color: '#15803d', fontWeight: 600, marginTop: '2px' }}>
              {supplier.taxId ? 'Eligible for GSTR-2B ITC' : 'Unregistered Purchase'}
            </div>
            {(transportMode || transportRef) && (
              <div style={{ marginTop: '4px', fontSize: '11px', color: '#475569' }}>
                <strong>Receipt / LR:</strong> {[transportMode, transportRef].filter(Boolean).join(' · ')}
              </div>
            )}
          </div>
        </div>

        <table className="ps-table">
          <thead>
            <tr>
              <th style={{ width: '32px' }}>#</th>
              <th>Item / Inward Description</th>
              <th style={{ textAlign: 'center', width: '82px' }}>HSN/SAC</th>
              <th className="ps-right" style={{ width: '85px' }}>Qty</th>
              <th className="ps-right" style={{ width: '95px' }}>Rate</th>
              <th style={{ textAlign: 'center', width: '58px' }}>Disc %</th>
              <th className="ps-right" style={{ width: '115px' }}>Taxable</th>
            </tr>
          </thead>
          <tbody>
            {lines.length ? lines.map((line, index) => {
              const lineTotal = amount(line.lineTotal ?? line.quantity * line.unitPrice);
              return (
                <tr key={`${line.description}-${index}`}>
                  <td>{index + 1}</td>
                  <td>
                    <strong>{line.description}</strong>
                    {line.unitPrice === 0 && <span style={{ marginLeft: '6px', background: '#fef3c7', color: '#b45309', padding: '1px 6px', borderRadius: '4px', fontSize: '10px', fontWeight: 700 }}>FOC / Sample</span>}
                    {(line.lotNumber || line.batchSpecs) && (
                      <div style={{ fontSize: '10.5px', color: '#475569', marginTop: '2px' }}>
                        {line.lotNumber ? `FIFO Lot: ${line.lotNumber}` : ''}{line.batchSpecs ? ` | ${line.batchSpecs}` : ''}
                      </div>
                    )}
                  </td>
                  <td style={{ textAlign: 'center', fontFamily: 'monospace' }}>{line.hsnCode || '-'}</td>
                  <td className="ps-right">{line.quantity} {line.unit}</td>
                  <td className="ps-right">{formatPrintCurrency(line.unitPrice, currency, locale)}</td>
                  <td style={{ textAlign: 'center' }}>{line.discountPct && line.discountPct > 0 ? `${line.discountPct}%` : '-'}</td>
                  <td className="ps-right"><strong>{formatPrintCurrency(lineTotal, currency, locale)}</strong></td>
                </tr>
              );
            }) : <tr><td className="ps-empty" colSpan={7}>No purchase lines supplied.</td></tr>}
          </tbody>
        </table>

        <div className="ps-summary-wrap" style={{ marginTop: '14px' }}>
          <div className="ps-words">
            <strong>Bill Total Amount (In Words)</strong>
            <div style={{ marginTop: '3px', fontWeight: 700, color: '#0f172a' }}>{amountToWords(total, currency)}</div>
            <div style={{ marginTop: '8px', fontSize: '11px', color: '#475569', lineHeight: 1.45 }}>
              <strong>Internal Verification &amp; Audit Note:</strong><br />
              1. Goods inspected and inwarded into FIFO warehouse stock ledger.<br />
              2. Input Tax Credit (ITC) reconciled under GST Section 16.<br />
              {notes ? `3. Ref: ${notes}` : '3. Posted to Supplier Creditors & Input GST Ledgers.'}
            </div>
          </div>
          <div className="ps-summary" style={{ minWidth: '285px' }}>
            <div className="ps-summary-row"><span>Taxable Subtotal</span><strong>{formatPrintCurrency(base, currency, locale)}</strong></div>
            {tax > 0 && (isInterState ? (
              <div className="ps-summary-row"><span>Input IGST ITC ({taxRate}%)</span><strong>{formatPrintCurrency(tax, currency, locale)}</strong></div>
            ) : (
              <>
                <div className="ps-summary-row"><span>Input CGST ITC ({halfRate}%)</span><strong>{formatPrintCurrency(halfTax, currency, locale)}</strong></div>
                <div className="ps-summary-row"><span>Input SGST ITC ({halfRate}%)</span><strong>{formatPrintCurrency(amount(tax - halfTax), currency, locale)}</strong></div>
              </>
            ))}
            <div className="ps-summary-row"><span>Total Input Tax Credit</span><strong style={{ color: '#15803d' }}>{formatPrintCurrency(tax, currency, locale)}</strong></div>
            <div className="ps-summary-row total"><span>Grand Total Payable</span><strong>{formatPrintCurrency(total, currency, locale)}</strong></div>
          </div>
        </div>
        <SignatureFooter
          note={`For, ${company.name}`}
          receiverLabel="Store / Inward Receiver"
          signatory={authorizedSignatory}
        />
      </article>
    </section>
  );
}

export function PaymentVoucherPrint({
  company,
  voucherNumber,
  date,
  voucherTitle,
  partyName,
  costCentre,
  paymentMode,
  currency,
  amountValue,
  narration,
  utrOrCheque,
  clearedDate,
  locale = DEFAULT_LOCALE[currency],
  authorizedSignatory = 'Authorized Signatory',
}: PaymentVoucherPrintProps): ReactNode {
  const cleanDocNo = String(voucherNumber || '0001').replace(/^#/, '').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const cleanParty = String(partyName || 'Party').trim().replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const pdfFileName = `Voucher_${cleanDocNo}_${cleanParty}`;
  const { rootRef, print } = usePrintRoot(pdfFileName);
  const [copyCount, setCopyCount] = useState<1 | 2 | 3>(1);
  const allCopies = ['ORIGINAL (PARTY COPY)', 'DUPLICATE (COUNTER COPY)', 'ACCOUNTS / AUDIT COPY'];
  const copies = allCopies.slice(0, copyCount);
  return (
    <section ref={rootRef} className="print-suite-root print-suite-payslips">
      <PrintStyles />
      <PrintToolbar
        title={`${voucherTitle} · ${voucherNumber}`}
        onPrint={print}
        controls={(
          <div className="ps-copy-tabs" role="group" aria-label="Print copies">
            <button type="button" className={copyCount === 1 ? 'active' : ''} onClick={() => setCopyCount(1)}>
              Single Copy (1)
            </button>
            <button type="button" className={copyCount === 2 ? 'active' : ''} onClick={() => setCopyCount(2)}>
              2 Copies
            </button>
            <button type="button" className={copyCount === 3 ? 'active' : ''} onClick={() => setCopyCount(3)}>
              3 Copies
            </button>
          </div>
        )}
      />
      <div className={`ps-payslip-page${copyCount === 1 ? ' ps-single-copy' : ''}`}>
        {copies.map((copyLabel, idx) => (
          <article className="ps-payslip" key={copyLabel}>
            <header className="ps-payslip-header">
              <div>
                <h2>{company.name} ({costCentre})</h2>
                <div className="ps-company-contact">{voucherTitle} · {copyLabel}</div>
              </div>
              <div>
                <div className="ps-document-title">VOUCHER {voucherNumber}</div>
                <div className="ps-payslip-meta">Date: {printDate(date, locale)}</div>
              </div>
            </header>
            <div className="ps-payslip-person">
              <div>
                <span className="ps-label">Paid To / Received From</span>
                <strong>{partyName || 'Cash / Bank Counter'}</strong>
                {narration && <div className="ps-party-details">{narration}</div>}
              </div>
              <div>
                <span className="ps-label">Mode / Ref</span>
                <strong>{paymentMode}{utrOrCheque ? ` · ${utrOrCheque}` : ''}</strong>
                {clearedDate && <div className="ps-party-details">Cleared: {printDate(clearedDate, locale)}</div>}
              </div>
              <div className="net" style={{ padding: '4px 10px', border: '1px solid #9dc9bd', borderRadius: 4, background: '#f0f8f5' }}>
                <span className="ps-label">Amount</span>
                <strong style={{ fontSize: 13 }}>{formatPrintCurrency(amountValue, currency, locale)}</strong>
              </div>
            </div>
            <div className="ps-payslip-bottom">
              <div className="ps-words"><strong>In words: </strong>{amountToWords(amountValue, currency)}</div>
              <div className="ps-payslip-signatures">
                <div className="ps-signature"><span>Receiver Signature</span></div>
                <div className="ps-signature"><span>{authorizedSignatory}</span></div>
              </div>
            </div>
            {idx < copies.length - 1 && <div className="ps-cut-guide"><span>✂</span></div>}
          </article>
        ))}
      </div>
    </section>
  );
}
