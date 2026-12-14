import { useRef, useState } from 'react';
import type { ReactNode } from 'react';

export type PrintCurrency = 'INR' | 'CAD' | 'USD';
export type PrintPaymentStatus = 'PAID' | 'UNPAID';

export interface PrintCompany {
  name: string;
  address?: string;
  phone?: string;
  email?: string;
  taxId?: string;
}

export interface PrintParty {
  name: string;
  address?: string;
  phone?: string;
  taxId?: string;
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
  grandTotal?: number;
  amountPaid?: number;
  balanceDue?: number;
  status?: PrintPaymentStatus;
  notes?: string;
  locale?: string;
  authorizedSignatory?: string;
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
}

export interface PayslipPrintProps {
  company: PrintCompany;
  slips: PayslipPrintData[];
  locale?: string;
  authorizedSignatory?: string;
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
  @page { size: A4 portrait; margin: 0; }
  @page ledger-sheet { size: A4 landscape; margin: 0; }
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
    width: 210mm;
    min-height: 297mm;
    margin: 0 auto 18px;
    padding: 12mm;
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
      margin: 0 !important;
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
  return <style>{PRINT_STYLES}</style>;
}

function usePrintRoot() {
  const rootRef = useRef<HTMLElement>(null);

  const print = () => {
    const root = rootRef.current;
    if (!root) return;
    document.querySelectorAll<HTMLElement>('.print-suite-root').forEach((item) => {
      item.removeAttribute('data-print-active');
    });
    root.setAttribute('data-print-active', 'true');
    document.body.classList.add('print-suite-printing');

    const finish = () => {
      root.removeAttribute('data-print-active');
      document.body.classList.remove('print-suite-printing');
      window.removeEventListener('afterprint', finish);
    };
    window.addEventListener('afterprint', finish);
    window.print();
  };

  return { rootRef, print };
}

function PrintToolbar({ title, onPrint, controls }: { title: string; onPrint: () => void; controls?: ReactNode }): ReactNode {
  return (
    <div className="ps-toolbar" style={{ flexWrap: 'wrap' }}>
      <span className="ps-toolbar-title">{title}</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        {controls}
        <button className="ps-print-button" type="button" onClick={onPrint}>Print / Save PDF</button>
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
  otherCutsLabel = 'Other cuts',
  grandTotal,
  amountPaid,
  balanceDue,
  status,
  notes,
  locale = DEFAULT_LOCALE[currency],
  authorizedSignatory = 'Authorized Signatory',
}: SalesInvoicePrintProps): ReactNode {
  const { rootRef, print } = usePrintRoot();
  const gross = amount(grossAmount ?? lines.reduce(
    (sum, line) => sum + amount(line.grossAmount ?? line.quantity * line.unitPrice),
    0,
  ));
  const base = amount(baseAmount ?? lines.reduce(
    (sum, line) => sum + amount(line.grossAmount ?? line.quantity * line.unitPrice) - amount(line.discount),
    0,
  ));
  const tax = amount(taxAmount ?? lines.reduce((sum, line) => sum + amount(line.taxAmount), 0));
  const cuts = amount(otherCuts);
  const total = amount(grandTotal ?? base + tax - cuts);
  const paid = amount(amountPaid ?? (status === 'PAID' ? total : 0));
  const due = amount(balanceDue ?? Math.max(0, total - paid));
  const paymentStatus = status ?? (due <= 0 ? 'PAID' : 'UNPAID');

  return (
    <section ref={rootRef} className="print-suite-root print-suite-invoice">
      <PrintStyles />
      <PrintToolbar title={`Sales Invoice · ${invoiceNumber}`} onPrint={print} />
      <article className="ps-sheet">
        <CompanyHeader
          company={company}
          title="SALES INVOICE"
          meta={<>Invoice: <strong>{invoiceNumber}</strong><br />Date: {printDate(invoiceDate, locale)}{dueDate && <><br />Due: {printDate(dueDate, locale)}</>}</>}
        />
        <div className="ps-parties">
          <PartyCard label="Bill to" party={customer} />
          <div className="ps-party-card">
            <span className="ps-label">Payment</span>
            <div className="ps-status-line">
              <PaymentStatus status={paymentStatus} />
              <strong>{currency}</strong>
            </div>
            <div className="ps-party-details">
              Paid: {formatPrintCurrency(paid, currency, locale)} · Balance: {formatPrintCurrency(due, currency, locale)}
            </div>
          </div>
        </div>

        <table className="ps-table">
          <thead>
            <tr>
              <th>#</th><th>Description</th><th className="ps-right">Qty</th>
              <th className="ps-right">Unit price</th><th className="ps-right">Tax</th><th className="ps-right">Line total</th>
            </tr>
          </thead>
          <tbody>
            {lines.length ? lines.map((line, index) => {
              const lineGross = amount(line.grossAmount ?? line.quantity * line.unitPrice);
              const lineTax = amount(line.taxAmount);
              const lineTotal = amount(line.lineTotal ?? lineGross - amount(line.discount) + lineTax);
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
            }) : <tr><td className="ps-empty" colSpan={6}>No invoice lines supplied.</td></tr>}
          </tbody>
        </table>

        <div className="ps-summary-wrap">
          <div className="ps-words">
            <strong>Amount in words</strong>
            {amountToWords(total, currency)}
          </div>
          <div className="ps-summary">
            <div className="ps-summary-row"><span>Gross amount</span><strong>{formatPrintCurrency(gross, currency, locale)}</strong></div>
            <div className="ps-summary-row"><span>Taxable base</span><strong>{formatPrintCurrency(base, currency, locale)}</strong></div>
            <div className="ps-summary-row"><span>Total tax</span><strong>{formatPrintCurrency(tax, currency, locale)}</strong></div>
            <div className="ps-summary-row"><span>{otherCutsLabel}</span><strong>−{formatPrintCurrency(cuts, currency, locale)}</strong></div>
            <div className="ps-summary-row total"><span>Grand total</span><strong>{formatPrintCurrency(total, currency, locale)}</strong></div>
          </div>
        </div>
        <SignatureFooter
          note={notes || 'Please verify the details and retain this invoice for your records.'}
          receiverLabel="Received by"
          signatory={authorizedSignatory}
        />
      </article>
    </section>
  );
}

