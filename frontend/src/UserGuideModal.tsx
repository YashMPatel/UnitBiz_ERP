import { useState } from 'react';
import { BookOpen, Download, Eye, X } from 'lucide-react';

type GuideLang = 'en' | 'gu' | 'hi';

type GuideContent = {
  langLabel: string;
  fileTag: string;
  title: string;
  subtitle: string;
  demoBanner: string;
  tocTitle: string;
  sections: {
    heading: string;
    intro?: string;
    bullets?: string[];
    table?: { headers: string[]; rows: string[][] };
  }[];
  footerNote: string;
};

const GUIDES: Record<GuideLang, GuideContent> = {
  en: {
    langLabel: 'English',
    fileTag: 'EN',
    title: 'UnitBiz ERP — Complete User Guide & Demo Workflow',
    subtitle: 'From Company Creation to Trial Balance (Dr == Cr) · Generic Demo Example Only',
    demoBanner: 'NOTE: All names, items, bank details, and numbers below are sample placeholders only (<Your Company Name>, <Your Bank Name>, Item 1, Customer 1, etc.). Replace them with your own details when using the live system.',
    tocTitle: 'End-to-End Flow Covered',
    sections: [
      {
        heading: '1. Create Company & Initial Bank Setup',
        intro: 'On the Login screen, click "Create Company / Sign Up". Every new company starts with a clean 0.00 opening balance.',
        bullets: [
          'Company Name: <Your Company Name>  |  Code: <DEMO01>  |  Country: India / Canada / USA',
          'Currency & Tax Regime: INR (GST — CGST/SGST/IGST) or CAD/USD (HST / VAT)',
          'Admin Login ID: <admin_demo>  |  Password: <Your Strong Password (min 10 chars)>',
          'Operating Bank (1000): <Your Operating Bank Name>, A/C: <Your Account No.>, IFSC: <Your IFSC>, UPI: <yourname@upi> — visible on Invoices with live offline QR code.',
          'Restricted Reserve Bank (1005): <Your Reserve Bank Name> — visible strictly to ADMIN / OWNER / CA (hidden from Accountant & Staff).',
          'Financial Year Lock: Lock closed periods under Settings so posted vouchers cannot be altered.',
        ],
      },
      {
        heading: '2. Users, Roles & Cost-Centre Lock',
        intro: 'Open "Users Management & RBAC" → "+ Create Sub-User". User IDs auto-prefix by role and unit.',
        table: {
          headers: ['Role', 'Example User ID', 'Cost Centre', 'What This Role Can Do'],
          rows: [
            ['ADMIN / OWNER', 'admin_demo', 'ALL (HO / Trading / Factory)', 'Full control: 17/17 modules, Banks, FY Lock, Users, Backup/Restore, Capital/Assets.'],
            ['STAFF (Factory)', 'factory_staff_1', 'Locked: FACTORY', 'Creates Purchase/Production drafts (TMP-*). Cannot see bank balances or approve drafts.'],
            ['STAFF (Trading)', 'sales_staff_1', 'Locked: TRADING', 'Creates Proforma & FIFO Sales drafts (TMP-INV-*). Cannot see bank balances or approve.'],
            ['ACCOUNTANT', 'accountant_1', 'ALL Units', 'Creates Payments, Payroll, Expenses; views Operating Bank only (1005 hidden).'],
            ['MANAGER / GM / CEO', 'manager_1', 'ALL Units', 'Approves drafts up to configured Approval Limit Matrix (e.g. ₹25,000 / ₹1,00,000).'],
            ['CA (Auditor)', 'ca_1', 'ALL Units', 'Views full reports, Audit Trail, GST Register, and both banks (1000 & 1005).'],
          ],
        },
      },
      {
        heading: '3. Core Rule: Maker-Checker & Single Unified GL (Zero Double Entry)',
        bullets: [
          'Every operational voucher created by STAFF saves first as a TMP-* DRAFT (e.g. TMP-INV-0001, TMP-PUR-0001) with 0 GLEntry rows.',
          'Only after Checker Approval (ACCOUNTANT / MANAGER / GM / CEO / CA / ADMIN within approval limit) does it atomically convert to a permanent number (#INV-0001, #PUR-0001) and post exact Dr == Cr GL rows.',
          'Re-approving a POSTED or REJECTED voucher is blocked to prevent duplicate GL entries.',
          'Posted vouchers cannot be edited or deleted directly — use a Credit/Debit Note or reversal entry instead.',
        ],
      },
      {
        heading: '4. Step-by-Step Masters Setup (Demo Examples)',
        table: {
          headers: ['Master', 'Sample Entry', 'Key Fields to Enter'],
          rows: [
            ['Customer (Debtor)', 'Customer 1', 'GST Category, GSTIN (<24XXXXX1234X1Z5>), City, 10-digit Phone (+91/+1), Address.'],
            ['Supplier (Creditor)', 'Supplier 1', 'GST Category, GSTIN (<24YYYYY5678Y1Z2>), City, 10-digit Phone, Address.'],
            ['Employee Directory', 'Employee 1', 'Full Name, Phone, Assigned Unit (HO/TRADING/FACTORY), Designation, Salary Type.'],
            ['Stock Item (RM)', 'Item 1 (RM-001)', 'Primary Unit: Kg, Alt Unit: Bag (Factor: 25/50/60), HSN Code, GST %, Purchase Rate.'],
            ['Stock Item (RM)', 'Item 2 (RM-002)', 'Primary Unit: Nos/Pcs, HSN Code (auto-suggest chip available), GST %, Specs.'],
            ['Stock Item (FG)', 'Finished Item 1 (FG-001)', 'Category: Finished Goods, Primary Unit: Nos, Selling Rate, HSN Code, GST %.'],
          ],
        },
      },
      {
        heading: '5. Complete Worked Example (Full Accounting Cycle — Dr == Cr)',
        intro: 'Follow steps 1 → 8 in order to test every single module end-to-end with sample figures:',
        table: {
          headers: ['Step', 'Module & Action', 'Voucher #', 'Accounting Effect (Sample ₹)'],
          rows: [
            ['Step 1', 'Partner Capital Contribution (Admin)', '#CAP-0001', 'DR Operating Bank (1000) ₹10,00,000 / CR Partner Capital (3000) ₹10,00,000'],
            ['Step 2', 'Fixed Asset Purchase (Machine 1)', '#AST-0001', 'DR Fixed Assets (1500) ₹2,00,000 / CR Operating Bank (1000) ₹2,00,000'],
            ['Step 3', 'Buy Item 1 (LOT-001: 100 Kg @ ₹100 + 18% GST)', 'TMP-PUR-0001 → #PUR-0001', 'DR Inventory (1200) ₹10,000 + DR Input GST (1310/1320) ₹1,800 / CR AP (2100) ₹11,800'],
            ['Step 4', 'Factory BOM → Produce 10 Nos Finished Item 1', 'MFG-0001 → FG Lot', 'Consumes 50 Kg from LOT-001 (₹5,000) → Creates Finished Lot FG-LOT-001 (10 Nos).'],
            ['Step 5', 'Proforma → Factory Dispatch LR → FIFO Sale (5 Nos @ ₹1,000 + 18% GST)', 'PI-0001 → TMP-INV-0001 → #INV-0001', 'DR AR (1100) ₹5,900 / CR Sales (4000) ₹5,000 + CR Output GST (2210/2220) ₹900; COGS DR 5300 / CR 1200.'],
            ['Step 6', 'Sales Return / Credit Note (1 No back to FG-LOT-001)', 'TMP-RET-0001 → #RET-0001', 'Reverses ₹1,180 AR, ₹1,000 Sales, ₹180 Output GST & restores 1 No to FG-LOT-001.'],
            ['Step 7', 'Bank → Cash Contra + Petty Cash + Salary (PF/TDS → 2300)', '#CWD-0001 / #PCR-0001 / #SAL-0001', 'Contra moves ₹50,000 Bank→Cash. Salary DR 5200 / CR Cash/Bank + CR 2300 Statutory Payable.'],
            ['Step 8', 'Customer Receipt + Vendor Payment + Bank Reco (UTR)', '#REC-0001 / #PAY-0001', 'Clears AR/AP via Operating Bank (1000); enter UTR/Cheque # & Cleared Date to reconcile.'],
          ],
        },
      },
      {
        heading: '6. Reports, Print Suite, Monthly Stock Check & Backup',
        bullets: [
          'Reports: Profit & Loss (full account-wise), Balance Sheet, Cost-Centre P&L (HO / Trading / Factory), GST/HST Register (with signed RET reversals), and Trial Balance (always locked at Dr == Cr).',
          'Print Suite: Tax Invoice, Proforma Invoice (with Bank Details & offline UPI QR), Credit/Debit Note, A4 3-per-page Payslips (Amount in Words), and Ledger Statements with dynamic PDF filenames.',
          'Monthly Stock Statement (Stock Master): Choose any Month (YYYY-MM) to view Opening + Inward (+) − Despatch (−) = Book Closing, enter Physical Count, check Variance, and Print A4 or Download CSV.',
          'Backup & Restore (Company Gateway): Export full JSON backup (includes Proformas, Bank/UPI QR details, Masters, Lots, Vouchers, Audit Trail) and verify Dr == Cr on restore.',
          'Audit Trail: Every login-side profile update, draft creation, approval, rejection, dispatch LR update, bank change, and restore is logged with timestamp and actor.',
        ],
      },
      {
        heading: '7. Quick Security Reminder',
        bullets: [
          'Never share your real password on WhatsApp/Email; use strong passwords (10+ characters).',
          'Use "My Profile & Password" in the top-right user menu to update your profile or password safely.',
          'Keep Financial Year Lock enabled after CA closes each year.',
        ],
      },
    ],
    footerNote: 'UnitBiz ERP · Generic Demo Documentation (Replace all <placeholder> values with your own business data.)',
  },

  gu: {
    langLabel: 'ગુજરાતી',
    fileTag: 'GU',
    title: 'UnitBiz ERP — સંપૂર્ણ યુઝર ગાઈડ અને ડેમો વર્કફ્લો',
    subtitle: 'Company Create થી Trial Balance (Dr == Cr) સુધી · ફક્ત Demo ઉદાહરણ સાથે',
    demoBanner: 'ખાસ નોંધ: નીચેના બધા નામ, આઈટમ, બેંક વિગત અને આંકડા ફક્ત ઉદાહરણ (Demo) માટે છે (<તમારી કંપનીનું નામ>, <તમારી બેંકનું નામ>, Item 1, Customer 1 વગેરે). અસલી કામ વખતે તમારી પોતાની સાચી વિગતો ભરવી.',
    tocTitle: 'આ ગાઈડમાં કવર કરેલો સંપૂર્ણ ફ્લો',
    sections: [
      {
        heading: '1. નવી કંપની બનાવવી (Create Company) અને બેંક સેટઅપ',
        intro: 'Login પેજ પર "Create Company / Sign Up" પર ક્લિક કરો. દરેક નવી કંપની 0.00 ઓપનિંગ બેલેન્સથી શરૂ થાય છે.',
        bullets: [
          'Company Name: <તમારી કંપનીનું નામ>  |  Code: <DEMO01>  |  Country: India / Canada / USA',
          'Currency & Tax: INR (GST — CGST/SGST/IGST) અથવા CAD/USD (HST / VAT)',
          'Admin ID: <admin_demo>  |  Password: <તમારો મજબૂત પાસવર્ડ (ઓછામાં ઓછા 10 અક્ષર)>',
          'Operating Bank (1000): <તમારી બેંકનું નામ>, A/C: <તમારો એકાઉન્ટ નંબર>, IFSC: <IFSC કોડ>, UPI: <yourname@upi> — આ વિગત Invoice પર ઓફલાઈન QR કોડ સાથે દેખાશે.',
          'Restricted Reserve Bank (1005): <રિઝર્વ બેંકનું નામ> — ફક્ત ADMIN / OWNER / CA ને જ દેખાશે (Accountant અને Staff થી છુપાયેલી).',
          'Financial Year Lock: વર્ષનો હિસાબ પૂરો થાય એટલે Settings માંથી Period Lock કરી દો.',
        ],
      },
      {
        heading: '2. યુઝર્સ, રોલ અને કોસ્ટ-સેન્ટર લોક',
        intro: '"Users Management & RBAC" → "+ Create Sub-User" માંથી નવા યુઝર બનાવો (Role મુજબ ID આપમેળે પ્રીફિક્સ થશે).',
        table: {
          headers: ['રોલ (Role)', 'ઉદાહરણ User ID', 'Cost Centre', 'શું કામ કરી શકે?'],
          rows: [
            ['ADMIN / OWNER', 'admin_demo', 'ALL', 'પૂરો કંટ્રોલ: 17/17 મોડ્યુલ, બેંક સેટિંગ્સ, FY Lock, Users, Backup/Restore, Capital/Assets.'],
            ['STAFF (Factory)', 'factory_staff_1', 'Locked: FACTORY', 'Purchase / Production ડ્રાફ્ટ (TMP-*) બનાવે. બેંક બેલેન્સ ન દેખાય અને જાતે approve ન કરી શકે.'],
            ['STAFF (Trading)', 'sales_staff_1', 'Locked: TRADING', 'Proforma અને FIFO Sales ડ્રાફ્ટ (TMP-INV-*) બનાવે. બેંક બેલેન્સ ન દેખાય.'],
            ['ACCOUNTANT', 'accountant_1', 'ALL', 'Payment, Salary, Expense એન્ટ્રી કરે; ફક્ત Operating Bank (1000) જ દેખાય.'],
            ['MANAGER / GM / CEO', 'manager_1', 'ALL', 'Approval Limit Matrix મુજબ ડ્રાફ્ટ Approve કરે (દા.ત. ₹25,000 / ₹1,00,000).'],
            ['CA (Auditor)', 'ca_1', 'ALL', 'બધા રિપોર્ટ્સ, Audit Trail, GST Register અને બંને બેંક (1000 & 1005) જોઈ શકે.'],
          ],
        },
      },
      {
        heading: '3. મુખ્ય નિયમ: Maker-Checker અને Single Unified GL (Zero Double Entry)',
        bullets: [
          'STAFF જે પણ વાઉચર બનાવે તે પહેલા TMP-* DRAFT તરીકે સેવ થાય (જેમ કે TMP-INV-0001) — ત્યારે 0 GL એન્ટ્રી પડે છે.',
          'Approve થયા પછી જ તે કાયમી નંબર (#INV-0001, #PUR-0001) બને છે અને ચોક્કસ Dr == Cr GL એન્ટ્રી પડે છે.',
          'એકવાર POSTED કે REJECTED થયેલો વાઉચર ફરી approve નહીં થાય (ડબલ એન્ટ્રી બ્લોક).',
          'POSTED વાઉચર સીધો Edit કે Delete નહીં થાય — તેના માટે Credit/Debit Note અથવા Reversal વાપરવું.',
        ],
      },
      {
        heading: '4. માસ્ટર્સ એન્ટ્રી (Demo ઉદાહરણ)',
        table: {
          headers: ['માસ્ટર', 'ઉદાહરણ નામ', 'ભરવાની મુખ્ય વિગત'],
          rows: [
            ['Customer (Debtor)', 'Customer 1', 'GST Category, GSTIN (<24XXXXX1234X1Z5>), City, 10-digit Phone (+91/+1), Address.'],
            ['Supplier (Creditor)', 'Supplier 1', 'GST Category, GSTIN (<24YYYYY5678Y1Z2>), City, 10-digit Phone, Address.'],
            ['Employee List', 'Employee 1', 'પૂરું નામ, Phone, Unit (HO/TRADING/FACTORY), હોદ્દો, Salary Type.'],
            ['Stock Item (RM)', 'Item 1 (RM-001)', 'Primary Unit: Kg, Alt Unit: Bag (Factor: 25/50/60), HSN Code, GST %, ખરીદ દર.'],
            ['Stock Item (RM)', 'Item 2 (RM-002)', 'Primary Unit: Nos/Pcs, HSN Code (Auto-Suggest ઉપલબ્ધ), GST %.'],
            ['Stock Item (FG)', 'Finished Item 1 (FG-001)', 'Category: Finished Goods, Primary Unit: Nos, વેચાણ દર, HSN, GST %.'],
          ],
        },
      },
      {
        heading: '5. સંપૂર્ણ ડેમો વર્કફ્લો (Step 1 થી 8 — Dr == Cr)',
        intro: 'નીચેના 8 સ્ટેપથી તમે આખું ERP ટેસ્ટ કરી શકો છો:',
        table: {
          headers: ['સ્ટેપ', 'મોડ્યુલ અને કામ', 'વાઉચર નંબર', 'હિસાબની અસર (ઉદાહરણ ₹)'],
          rows: [
            ['Step 1', 'Partner Capital ઉમેરો (Admin)', '#CAP-0001', 'DR Bank (1000) ₹10,00,000 / CR Partner Capital (3000) ₹10,00,000'],
            ['Step 2', 'Fixed Asset ખરીદી (Machine 1)', '#AST-0001', 'DR Fixed Assets (1500) ₹2,00,000 / CR Bank (1000) ₹2,00,000'],
            ['Step 3', 'Item 1 ખરીદી (LOT-001: 100 Kg @ ₹100 + 18% GST)', 'TMP-PUR-0001 → #PUR-0001', 'DR Inventory ₹10,000 + DR Input GST ₹1,800 / CR AP ₹11,800'],
            ['Step 4', 'Factory BOM → 10 Nos Finished Item 1 બનાવો', 'MFG-0001 → FG Lot', 'LOT-001 માંથી 50 Kg (₹5,000) વાપરીને FG-LOT-001 (10 Nos) બનશે.'],
            ['Step 5', 'Proforma → Factory Dispatch LR → FIFO વેચાણ (5 Nos)', 'PI-0001 → TMP-INV-0001 → #INV-0001', 'DR AR ₹5,900 / CR Sales ₹5,000 + CR Output GST ₹900; COGS DR 5300 / CR 1200.'],
            ['Step 6', 'Sales Return / Credit Note (1 No પાછો)', 'TMP-RET-0001 → #RET-0001', '₹1,180 AR રિવર્સ અને 1 No પાછો FG-LOT-001 માં ઉમેરાશે.'],
            ['Step 7', 'Bank→Cash Contra + Petty Cash + Salary (PF/TDS → 2300)', '#CWD-0001 / #PCR-0001 / #SAL-0001', '₹50,000 Cash Counter માં આવશે; પગારનો PF/TDS અલગ 2300 માં જશે (GST 2200 માં નહીં).'],
            ['Step 8', 'Customer Receipt + Vendor Payment + Bank Reco (UTR)', '#REC-0001 / #PAY-0001', 'UTR / Cheque નંબર અને Cleared Date નાખી બેંક મેળવી લો.'],
          ],
        },
      },
      {
        heading: '6. રિપોર્ટ્સ, પ્રિન્ટ, મહિનાનો સ્ટોક અને બેકઅપ',
        bullets: [
          'રિપોર્ટ્સ: P&L, Balance Sheet, Cost-Centre P&L (HO / Trading / Factory), GST Register અને Trial Balance (Dr == Cr લોક).',
          'પ્રિન્ટ સૂટ: Tax Invoice, Proforma (Bank Details + UPI QR સાથે), Return Note, A4 3-per-page Payslips અને Ledger Statements.',
          'Monthly Stock Statement: કોઈપણ મહિનાનો Opening + Inward (+) − Despatch (−) = Book Closing + Physical Count & Variance (Print / CSV).',
          'Backup & Restore: Proforma અને Bank/UPI QR સહિતનો પૂરો JSON બેકઅપ ડાઉનલોડ અને Restore કરી શકાય છે.',
          'Audit Trail: દરેક મહત્વની ક્રિયા સમય અને યુઝરના નામ સાથે નોંધાય છે.',
        ],
      },
    ],
    footerNote: 'UnitBiz ERP · ફક્ત Demo ગાઈડ (બધા <placeholder> ની જગ્યાએ તમારી સાચી વિગતો ભરવી.)',
  },

  hi: {
    langLabel: 'हिन्दी',
    fileTag: 'HI',
    title: 'UnitBiz ERP — संपूर्ण यूज़र गाइड और डेमो वर्कफ़्लो',
    subtitle: 'Company Create से Trial Balance (Dr == Cr) तक · केवल Demo उदाहरण',
    demoBanner: 'महत्वपूर्ण सूचना: नीचे दिए गए सभी नाम, आइटम, बैंक विवरण और आंकड़े केवल उदाहरण (Demo) हैं (<आपकी कंपनी का नाम>, <आपके बैंक का नाम>, Item 1, Customer 1 आदि)। असली उपयोग में अपनी सही जानकारी भरें।',
    tocTitle: 'इस गाइड में शामिल पूरा वर्कफ़्लो',
    sections: [
      {
        heading: '1. नई कंपनी बनाएं (Create Company) और बैंक सेटअप',
        intro: 'Login पेज पर "Create Company / Sign Up" पर क्लिक करें। हर नई कंपनी 0.00 ओपनिंग बैलेंस से शुरू होती है।',
        bullets: [
          'Company Name: <आपकी कंपनी का नाम>  |  Code: <DEMO01>  |  Country: India / Canada / USA',
          'Currency & Tax: INR (GST — CGST/SGST/IGST) या CAD/USD (HST / VAT)',
          'Admin ID: <admin_demo>  |  Password: <आपका मजबूत पासवर्ड (कम से कम 10 अक्षर)>',
          'Operating Bank (1000): <बैंक का नाम>, A/C: <खाता संख्या>, IFSC: <IFSC कोड>, UPI: <yourname@upi> — Invoice पर ऑफलाइन QR कोड के साथ दिखेगा।',
          'Restricted Reserve Bank (1005): <रिज़र्व बैंक का नाम> — केवल ADMIN / OWNER / CA के लिए।',
          'Financial Year Lock: वर्ष बंद होने पर Settings से Period Lock चालू रखें।',
        ],
      },
      {
        heading: '2. यूज़र्स, रोल और कॉस्ट-सेंटर लॉक',
        table: {
          headers: ['रोल (Role)', 'उदाहरण User ID', 'Cost Centre', 'क्या कर सकता है?'],
          rows: [
            ['ADMIN / OWNER', 'admin_demo', 'ALL', 'पूरा नियंत्रण: 17/17 मॉड्यूल, बैंक, FY Lock, Users, Backup/Restore, Capital/Assets.'],
            ['STAFF (Factory)', 'factory_staff_1', 'Locked: FACTORY', 'Purchase / Production ड्राफ्ट (TMP-*) बनाता है। बैंक बैलेंस नहीं दिखता।'],
            ['STAFF (Trading)', 'sales_staff_1', 'Locked: TRADING', 'Proforma और FIFO Sales ड्राफ्ट (TMP-INV-*) बनाता है।'],
            ['ACCOUNTANT', 'accountant_1', 'ALL', 'Payment, Salary, Expense एंट्री; केवल Operating Bank (1000) दिखता है।'],
            ['MANAGER / GM / CEO', 'manager_1', 'ALL', 'Approval Limit Matrix के अनुसार ड्राफ्ट Approve करता है।'],
            ['CA (Auditor)', 'ca_1', 'ALL', 'सभी रिपोर्ट्स, Audit Trail, GST Register और दोनों बैंक (1000 & 1005) देख सकता है।'],
          ],
        },
      },
      {
        heading: '3. मुख्य नियम: Maker-Checker और Single Unified GL',
        bullets: [
          'STAFF द्वारा बनाया गया हर वाउचर पहले TMP-* DRAFT के रूप में सेव होता है (0 GL एंट्री)।',
          'Approve होने पर ही यह स्थायी नंबर (#INV-0001, #PUR-0001) बनकर Dr == Cr GL में पोस्ट होता है।',
          'POSTED या REJECTED वाउचर दोबारा approve नहीं हो सकता (डबल एंट्री ब्लॉक)।',
          'POSTED वाउचर सीधे Edit/Delete नहीं होता — Credit/Debit Note या Reversal उपयोग करें।',
        ],
      },
      {
        heading: '4. मास्टर्स उदाहरण (Demo)',
        table: {
          headers: ['मास्टर', 'उदाहरण', 'मुख्य जानकारी'],
          rows: [
            ['Customer (Debtor)', 'Customer 1', 'GST Category, GSTIN (<24XXXXX1234X1Z5>), City, 10-digit Phone, Address.'],
            ['Supplier (Creditor)', 'Supplier 1', 'GST Category, GSTIN (<24YYYYY5678Y1Z2>), City, 10-digit Phone, Address.'],
            ['Employee List', 'Employee 1', 'पूरा नाम, Phone, Unit (HO/TRADING/FACTORY), पद, Salary Type.'],
            ['Stock Item (RM)', 'Item 1 (RM-001)', 'Primary Unit: Kg, Alt Unit: Bag (25/50/60), HSN Code, GST %, खरीद दर।'],
            ['Stock Item (FG)', 'Finished Item 1 (FG-001)', 'Category: Finished Goods, Unit: Nos, बिक्री दर, HSN, GST %.'],
          ],
        },
      },
      {
        heading: '5. पूरा डेमो वर्कफ़्लो (Step 1 से 8 — Dr == Cr)',
        table: {
          headers: ['स्टेप', 'मॉड्यूल और कार्य', 'वाउचर #', 'लेखा प्रभाव (उदाहरण ₹)'],
          rows: [
            ['Step 1', 'Partner Capital (Admin)', '#CAP-0001', 'DR Bank (1000) ₹10,00,000 / CR Partner Capital (3000) ₹10,00,000'],
            ['Step 2', 'Fixed Asset खरीद (Machine 1)', '#AST-0001', 'DR Fixed Assets (1500) ₹2,00,000 / CR Bank (1000) ₹2,00,000'],
            ['Step 3', 'Item 1 खरीद (LOT-001: 100 Kg @ ₹100 + 18% GST)', 'TMP-PUR-0001 → #PUR-0001', 'DR Inventory ₹10,000 + DR Input GST ₹1,800 / CR AP ₹11,800'],
            ['Step 4', 'Factory BOM → 10 Nos Finished Item 1 बनाएं', 'MFG-0001 → FG Lot', 'LOT-001 से 50 Kg उपयोग करके FG-LOT-001 (10 Nos) बनेगा।'],
            ['Step 5', 'Proforma → Dispatch LR → FIFO Sale (5 Nos)', 'PI-0001 → TMP-INV-0001 → #INV-0001', 'DR AR ₹5,900 / CR Sales ₹5,000 + CR Output GST ₹900; COGS DR 5300 / CR 1200.'],
            ['Step 6', 'Sales Return / Credit Note (1 No वापस)', 'TMP-RET-0001 → #RET-0001', '₹1,180 AR रिवर्स और 1 No वापस FG-LOT-001 में जुड़ेगा।'],
            ['Step 7', 'Bank→Cash Contra + Petty Cash + Salary (PF/TDS → 2300)', '#CWD-0001 / #PCR-0001 / #SAL-0001', '₹50,000 कैश काउंटर में आएगा; PF/TDS अलग 2300 खाते में जाएगा।'],
            ['Step 8', 'Customer Receipt + Vendor Payment + Bank Reco (UTR)', '#REC-0001 / #PAY-0001', 'UTR / Cheque # और Cleared Date डालकर बैंक मिलान करें।'],
          ],
        },
      },
      {
        heading: '6. रिपोर्ट्स, प्रिंट, मासिक स्टॉक और बैकअप',
        bullets: [
          'रिपोर्ट्स: P&L, Balance Sheet, Cost-Centre P&L (HO / Trading / Factory), GST Register और Trial Balance (Dr == Cr)।',
          'प्रिंट सूट: Tax Invoice, Proforma (Bank Details + UPI QR), Return Note, A4 3-per-page Payslips और Ledger Statements।',
          'Monthly Stock Statement: Opening + Inward (+) − Despatch (−) = Book Closing + Physical Count & Variance (Print / CSV)।',
          'Backup & Restore: Proforma और Bank/UPI QR सहित पूरा JSON बैकअप व Restore।',
        ],
      },
    ],
    footerNote: 'UnitBiz ERP · केवल Demo गाइड (सभी <placeholder> के स्थान पर अपना वास्तविक डेटा भरें।)',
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
    return `<section class="sec"><h2>${escHtml(sec.heading)}</h2>${sec.intro ? `<p class="intro">${escHtml(sec.intro)}</p>` : ''}${bullets}${table}</section>`;
  }).join('');

  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8" />
  <title>UnitBiz_ERP_User_Guide_${g.fileTag}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      font-family: "Segoe UI", "Noto Sans Gujarati", "Noto Sans Devanagari", Arial, sans-serif;
      color: #0f172a; margin: 0; padding: 18px; line-height: 1.5; font-size: 12.5px; background: #fff;
    }
    .toolbar {
      display: flex; justify-content: flex-end; gap: 8px; margin-bottom: 12px;
    }
    .toolbar button {
      background: #0f172a; color: #fff; border: none; border-radius: 7px; padding: 8px 14px;
      font-weight: 700; cursor: pointer; font-size: 12.5px;
    }
    .toolbar button.sec-btn { background: #e2e8f0; color: #0f172a; }
    .hero {
      background: linear-gradient(125deg, #0f172a, #1e293b); color: #fff;
      padding: 16px 20px; border-radius: 10px; margin-bottom: 14px;
    }
    .hero h1 { margin: 0 0 4px; font-size: 20px; }
    .hero p { margin: 0; font-size: 12.5px; color: #cbd5e1; }
    .banner {
      background: #fffbeb; border: 1.5px solid #fcd34d; color: #92400e;
      padding: 9px 12px; border-radius: 8px; font-size: 11.5px; font-weight: 600; margin-bottom: 14px;
    }
    .sec {
      border: 1px solid #cbd5e1; border-radius: 9px; padding: 12px 14px;
      margin-bottom: 12px; page-break-inside: avoid;
    }
    .sec h2 { margin: 0 0 6px; font-size: 14.5px; color: #0f172a; border-bottom: 1.5px solid #e2e8f0; padding-bottom: 5px; }
    .intro { margin: 0 0 6px; color: #334155; font-size: 12px; }
    ul { margin: 4px 0 0; padding-left: 18px; }
    li { margin-bottom: 4px; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 11.5px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; font-weight: 700; font-size: 11px; text-transform: uppercase; }
    .ftr { margin-top: 16px; text-align: center; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 8px; }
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
            <p className="eyebrow">DEMO &amp; TRAINING MANUAL</p>
            <h2 id="guide-modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <BookOpen size={20} /> User Guide &amp; Demo Flow
            </h2>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <p className="muted" style={{ marginTop: 0, fontSize: '13px' }}>
          Step-by-step workflow from Company Creation to Trial Balance (Dr == Cr) using generic demo placeholders only.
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
            <Eye size={16} /> View Guide ({GUIDES[lang].langLabel})
          </button>
          <button type="button" className="button primary full" onClick={() => openGuide(true)}>
            <Download size={16} /> Download / Print PDF ({GUIDES[lang].langLabel})
          </button>
        </div>
      </section>
    </div>
  );
}
