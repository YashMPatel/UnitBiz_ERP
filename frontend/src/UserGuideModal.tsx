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
        heading: '2. Complete Map of All 17 Modules',
        table: {
          headers: ['#', 'Module', 'Primary Users', 'Prefix / Output', 'Purpose'],
          rows: [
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
        heading: '6. Complete Worked Example (Step 1 → Step 10 — Exact Dr == Cr Math)',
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
    ],
    footerNote: 'UnitBiz ERP · Comprehensive Generic Training Manual · Replace all <placeholder> values with your own data.',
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
        heading: '2. બધા 17 મોડ્યુલનો નકશો (Quick Directory)',
        table: {
          headers: ['#', 'મોડ્યુલ', 'કોણ વાપરે?', 'નંબર / પ્રીફિક્સ', 'મુખ્ય કામ'],
          rows: [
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
    ],
    footerNote: 'UnitBiz ERP · સંપૂર્ણ Demo ગાઈડ (બધા <placeholder> ની જગ્યાએ તમારી સાચી વિગતો ભરવી.)',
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
        heading: '2. सभी 17 मॉड्यूल का त्वरित विवरण',
        table: {
          headers: ['#', 'मॉड्यूल', 'उपयोगकर्ता', 'प्रीफ़िक्स', 'कार्य'],
          rows: [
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
    ],
    footerNote: 'UnitBiz ERP · विस्तृत Demo मैनुअल (सभी <placeholder> की जगह अपना वास्तविक डेटा भरें।)',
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
          Deep guide covering all 17 modules, roles, dual units, HSN, exact Dr == Cr worked example, Trial Balance, Monthly Stock &amp; FAQ (demo placeholders only).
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
