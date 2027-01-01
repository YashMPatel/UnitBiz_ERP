import { useState } from 'react';
import { BookOpen, Download, Eye, X } from 'lucide-react';

type GuideLang = 'en' | 'gu' | 'hi';

type GuideSection = {
  heading: string;
  intro?: string;
  bullets?: string[];
  table?: { headers: string[]; rows: string[][] };
  note?: string;
};

type GuideContent = {
  langLabel: string;
  fileTag: string;
  title: string;
  subtitle: string;
  demoBanner: string;
  sections: GuideSection[];
  footerNote: string;
};

const GUIDES: Record<GuideLang, GuideContent> = {
  en: {
    langLabel: 'English',
    fileTag: 'EN',
    title: 'UnitBiz ERP — Deep User Guide & Complete Training Manual',
    subtitle: 'Full End-to-End Business Flow · Company Setup to Balanced Trial Balance (Dr == Cr)',
    demoBanner: 'DEMO NOTICE: Every name, item, bank, account number, password, and amount in this manual is a generic placeholder (<Your Company Name>, <Your Bank Name>, <Your Password>, Item 1, Customer 1, Supplier 1, Employee 1). Replace them with your own real details inside the app.',
    sections: [
      {
        heading: '1. First-Time Setup: Create Company & Two-Tier Banks',
        intro: 'Open the Login page → click "Create Company / Sign Up". Every new company starts cleanly at 0.00 across all ledgers.',
        bullets: [
          'Company Name: <Your Company Name>  |  Code: <DEMO01>  |  Country: India / Canada / United States',
          'Currency & Tax Regime: INR uses GST (CGST / SGST / IGST); CAD & USD use HST / VAT.',
          'Numbering Format: INDIAN (Lakhs / Crores: ₹10,00,000.00) or INTERNATIONAL (Millions: $1,000,000.00).',
          'Financial Year Start Month: Usually April (4) for India or January (1) for Canada/USA.',
          'Admin Credentials: Username <admin_demo>, Email <admin@example.com>, Password <Your Strong Password (min 10 chars)>.',
          'After login, open "Capital & Bank Settings" → "Bank Settings":',
          '  • Account 1000 — Operating Bank: Enter <Your Operating Bank Name>, Branch, A/C Holder, A/C No., IFSC, UPI ID (<yourname@upi>). Toggle "Active on Invoice" to print bank details + offline UPI QR code on Tax Invoices & Proformas.',
          '  • Account 1005 — Reserve / Capital Bank (Restricted): Hidden automatically from STAFF, ACCOUNTANT, MANAGER, GM, CEO. Visible strictly to ADMIN, OWNER, and CA.',
          'Financial Year Period Lock: Under Settings → lock closed dates so no voucher can be added, edited, or deleted inside a closed year.',
        ],
      },
      {
        heading: '2. Complete Map of All 18 Modules',
        table: {
          headers: ['#', 'Module', 'Primary Users', 'Prefix / Output', 'Purpose'],
          rows: [
            ['00', 'CRM (Leads, Follow-ups, WA & Email)', 'Sales / Manager / Admin', 'LEAD-* → Customer', 'IndiaMART, TradeIndia, Justdial & custom sources, activity log, ₹0 WhatsApp & Email templates.'],
            ['01', 'Approvals & Query Hub', 'Checker / Admin', 'TMP-* → #*', 'Review, edit drafts, reject, or approve operational drafts to post GL.'],
            ['02', 'Petty Cash, Advances & Salary', 'Staff / Accountant', 'TMP-PCR / CWD / LMP / SAL', 'Division Cash Counters (HO/Trading/Factory), Bank Contra, Advances & Payroll.'],
            ['03', 'Selling (Proforma, Dispatch, Invoice)', 'Sales / Factory / Admin', 'PI-* / TMP-INV / #INV', 'Proforma → Send to Factory → Dispatch LR → FIFO Sale Invoice + A4 Print.'],
            ['04', 'Buying (Bills & Inward Lots)', 'Purchase / Factory', 'TMP-PUR → #PUR', 'Supplier bills creating distinct FIFO Inventory Lots + Input GST/HST.'],
            ['05', 'Customers (Debtors)', 'Sales / Accountant', 'Master (1100)', 'B2B/Individual, GSTIN, GST Category, City, 10-digit Phone (+91/+1), Address.'],
            ['06', 'Suppliers (Creditors)', 'Purchase / Accountant', 'Master (2100)', 'Vendor master, GSTIN, payable outstanding balance & centered Edit modal.'],
            ['07', 'Credit & Debit Notes (Returns)', 'Sales / Purchase', 'TMP-RET → #RET', 'Sales Return (restores lot) & Purchase Return (deducts lot) + tax reversal.'],
            ['08', 'Stock Items & Master', 'Store / Factory / Admin', 'RM / FG / PKG / CON / UTL', 'Dual units, HSN auto-suggest, rates, Low-Stock alert & Monthly Stock Statement.'],
            ['09', 'Stock Ledger & Lot Tracking', 'Store / Auditor', 'Lot Trace', 'Running In / Out / Balance per lot with multi-lot oldest-first indicator.'],
            ['10', 'Factory BOM & Production', 'Factory / Admin', 'BOM-* / MFG-*', 'Consume raw material lots → produce finished lots with batch job cards.'],
            ['11', 'Payments & Bank Reco', 'Accountant / Admin', '#REC / #PAY', 'Customer Receipts, Vendor Payments, UTR/Cheque # & Cleared Date matching.'],
            ['12', 'Employee Directory', 'HR / Admin / Accountant', 'Worker Master', 'Employee Name, Phone, Assigned Unit, Designation, used in Salary & Advances.'],
            ['13', 'Capital, Assets, Loans & Bank QR', 'Admin / Owner / CA', '#CAP / #AST / #OPN', 'Partner equity, Fixed Assets (Qty/Rate/Bill #), Loans, Bank QR & Audit Trail.'],
            ['14', 'General Ledger & Folders', 'Accountant / CA / Admin', 'Unified GL', 'Folders (Debtors, Creditors, Workers, Bank/Cash, Tax, Partners) + Filters.'],
            ['15', 'P&L, Balance Sheet & Trial Balance', 'Manager / CA / Admin', 'Financial Reports', 'Account-wise P&L, Balance Sheet, Cost-Centre P&L & Dr == Cr Trial Balance.'],
            ['16', 'GST / HST Tax Register', 'Accountant / CA', 'Tax Compliance', 'Output vs Input tax, monthly summary, signed RET reversals & register export.'],
            ['17', 'Users Management & RBAC', 'Admin / Owner', 'Permissions (17/17)', 'Auto-prefixed User IDs, 3-tab panel, Approval Limit Matrix & Multi-Company.'],
          ],
        },
      },
      {
        heading: '3. Roles, Permissions, Bank Visibility & Auto User IDs',
        intro: 'Open "Users Management & RBAC" → "+ Create Sub-User". Typing Role + Unit + Name automatically prefixes the User ID.',
        table: {
          headers: ['Role', 'Auto User ID Example', 'Cost Centre Lock', 'Bank Visibility', 'Approval Limit Rule'],
          rows: [
            ['ADMIN / OWNER', 'admin_demo', 'ALL Units', '1000 + 1005 (All)', 'Unlimited (full 17/17 permissions).'],
            ['CA (Auditor)', 'ca_1', 'ALL Units', '1000 + 1005 (All)', 'Per Approval Limit Matrix (default ₹10,00,000).'],
            ['CEO / GM / MANAGER', 'manager_1', 'ALL Units', '1000 Only (1005 hidden)', 'Per Approval Limit Matrix (₹5L / ₹1L / ₹25K).'],
            ['ACCOUNTANT', 'accountant_1', 'ALL Units', '1000 Only (1005 hidden)', 'Creates Payments/Payroll; approves within limit.'],
            ['STAFF (Factory)', 'factory_staff_1', 'Locked: FACTORY', 'NONE (Cash Counter only)', 'Drafts ONLY (TMP-*). Cannot approve or view banks.'],
            ['STAFF (Trading)', 'sales_staff_1', 'Locked: TRADING', 'NONE (Cash Counter only)', 'Drafts ONLY (TMP-*). Cannot approve or view banks.'],
            ['STAFF (HO)', 'ho_staff_1', 'Locked: HO', 'NONE (Cash Counter only)', 'Drafts ONLY (TMP-*). Cannot approve or view banks.'],
          ],
        },
        note: 'Multi-company rule: Only the creator/owner/admin of Company B can grant access to Company B. Nobody can self-grant access to another company.',
      },
      {
        heading: '4. Core Accounting Rule: Maker-Checker & Zero Double Entry',
        bullets: [
          'STAGE 1 — DRAFT (TMP-*): When STAFF submits any operational entry (Sale, Purchase, Return, Expense, Transfer), it saves with status = DRAFT and creates ZERO GLEntry rows and ZERO stock changes.',
          'STAGE 2 — EDIT / QUERY (Optional): While still DRAFT, authorized users can inspect the draft details, modify quantities/rates/LR, or reject it with a reason.',
          'STAGE 3 — APPROVAL (Atomic Post): Inside a single database transaction (with row locks), approving converts TMP-* → permanent sequential #INV-0001 / #PUR-0001 / #RET-0001, posts exact Dr == Cr GLEntry rows, and updates FIFO InventoryLot balances.',
          'STRICT LOCK: Re-approving a POSTED/REJECTED voucher is blocked (prevents double entry). Editing or deleting a POSTED voucher is blocked — always issue a Credit/Debit Note or reversal entry instead.',
          'APPROVAL LIMIT CHECK: Limits compare against max(gross_amount, debit_total) so approval caps cannot be bypassed.',
        ],
      },
      {
        heading: '5. Masters Setup Guide (Dual Units, HSN & GST Auto-Split)',
        table: {
          headers: ['Master Item', 'Demo Example', 'How to Fill Correctly'],
          rows: [
            ['Category → Auto-SKU', 'RM-001 / FG-001 / CON-001', 'Changing Category auto-generates the next SKU code for that category (editable manually).'],
            ['Primary & Alternate Unit', 'Primary: Kg · Alt: Bag · Factor: 60', 'Enter how many Primary units equal 1 Alt unit. Example: 1 Bag = 60 Kg → Primary = Kg, Alt = Bag, Factor = 60. Use "+ Custom Unit..." for unlisted units.'],
            ['HSN Auto-Suggest', 'Item 1 (Bolt) → 7318 (18%)', 'When HSN is blank, click the blue "Suggest HSN" chip below the field to fill HSN & GST % in one click (never overwrites manual HSN).'],
            ['GST Auto-Split (State)', 'Same State vs Other State', 'Company state == Party GSTIN state prefix (e.g. 24 = Gujarat) → CGST + SGST (50/50). Different state → IGST (100%).'],
            ['Phone Validation', '+91 / +1 + 10 digits', 'Choose country code (+91 India / +1 Canada/USA) and enter exact 10 digits everywhere (Profile, Users, Parties).'],
          ],
        },
      },
      {
        heading: '6. Complete Worked Example (Step 1 → Step 9 — Exact Dr == Cr Math; Step 10 in Section 7)',
        intro: 'Every single debit and credit below balances cleanly to ₹0.00 variance. Follow Steps 1–9 in order to test the entire ERP:',
        table: {
          headers: ['Step', 'Action (Sample Values)', 'Voucher #', 'Exact Accounting Entry (Dr == Cr)'],
          rows: [
            ['1', 'Partner Capital (Admin Direct Post)', '#CAP-0001', 'DR Operating Bank (1000) ₹10,00,000  |  CR Partner Capital (3000) ₹10,00,000'],
            ['2', 'Fixed Asset: Machine 1 (Qty 1 × ₹2,00,000)', '#AST-0001', 'DR Fixed Assets (1500) ₹2,00,000  |  CR Operating Bank (1000) ₹2,00,000'],
            ['3', 'Buy Item 1 — LOT-001 (100 Kg @ ₹100 + 18% GST)', 'TMP-PUR-0001 → #PUR-0001', 'DR Inventory (1200) ₹10,000 + DR Input GST (1310/1320) ₹1,800  |  CR AP (2100) ₹11,800'],
            ['4', 'Factory BOM (MFG-0001): 50 Kg LOT-001 → 10 Nos Finished Item 1', 'MFG-0001 → FG-LOT-001', 'Moves ₹5,000 value from RM LOT-001 → Finished Lot FG-LOT-001 (10 Nos @ ₹500/No). (50 Kg RM remains in LOT-001.)'],
            ['5', 'Proforma PI-0001 → Dispatch LR → FIFO Sale (5 Nos @ ₹1,000 + 18% GST)', 'PI-0001 → TMP-INV-0001 → #INV-0001', 'DR AR (1100) ₹5,900  |  CR Sales (4000) ₹5,000 + CR Output GST (2210/2220) ₹900. COGS: DR 5300 ₹2,500 | CR 1200 ₹2,500.'],
            ['6', 'Sales Return / Credit Note (1 No back to FG-LOT-001)', 'TMP-RET-0001 → #RET-0001', 'DR Sales Return (4100) ₹1,000 + DR Output GST ₹180  |  CR AR (1100) ₹1,180. Restock: DR 1200 ₹500 | CR 5300 ₹500.'],
            ['7a', 'Bank → Cash Counter Contra (HO/Unit Cash)', '#CWD-0001', 'DR Cash-in-Hand (1010) ₹50,000  |  CR Operating Bank (1000) ₹50,000'],
            ['7b', 'Petty Cash Expense (₹2,000) + Employee 1 Advance (₹5,000)', '#PCR-0001', 'DR Expenses (5100) ₹2,000 + DR Staff Adv (1400) ₹5,000  |  CR Cash (1010) ₹7,000'],
            ['8', 'Salary Sheet (Employee 1: Gross ₹25,000, PF/TDS ₹2,000, Adv Cut ₹5,000)', '#SAL-0001', 'DR Salaries (5200) ₹25,000  |  CR Bank (1000) ₹18,000 + CR Payroll Statutory (2300) ₹2,000 + CR Staff Adv (1400) ₹5,000'],
            ['9', 'Customer Receipt (₹4,720) + Vendor Payment (₹11,800) + UTR Reco', '#REC-0001 / #PAY-0001', 'Receipt: DR 1000 ₹4,720 | CR 1100 ₹4,720. Payment: DR 2100 ₹11,800 | CR 1000 ₹11,800. Add UTR + Cleared Date.'],
          ],
        },
        note: 'Proforma Invoice (PI-0001) creates ZERO GL entries and ZERO stock impact until dispatched and approved as #INV-0001. Notice PF/TDS goes to account 2300 (never GST 2200)!',
      },
      {
        heading: '7. Final Verification Summary (Step 10 — Exact Trial Balance & P&L)',
        table: {
          headers: ['Account Code & Name', 'Debit Balance (₹)', 'Credit Balance (₹)', 'Quick Check'],
          rows: [
            ['1000 — Operating Bank', '7,24,920.00', '0.00', '10,00,000 − 2,00,000 − 50,000 − 18,000 + 4,720 − 11,800'],
            ['1010 — Cash-in-Hand', '43,000.00', '0.00', '50,000 − 2,000 − 5,000'],
            ['1100 — Accounts Receivable (Customer 1)', '0.00', '0.00', '5,900 − 1,180 − 4,720 (Fully Collected)'],
            ['1200 — Inventory (RM + FG Lots)', '8,000.00', '0.00', '50 Kg RM (₹5,000) + 6 Nos FG (₹3,000)'],
            ['1310/1320 — Input GST Credit', '1,800.00', '0.00', 'From #PUR-0001'],
            ['1400 — Staff Advances', '0.00', '0.00', '5,000 − 5,000 (Recovered in Salary)'],
            ['1500 — Fixed Assets (Machine 1)', '2,00,000.00', '0.00', 'From #AST-0001'],
            ['2100 — Accounts Payable (Supplier 1)', '0.00', '0.00', '11,800 − 11,800 (Fully Paid)'],
            ['2210/2220 — Output GST Payable', '0.00', '720.00', '900 − 180 (Net ITC Carry-Forward = ₹1,080)'],
            ['2300 — Payroll Statutory Payable (PF/TDS)', '0.00', '2,000.00', 'Kept separate from GST Register!'],
            ['3000 — Partner Capital', '0.00', '10,00,000.00', 'From #CAP-0001'],
            ['4000 — Sales  /  4100 — Sales Returns', '1,000.00', '5,000.00', 'Net Sales = ₹4,000.00'],
            ['5100 — Operating Expenses', '2,000.00', '0.00', 'Petty Cash #PCR-0001'],
            ['5200 — Salaries & Wages', '25,000.00', '0.00', 'Employee 1 #SAL-0001'],
            ['5300 — Cost of Goods Sold (COGS)', '2,000.00', '0.00', '2,500 − 500 (4 net Nos @ ₹500)'],
            ['TOTAL TRIAL BALANCE (Dr == Cr)', '10,07,720.00', '10,07,720.00', 'VARIANCE: ₹0.00 · LOCKED ✓'],
          ],
        },
        note: 'Profit & Loss = Net Sales ₹4,000 − COGS ₹2,000 − Expenses ₹2,000 − Salaries ₹25,000 = −₹25,000.00.  Balance Sheet: Assets ₹9,77,720.00 == Liabilities ₹2,720.00 + Capital ₹10,00,000.00 − Loss ₹25,000.00 = ₹9,77,720.00 ✓',
      },
      {
        heading: '8. Monthly Physical Stock, Print Suite, Backup & Troubleshooting',
        bullets: [
          'Monthly Stock Statement (Stock Items & Master): Pick any Month (YYYY-MM) → shows Opening + Inward (+) − Despatch (−) = Book Closing. Type Physical Count to see live Variance (green = 0, red = difference). Export CSV or Print A4 sheet with signature lines.',
          'FIFO & Godown Discipline: Use oldest lots first; mark partial/opened bags OPEN; label RM/FG bags with lot tags & month colors so physical stock always matches ERP lots.',
          'Backup & Restore: Full JSON backup includes Company Bank/UPI QR details, Proformas, Masters, Lots, Vouchers, and Audit Trail. Restore validates company code, FK ownership, and Dr == Cr.',
          'FAQ — Why is Bank 1005 missing for Accountant? Intentional 2-tier security: only ADMIN, OWNER, and CA can see Reserve Bank 1005.',
          'FAQ — Why can I not delete a POSTED voucher? To protect audit integrity. Issue a Credit Note / Debit Note / Reversal instead.',
          'FAQ — Why did Proforma PI-0001 not reduce stock? Proforma is an estimate only. Stock & GL change strictly when approved as #INV-0001.',
          'FAQ — Forgot Password? Ask your Company Admin to reset it from Users Management (always use 10+ char strong passwords).',
        ],
      },
      {
        heading: '9. Company Profile, Classic GST Print & Optional Warehouse Features (Latest)',
        intro: 'Open "Capital & Bank Settings" to configure the two new tabs beside Bank Settings: "Company Profile" and "Business & Sticker Features".',
        bullets: [
          'Company Profile & Tick-to-Show Fields: Upload your Company Logo, Office/Factory address, Phone, Email, GSTIN, PAN, State, MSME, and CIN/LLP. Choose "Classic GST Grid (Tally Style)" (default) or "Modern". Tick only the fields you want printed on invoices (same per-Customer checkboxes in Edit Customer).',
          'HSN Digits Selector (4 / 6 / 8): Set invoice display digits in Company Profile (4 digits mandatory ≤ ₹5 Cr, 6 digits > ₹5 Cr, 8 digits valid for all). Suggest HSN provides 8-digit Indian Customs codes.',
          'Classic GST Invoice & Purchase Bill: Single-page A4 fit with uniform tabular-nums amount alignment (₹ aligned cleanly), Round-Off / Adj (+/- with Auto button), automatic Total Net Weight (Kg, e.g. 1 Ltr = 1 Kg via alt unit), manual Total Parcels (e.g. 125 Kg = 100 + 25 = 1 Parcel), grouped HSN/SAC Tax Summary, Copy selector (Original / Duplicate / Triplicate / All 3), and Proforma ↔ Tax Invoice toggle.',
          'Business & Sticker Features (Optional Toggles): Enable Packing Details, QC & Monthly FIFO Color, Sub-Lot Pieces (/1, /2…), and A4 Lot Stickers (6, 8, 10, 12, 14, 15, 16, or 18 stickers/page with Code-39 SVG barcode, equal margins, and dotted cut lines).',
          'Sales vs Purchases Chart: Monthly / Yearly comparison bar chart appears directly at the top of Selling.',
          'Production Order Types & FG Stickers: Supports OWN, JOB_WORK (SAC 9988), FABRICATION, and ASSEMBLY orders, with direct FG Sticker printing and piece-sync warnings.',
        ],
      },
      {
        heading: '10. Factory Dispatch Workflow: PI → Pick Lots & Gate Pass → Tax Invoice',
        table: {
          headers: ['Stage', 'Who Acts', 'Screen / Status', 'Key Rule & Privacy'],
          rows: [
            ['1. Proforma', 'Sales / Admin', 'Selling → Proforma (PI) · OPEN', '0 GL & 0 stock impact. Click "Send to Factory" to create a FACTORY dispatch challan (TMP-INV-XXXX).'],
            ['2. Dispatch Queue', 'Factory Staff / Manager', 'Production & BOM → Dispatch Queue · PENDING LR', 'Shows PI # first, then TMP-INV #. Click "Pick Lots & Dispatch" to choose exact FIFO Lot(s), Rack Location, Sticker/Piece # (/1, /2…), Total Parcels, LR/Vehicle & Notes.'],
            ['3. Price Privacy', 'FACTORY Staff Role', 'API + UI + PDF + CSV', 'Cost/Padatar rate (unit_cost, BOM labour + overhead) remains visible to Factory. Customer Selling Prices (Rate, Disc %, GST, Total) are stripped at the backend API and hidden everywhere in Dispatch Queue for Factory Staff.'],
            ['4. Unit Visibility', 'FACTORY + TRADING Challans', 'Cost Centre Isolation', 'Factory Staff sees ALL FACTORY and TRADING Dispatch Challans (with a unit badge) so every physical dispatch from the godown is recorded — always with selling prices hidden. In Selling, ₹0.00 WA/Email is hidden for Factory Staff ("Gate Pass Only").'],
            ['5. Approval Gate', 'Accountant / Checker / Admin', 'Selling → Drafts (TMP-INV)', 'Backend blocks Approve ("Awaiting LR") until Factory submits dispatch (DISPATCHED). Once approved, #INV-XXXX Tax Invoice posts GL/stock and PI updates to INVOICED · #INV-XXXX.'],
            ['6. Gate Pass & CSV', 'Factory / Admin / Driver', 'View Modal → Print / CSV', 'Single clean "Print Dispatch Gate Pass (No Rates)" with Company Logo, PI #, Lot/Rack, Sticker #, Qty, Weight Kg, Parcels, LR/Vehicle & 3 signatures — plus single-challan CSV & full Dispatch Register Export CSV.'],
          ],
        },
        note: 'Duplicate protection: Once a Proforma is sent to Factory or converted, duplicate "Send to Factory" / "Convert → Tax Invoice" buttons hide automatically.',
      },
      {
        heading: '11. CRM, ₹0 WhatsApp/Email, Business Presets & Barcode Scanner (Latest)',
        bullets: [
          'CRM Module (under "1. Sales & Purchase"): Track inquiries from IndiaMART, TradeIndia, Justdial, WhatsApp, Email, Website, Walk-in, Reference, Exhibition, Cold Call — OR add any custom source (ExportersIndia, Alibaba, Google Ads, Instagram) via "Sources" / "+ Custom".',
          'Lead Pipeline & Follow-ups: Stages (New → Contacted → Quoted → Negotiation → Won / Lost), KPI reminders (Follow-ups Today, Overdue), Activity Timeline (Call / Visit / Quote / WA / Email / Note), 1-click "Convert → Customer", and Export CSV.',
          '₹0 Free WhatsApp & 1-Click Email (No Subscription): Built-in English / ગુજરાતી / हिन्दी templates using official wa.me and mailto links across CRM (Lead Follow-up), Selling (Quotation / PI & Payment Due Reminder with UPI ID), and Dispatch Queue (rate-free WA LR / Email LR).',
          '1-Click Business Type Preset (Company Settings → Business & Sticker Features): Choose Trading / Wholesale, Manufacturing / Factory, Job Work / Fab / Assembly, Service / Agency, or Custom Setup so every business sees only the modules & toggles it needs.',
          'Barcode / QR Quick Lookup Scanner (Stock & Production): Works with USB barcode scanners, phone/laptop camera (Chrome/Edge), or manual paste. Scan LOT-XXXX/3 or FG-001 to instantly see Item, Rack, QC Status, Available Qty, FIFO Oldest Warning, highlighted piece /3, and remaining vs dispatched pieces.',
          'Phase C — Party-Material Job Work Register (ITC-04 Style): Under Production & BOM → Job Work Orders, track customer-owned material separately from own stock & GL (Inward − FG Dispatch − Wastage − Returned = Balance Held). Over-dispatch is blocked automatically.',
          'Phase C — DB-Saved Monthly Physical Stock Count & Variance: In Stock Items & Master → Monthly Stock Statement, click "Save Physical Counts (DB)" to persist counts & variances in PostgreSQL (safe across reloads, PCs & backups!).',
          'Phase C — Receivables / Payables Aging (0–30 / 31–60 / 61–90 / 90+ Days): Under Reports, expand any party to inspect overdue invoices and send 1-click ₹0 WhatsApp / Email Payment Reminders (EN / GU / HI + UPI ID).',
        ],
      },
      {
        heading: '12. Universal Core Pack: Loans & EMI Auto-GL, Query Flags & Bill-by-Bill Allocation',
        intro: 'Designed for any country and business type on ONE unified company-wide General Ledger (Zero Variance):',
        bullets: [
          'Loans & Borrowed Funds Tracker (Company Settings → Partners Capital, Fixed Assets & Loans): Track Bank Term Loans, Private/Unsecured Loans, Equipment Finance, Owner/Director Loans, and Credit Lines. Taking a loan auto-posts Dr Bank/Cash, Cr 2000 Loans Payable. Repayments/EMIs auto-post Dr 2000 Principal + Dr 5400 Interest & Finance Charges, Cr Bank/Cash — over-repayment is blocked and loans auto-close at 0.00 balance.',
          'Partners Equity & Live P&L Share Summary: View Partner Name, Share %, Cash/Bank Capital, Assets Brought, Current P&L Share, and Net Equity in one clean formatted table alongside Bank Statement Balance Cards (Current Balance, Inflow Dr, Outflow Cr).',
          'Maker-Checker Document Query Flags (Approvals & Recent Vouchers): Instead of rejecting a draft immediately, click "Query Flag" to raise a question (e.g. confirm tax rate / attach bill copy), reply with a note, Resolve, or Reopen — full AuditLog history preserved.',
          'Bill-by-Bill Payment Allocation (Payments → Bill-by-Bill Allocation): Knock off posted Receipts (REC) against Sales (SAL) or Payments (PAY) against Purchases (PUR). Click "Auto-Fill (FIFO Oldest)" or enter partial amounts — invoice status updates automatically (PAID / PARTIAL / UNPAID) and AR/AP Aging immediately reflects the exact remaining Balance Due! Unlink anytime without breaking GL.',
        ],
        table: {
          headers: ['Workflow Event', 'Debit Account', 'Credit Account', 'Auto Guard'],
          rows: [
            ['Take Loan ($10,000)', '1000 Bank ($10,000)', '2000 Loans Payable ($10,000)', 'Fiscal Year + Bank Role Check'],
            ['Loan EMI ($4,000 + $250 Int.)', '2000 Principal ($4,000) + 5400 Interest ($250)', '1000 Bank ($4,250)', 'Blocks Over-Repayment & Low Balance'],
            ['Bill-by-Bill Knock-Off', 'No duplicate GL (links existing REC↔SAL)', 'Updates invoice balance due', 'Exact Party & Amount Guard + Live Aging'],
            ['Total Double-Entry Check', 'Sum(Dr)', 'Sum(Cr)', 'Variance MUST always equal 0.00'],
          ],
        },
      },
      {
        heading: '13. Global Tax Returns, Bank Statements, GL Folder Cards, Regional Payroll & Deployment',
        intro: 'Clean tabbed workspaces built to stay fast even with 500+ transactions per month:',
        bullets: [
          'Payments & Bank Reconciliation (4 Clean Tabs): Payment Entries | Bill-by-Bill Allocation | Bank Reconciliation | Bank Statement (Monthly / Yearly). Pick any Bank + Month or Year to see Opening, Inflow (Dr), Outflow (Cr), Running Balance, Print PDF, and formula-safe CSV export.',
          'Universal Tax Returns (GST / Tax Compliance — 5 Tabs): In India (GST): GSTR-3B Summary, GSTR-1 B2B/B2C, HSN Table-12 (CGST | SGST | IGST columns + 8-digit master HSN), GSTR-2B ITC & Voucher Register. Outside India (HST_VAT): VAT/HST/Sales Tax Return Summary, B2B/B2C Register, Tax Code Summary & Input Tax Register. Includes 1-click A4 Landscape Print PDF + formula-safe CSV.',
          'Unified General Ledger Folder Cards: Click any folder card (All Ledgers, Sundry Debtors, Sundry Creditors, Staff & Workers, Expenses & Tax, Bank & Cash, Partners & Loans) to filter immediately. Always displays live Dr == Cr and Variance 0.00.',
          'Country-Locked Payroll & Compact UI: Under Petty Cash, Advances & Salary, use "+ Add Employee" and "Employee List (HO / Trading / Factory)" popups. Country/State Payroll Rules automatically match your Company Country & Currency (India: PF/ESI/PT states; Canada: CPP/EI/Tax/Vac; Global: Custom).',
          'Clean Collapsible Workspaces: Approvals → "Recent Vouchers" and Sales → "Monthly Performance: Sales vs Purchases" open on click so daily entry screens stay uncluttered. Stock Items & Master shows KPIs + Item table by default; Add Item, Receive Lot, Monthly Count, Stickers (up to 5,000 copies) & Barcode Scanner open cleanly as popups.',
          'Server-Side Factory Dispatch Guard: Before any Factory Challan can be approved into a Tax Invoice, the backend requires dispatch_status = DISPATCHED, a non-empty LR / Vehicle number, and EXACT item-wise lot allocation quantities (0.001 precision).',
          'Production Docker Stack (deploy/): Self-host on any Linux server using Dockerfile + frontend/Dockerfile + deploy/docker-compose.yml (PostgreSQL 16 + Gunicorn + Nginx + daily backup-db.sh).',
        ],
        note: 'IMPORTANT P&L vs Balance Sheet Rule: Never mix Liabilities (like PF Payable / PT Payable / GST Payable / Loans Payable) into P&L Expenses. Balance Sheet must always satisfy Assets = Liabilities + Equity (including Current Period Net Profit).',
      },
      {
        heading: '14. Latest Universal Upgrades: Email OTP, Journal Entry, MRP/Scrap, Cut Boxes, 3-Stage Dispatch & Offline Sync',
        intro: 'New workflows designed for real-world factory floors, accountants, and reliable self-hosted operations:',
        bullets: [
          '6-Digit Email OTP & Forgot Username / Email: Click "Forgot Password?" on Sign In to request a hashed 6-digit OTP (10-min expiry, 5-attempt lockout, 60s resend cooldown) or send a Username Login Reminder to the registered inbox. Current password stays unchanged until the OTP is verified. Requires SMTP env vars (EMAIL_HOST, EMAIL_HOST_USER, EMAIL_HOST_PASSWORD) — never exposes temp passwords on screen.',
          '+ New Journal / Misc Entry (General Ledger): Open General Ledger → "+ New Journal / Misc Entry" to post balanced adjustment, depreciation, bank charge, bad-debt write-off, or accrual JVs with live Dr/Cr variance check and 4 quick templates (routed through Maker-Checker approvals).',
          'Production MRP Shortage Check & Scrap Recovery GL: Inside Create Production Order, click "Run MRP Shortage Check" to inspect live stock, draft reservations, shortages, Max Producible Qty, and Est. Unit Cost. Optional Scrap / Waste Recovery creates a distinct SCRAP-<order_no> lot, posts Dr 1200 Scrap / Dr 1200 FG = Cr 1200 RM + Cr 5200 + Cr 5100 (0.00 variance), and reduces FG unit cost automatically.',
          '3-Stage Maker-Checker Flow (PI → Challan GL → Tax Invoice): Stage 1 — Create Proforma (PI) and click "✓ Approve PI" (logs PROFORMA_APPROVED) before "Send to Factory". Stage 2 — Factory submits Dispatch Challan (LR + Vehicle + Lots + Parcels), immediately deducting stock and posting Inventory/COGS GL (Dr 5300 / Cr 1200). Rejecting reverses stock, cut pieces, and GL cleanly. Stage 3 — Accounts checks and approves the final Tax Invoice, posting AR/Sales/GST with zero duplicate COGS or double stock deduction.',
          'Visual /1, /2, /3… Box/Roll Picker, Cut/Half Box & Bundle Parcels: Inside Pick Lots & Dispatch, every lot shows "+ /1, /2… Pcs" (1-click generator if not yet split, up to 500 pcs per batch). Green = In-Stock, Blue = Selected, Amber = Cut/Half Box (remainder stays OPEN/CUT in stock!), Red Strikethrough = Already Dispatched. Use "Quick e.g. 1,2,7-9" to pick ranges fast, and "1 Bundle Parcel" when packing 25 boxes into 1 master box or wrapping 250m + 150m together.',
          'Monthly Stock & Physical Verification Sheet (PDF Format): Stock Items & Master → Monthly Stock Statement prints a clean 10-column A4 grid (# | SKU | ITEM NAME | UNIT | OPENING | INWARD (+) | OUTWARD (-) | BOOK CLOSING | PHYSICAL | VARIANCE) with repeating table headers and Store Keeper / Authorized Signatory lines.',
          'Offline IndexedDB Sync Queue: When internet drops, the top bar shows an "Offline · N" badge. Draft entries queued offline (such as Journal Entries) save safely in browser IndexedDB and auto-sync when connectivity returns.',
          '3-Minute Auto Git Pull Deployment: Self-hosted servers can run deploy/pull-update.sh via deploy/unitbiz-pull.timer (systemd) to automatically pull GitHub updates, rebuild changed containers, run migrations, and verify health every 3 minutes.',
        ],
        note: 'All self-hosted Docker deployments run PostgreSQL 16 locally on the server — faster than free cloud DB tiers and backed up daily with deploy/backup-db.sh.',
      },
      {
        heading: '15. Mistake Recovery & Zero-Mismatch SOP (Safe Corrections Without GL/Stock Drift)',
        intro: 'If someone enters a wrong lot, wrong cut quantity, or wrong LR by mistake, follow the exact case below so stock and General Ledger always stay at 0.00 variance:',
        table: {
          headers: ['Mistake Case', 'What Is Locked?', 'Exact Safe Fix (Zero Mismatch)', 'GL & Stock Result'],
          rows: [
            ['A. Wrong LR / Vehicle / Parcels / Note only (Challan still DRAFT)', 'Lots & /1, /2… pieces stay safely locked after Challan GL posts', 'Open Dispatch Queue → "Update LR" → edit LR / Vehicle / Parcels / Notes → Save', 'No stock or GL change; zero mismatch'],
            ['B. Wrong Lot, Wrong /# Sticker, or Wrong Cut Qty (Challan GL already posted, Invoice NOT approved yet)', 'Backend blocks direct lot edits while challan_gl_posted = true', 'Approvals → Reject that Challan Draft → Stock, cut piece qty & 5300/1200 GL auto-reverse cleanly AND linked PI resets to APPROVED → Send to Factory again with exact right lot/pieces', '0.00 GL variance & exact physical stock restored'],
            ['C. Wrong Item / Rate / Qty AFTER Final Tax Invoice is POSTED', 'Posted vouchers cannot be deleted or edited directly', 'Go to Returns & Notes → create Credit Note (Sales Return) linked to invoice (or balanced Journal Entry for value adjustment)', 'Full audit trail preserved; Dr == Cr'],
            ['D. Gmail SMTP Setup (6 Env Vars for Email OTP)', 'Never commit .env or paste App Password in chat', 'Set EMAIL_HOST=smtp.gmail.com, EMAIL_PORT=587, EMAIL_USE_TLS=True, EMAIL_HOST_USER=<gmail>, EMAIL_HOST_PASSWORD=<16-char Google App Password, no spaces>, DEFAULT_FROM_EMAIL=UnitBiz ERP <<gmail>> in .env / Render / deploy/.env and restart', 'Yellow warning disappears; 6-digit OTP sends live'],
            ['E. Cut / Half Box & Master Bundle Parcel Example', 'Single box/roll partial dispatch', 'Select /5 (20) → enter Cut qty 10 → 10 dispatched, 10 remains IN_STOCK marked OPEN/CUT. Packing 25 boxes in 1 master box or wrapping 250m + 150m together → click "1 Bundle Parcel"', 'Exact box count, exact net qty & exact physical parcels'],
          ],
        },
        note: 'GOLDEN RULE: Never manually edit database rows to fix a dispatch mistake — always use Reject (for DRAFT challans) or Credit/Debit Note (for POSTED invoices) so every StockMovement, LotPiece, and GLEntry stays 100% synchronized.',
      },
    ],
    footerNote: 'UnitBiz ERP · Complete Start-to-End Generic Training Manual · Replace all <placeholder> values with your own data.',
  },

  gu: {
    langLabel: 'ગુજરાતી',
    fileTag: 'GU',
    title: 'UnitBiz ERP — ઊંડાણપૂર્વક યુઝર ગાઈડ અને ટ્રેનિંગ મેન્યુઅલ',
    subtitle: 'Company Create થી Balanced Trial Balance (Dr == Cr) સુધી · ફક્ત Demo ઉદાહરણ સાથે',
    demoBanner: 'ખાસ નોંધ: આ ગાઈડમાં બધા નામ, આઈટમ, બેંક, એકાઉન્ટ નંબર, પાસવર્ડ અને આંકડા ફક્ત ઉદાહરણ (Demo) છે (<તમારી કંપનીનું નામ>, <તમારી બેંકનું નામ>, <તમારો પાસવર્ડ>, Item 1, Customer 1, Supplier 1, Employee 1). અસલી ઉપયોગ વખતે તમારી સાચી વિગતો ભરવી.',
    sections: [
      {
        heading: '1. પહેલીવાર સેટઅપ: નવી કંપની અને Two-Tier Bank',
        intro: 'Login પેજ → "Create Company / Sign Up". દરેક નવી કંપની 0.00 ઓપનિંગ બેલેન્સથી શરૂ થાય છે.',
        bullets: [
          'Company Name: <તમારી કંપનીનું નામ>  |  Code: <DEMO01>  |  Country: India / Canada / USA',
          'Currency & Tax: INR માટે GST (CGST/SGST/IGST); CAD/USD માટે HST / VAT.',
          'Numbering Format: INDIAN (લાખ / કરોડ: ₹10,00,000.00) અથવા INTERNATIONAL (મિલિયન: $1,000,000.00).',
          'Admin Login: ID <admin_demo>, Email <admin@example.com>, Password <તમારો મજબૂત પાસવર્ડ (10+ અક્ષર)>.',
          'Operating Bank (1000): "Bank Settings" માં <તમારી બેંકનું નામ>, Branch, A/C No, IFSC, UPI ID (<yourname@upi>) ભરીને "Active on Invoice" રાખો → Invoice પર ઓફલાઈન QR કોડ આવશે.',
          'Reserve Bank (1005 — Restricted): ફક્ત ADMIN / OWNER / CA ને જ દેખાશે (STAFF અને ACCOUNTANT થી છુપાયેલી).',
          'Financial Year Lock: વર્ષ બંધ થાય એટલે Settings માંથી Period Lock કરો જેથી જૂના હિસાબમાં કોઈ ફેરફાર ન થાય.',
        ],
      },
      {
        heading: '2. બધા 18 મોડ્યુલનો નકશો (Quick Directory)',
        table: {
          headers: ['#', 'મોડ્યુલ', 'કોણ વાપરે?', 'નંબર / પ્રીફિક્સ', 'મુખ્ય કામ'],
          rows: [
            ['00', 'CRM (Leads, Follow-ups, WA & Email)', 'Sales / Manager / Admin', 'LEAD-* → Customer', 'IndiaMART, TradeIndia, Justdial & custom sources, ₹0 WhatsApp/Email અને 1-click Convert.'],
            ['01', 'Approvals & Query Hub', 'Checker / Admin', 'TMP-* → #*', 'બધા ડ્રાફ્ટ તપાસવા, એડિટ, રિજેક્ટ અથવા Approve કરવા.'],
            ['02', 'Petty Cash, Advances & Salary', 'Staff / Accountant', 'PCR / CWD / LMP / SAL', 'HO/Trading/Factory Cash Counter, Bank Contra, ઉપાડ અને પગાર.'],
            ['03', 'Selling (Proforma → Invoice)', 'Sales / Factory', 'PI-* / TMP-INV / #INV', 'Proforma → Factory Dispatch LR → FIFO Sale Invoice + A4 Print.'],
            ['04', 'Buying (Bills & Inward Lots)', 'Purchase / Factory', 'TMP-PUR → #PUR', 'સપ્લાયર બિલથી અલગ FIFO લોટ અને Input GST.'],
            ['05', 'Customers (Debtors)', 'Sales / Accountant', 'Master (1100)', 'GSTIN, GST પ્રકાર, શહેર, 10-અંક ફોન (+91/+1), સરનામું.'],
            ['06', 'Suppliers (Creditors)', 'Purchase / Accountant', 'Master (2100)', 'વેપારી માસ્ટર, બાકી રકમ અને Edit મોડલ.'],
            ['07', 'Credit / Debit Notes (Returns)', 'Sales / Purchase', 'TMP-RET → #RET', 'માલ પરત (લોટ અપડેટ + ટેક્સ રિવર્સ).'],
            ['08', 'Stock Items & Master', 'Store / Factory', 'RM / FG / PKG / CON', 'Dual Unit, HSN સજેસ્ટ, દર અને Monthly Stock Statement.'],
            ['09', 'Stock Ledger & Lot Tracking', 'Store / Auditor', 'Lot Trace', 'દરેક લોટનું In / Out / Balance અને જૂનો લોટ ઇન્ડિકેટર.'],
            ['10', 'Factory BOM & Production', 'Factory / Admin', 'BOM-* / MFG-*', 'RM લોટ વાપરીને નવો FG બેચ લોટ બનાવો.'],
            ['11', 'Payments & Bank Reco', 'Accountant / Admin', '#REC / #PAY', 'રસીદ, ચૂકવણી, UTR/Cheque # અને Cleared Date.'],
            ['12', 'Employee Directory', 'HR / Admin', 'Worker Master', 'નામ, ફોન, યુનિટ, હોદ્દો, પગાર પ્રકાર.'],
            ['13', 'Capital, Assets & Bank QR', 'Admin / Owner / CA', '#CAP / #AST / #OPN', 'ભાગીદાર મૂડી, ફિક્સ્ડ એસેટ, લોન, Bank QR & Audit Trail.'],
            ['14', 'General Ledger & Folders', 'Accountant / CA', 'Unified GL', 'Debtors, Creditors, Bank/Cash, Tax, Partners ફોલ્ડર.'],
            ['15', 'P&L, Balance Sheet & TB', 'Manager / CA / Admin', 'Reports', 'Account-wise P&L, BS, Cost-Centre P&L અને Dr == Cr TB.'],
            ['16', 'GST / HST Tax Register', 'Accountant / CA', 'Tax Report', 'Output vs Input GST, RET રિવર્સલ (2300 પગાર અલગ).'],
            ['17', 'Users Management & RBAC', 'Admin / Owner', 'Permissions (17/17)', 'ઓટો User ID, Approval Limit Matrix અને Multi-Company.'],
          ],
        },
      },
      {
        heading: '3. રોલ, બેંક વિઝિબિલિટી અને ઓટો User ID',
        table: {
          headers: ['રોલ', 'ઉદાહરણ ID', 'Cost Centre', 'બેંક દેખાય?', 'Approval નિયમ'],
          rows: [
            ['ADMIN / OWNER', 'admin_demo', 'ALL', '1000 + 1005 (બંને)', 'અમર્યાદિત (17/17 મોડ્યુલ).'],
            ['CA (Auditor)', 'ca_1', 'ALL', '1000 + 1005 (બંને)', 'Limit મુજબ (ડિફોલ્ટ ₹10,00,000).'],
            ['CEO / GM / MANAGER', 'manager_1', 'ALL', 'ફક્ત 1000', 'Limit Matrix મુજબ (₹5L / ₹1L / ₹25K).'],
            ['ACCOUNTANT', 'accountant_1', 'ALL', 'ફક્ત 1000', 'પેમેન્ટ/પગાર બનાવે; Limit મુજબ approve.'],
            ['STAFF (Factory/Sales/HO)', 'factory_staff_1 / sales_staff_1', 'Locked યુનિટ', 'કોઈ બેંક નહીં', 'ફક્ત TMP-* DRAFT બનાવે (approve નહીં).'],
          ],
        },
        note: 'Multi-company સુરક્ષા: કંપની B નો એક્સેસ ફક્ત કંપની B ના Owner/Admin જ આપી શકે છે — કોઈ જાતે એક્સેસ લઈ શકતું નથી.',
      },
      {
        heading: '4. મુખ્ય નિયમ: Maker-Checker અને Zero Double Entry',
        bullets: [
          'DRAFT (TMP-*): STAFF એન્ટ્રી કરે ત્યારે 0 GL અને 0 સ્ટોક અસર પડે છે.',
          'APPROVAL (POSTED #*): Approve થતા જ એકસાથે Atomic રીતે #INV-0001 / #PUR-0001 બને છે અને Dr == Cr એન્ટ્રી પડે છે.',
          'ડબલ એન્ટ્રી બ્લોક: એકવાર POSTED કે REJECTED થયેલો વાઉચર ફરી approve નહીં થાય, અને POSTED વાઉચર સીધો Edit/Delete નહીં થાય.',
          'Approval Limit: હંમેશા max(gross_amount, debit_total) પર ચેક થાય છે.',
        ],
      },
      {
        heading: '5. Masters ભરવાની સાચી રીત (Dual Unit & HSN)',
        bullets: [
          'Dual Unit: 1 Bag = 60 Kg હોય તો → Primary Unit = Kg, Alternate Unit = Bag, Alt Unit Factor = 60. (અલગ યુનિટ માટે "+ Custom Unit..." વાપરો.)',
          'Auto-SKU: Category બદલતાની સાથે જ આગલો SKU કોડ (RM-001 / FG-001 / CON-001) આપમેળે ભરાશે.',
          'HSN Auto-Suggest: HSN ખાલી હોય ત્યારે નીચે દેખાતા "Suggest HSN" બટન પર ક્લિક કરો (જાતે લખેલો HSN નહીં બદલાય).',
          'GST Auto-Split: એક જ રાજ્ય (દા.ત. 24 = Gujarat) → CGST+SGST; બીજું રાજ્ય → IGST આપમેળે.',
          'Phone: +91 / +1 સાથે પૂરા 10 અંક ફરજિયાત.',
        ],
      },
      {
        heading: '6. સંપૂર્ણ ગણતરી સાથે ડેમો ઉદાહરણ (Step 1 થી 9 — 0.00 તફાવત)',
        table: {
          headers: ['સ્ટેપ', 'કામ (ઉદાહરણ)', 'વાઉચર #', 'ચોક્કસ એકાઉન્ટિંગ અસર (Dr == Cr)'],
          rows: [
            ['1', 'Partner Capital', '#CAP-0001', 'DR Bank (1000) ₹10,00,000 | CR Partner Capital (3000) ₹10,00,000'],
            ['2', 'Fixed Asset (Machine 1)', '#AST-0001', 'DR Fixed Assets (1500) ₹2,00,000 | CR Bank (1000) ₹2,00,000'],
            ['3', 'Item 1 ખરીદી (100 Kg @ ₹100 + 18% GST)', 'TMP-PUR-0001 → #PUR-0001', 'DR Inventory ₹10,000 + DR Input GST ₹1,800 | CR AP ₹11,800'],
            ['4', 'Factory BOM (50 Kg → 10 Nos FG)', 'MFG-0001 → FG-LOT-001', 'RM ₹5,000 → FG-LOT-001 (10 Nos @ ₹500). 50 Kg RM બાકી.'],
            ['5', 'Proforma → LR → FIFO વેચાણ (5 Nos @ ₹1,000 + 18%)', 'PI-0001 → #INV-0001', 'DR AR ₹5,900 | CR Sales ₹5,000 + CR Output GST ₹900; COGS DR 5300 ₹2,500 | CR 1200 ₹2,500.'],
            ['6', 'Sales Return (1 No પાછો)', 'TMP-RET-0001 → #RET-0001', 'DR Sales Ret ₹1,000 + DR GST ₹180 | CR AR ₹1,180; Restock DR 1200 ₹500 | CR 5300 ₹500.'],
            ['7', 'Bank→Cash Contra + ખર્ચ + ઉપાડ', '#CWD-0001 / #PCR-0001', 'Contra ₹50,000; DR Exp ₹2,000 + DR Staff Adv ₹5,000 | CR Cash ₹7,000.'],
            ['8', 'પગાર (Gross ₹25K, PF/TDS ₹2K, Adv Cut ₹5K)', '#SAL-0001', 'DR 5200 ₹25,000 | CR Bank ₹18,000 + CR 2300 ₹2,000 + CR 1400 ₹5,000.'],
            ['9', 'રસીદ + ચૂકવણી + Bank Reco (UTR)', '#REC-0001 / #PAY-0001', 'રસીદ ₹4,720 (AR = 0); ચૂકવણી ₹11,800 (AP = 0) + UTR / Cleared Date.'],
          ],
        },
      },
      {
        heading: '7. છેલ્લો સરવાળો (Step 10 — Trial Balance: Dr == Cr)',
        table: {
          headers: ['એકાઉન્ટ', 'Debit (₹)', 'Credit (₹)', 'ગણતરી'],
          rows: [
            ['1000 — Operating Bank', '7,24,920.00', '0.00', '10L − 2L − 50K − 18K + 4,720 − 11,800'],
            ['1010 — Cash-in-Hand', '43,000.00', '0.00', '50,000 − 2,000 − 5,000'],
            ['1200 — Inventory (RM + FG)', '8,000.00', '0.00', '50 Kg RM (₹5,000) + 6 Nos FG (₹3,000)'],
            ['1310/1320 — Input GST Credit', '1,800.00', '0.00', '#PUR-0001'],
            ['1500 — Fixed Assets', '2,00,000.00', '0.00', '#AST-0001'],
            ['2210/2220 — Output GST', '0.00', '720.00', '900 − 180 (Net ITC = ₹1,080)'],
            ['2300 — Payroll Statutory (PF/TDS)', '0.00', '2,000.00', 'GST રજિસ્ટરથી અલગ'],
            ['3000 — Partner Capital', '0.00', '10,00,000.00', '#CAP-0001'],
            ['4000 Sales / 4100 Return', '1,000.00', '5,000.00', 'Net Sales = ₹4,000'],
            ['5100 Exp / 5200 Sal / 5300 COGS', '29,000.00', '0.00', '2,000 + 25,000 + 2,000'],
            ['TOTAL (Dr == Cr)', '10,07,720.00', '10,07,720.00', 'તફાવત: ₹0.00 ✓'],
          ],
        },
        note: 'Net P&L = ₹4,000 − ₹2,000 − ₹2,000 − ₹25,000 = −₹25,000.00 | Balance Sheet: Assets ₹9,77,720.00 == Liabilities ₹2,720 + Capital ₹10,00,000 − Loss ₹25,000 = ₹9,77,720.00 ✓',
      },
      {
        heading: '8. મહિનાનો સ્ટોક, બેકઅપ અને સામાન્ય પ્રશ્નો (FAQ)',
        bullets: [
          'Monthly Stock Statement: મહિનો પસંદ કરતા Opening + Inward (+) − Despatch (−) = Book Closing દેખાશે; Physical Count નાખો એટલે Variance લાઈવ દેખાશે (Print / CSV).',
          'Backup / Restore: Bank/UPI QR અને Proforma સહિતનો પૂરો JSON બેકઅપ સેવ/રીસ્ટોર થાય છે (Dr == Cr ચેક સાથે).',
          'FAQ — Accountant ને Bank 1005 કેમ નથી દેખાતી? સુરક્ષા માટે 1005 ફક્ત ADMIN, OWNER અને CA ને જ દેખાય.',
          'FAQ — POSTED વાઉચર Delete કેમ નથી થતો? ઓડિટ સુરક્ષા માટે — બદલવા માટે Credit/Debit Note બનાવો.',
        ],
      },
      {
        heading: '9. Company Profile, Classic GST બિલ અને Warehouse / Sticker ફીચર્સ (નવું)',
        intro: '"Capital & Bank Settings" માં Bank Settings ની બાજુમાં હવે 2 નવા tab છે: "Company Profile" અને "Business & Sticker Features".',
        bullets: [
          'Company Profile & Tick-to-Show: Company Logo, Office/Factory address, Phone, Email, GSTIN, PAN, State, MSME અને CIN/LLP ઉમેરો. "Classic GST Grid (Tally Style)" (default) અથવા "Modern" પસંદ કરો. જે વિગતો બિલ પર બતાવવી હોય તેમાં જ ✓ tick કરો (Customer માટે પણ Edit Customer માં અલગ tick-to-show છે).',
          'HSN Digits (4 / 6 / 8): Company Profile માંથી print પર કેટલા અંકનો HSN બતાવવો તે પસંદ કરો (≤ ₹5 Cr માટે 4, > ₹5 Cr માટે 6, અને 8 બધા માટે માન્ય). Suggest HSN હવે 8-digit code આપે છે.',
          'Classic GST Sales Invoice & Purchase Bill: એક જ A4 page પર બધી amount સરખી size અને સીધી ઊભી લાઈનમાં (₹ સાથે tabular-nums), Round-Off / Adj (+/- અને Auto બટન), Total Net Weight (Kg — દા.ત. 1 Ltr = 1 Kg), manual Total Parcels (દા.ત. 125 Kg = 100+25 = 1 Parcel), grouped HSN Summary, Original/Duplicate/Triplicate/All 3 Copies, અને Proforma ↔ Tax Invoice toggle.',
          'Business & Sticker Features (Optional): Packing Details, QC & Monthly FIFO Color, Sub-Lot Pieces (/1, /2…), અને A4 Lot Stickers (6 થી 18 stickers/page — Code-39 barcode, સરખી margins અને dotted cut lines).',
          'Sales vs Purchases Chart: Selling પેજની ઉપર Monthly / Yearly સરખામણી graph દેખાય છે.',
          'Production Order Types & FG Sticker: OWN, JOB_WORK (SAC 9988), FABRICATION અને ASSEMBLY — સીધું FG Sticker print અને piece-sync ચેતવણી સાથે.',
        ],
      },
      {
        heading: '10. Factory Dispatch ફ્લો: PI → Lot / Rack Pick → Gate Pass → Tax Invoice',
        table: {
          headers: ['તબક્કો', 'કોણ કરે?', 'સ્ક્રીન / સ્ટેટસ', 'મુખ્ય નિયમ અને સુરક્ષા'],
          rows: [
            ['1. Proforma (PI)', 'Sales / Admin', 'Selling → Proforma (PI) · OPEN', '0 GL & 0 સ્ટોક અસર. "Send to Factory" દબાવતા FACTORY Dispatch Queue માં TMP-INV-XXXX બને છે.'],
            ['2. Dispatch Queue', 'Factory Staff / Manager', 'Production & BOM → Dispatch Queue · PENDING LR', 'ઉપર PI # પહેલું અને નીચે TMP-INV #. "Pick Lots & Dispatch" માંથી FIFO Lot, Rack Location, Sticker Piece (/1, /2…), Total Parcels, LR/Vehicle અને Notes ભરી Submit Dispatch કરો.'],
            ['3. ભાવની સુરક્ષા', 'FACTORY Staff', 'API + UI + PDF + CSV', 'પડતર ભાવ (unit_cost, BOM labour + overhead) Factory Staff ને દેખાશે. ફક્ત Customer Selling Price (Rate, Disc %, GST, Total) Backend API માંથી જ છુપાવેલ છે.'],
            ['4. Dispatch Visibility', 'FACTORY + TRADING Challans', 'Cost Centre Badge', 'Factory Staff ને FACTORY અને TRADING બંને challans (unit badge સાથે, ભાવ વગર) દેખાય છે જેથી ગોડાઉનમાંથી ગયેલા બધા માલનો Gate Pass રેકોર્ડ રહે. Selling માં ₹0.00 WA/Email બંધ ("Gate Pass Only").'],
            ['5. Approval Gate', 'Checker / Accountant / Admin', 'Selling → Drafts (TMP-INV)', 'DISPATCHED વગર Approve બંધ ("Awaiting LR"). Approve થતા #INV-XXXX બને અને PI આપોઆપ INVOICED · #INV-XXXX થઈ જાય.'],
            ['6. Gate Pass & CSV', 'Factory / Driver / Admin', 'View → Print / CSV', 'ફક્ત 1 ચોખ્ખું "Print Dispatch Gate Pass (No Rates)" (Logo, PI #, Lot/Rack, Sticker #, Qty, Weight Kg, Parcels, LR, 3 Signatures) + સિંગલ CSV & આખા રજિસ્ટરનું Export CSV.'],
          ],
        },
        note: 'Duplicate સુરક્ષા: એકવાર PI Factory માં મોકલાઈ જાય કે Tax Invoice બની જાય એટલે ફરીથી "Send to Factory" / "Convert" બટન આપોઆપ છુપાઈ જાય છે.',
      },
      {
        heading: '11. CRM, ₹0 WhatsApp/Email, Business Preset અને Barcode Scanner (નવું)',
        bullets: [
          'CRM મોડ્યુલ ("1. Sales & Purchase" માં પહેલું card): IndiaMART, TradeIndia, Justdial, WhatsApp, Email, Website, Walk-in, Reference, Exhibition, Cold Call — અથવા "Sources" / "+ Custom" થી ગમે તે નવું portal (ExportersIndia, Alibaba, Google Ads, Instagram) ઉમેરો.',
          'Pipeline & Follow-ups: New → Contacted → Quoted → Negotiation → Won / Lost, Today / Overdue reminder, Activity Timeline, 1-click "Convert → Customer", અને Export CSV.',
          '₹0 Free WhatsApp & 1-Click Email (Subscription વગર): ગુજરાતી / English / हिन्दी templates — CRM (Lead Follow-up), Selling (PI / Quotation & Payment Reminder UPI સાથે), અને Dispatch Queue (ભાવ વગરનું WA LR / Email LR).',
          '1-Click Business Type Preset (Business & Sticker Features): Trading / Wholesale, Manufacturing / Factory, Job Work / Fab / Assembly, Service / Agency, અથવા Custom Setup — જેથી દરેક બિઝનેસને ફક્ત જરૂરી મોડ્યુલ જ દેખાય.',
          'Barcode / QR Quick Lookup Scanner (Stock અને Production માં): USB Scanner, Phone Camera (Chrome/Edge) અથવા Manual Paste — LOT-XXXX/3 કે FG-001 scan કરતાં Item, Rack, QC, Available Qty, FIFO Oldest Warning અને બાકી રહેલા Pieces તરત દેખાશે.',
          'Phase C — Job Work Party-Material Register (Own Stock થી અલગ): Production & BOM → Job Work Orders માં ગ્રાહકનો માલ અલગથી track કરો (Inward − FG Dispatch − Wastage − Returned = Balance Held).',
          'Phase C — DB-Saved Monthly Physical Stock Count: Monthly Stock Statement માં "Save Physical Counts (DB)" દબાવતા count અને variance PostgreSQL માં કાયમ માટે save થાય છે (Backup/Restore માં safe!).',
          'Phase C — Receivables / Payables Aging (0–30 / 31–60 / 61–90 / 90+): Reports માં overdue bills જોઈ 1-click ₹0 WhatsApp / Email Payment Reminder મોકલો.',
        ],
      },
      {
        heading: '12. Universal Core ફીચર્સ: Loans & EMI Auto-GL, Query Flags અને Bill-by-Bill Allocation',
        intro: 'એક જ Unified Company GL પર ભારત અને વિદેશના દરેક બિઝનેસ માટે (Zero Variance — Dr == Cr):',
        bullets: [
          'Loans & Borrowed Funds Tracker (Company Settings → Partners Capital, Fixed Assets & Loans): Bank Term Loan, Private Loan, Equipment Finance, Owner/Director Loan, Credit Line track કરો. Loan લેતાં Dr Bank/Cash, Cr 2000 Loans Payable અને Repayment/EMI વખતે Dr 2000 Principal + Dr 5400 Interest, Cr Bank/Cash આપમેળે post થાય છે. Over-repayment અટકાવે છે અને 0.00 balance પર CLOSED થાય છે.',
          'Partners Equity & Live P&L Share Summary: એક જ ટેબલમાં Partner Name, Share %, Cash/Bank Capital, Assets Brought, Current P&L Share અને Net Equity (Indian Lakhs/Crores formatting સાથે). બાજુમાં Bank Settings માં Bank Statement Balance Cards (Inflow Dr / Outflow Cr / Current Balance).',
          'Maker-Checker Document Query Flags (Approvals અને Recent Vouchers): Bill reject કર્યા વગર "Query Flag" દબાવી પ્રશ્ન પૂછો, Reply સાથે Resolve અથવા Reopen કરો (AuditLog સાથે).',
          'Bill-by-Bill Payment Allocation (Payments → Bill-by-Bill Allocation): REC ને SAL સામે અથવા PAY ને PUR સામે 1-click "Auto-Fill (FIFO Oldest)" થી અથવા partial રકમથી settle કરો. PAID / PARTIAL / UNPAID status અને AR/AP Aging આપમેળે અપડેટ થાય છે!',
        ],
      },
      {
        heading: '13. Global Tax Returns, Bank Statement Sheet, GL Folder Cards અને Regional Payroll',
        intro: '500+ entries હોય તો પણ સ્ક્રીન clean અને fast રહે તે માટે નવું tabbed layout:',
        bullets: [
          'Payments & Bank Reconciliation (4 Tabs): Payment Entries | Bill-by-Bill Allocation | Bank Reconciliation | Bank Statement (Monthly / Yearly). કોઈપણ Bank + Month/Year પસંદ કરી Opening, Deposit (Dr), Withdrawal (Cr), Running Balance, Print PDF અને CSV export કરો.',
          'Universal Tax Returns (5 Tabs): ભારત (GST) માટે GSTR-3B Summary, GSTR-1 B2B/B2C, HSN Table-12 (અલગ CGST | SGST | IGST + 8-digit master HSN), GSTR-2B ITC અને Register. વિદેશ (HST_VAT) માટે VAT/HST/Sales Tax Return. દરેક report માટે 1-click A4 Landscape Print PDF + safe CSV!',
          'General Ledger Folder Cards: All Ledgers, Sundry Debtors, Sundry Creditors, Staff & Workers, Expenses & Tax, Bank & Cash, Partners & Loans — કોઈપણ card પર ક્લિક કરતાં તરત filter થાય છે (live Dr == Cr · Variance 0.00).',
          'Country-Locked Payroll અને Clean Popups: Petty Cash, Advances & Salary માં "+ Add Employee" અને "Employee List (HO / Trading / Factory)" popup buttons છે. Company નો Country/Currency મુજબ જ Payroll Rules દેખાય છે (India હોય તો ફક્ત PF/ESI/PT state rules — Canada/Global સાથે mix નહીં થાય!).',
          'Collapsible Sections & A4 Stickers: Approvals માં "Recent Vouchers" અને Sales માં "Monthly Performance Chart" બટન દબાવો ત્યારે જ ખુલે છે. A4 Sticker Printer હવે એક સાથે 5,000 copies સુધી support કરે છે.',
          'Server-Side Factory Dispatch Guard: Factory Challan પર LR/Vehicle નંબર અને દરેક item ની exact lot quantity (0.001 precision) વગર Tax Invoice approve નહીં થાય.',
          'Production Docker Stack (deploy/): Linux server / tallybiz.yantresh.com માટે Dockerfile + frontend/Dockerfile + deploy/docker-compose.yml + daily backup-db.sh તૈયાર છે.',
        ],
        note: 'ખાસ એકાઉન્ટિંગ નિયમ: PF Payable, PT Payable, GST Payable કે Loans Payable એ Balance Sheet ની Liabilities છે — તેને P&L Expenses માં ક્યારેય ન ગણવું. Balance Sheet હંમેશા Assets = Liabilities + Equity રહેવી જોઈએ.',
      },
      {
        heading: '14. નવા Updates: Email OTP, Journal Entry, MRP/Scrap, Cut Box, 3-Stage Dispatch અને Offline Sync',
        intro: 'રોજબરોજના factory, accounts અને live server વપરાશ માટે ઉમેરેલા નવા tools:',
        bullets: [
          '6-Digit Email OTP & Forgot Username / Email: Sign In પર "Forgot Password?" દબાવો → 6-digit hashed OTP email (10 min expiry, 5-attempt lockout, 60s cooldown) અથવા Username Login Reminder મેળવો. OTP verify થયા વગર જૂનો password બદલાતો નથી અને screen પર ક્યારેય temp password દેખાતો નથી. SMTP env vars (EMAIL_HOST, EMAIL_HOST_USER, EMAIL_HOST_PASSWORD) set કરતાં live થાય છે.',
          '+ New Journal / Misc Entry (General Ledger): General Ledger માં "+ New Journal / Misc Entry" થી Depreciation, Bank Charges, Bad Debt કે Accrual ની balanced JV draft entry કરો (4 quick templates + live Variance 0.00 check + Offline support).',
          'Production MRP Check & Scrap Recovery GL: Production Order બનાવતી વખતે "Run MRP Shortage Check" દબાવી live shortage, Max Producible Qty અને Est. Unit Cost જુઓ. Optional Scrap Recovery થી SCRAP-<order_no> lot બને, FG unit cost ઘટે અને GL 0.00 variance સાથે balance રહે.',
          '3-Stage Maker-Checker Flow (PI → Challan GL → Tax Invoice): Stage 1 — Proforma (PI) બનાવી "✓ Approve PI" કરો પછી જ "Send to Factory". Stage 2 — Factory Challan dispatch submit કરે એટલે તરત stock ઓછો થાય અને 5300 COGS / 1200 Inventory GL entry પડે (Reject કરો તો stock + cut pieces + GL reverse થાય). Stage 3 — Accounts ફરી check કરી Tax Invoice approve કરે ત્યારે AR/Sales/GST post થાય (double stock deduction કે duplicate COGS નહીં!).',
          'Visual /1, /2, /3… Chips, Cut / Half Box & Bundle Parcel: Dispatch modal માં દરેક lot પર "+ /1, /2… Pcs" (1-click generator) છે. Green = In-Stock, Blue = Selected, Amber = Cut/Half Box (બાકીનો ભાગ OPEN/CUT તરીકે stock માં રહે!), Red Strikethrough = પહેલેથી Dispatched. "Quick e.g. 1,2,7-9" થી ઝડપથી select કરો અને "1 Bundle Parcel" થી 25 box કે 250m+150m ને 1 parcel ગણો.',
          'Monthly Stock & Physical Verification Sheet (PDF): Stock Items & Master → Monthly Stock Statement હવે 10-column bordered A4 PDF format (# | SKU | ITEM NAME | UNIT | OPENING | INWARD | OUTWARD | BOOK CLOSING | PHYSICAL | VARIANCE) અને Store Keeper / Authorized Signatory સહી સાથે print થાય છે.',
          'Offline IndexedDB Sync Queue: Internet જાય તો ઉપર "Offline · N" badge દેખાય છે; draft entries browser માં safe save થાય છે અને internet આવતા auto-sync થાય છે.',
          '3-Minute Auto Git Pull Server (deploy/): Yashbhai માટે deploy/pull-update.sh + unitbiz-pull.service + unitbiz-pull.timer તૈયાર છે — GitHub પર push કર્યાના 3 મિનિટમાં server આપોઆપ update & rebuild થાય છે.',
        ],
        note: 'Server પર પોતાનો PostgreSQL 16 ચાલતો હોવાથી Neon કરતાં ઘણું fast રહે છે અને deploy/backup-db.sh થી રોજ auto-backup થાય છે.',
      },
      {
        heading: '15. ભૂલ થાય તો Mismatch વગર સુધારવાની સાચી રીત (Zero-Mismatch SOP)',
        intro: 'જો ભૂલથી ખોટો Lot, ખોટો Cut Box કે ખોટો LR નંબર નખાઈ જાય તો stock અને GL માં તફાવત ન પડે તે માટે આ exact રીત વાપરો:',
        table: {
          headers: ['ભૂલનો પ્રકાર', 'શું Lock રહે છે?', 'સાચો ઉપાય (0.00 Mismatch)', 'GL અને Stock પર અસર'],
          rows: [
            ['A. ફક્ત LR / Vehicle / Parcels / Note ખોટો (Challan હજી DRAFT છે)', 'Challan GL post થયા પછી Lot & /1, /2… lock રહે છે', 'Dispatch Queue → "Update LR" ખોલી ફક્ત LR / Vehicle / Parcels / Note સુધારી Save કરો', 'Stock કે GL બદલાતું નથી — safe!'],
            ['B. ખોટો Lot, ખોટો Sticker # કે ખોટી Cut Qty (Challan GL post થઈ ગયું, Tax Invoice બાકી)', 'Backend સીધો lot edit block કરે છે (mismatch અટકાવવા)', 'Approvals → એ Challan Draft ને REJECT કરો → Stock, cut piece qty અને 5300/1200 GL આપોઆપ reverse થઈ જશે અને linked PI પાછો APPROVED થઈ જશે! → ફરી Send to Factory કરી સાચો lot/piece પસંદ કરો', '0.00 GL variance અને exact stock પાછો મળે'],
            ['C. Final Tax Invoice POSTED થઈ ગયા પછી ભૂલ જણાય', 'POSTED બિલ delete કે edit ન થાય', 'Returns & Notes → Credit Note (Sales Return) બનાવો (અથવા value adjustment માટે balanced Journal Entry)', 'Audit trail safe રહે અને Dr == Cr'],
            ['D. Gmail SMTP (6 Env Vars — Email OTP માટે)', '.env GitHub પર push ન કરવું / password chat માં ન આપવો', 'EMAIL_HOST=smtp.gmail.com, EMAIL_PORT=587, EMAIL_USE_TLS=True, EMAIL_HOST_USER=<gmail>, EMAIL_HOST_PASSWORD=<16-char Google App Password, spaces વગર>, DEFAULT_FROM_EMAIL=UnitBiz ERP <<gmail>> set કરી server restart કરો', 'પીળી warning જાય અને 6-digit OTP live થાય'],
            ['E. Cut / Half Box અને Bundle Parcel ઉદાહરણ', 'એક box/roll માંથી અડધો ભાગ dispatch', '/5 (20) select કરી Cut qty 10 લખો → 10 dispatch થાય અને 10 IN_STOCK (OPEN/CUT) રહે! 25 box એક master box માં કે 250m + 150m વીંટાળીને મોકલો ત્યારે "1 Bundle Parcel" દબાવો', 'સાચા parcel, સાચો weight અને exact stock'],
          ],
        },
        note: 'ખાસ નિયમ: ક્યારેય સીધો database બદલવો નહીં — DRAFT challan માટે REJECT અને POSTED બિલ માટે Credit/Debit Note જ વાપરવું, જેથી StockMovement, LotPiece અને GLEntry 100% match રહે.',
      },
    ],
    footerNote: 'UnitBiz ERP · સંપૂર્ણ Start-to-End Demo ગાઈડ (બધા <placeholder> ની જગ્યાએ તમારી સાચી વિગતો ભરવી.)',
  },

  hi: {
    langLabel: 'हिन्दी',
    fileTag: 'HI',
    title: 'UnitBiz ERP — विस्तृत यूज़र गाइड और ट्रेनिंग मैनुअल',
    subtitle: 'Company Create से Balanced Trial Balance (Dr == Cr) तक · केवल Demo उदाहरण',
    demoBanner: 'सूचना: नीचे दिए गए सभी नाम, आइटम, बैंक, खाता संख्या, पासवर्ड और आंकड़े केवल उदाहरण (Demo) हैं (<आपकी कंपनी का नाम>, <आपके बैंक का नाम>, <आपका पासवर्ड>, Item 1, Customer 1, Supplier 1, Employee 1)। असली काम में अपना वास्तविक डेटा भरें।',
    sections: [
      {
        heading: '1. पहली बार सेटअप: नई कंपनी और Two-Tier Bank',
        bullets: [
          'Login पेज → "Create Company / Sign Up"। हर नई कंपनी 0.00 ओपनिंग बैलेंस से शुरू होती है।',
          'Currency & Tax: INR में GST (CGST/SGST/IGST); CAD/USD में HST / VAT।',
          'Admin ID: <admin_demo> | Password: <मजबूत पासवर्ड (कम से कम 10 अक्षर)>',
          'Operating Bank (1000): "Bank Settings" में <बैंक का नाम>, Branch, A/C No, IFSC, UPI ID (<yourname@upi>) भरकर "Active on Invoice" रखें — ऑफलाइन QR Invoice पर दिखेगा।',
          'Reserve Bank (1005 — Restricted): केवल ADMIN / OWNER / CA को दिखती है।',
          'FY Period Lock: वर्ष बंद होने के बाद Settings से Period Lock चालू करें।',
        ],
      },
      {
        heading: '2. सभी 18 मॉड्यूल का त्वरित विवरण',
        table: {
          headers: ['#', 'मॉड्यूल', 'उपयोगकर्ता', 'प्रीफ़िक्स', 'कार्य'],
          rows: [
            ['00', 'CRM (Leads, WA & Email)', 'Sales / Manager / Admin', 'LEAD-* → Customer', 'IndiaMART, TradeIndia, Justdial व custom sources, ₹0 WhatsApp/Email।'],
            ['01', 'Approvals Hub', 'Checker / Admin', 'TMP-* → #*', 'ड्राफ्ट समीक्षा, संपादन और Approval।'],
            ['02', 'Petty Cash & Salary', 'Staff / Accountant', 'PCR / CWD / LMP / SAL', 'Cash Counter, Bank Contra, Advance व वेतन।'],
            ['03', 'Selling (Proforma → Invoice)', 'Sales / Factory', 'PI-* / #INV', 'Proforma → Dispatch LR → FIFO Sale + A4 Print।'],
            ['04', 'Buying (Inward Lots)', 'Purchase / Factory', 'TMP-PUR → #PUR', 'अलग FIFO लॉट व Input GST।'],
            ['05–06', 'Customers & Suppliers', 'Sales / Purchase', '1100 / 2100', 'GSTIN, City, 10-digit Phone, Address।'],
            ['07', 'Credit / Debit Notes', 'Sales / Purchase', 'TMP-RET → #RET', 'Return (लॉट व टैक्स रिवर्सल)।'],
            ['08–09', 'Stock Master & Ledger', 'Store / Factory', 'RM / FG / Lot Trace', 'Dual Unit, HSN Suggest, Monthly Statement (CSV/Print)।'],
            ['10', 'Factory BOM & Production', 'Factory / Admin', 'BOM-* / MFG-*', 'RM लॉट से FG बैच उत्पादन।'],
            ['11', 'Payments & Bank Reco', 'Accountant / Admin', '#REC / #PAY', 'रसीद, भुगतान, UTR व Cleared Date।'],
            ['12', 'Employee Directory', 'HR / Admin', 'Worker Master', 'नाम, फ़ोन, यूनिट, पद, वेतन प्रकार।'],
            ['13', 'Capital, Assets & Bank QR', 'Admin / Owner / CA', '#CAP / #AST / #OPN', 'पूंजी, संपत्ति, लोन, Bank QR व Audit Trail।'],
            ['14–16', 'GL, Reports & GST Register', 'Accountant / CA', 'Unified GL', 'P&L, Balance Sheet, Cost-Centre P&L, Dr == Cr TB।'],
            ['17', 'Users & RBAC', 'Admin / Owner', '17/17 Permissions', 'ऑटो User ID, Approval Limit व Multi-Company।'],
          ],
        },
      },
      {
        heading: '3. मुख्य नियम: Maker-Checker और Dual Unit / HSN',
        bullets: [
          'DRAFT (TMP-*): 0 GL और 0 स्टॉक प्रभाव। Approve होने पर ही #INV-0001 / #PUR-0001 बनकर Dr == Cr पोस्ट होता है।',
          'POSTED वाउचर दोबारा Approve, सीधे Edit या Delete नहीं किया जा सकता (Credit/Debit Note उपयोग करें)।',
          'Dual Unit: यदि 1 Bag = 60 Kg हो तो Primary = Kg, Alt = Bag, Factor = 60 डालें।',
          'HSN Auto-Suggest: खाली HSN पर "Suggest HSN" क्लिक करें।',
          'Multi-Company: केवल target company का Owner/Admin ही किसी को एक्सेस दे सकता है।',
        ],
      },
      {
        heading: '4. संपूर्ण गणना सहित डेमो उदाहरण (Step 1 से 9 — 0.00 अंतर)',
        table: {
          headers: ['स्टेप', 'कार्य (उदाहरण)', 'वाउचर #', 'लेखा प्रभाव (Dr == Cr)'],
          rows: [
            ['1', 'Partner Capital', '#CAP-0001', 'DR Bank (1000) ₹10,00,000 | CR Capital (3000) ₹10,00,000'],
            ['2', 'Fixed Asset (Machine 1)', '#AST-0001', 'DR Fixed Assets (1500) ₹2,00,000 | CR Bank (1000) ₹2,00,000'],
            ['3', 'Item 1 खरीद (100 Kg @ ₹100 + 18%)', '#PUR-0001', 'DR Inventory ₹10,000 + DR Input GST ₹1,800 | CR AP ₹11,800'],
            ['4', 'Factory BOM (50 Kg → 10 Nos FG)', 'MFG-0001', 'RM ₹5,000 → FG-LOT-001 (10 Nos @ ₹500); 50 Kg RM शेष।'],
            ['5', 'Proforma → LR → FIFO Sale (5 Nos)', '#INV-0001', 'DR AR ₹5,900 | CR Sales ₹5,000 + GST ₹900; COGS DR 5300 ₹2,500 | CR 1200 ₹2,500।'],
            ['6', 'Sales Return (1 No वापस)', '#RET-0001', 'DR 4100 ₹1,000 + GST ₹180 | CR AR ₹1,180; Restock ₹500।'],
            ['7', 'Contra + खर्च + Advance', '#CWD / #PCR', 'Contra ₹50,000; DR Exp ₹2,000 + Adv ₹5,000 | CR Cash ₹7,000।'],
            ['8', 'वेतन (Gross ₹25K, PF/TDS ₹2K, Adv ₹5K)', '#SAL-0001', 'DR 5200 ₹25,000 | CR Bank ₹18,000 + CR 2300 ₹2,000 + CR 1400 ₹5,000।'],
            ['9', 'रसीद + भुगतान + UTR Reco', '#REC / #PAY', 'रसीद ₹4,720 (AR=0); भुगतान ₹11,800 (AP=0) + UTR।'],
          ],
        },
      },
      {
        heading: '5. अंतिम Trial Balance (Step 10 — Dr == Cr Verified)',
        table: {
          headers: ['खाता', 'Debit (₹)', 'Credit (₹)', 'विवरण'],
          rows: [
            ['1000 — Operating Bank', '7,24,920.00', '0.00', '10L − 2L − 50K − 18K + 4,720 − 11,800'],
            ['1010 — Cash-in-Hand', '43,000.00', '0.00', '50,000 − 2,000 − 5,000'],
            ['1200 — Inventory', '8,000.00', '0.00', '50 Kg RM (₹5,000) + 6 Nos FG (₹3,000)'],
            ['1310/1320 — Input GST', '1,800.00', '0.00', '#PUR-0001'],
            ['1500 — Fixed Assets', '2,00,000.00', '0.00', '#AST-0001'],
            ['2210/2220 — Output GST', '0.00', '720.00', '900 − 180 (Net ITC = ₹1,080)'],
            ['2300 — Payroll Statutory (PF/TDS)', '0.00', '2,000.00', 'GST से अलग खाता'],
            ['3000 — Partner Capital', '0.00', '10,00,000.00', '#CAP-0001'],
            ['4000 Sales / 4100 Return', '1,000.00', '5,000.00', 'Net Sales = ₹4,000'],
            ['5100 Exp / 5200 Sal / 5300 COGS', '29,000.00', '0.00', '2,000 + 25,000 + 2,000'],
            ['TOTAL (Dr == Cr)', '10,07,720.00', '10,07,720.00', 'अंतर: ₹0.00 ✓'],
          ],
        },
        note: 'Net P&L = −₹25,000.00 | Balance Sheet: Assets ₹9,77,720.00 == Liabilities ₹2,720 + Capital ₹10,00,000 − Loss ₹25,000 = ₹9,77,720.00 ✓',
      },
      {
        heading: '6. मासिक स्टॉक, बैकअप और FAQ',
        bullets: [
          'Monthly Stock Statement: Opening + Inward (+) − Despatch (−) = Book Closing + Physical Count & Variance (Print / CSV)।',
          'Backup / Restore: Proforma और Bank/UPI QR सहित पूरा JSON बैकअप व Dr == Cr सत्यापित Restore।',
          'Accountant को Bank 1005 नहीं दिखती — यह सुरक्षा के लिए केवल ADMIN, OWNER और CA हेतु है।',
          'POSTED वाउचर Delete नहीं होता — Credit/Debit Note या Reversal बनाएं।',
        ],
      },
      {
        heading: '7. Company Profile, Classic GST बिल और Warehouse / Sticker फ़ीचर्स (नया)',
        bullets: [
          'Company Profile & Tick-to-Show: Company Logo, Office/Factory पता, Phone, Email, GSTIN, PAN, State, MSME, CIN/LLP जोड़ें। "Classic GST Grid (Tally Style)" (default) या "Modern" चुनें और केवल ज़रूरी फ़ील्ड ही ✓ tick करें (Customer हेतु भी Edit Customer में अलग checkboxes हैं)।',
          'HSN Digits (4 / 6 / 8): Company Profile से print पर 4, 6 या 8 अंकों का HSN चुनें (Suggest HSN अब 8-digit code देता है)।',
          'Classic GST Invoice & Purchase Bill: एक A4 पेज पर सभी amount समान आकार और एक सीधी लाइन में (₹ tabular-nums), Round-Off / Adj (+/- और Auto बटन), Total Net Weight (Kg, उदा. 1 Ltr = 1 Kg), manual Total Parcels, grouped HSN Summary, Original/Duplicate/Triplicate/All 3 Copies व Proforma ↔ Tax Invoice toggle।',
          'Business & Sticker Features (Optional): Packing Details, QC & Monthly FIFO Color, Sub-Lot Pieces (/1, /2…), और A4 Lot Stickers (6 से 18 stickers/page — Code-39 barcode और dotted cut lines)।',
          'Sales vs Purchases Chart: Selling के ऊपर Monthly / Yearly ग्राफ उपलब्ध है।',
          'Production Order Types: OWN, JOB_WORK (SAC 9988), FABRICATION, और ASSEMBLY — FG Sticker बटन सहित।',
        ],
      },
      {
        heading: '8. Factory Dispatch फ़्लो: PI → Lot / Rack Pick → Gate Pass → Tax Invoice',
        bullets: [
          '1. Proforma (PI) → "Send to Factory": TMP-INV-XXXX बनता है (0 GL, 0 स्टॉक)। PI पर "SENT TO FACTORY" badge दिखता है।',
          '2. Pick Lots & Dispatch: Factory Staff/Manager "Production & BOM → Dispatch Queue" में ऊपर PI # और नीचे TMP-INV # देखता है, FIFO Lot, Rack Location, Sticker Piece (/1, /2…), Total Parcels, LR/Vehicle व Notes भरकर Submit Dispatch करता है।',
          '3. मूल्य गोपनीयता: Cost/Padatar rate (unit_cost, BOM लागत) Factory Staff को दिखती है; केवल Customer Selling Price (Rate, Disc %, GST, Total) Backend API और UI/PDF/CSV से छुपा दी जाती है।',
          '4. Approval Gate & Dispatch Visibility: FACTORY Staff को गोदाम रिकॉर्ड हेतु FACTORY व TRADING दोनों challans (unit badge सहित, बिना विक्रय मूल्य) दिखते हैं। Selling में ₹0.00 WA/Email छिपा रहता है ("Gate Pass Only")। DISPATCHED हुए बिना Tax Invoice Approve ब्लॉक रहता है ("Awaiting LR")। Approve होते ही #INV-XXXX बनता है और PI "INVOICED · #INV-XXXX" हो जाता है।',
          '5. Gate Pass & CSV: केवल एक साफ़ "Print Dispatch Gate Pass (No Rates)" (Logo, PI #, Lot/Rack, Sticker #, Qty, Weight Kg, Parcels, LR, 3 Signatures) + एकल CSV व पूरा Dispatch Register Export CSV।',
        ],
      },
      {
        heading: '9. CRM, ₹0 WhatsApp/Email, Business Presets व Barcode Scanner (नया)',
        bullets: [
          'CRM ("1. Sales & Purchase"): IndiaMART, TradeIndia, Justdial व कोई भी custom source ("Sources" / "+ Custom" से जोड़ें), Today/Overdue reminders, Activity Timeline, 1-click "Convert → Customer", Export CSV।',
          '₹0 Free WhatsApp & Email (बिना Subscription): हिन्दी / ગુજરાતી / English templates — CRM Follow-up, Selling Quotation / Payment Reminder (UPI सहित), और Dispatch Queue (बिना भाव के WA LR / Email LR)।',
          '1-Click Business Type Preset: Trading / Wholesale, Manufacturing / Factory, Job Work / Fab / Assembly, Service / Agency, या Custom Setup।',
          'Barcode / QR Quick Lookup Scanner: USB Scanner, Camera Scan या Manual code से LOT-XXXX/3 या FG-001 की पूरी जानकारी — Rack, QC, FIFO Oldest Warning, व बचे हुए sticker pieces तुरंत देखें।',
          'Phase C — Party-Material Job Work Register: Production & BOM → Job Work Orders में ग्राहक के माल को अपने स्टॉक से अलग ट्रैक करें (Inward − Dispatch − Wastage − Returned = Balance Held)।',
          'Phase C — DB-Saved Monthly Stock Count: Monthly Stock Statement में "Save Physical Counts (DB)" से गिनती व अंतर PostgreSQL में स्थायी रूप से सेव होता है।',
          'Phase C — Receivables / Payables Aging (0–30 / 31–60 / 61–90 / 90+): Reports में बकाया बिल देखकर 1-click ₹0 WhatsApp / Email Payment Reminder भेजें।',
        ],
      },
      {
        heading: '10. Universal Core फ़ीचर्स: Loans & EMI Auto-GL, Query Flags और Bill-by-Bill Allocation',
        intro: 'एक ही Unified Company GL पर भारत और दुनिया के सभी बिज़नेस के लिए (Zero Variance — Dr == Cr):',
        bullets: [
          'Loans & Borrowed Funds Tracker (Company Settings → Partners Capital, Fixed Assets & Loans): Bank Loan, Private Loan, Equipment Finance, Owner Loan और Credit Line ट्रैक करें। Loan लेने पर Dr Bank/Cash, Cr 2000 Loans Payable और EMI भुगतान पर Dr 2000 Principal + Dr 5400 Interest, Cr Bank/Cash ऑटो पोस्ट होता है।',
          'Partners Equity & Live P&L Share Summary: Partner Name, Share %, Cash/Bank Capital, Assets Brought, Current P&L Share और Net Equity एक ही साफ़ टेबल में। साथ में Bank Statement Balance Cards (Inflow Dr, Outflow Cr, Balance)।',
          'Maker-Checker Document Query Flags: ड्राफ्ट reject किए बिना "Query Flag" से सवाल पूछें, reply के साथ Resolve या Reopen करें (AuditLog सहित)।',
          'Bill-by-Bill Payment Allocation: Payments में "Auto-Fill (FIFO Oldest)" या आंशिक राशि से REC↔SAL और PAY↔PUR बिल सेटल करें — PAID / PARTIAL / UNPAID और AR/AP Aging तुरंत अपडेट होता है।',
        ],
      },
      {
        heading: '11. Global Tax Returns, Bank Statement Sheet, GL Folder Cards व Regional Payroll',
        intro: '500+ एंट्री होने पर भी स्क्रीन साफ़ और तेज़ रहे:',
        bullets: [
          'Payments & Bank Reconciliation (4 Tabs): Payment Entries | Bill-by-Bill Allocation | Bank Reconciliation | Bank Statement (Monthly / Yearly)। किसी भी बैंक का Opening, Deposits (Dr), Withdrawals (Cr), Running Balance, Print PDF और CSV एक्सपोर्ट देखें।',
          'Universal Tax Returns (5 Tabs): भारत (GST) के लिए GSTR-3B, GSTR-1 B2B/B2C, HSN Table-12 (CGST | SGST | IGST कॉलम + 8-digit master HSN), GSTR-2B ITC। अन्य देशों (HST_VAT) के लिए VAT/HST/Sales Tax Return — हर रिपोर्ट का A4 Landscape Print PDF + सुरक्षित CSV।',
          'General Ledger Folder Cards: All Ledgers, Sundry Debtors, Sundry Creditors, Staff & Workers, Expenses & Tax, Bank & Cash, Partners & Loans कार्ड क्लिक करते ही तुरंत फ़िल्टर।',
          'Country-Locked Payroll व Clean Popups: Petty Cash व Salary में "+ Add Employee" और "Employee List" popup बटन हैं। Payroll Rules आपकी कंपनी के देश और करेंसी के अनुसार ही दिखते हैं।',
          'Collapsible UI, 5,000 Stickers व Dispatch Guard: Recent Vouchers और Monthly Sales vs Purchases चार्ट क्लिक करने पर ही खुलते हैं। A4 Sticker में 5,000 copies तक संभव। Factory Challan पर LR और सटीक Lot Quantity के बिना Tax Invoice approve नहीं होता।',
          'Production Docker Pack (deploy/): Linux सर्वर / tallybiz.yantresh.com के लिए Dockerfile + docker-compose.yml + nginx.conf + backup-db.sh तैयार है।',
        ],
        note: 'महत्वपूर्ण लेखांकन नियम: PF Payable, PT Payable, GST Payable और Loans Payable हमेशा Balance Sheet Liabilities हैं — इन्हें P&L Expenses में कभी न जोड़ें।',
      },
      {
        heading: '12. नए अपडेट्स: Email OTP, Journal Entry, MRP/Scrap, Cut Box, 3-Stage Dispatch व Offline Sync',
        intro: 'दैनिक फ़ैक्टरी, अकाउंटिंग और सेल्फ़-होस्टेड सर्वर के लिए जोड़े गए नए फ़ीचर:',
        bullets: [
          '6-Digit Email OTP व Forgot Username / Email: Sign In पर "Forgot Password?" से सुरक्षित 6-digit OTP (10 मिनट वैधता, 5 गलत प्रयास पर लॉकआउट) या Username Reminder ईमेल पाएँ। SMTP (EMAIL_HOST, EMAIL_HOST_USER, EMAIL_HOST_PASSWORD) सेट करने पर तुरंत चालू।',
          '+ New Journal / Misc Entry (General Ledger): General Ledger में Depreciation, Bank Charges, Bad Debt व Accrual के लिए 4 quick templates और live Dr/Cr balance check के साथ JV ड्राफ्ट बनाएँ।',
          'Production MRP Check व Scrap Recovery GL: "Run MRP Shortage Check" से कच्चे माल की कमी, Max Producible Qty और अनुमानित लागत देखें। Scrap Recovery से SCRAP lot बनता है और FG unit cost स्वतः घटती है (0.00 GL variance)।',
          '3-Stage Flow (PI → Challan GL → Tax Invoice): Stage 1 — Proforma "✓ Approve PI" करें। Stage 2 — Factory Challan dispatch पर तुरंत स्टॉक व COGS/Inventory GL पोस्ट होता है। Stage 3 — Tax Invoice approve करने पर केवल AR/Sales/GST पोस्ट होता है (दोहरी कटौती नहीं)।',
          'Visual /1, /2, /3… Chips, Cut / Half Box व Bundle Parcel: हर lot पर "+ /1, /2… Pcs" 1-क्लिक जनरेटर, Green/Blue/Amber CUT/Red Strikethrough chips, "Quick e.g. 1,2,7-9" रेंज और "1 Bundle Parcel" विकल्प।',
          'Monthly Stock & Physical Verification Sheet (PDF): 10-कॉलम A4 ग्रिड + Store Keeper / Authorized Signatory हस्ताक्षर लाइन।',
          'Offline IndexedDB Sync Queue व 3-Min Auto Git Pull: इंटरनेट जाने पर "Offline · N" बैज में एंट्री सुरक्षित queue होती हैं और वापस आने पर auto-sync। Linux सर्वर के लिए deploy/unitbiz-pull.timer तैयार है।',
        ],
        note: 'सेल्फ़-होस्टेड Docker सर्वर पर PostgreSQL 16 स्थानीय रूप से तेज़ चलता है और deploy/backup-db.sh से रोज़ बैकअप लेता है।',
      },
      {
        heading: '13. गलती होने पर बिना Mismatch सुधारने का तरीका (Zero-Mismatch SOP)',
        intro: 'यदि गलती से गलत Lot, गलत Cut Qty या गलत LR दर्ज हो जाए, तो स्टॉक और GL को 0.00 variance पर रखने के लिए यह प्रक्रिया अपनाएँ:',
        table: {
          headers: ['गलती का प्रकार', 'क्या लॉक रहता है?', 'सही समाधान (0.00 Mismatch)', 'GL व स्टॉक परिणाम'],
          rows: [
            ['A. केवल LR / Vehicle / Parcels / Note गलत (Challan DRAFT)', 'Challan GL पोस्ट होने के बाद Lots व /# चिप्स लॉक रहते हैं', 'Dispatch Queue → "Update LR" से केवल LR / Vehicle / Parcels बदलकर Save करें', 'स्टॉक व GL अपरिवर्तित, सुरक्षित'],
            ['B. गलत Lot, Sticker # या Cut Qty (Challan GL पोस्ट, Invoice बाकी)', 'Backend सीधे lot edit रोकता है ताकि mismatch न हो', 'Approvals → उस Challan Draft को REJECT करें → स्टॉक, cut piece qty और 5300/1200 GL स्वतः reverse हो जाते हैं तथा linked PI वापस APPROVED हो जाता है → फिर सही lot के साथ Send to Factory करें', '0.00 GL variance और सटीक स्टॉक वापसी'],
            ['C. Final Tax Invoice POSTED होने के बाद गलती', 'POSTED बिल delete/edit नहीं होता', 'Returns & Notes → Credit Note (Sales Return) या संतुलित Journal Entry बनाएँ', 'पूरा audit trail और Dr == Cr सुरक्षित'],
            ['D. Gmail SMTP (6 Env Vars — Email OTP)', '.env को GitHub पर push न करें', 'EMAIL_HOST=smtp.gmail.com, EMAIL_PORT=587, EMAIL_USE_TLS=True, EMAIL_HOST_USER=<gmail>, EMAIL_HOST_PASSWORD=<16-char App Password>, DEFAULT_FROM_EMAIL=UnitBiz ERP <<gmail>> सेट कर सर्वर restart करें', '6-digit OTP लाइव चालू'],
          ],
        },
        note: 'मुख्य नियम: कभी सीधे डेटाबेस में बदलाव न करें — हमेशा DRAFT चालान के लिए REJECT और POSTED बिल के लिए Credit/Debit Note उपयोग करें।',
      },
    ],
    footerNote: 'UnitBiz ERP · संपूर्ण Start-to-End Demo मैनुअल (सभी <placeholder> की जगह अपना वास्तविक डेटा भरें।)',
  },
};