function Payslip({ data, company, locale, signatory, showCutGuide }: {
  data: PayslipPrintData;
  company: PrintCompany;
  locale: string;
  signatory: string;
  showCutGuide: boolean;
}): ReactNode {
  const gross = amount(data.grossAmount);
  const base = amount(data.baseAmount);
  const tax = amount(data.taxAmount);
  const cuts = amount(data.otherCuts);
  const net = amount(data.netPay ?? base - tax - cuts);
  const paid = amount(data.amountPaid ?? (data.status === 'PAID' ? net : 0));
  const paymentStatus = data.status ?? (paid >= net ? 'PAID' : 'UNPAID');

  return (
    <article className="ps-payslip">
      <header className="ps-payslip-header">
        <div><h2>{company.name}</h2><div className="ps-company-contact">{company.address}</div></div>
        <div><div className="ps-document-title">PAYSLIP {data.payoutMode ? `· ${data.payoutMode}` : ''}</div><div className="ps-payslip-meta">{data.payPeriod}<br />Date: {printDate(data.paymentDate, locale)}</div></div>
      </header>
      <div className="ps-payslip-person">
        <div>
          <span className="ps-label">Employee</span>
          <strong>{data.employee.name}</strong>
          {data.workNote && <div className="ps-party-details">{data.workNote}{data.accountDetails ? ` · ${data.accountDetails}` : ''}</div>}
        </div>
        <div><span className="ps-label">Voucher / No.</span><strong>{data.employeeNumber || '—'}</strong></div>
        <div><span className="ps-label">Status</span><PaymentStatus status={paymentStatus} /></div>
      </div>
      <div className="ps-pay-grid">
        <div><span className="ps-label">Gross{data.vacationPay ? ' (+Vac)' : ''}</span><strong>{formatPrintCurrency(gross, data.currency, locale)}</strong></div>
        <div>
          <span className="ps-label">{data.pf !== undefined ? `${data.ded1Label || 'PF'} / ${data.ded2Label || 'PT'} / ${data.ded3Label || 'ESI'}` : 'Statutory Tax'}</span>
          <strong>−{formatPrintCurrency(tax, data.currency, locale)}</strong>
        </div>
        <div><span className="ps-label">{data.advanceDeduction ? 'Adv. Recovery' : 'Base Pay'}</span><strong>{data.advanceDeduction ? `−${formatPrintCurrency(data.advanceDeduction, data.currency, locale)}` : formatPrintCurrency(base, data.currency, locale)}</strong></div>
        <div><span className="ps-label">{data.otherCutsLabel || 'Other cuts'}</span><strong>−{formatPrintCurrency(cuts, data.currency, locale)}</strong></div>
        <div className="net"><span className="ps-label">Net pay</span><strong>{formatPrintCurrency(net, data.currency, locale)}</strong></div>
      </div>
      <div className="ps-payslip-bottom">
        <div className="ps-words"><strong>Net in words:</strong>{amountToWords(net, data.currency)}</div>
        <div className="ps-payslip-signatures">
          <div className="ps-signature"><span>Receiver Signature</span></div>
          <div className="ps-signature"><span>{signatory}</span></div>
        </div>
      </div>
      {showCutGuide && <div className="ps-cut-guide"><span>✂</span></div>}
    </article>
  );
}

export function PayslipPrint({
  company,
  slips,
  locale,
  authorizedSignatory = 'Authorized Signatory',
}: PayslipPrintProps): ReactNode {
  const { rootRef, print } = usePrintRoot();
  const pages = Array.from({ length: Math.ceil(slips.length / 3) }, (_, index) =>
    slips.slice(index * 3, index * 3 + 3));

  return (
    <section ref={rootRef} className="print-suite-root print-suite-payslips">
      <PrintStyles />
      <PrintToolbar title={`Payslips · ${slips.length} employee${slips.length === 1 ? '' : 's'}`} onPrint={print} />
      {pages.length ? pages.map((pageSlips, pageIndex) => (
        <div className="ps-payslip-page" key={`payslip-page-${pageIndex}`}>
          {pageSlips.map((slip, index) => (
            <Payslip
              key={`${slip.employeeNumber || slip.employee.name}-${pageIndex}-${index}`}
              data={slip}
              company={company}
              locale={locale || DEFAULT_LOCALE[slip.currency]}
              signatory={authorizedSignatory}
              showCutGuide={index < pageSlips.length - 1}
            />
          ))}
        </div>
      )) : <div className="ps-sheet">No payslips to print.</div>}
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
  const { rootRef, print } = usePrintRoot();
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
  const { rootRef, print } = usePrintRoot();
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
  locale = DEFAULT_LOCALE[currency],
  authorizedSignatory = 'Authorized Signatory',
}: PurchaseBillPrintProps): ReactNode {
  const { rootRef, print } = usePrintRoot();
  return (
    <section ref={rootRef} className="print-suite-root print-suite-invoice">
      <PrintStyles />
      <PrintToolbar title={`Purchase Bill · ${billNumber}`} onPrint={print} />
      <article className="ps-sheet">
        <CompanyHeader
          company={company}
          title="PURCHASE BILL &amp; INWARD LOT VOUCHER"
          meta={<>Bill No: <strong>{billNumber}</strong><br />Date: {printDate(billDate, locale)}{dueDate && <><br />Due: {printDate(dueDate, locale)}</>}</>}
        />
        <div className="ps-parties">
          <PartyCard label="Supplier / Vendor" party={supplier} />
          <div className="ps-party-card">
            <span className="ps-label">Settlement Status</span>
            <div className="ps-status-line">
              <PaymentStatus status={status} />
              <strong>{currency}</strong>
            </div>
            <div className="ps-party-details">
              Inward FIFO lots created separately and posted on approval.
            </div>
          </div>
        </div>

        <table className="ps-table">
          <thead>
            <tr>
              <th>#</th><th>Item &amp; Lot Details</th><th className="ps-right">Qty</th>
              <th className="ps-right">Unit Cost</th><th className="ps-right">Line Total</th>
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
                    {(line.lotNumber || line.batchSpecs) && (
                      <div className="ps-party-details">
                        {line.lotNumber ? `Lot: ${line.lotNumber}` : ''}{line.batchSpecs ? ` · ${line.batchSpecs}` : ''}
                      </div>
                    )}
                  </td>
                  <td className="ps-right">{line.quantity} {line.unit}</td>
                  <td className="ps-right">{formatPrintCurrency(line.unitPrice, currency, locale)}</td>
                  <td className="ps-right">{formatPrintCurrency(lineTotal, currency, locale)}</td>
                </tr>
              );
            }) : <tr><td className="ps-empty" colSpan={5}>No purchase lines supplied.</td></tr>}
          </tbody>
        </table>

        <div className="ps-summary-wrap">
          <div className="ps-words">
            <strong>Amount in words</strong>
            {amountToWords(grandTotal, currency)}
          </div>
          <div className="ps-summary">
            <div className="ps-summary-row"><span>Taxable Base</span><strong>{formatPrintCurrency(baseAmount, currency, locale)}</strong></div>
            <div className="ps-summary-row"><span>Input Tax Credit (ITC)</span><strong>{formatPrintCurrency(taxAmount, currency, locale)}</strong></div>
            <div className="ps-summary-row total"><span>Total Payable</span><strong>{formatPrintCurrency(grandTotal, currency, locale)}</strong></div>
          </div>
        </div>
        <SignatureFooter
          note={notes || 'Goods verified & entered into FIFO Lot Register.'}
          receiverLabel="Prepared / Store Incharge"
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
  const { rootRef, print } = usePrintRoot();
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