function escHtml(v: string) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildGuideHtml(lang: GuideLang, autoPrint: boolean) {
  const g = GUIDES[lang];
  const sectionsHtml = g.sections.map((sec) => {
    const bullets = sec.bullets
      ? `<ul>${sec.bullets.map((b) => `<li>${escHtml(b)}</li>`).join('')}</ul>`
      : '';
    const table = sec.table
      ? `<table><thead><tr>${sec.table.headers.map((h) => `<th>${escHtml(h)}</th>`).join('')}</tr></thead><tbody>${sec.table.rows.map((row) => `<tr>${row.map((cell) => `<td>${escHtml(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
      : '';
    const note = sec.note ? `<div class="note-box">${escHtml(sec.note)}</div>` : '';
    return `<section class="sec"><h2>${escHtml(sec.heading)}</h2>${sec.intro ? `<p class="intro">${escHtml(sec.intro)}</p>` : ''}${bullets}${table}${note}</section>`;
  }).join('');

  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8" />
  <title>UnitBiz_ERP_Complete_Manual_${g.fileTag}</title>
  <style>
    @page { size: A4 portrait; margin: 11mm; }
    * { box-sizing: border-box; }
    body {
      font-family: "Segoe UI", "Noto Sans Gujarati", "Noto Sans Devanagari", Arial, sans-serif;
      color: #0f172a; margin: 0; padding: 18px; line-height: 1.48; font-size: 12px; background: #fff;
    }
    .toolbar { display: flex; justify-content: flex-end; gap: 8px; margin-bottom: 12px; }
    .toolbar button {
      background: #0f172a; color: #fff; border: none; border-radius: 7px; padding: 8px 14px;
      font-weight: 700; cursor: pointer; font-size: 12.5px;
    }
    .toolbar button.sec-btn { background: #e2e8f0; color: #0f172a; }
    .hero {
      background: linear-gradient(125deg, #0f172a, #1e293b); color: #fff;
      padding: 16px 20px; border-radius: 10px; margin-bottom: 12px;
    }
    .hero h1 { margin: 0 0 4px; font-size: 19px; }
    .hero p { margin: 0; font-size: 12px; color: #cbd5e1; }
    .banner {
      background: #fffbeb; border: 1.5px solid #fcd34d; color: #92400e;
      padding: 9px 12px; border-radius: 8px; font-size: 11.2px; font-weight: 600; margin-bottom: 12px;
    }
    .sec {
      border: 1px solid #cbd5e1; border-radius: 9px; padding: 11px 13px;
      margin-bottom: 11px; page-break-inside: avoid;
    }
    .sec h2 { margin: 0 0 6px; font-size: 14px; color: #0f172a; border-bottom: 1.5px solid #e2e8f0; padding-bottom: 4px; }
    .intro { margin: 0 0 6px; color: #334155; font-size: 11.5px; }
    ul { margin: 4px 0 0; padding-left: 18px; }
    li { margin-bottom: 3.5px; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 10.8px; }
    th, td { border: 1px solid #cbd5e1; padding: 5px 7px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-weight: 700; font-size: 10px; text-transform: uppercase; }
    tbody tr:last-child td { font-weight: 700; }
    .note-box {
      margin-top: 8px; background: #eff6ff; border: 1px solid #bfdbfe; color: #1e3a8a;
      padding: 7px 10px; border-radius: 6px; font-size: 11px; font-weight: 600;
    }
    .ftr { margin-top: 14px; text-align: center; font-size: 10.5px; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 8px; }
    @media print {
      body { padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .toolbar { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <button onclick="window.print()">Print / Save as PDF</button>
    <button class="sec-btn" onclick="window.close()">Close</button>
  </div>
  <div class="hero">
    <h1>${escHtml(g.title)}</h1>
    <p>${escHtml(g.subtitle)}</p>
  </div>
  <div class="banner">${escHtml(g.demoBanner)}</div>
  ${sectionsHtml}
  <div class="ftr">${escHtml(g.footerNote)}</div>
  ${autoPrint ? '<script>window.onload = function() { setTimeout(function(){ window.print(); }, 250); };</script>' : ''}
</body>
</html>`;
}

export function UserGuideModal({ onClose }: { onClose: () => void }) {
  const [lang, setLang] = useState<GuideLang>('en');
  const [error, setError] = useState('');

  const openGuide = (autoPrint: boolean) => {
    setError('');
    const win = window.open('', '_blank', 'width=1024,height=780');
    if (!win) {
      setError('Please allow pop-ups in your browser to view or download the User Guide PDF.');
      return;
    }
    win.document.write(buildGuideHtml(lang, autoPrint));
    win.document.close();
  };

  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="dialog compact" role="dialog" aria-modal="true" aria-labelledby="guide-modal-title">
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">COMPLETE TRAINING MANUAL</p>
            <h2 id="guide-modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <BookOpen size={20} /> User Guide &amp; Demo Flow
            </h2>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <p className="muted" style={{ marginTop: 0, fontSize: '13px' }}>
          Deep guide covering all 18 modules: CRM (IndiaMART/TradeIndia/Justdial, ₹0 WhatsApp &amp; Email), Business Type Presets, Barcode/QR Scanner, Classic GST Invoices, Stickers, Factory Dispatch Gate Pass, exact Dr == Cr example &amp; FAQ.
        </p>
        {error && <div className="error-box">{error}</div>}
        <div style={{ marginBottom: '14px' }}>
          <div style={{ fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
            Select Language / ભાષા પસંદ કરો / भाषा चुनें
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
            {(['en', 'gu', 'hi'] as GuideLang[]).map((code) => (
              <button
                key={code}
                type="button"
                className={`button ${lang === code ? 'primary' : 'secondary'}`}
                onClick={() => setLang(code)}
                style={{ justifyContent: 'center', padding: '10px 8px' }}
              >
                {GUIDES[code].langLabel}
              </button>
            ))}
          </div>
        </div>
        <div style={{ display: 'grid', gap: '8px' }}>
          <button type="button" className="button secondary full" onClick={() => openGuide(false)}>
            <Eye size={16} /> View Deep Guide ({GUIDES[lang].langLabel})
          </button>
          <button type="button" className="button primary full" onClick={() => openGuide(true)}>
            <Download size={16} /> Download / Print PDF ({GUIDES[lang].langLabel})
          </button>
        </div>
      </section>
    </div>
  );
}
