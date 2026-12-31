import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowDownCircle, CheckCircle, Landmark, Plus, Printer, Send, Users, Wallet, X, XCircle,
} from 'lucide-react';
import { request } from './api';
import { PaymentVoucherPrint, PayslipPrint } from './PrintSuite';
import type { PayslipPrintData } from './PrintSuite';
import type { CompanyDetails } from './types';

const newIdemKey = () => (typeof crypto !== 'undefined' && crypto.randomUUID
  ? crypto.randomUUID()
  : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

const today = () => new Date().toISOString().slice(0, 10);

interface PanelProps {
  company: CompanyDetails;
  costCentres: CompanyDetails['cost_centres'];
  costCentre: string;
  staffLocked: boolean;
  onCostCentre: (value: string) => void;
  onMessage: (value: string) => void;
  onRefresh: () => Promise<void>;
  canPay: boolean;
}

interface PayrollRegionPreset {
  id: string;
  label: string;
  ded1Label: string;
  ded1Pct: number;
  ded2Label: string;
  ded2Fixed: number;
  ded2Threshold: number;
  taxPct: number;
  ded3Label: string;
  ded3Pct: number;
  ded3Ceiling: number;
  vacationPayPct: number;
}

const PAYROLL_REGIONS: PayrollRegionPreset[] = [
  { id: 'IN_GJ', label: 'India - Gujarat (PF 12%, ESI 0.75%, PT ₹200)', ded1Label: 'PF', ded1Pct: 12, ded2Label: 'PT', ded2Fixed: 200, ded2Threshold: 12000, taxPct: 0, ded3Label: 'ESI', ded3Pct: 0.75, ded3Ceiling: 21000, vacationPayPct: 0 },
  { id: 'IN_MH', label: 'India - Maharashtra (PF 12%, ESI 0.75%, MH PT)', ded1Label: 'PF', ded1Pct: 12, ded2Label: 'PT', ded2Fixed: 200, ded2Threshold: 10000, taxPct: 0, ded3Label: 'ESI', ded3Pct: 0.75, ded3Ceiling: 21000, vacationPayPct: 0 },
  { id: 'IN_OTHER', label: 'India - Karnataka / TN / Other States', ded1Label: 'PF', ded1Pct: 12, ded2Label: 'PT', ded2Fixed: 200, ded2Threshold: 15000, taxPct: 0, ded3Label: 'ESI', ded3Pct: 0.75, ded3Ceiling: 21000, vacationPayPct: 0 },
  { id: 'CA_ON', label: 'Canada - Ontario (CPP 5.95%, EI 1.66%, Tax 8%, 4% Vac)', ded1Label: 'CPP', ded1Pct: 5.95, ded2Label: 'Income Tax', ded2Fixed: 0, ded2Threshold: 0, taxPct: 8, ded3Label: 'EI', ded3Pct: 1.66, ded3Ceiling: 0, vacationPayPct: 4 },
  { id: 'CA_BC', label: 'Canada - BC / Alberta / Other Provinces', ded1Label: 'CPP', ded1Pct: 5.95, ded2Label: 'Income Tax', ded2Fixed: 0, ded2Threshold: 0, taxPct: 8, ded3Label: 'EI', ded3Pct: 1.66, ded3Ceiling: 0, vacationPayPct: 4 },
  { id: 'CUSTOM', label: 'Custom / Global / Tax-Free (USA, UAE, Any)', ded1Label: 'Tax / Social 1', ded1Pct: 0, ded2Label: 'Local Tax 2', ded2Fixed: 0, ded2Threshold: 0, taxPct: 0, ded3Label: 'Insurance / Ded 3', ded3Pct: 0, ded3Ceiling: 0, vacationPayPct: 0 },
];

const EXPENSE_CATEGORIES = [
  'Worker / Staff Salary Advance',
  'Machine Maintenance & Spare Parts',
  'Electricity, Gas & Utility Bills',
  'Transport, Freight & Loading',
  'Tea, Snacks & Office Welfare',
  'Stationery, Printing & Internet',
  'Factory Consumables & Tools',
  'Other Operating Expense',
];

type Party = { id: number; party_type: string; name: string; email: string; phone: string; tax_id: string; city?: string; address?: string };
type UnitBalance = { cost_centre_id: number; code: string; name: string; cash_in: string; cash_spent: string; available_cash: string };
type BankAccountBalance = { code: string; name: string; balance: string; is_restricted?: boolean };
type TreasuryTxn = {
  id: number; number: string; date: string; status: 'DRAFT' | 'POSTED' | 'REJECTED';
  cost_centre: string; cost_centre_name: string; treasury_kind: string; expense_head: string;
  payee: string; payment_mode: string; direction: 'PLUS' | 'MINUS'; amount: string;
  narration: string; created_by: string; approved_by: string;
};
type TreasuryResponse = {
  unit_balances: UnitBalance[];
  bank_accounts: BankAccountBalance[];
  operating_bank_choices?: { code: string; name: string }[];
  worker_advances: Record<string, string>;
  transactions: TreasuryTxn[];
};
type PayrollRun = {
  id: number; period_start: string; period_end: string; cost_centre: string; cost_centre_name?: string;
  title?: string; created_by?: string; status: string; bank_sum?: string; cash_sum?: string;
  workers: {
    id: number; worker: string; worker_id: number; gross: string; tax: string; other_cuts: string;
    net: string; voucher: string; voucher_id: number; voucher_status: string;
    approved_by?: string; paid_date?: string; payout_mode?: string; account_details?: string;
    salary_type?: string; working_days?: string; daily_rate?: string; vacation_pay?: string;
    ded1_label?: string; pf?: string; ded2_label?: string; pt?: string; ded3_label?: string; esi?: string;
    advance_deduction?: string; other_deductions?: string;
  }[];
};

type SalaryRow = {
  worker_id: string;
  salary_type: 'MONTHLY' | 'DAILY' | 'HOURLY';
  working_days: string;
  daily_rate: string;
  gross_amount: string;
  vacation_pay: string;
  pf: string;
  pt: string;
  esi: string;
  advance_deduction: string;
  pending_advance: number;
  other_deductions: string;
  payout_mode: 'BANK' | 'UPI' | 'CASH';
  account_details: string;
};

export function TreasuryPayrollPanel(props: PanelProps) {
  const fmt = new Intl.NumberFormat(props.company.currency === 'INR' ? 'en-IN' : undefined, {
    style: 'currency', currency: props.company.currency, minimumFractionDigits: 2,
  });

  const [treasury, setTreasury] = useState<TreasuryResponse>({
    unit_balances: [], bank_accounts: [], worker_advances: {}, transactions: [],
  });
  const [workers, setWorkers] = useState<Party[]>([]);
  const [runs, setRuns] = useState<PayrollRun[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [idemKey, setIdemKey] = useState(() => newIdemKey());

  // Filters
  const [reqMonthFilter, setReqMonthFilter] = useState('ALL');
  const [reqSearch, setReqSearch] = useState('');
  const [ledgerFilter, setLedgerFilter] = useState<'ALL' | 'PLUS' | 'MINUS'>('ALL');
  const [ledgerSearch, setLedgerSearch] = useState('');

  // Popup modals for Add Employee & Employee List (filterable by Cost Centre)
  const [newWorkerName, setNewWorkerName] = useState('');
  const [newWorkerPhone, setNewWorkerPhone] = useState('');
  const [newWorkerUnit, setNewWorkerUnit] = useState(props.staffLocked ? (props.company.default_cost_centre || 'FACTORY') : 'FACTORY');
  const [newWorkerRole, setNewWorkerRole] = useState('');
  const [showAddEmpModal, setShowAddEmpModal] = useState(false);
  const [showEmpListModal, setShowEmpListModal] = useState(false);
  const [empListUnit, setEmpListUnit] = useState('ALL');

  const companyCountryLower = String(props.company.country || '').toLowerCase();
  const isIndiaCompany = companyCountryLower.includes('india') || props.company.currency === 'INR';
  const isCanadaCompany = companyCountryLower.includes('canada') || props.company.currency === 'CAD';
  const scopedPayrollRegions = PAYROLL_REGIONS.filter((reg) => {
    if (isIndiaCompany) return reg.id.startsWith('IN_');
    if (isCanadaCompany) return reg.id.startsWith('CA_');
    return !reg.id.startsWith('IN_') && !reg.id.startsWith('CA_');
  });
  const activePayrollRegions = scopedPayrollRegions.length > 0 ? scopedPayrollRegions : PAYROLL_REGIONS;

  // Print states
  const [slipsPrint, setSlipsPrint] = useState<PayslipPrintData[] | null>(null);
  const [voucherPrint, setVoucherPrint] = useState<TreasuryTxn | null>(null);

  // Active Cost Centre default
  const defaultUnitCode = props.staffLocked
    ? (props.company.default_cost_centre || props.costCentres[0]?.code || 'HO')
    : (props.costCentre === 'ALL' ? (props.costCentres[0]?.code || 'HO') : props.costCentre);

  // Modal controls
  const [activeModal, setActiveModal] = useState<null | 'SALARY' | 'EXPENSE' | 'LUMPSUM' | 'CASH_BANK' | 'SCRAP'>(null);

  // Modal 1: Salary & Wages State
  const detectDefaultRegion = () => {
    const c = String(props.company.country || '').toLowerCase();
    if (c.includes('canada')) return 'CA_ON';
    if (props.company.currency === 'INR') return 'IN_GJ';
    return 'CUSTOM';
  };
  const [salPeriodStart, setSalPeriodStart] = useState(today().slice(0, 8) + '01');
  const [salPeriodEnd, setSalPeriodEnd] = useState(today());
  const [salCentre, setSalCentre] = useState(defaultUnitCode);
  const [salBankCode, setSalBankCode] = useState('1000');
  const [salTitle, setSalTitle] = useState('');
  const [payrollRegionId, setPayrollRegionId] = useState<string>(detectDefaultRegion);
  const [ded1Label, setDed1Label] = useState('PF');
  const [pfPercent, setPfPercent] = useState('12');
  const [ded2Label, setDed2Label] = useState('PT');
  const [ptTaxPercent, setPtTaxPercent] = useState('0');
  const [ded3Label, setDed3Label] = useState('ESI');
  const [esiPercent, setEsiPercent] = useState('0.75');
  const [esiCeiling, setEsiCeiling] = useState('21000');
  const [autoPtSlab, setAutoPtSlab] = useState(true);
  const [ptFixedAmount, setPtFixedAmount] = useState('200');
  const [ptMinGross, setPtMinGross] = useState('12000');
  const [vacationPayPct, setVacationPayPct] = useState('0');

  const emptySalaryRow = (): SalaryRow => ({
    worker_id: '', salary_type: 'MONTHLY', working_days: '26', daily_rate: '', gross_amount: '',
    vacation_pay: '0', pf: '0', pt: '0', esi: '0', advance_deduction: '0', pending_advance: 0,
    other_deductions: '0', payout_mode: 'BANK', account_details: '',
  });
  const [salaryRows, setSalaryRows] = useState<SalaryRow[]>([emptySalaryRow()]);

  // Modal 2 & 3: Expense / Worker Advance & Lumpsum
  const [expCentre, setExpCentre] = useState(defaultUnitCode);
  const [expDate, setExpDate] = useState(today());
  const [expCategory, setExpCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [expPaymentMode, setExpPaymentMode] = useState<'CASH' | 'UPI' | 'BANK' | 'CHEQUE'>('CASH');
  const [expBankCode, setExpBankCode] = useState('1000');
  const [expWorkerId, setExpWorkerId] = useState('');
  const [expPayee, setExpPayee] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expNotes, setExpNotes] = useState('');

  // Modal 4: Cash & Bank Transfer
  const [cbAction, setCbAction] = useState<'BANK_WITHDRAWAL' | 'CASH_DEPOSIT' | 'BANK_TO_BANK'>('BANK_WITHDRAWAL');
  const [cbCentre, setCbCentre] = useState(defaultUnitCode);
  const [cbBankCode, setCbBankCode] = useState('1000');
  const [cbToBankCode, setCbToBankCode] = useState('1005');
  const [cbDate, setCbDate] = useState(today());
  const [cbAmount, setCbAmount] = useState('');
  const [cbRemarks, setCbRemarks] = useState('');

  // Modal 5: Scrap Cash (+)
  const [scrapCentre, setScrapCentre] = useState(defaultUnitCode);
  const [scrapDate, setScrapDate] = useState(today());
  const [scrapBuyer, setScrapBuyer] = useState('');
  const [scrapAmount, setScrapAmount] = useState('');
  const [scrapDesc, setScrapDesc] = useState('');

  const isStaff = props.staffLocked || props.company.role === 'STAFF';
  const fallbackBankChoices: BankAccountBalance[] = (
    treasury.operating_bank_choices && treasury.operating_bank_choices.length > 0
      ? treasury.operating_bank_choices
      : props.company.accounts.filter((a) => a.is_cash_or_bank && a.code !== '1010' && !a.is_restricted)
  ).map((a) => ({ code: a.code, name: a.name, balance: '', is_restricted: false }));
  const bankOptions: BankAccountBalance[] = treasury.bank_accounts.length > 0
    ? treasury.bank_accounts
    : fallbackBankChoices;

  const refresh = async () => {
    const [trData, workerRows, payrollRows] = await Promise.all([
      request<TreasuryResponse>(`/companies/${props.company.id}/treasury/`),
      request<Party[]>(`/companies/${props.company.id}/parties/?type=WORKER`),
      request<PayrollRun[]>(`/companies/${props.company.id}/payroll/`),
    ]);
    setTreasury(trData);
    setWorkers(workerRows);
    setRuns(payrollRows);
    const nextChoices = trData.bank_accounts.length > 0
      ? trData.bank_accounts
      : (trData.operating_bank_choices || []);
    if (nextChoices.length > 0 && !nextChoices.some((b) => b.code === salBankCode)) {
      setSalBankCode(nextChoices[0].code);
      setExpBankCode(nextChoices[0].code);
      setCbBankCode(nextChoices[0].code);
    }
    const primaryCode = nextChoices.some((b) => b.code === cbBankCode) ? cbBankCode : nextChoices[0]?.code;
    if (nextChoices.length > 1 && (!nextChoices.some((b) => b.code === cbToBankCode) || cbToBankCode === primaryCode)) {
      const otherBank = nextChoices.find((b) => b.code !== primaryCode);
      if (otherBank) setCbToBankCode(otherBank.code);
    }
  };

  useEffect(() => {
    void refresh().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not load Treasury data.'));
  }, [props.company.id]);

  // Regional preset calculations
  const computeBaseGross = (row: SalaryRow) =>
    row.salary_type === 'DAILY' || row.salary_type === 'HOURLY'
      ? Number(row.working_days || 0) * Number(row.daily_rate || 0)
      : Number(row.gross_amount || 0);

  const applyStatutory = (
    row: SalaryRow,
    pfPct = Number(pfPercent || 0),
    esiPct = Number(esiPercent || 0),
    esiLimit = Number(esiCeiling || 0),
    usePt = autoPtSlab,
    taxPct = Number(ptTaxPercent || 0),
    vacPct = Number(vacationPayPct || 0),
    fixedPt = Number(ptFixedAmount || 0),
    ptThresh = Number(ptMinGross || 0),
  ): SalaryRow => {
    const baseGross = computeBaseGross(row);
    if (baseGross <= 0) return { ...row, vacation_pay: '0', pf: '0', pt: '0', esi: '0' };
    const vacPay = vacPct > 0 ? Number(((baseGross * vacPct) / 100).toFixed(2)) : 0;
    const totalGross = baseGross + vacPay;
    const calcPf = pfPct > 0 ? Number(((totalGross * pfPct) / 100).toFixed(2)) : 0;
    const withinCeiling = esiLimit <= 0 || totalGross <= esiLimit;
    const calcEsi = esiPct > 0 && withinCeiling ? Number(((totalGross * esiPct) / 100).toFixed(2)) : 0;
    const calcPt = taxPct > 0
      ? Number(((totalGross * taxPct) / 100).toFixed(2))
      : (usePt && totalGross > ptThresh ? fixedPt : 0);
    return {
      ...row,
      vacation_pay: String(vacPay),
      pf: String(calcPf),
      pt: String(calcPt),
      esi: String(calcEsi),
    };
  };

  const handleSelectRegion = (regionId: string) => {
    setPayrollRegionId(regionId);
    const preset = PAYROLL_REGIONS.find((r) => r.id === regionId) || PAYROLL_REGIONS[0];
    setDed1Label(preset.ded1Label);
    setPfPercent(String(preset.ded1Pct));
    setDed2Label(preset.ded2Label);
    setPtFixedAmount(String(preset.ded2Fixed));
    setPtMinGross(String(preset.ded2Threshold));
    setPtTaxPercent(String(preset.taxPct));
    setAutoPtSlab(preset.ded2Fixed > 0);
    setDed3Label(preset.ded3Label);
    setEsiPercent(String(preset.ded3Pct));
    setEsiCeiling(String(preset.ded3Ceiling));
    setVacationPayPct(String(preset.vacationPayPct));
    setSalaryRows((prev) => prev.map((r) => applyStatutory(
      r, preset.ded1Pct, preset.ded3Pct, preset.ded3Ceiling, preset.ded2Fixed > 0,
      preset.taxPct, preset.vacationPayPct, preset.ded2Fixed, preset.ded2Threshold,
    )));
  };

  const openSalaryModal = () => {
    setError('');
    setSalCentre(defaultUnitCode);
    setSalTitle(`${new Date().toLocaleString('en-US', { month: 'short', year: 'numeric' })} Worker Salary Sheet`);
    const defReg = detectDefaultRegion();
    handleSelectRegion(defReg);
    setSalaryRows([emptySalaryRow()]);
    setActiveModal('SALARY');
  };

  const handleCreateWorker = async (event: FormEvent) => {
    event.preventDefault();
    if (!newWorkerName.trim()) return;
    setBusy(true);
    setError('');
    try {
      await request(`/companies/${props.company.id}/parties/`, {
        method: 'POST',
        body: JSON.stringify({
          party_type: 'WORKER',
          name: newWorkerName.trim(),
          phone: newWorkerPhone.trim(),
          city: newWorkerUnit,
          address: newWorkerRole.trim(),
        }),
      });
      setNewWorkerName('');
      setNewWorkerPhone('');
      setNewWorkerRole('');
      await refresh();
      props.onMessage('Employee added to directory.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not add worker.');
    } finally { setBusy(false); }
  };

  const submitSalarySheet = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const cleaned = salaryRows.filter((r) => r.worker_id);
      if (cleaned.length === 0) throw new Error('Select at least one Staff / Worker.');
      const seen = new Set<string>();
      const payloadWorkers = cleaned.map((r) => {
        if (seen.has(r.worker_id)) throw new Error('A worker cannot appear twice in the same salary sheet.');
        seen.add(r.worker_id);
        const baseGross = computeBaseGross(r);
        const vacPay = Number(r.vacation_pay || 0);
        const totalGross = Number((baseGross + vacPay).toFixed(2));
        if (totalGross <= 0) throw new Error('Each worker must have a positive gross pay.');
        const pf = Number(r.pf || 0);
        const pt = Number(r.pt || 0);
        const esi = Number(r.esi || 0);
        const statutoryTax = Number((pf + pt + esi).toFixed(2));
        const advDed = Number(r.advance_deduction || 0);
        const othDed = Number(r.other_deductions || 0);
        const cuts = Number((advDed + othDed).toFixed(2));
        if (totalGross - statutoryTax - cuts < 0) throw new Error('Deductions exceed gross pay for a worker.');
        return {
          worker_id: Number(r.worker_id),
          gross_amount: totalGross.toFixed(2),
          tax_amount: statutoryTax.toFixed(2),
          other_cuts: cuts.toFixed(2),
          payout_mode: r.payout_mode,
          pay_from_account: salBankCode,
          account_details: r.account_details.trim(),
          salary_type: r.salary_type,
          working_days: r.working_days || '0',
          daily_rate: r.daily_rate || '0',
          vacation_pay: vacPay.toFixed(2),
          ded1_label: ded1Label,
          pf: pf.toFixed(2),
          ded2_label: ded2Label,
          pt: pt.toFixed(2),
          ded3_label: ded3Label,
          esi: esi.toFixed(2),
          advance_deduction: advDed.toFixed(2),
          other_deductions: othDed.toFixed(2),
        };
      });
      await request(`/companies/${props.company.id}/payroll/`, {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey },
        body: JSON.stringify({
          title: salTitle.trim(),
          period_start: salPeriodStart,
          period_end: salPeriodEnd,
          cost_centre: salCentre,
          pay_from_account: salBankCode,
          workers: payloadWorkers,
        }),
      });
      setIdemKey(newIdemKey());
      setActiveModal(null);
      await refresh();
      await props.onRefresh();
      props.onMessage('Salary Sheet saved as balanced TMP-SAL drafts (0 GL impact until approved & paid).');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save salary sheet.');
    } finally { setBusy(false); }
  };

  const submitTreasuryModal = async (
    event: FormEvent,
    action: 'COUNTER_EXPENSE' | 'WORKER_ADVANCE' | 'LUMPSUM_REQUEST' | 'BANK_WITHDRAWAL' | 'CASH_DEPOSIT' | 'BANK_TO_BANK' | 'SCRAP_INCOME',
  ) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      let body: Record<string, unknown> = {};
      if (action === 'COUNTER_EXPENSE' || action === 'WORKER_ADVANCE') {
        const isAdv = expCategory === 'Worker / Staff Salary Advance';
        const effectiveAction = isAdv ? 'WORKER_ADVANCE' : 'COUNTER_EXPENSE';
        const amt = Number(expAmount || 0);
        if (expPaymentMode === 'CASH') {
          const unitCard = treasury.unit_balances.find((u) => u.code === expCentre);
          const avail = Number(unitCard?.available_cash || 0);
          if (avail < amt) {
            throw new Error(`Insufficient ${unitCard?.name || expCentre} Cash Counter (${fmt.format(avail)}). Withdraw Cash from Bank first or switch to Bank/UPI.`);
          }
        }
        body = {
          action: effectiveAction,
          cost_centre: expCentre,
          date: expDate,
          amount: amt.toFixed(2),
          payment_mode: expPaymentMode,
          bank_account: expBankCode,
          expense_head: expCategory,
          party_id: isAdv && expWorkerId ? Number(expWorkerId) : undefined,
          payee: isAdv ? undefined : expPayee.trim(),
          narration: expNotes.trim(),
        };
      } else if (action === 'LUMPSUM_REQUEST') {
        body = {
          action: 'LUMPSUM_REQUEST',
          cost_centre: expCentre,
          date: expDate,
          amount: Number(expAmount || 0).toFixed(2),
          bank_account: expBankCode,
          expense_head: 'Monthly Lumpsum Fund Request',
          narration: expNotes.trim() || `Lumpsum Petty Cash Request for ${expCentre}`,
        };
      } else if (action === 'BANK_WITHDRAWAL' || action === 'CASH_DEPOSIT' || action === 'BANK_TO_BANK') {
        const amt = Number(cbAmount || 0);
        if (!Number.isFinite(amt) || amt <= 0) {
          throw new Error('Enter a valid positive transfer amount.');
        }
        if (cbAction === 'CASH_DEPOSIT') {
          const unitCard = treasury.unit_balances.find((u) => u.code === cbCentre);
          const avail = Number(unitCard?.available_cash || 0);
          if (avail < amt) {
            throw new Error(`Insufficient ${unitCard?.name || cbCentre} Cash Counter (${fmt.format(avail)}) to deposit back to bank.`);
          }
        }
        if (cbAction === 'BANK_TO_BANK') {
          if (bankOptions.length < 2) {
            throw new Error('At least two accessible bank accounts are required for a Bank to Bank transfer.');
          }
          if (!cbBankCode || !cbToBankCode || cbBankCode === cbToBankCode) {
            throw new Error('From Bank Account and To Deposit Bank Account must be different.');
          }
        }
        body = {
          action: cbAction,
          cost_centre: cbAction === 'BANK_TO_BANK' ? 'HO' : cbCentre,
          date: cbDate,
          amount: amt.toFixed(2),
          bank_account: cbBankCode,
          ...(cbAction === 'BANK_TO_BANK' ? { to_bank_account: cbToBankCode } : {}),
          narration: cbRemarks.trim(),
        };
      } else if (action === 'SCRAP_INCOME') {
        const scrapAmt = Number(scrapAmount || 0);
        if (!Number.isFinite(scrapAmt) || scrapAmt <= 0) {
          throw new Error('Enter a valid positive scrap cash amount.');
        }
        body = {
          action: 'SCRAP_INCOME',
          cost_centre: scrapCentre,
          date: scrapDate,
          amount: scrapAmt.toFixed(2),
          payee: scrapBuyer.trim(),
          narration: scrapDesc.trim() || `Scrap Cash from ${scrapBuyer.trim() || 'Buyer'}`,
        };
      }

      const res = await request<{ number: string }>(`/companies/${props.company.id}/treasury/`, {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey },
        body: JSON.stringify(body),
      });
      setIdemKey(newIdemKey());
      setActiveModal(null);
      setExpAmount('');
      setExpNotes('');
      setExpPayee('');
      setExpWorkerId('');
      setCbAmount('');
      setCbRemarks('');
      setScrapAmount('');
      setScrapBuyer('');
      setScrapDesc('');
      await refresh();
      await props.onRefresh();
      props.onMessage(`Saved draft ${res.number} (pending Maker-Checker approval).`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save treasury draft.');
    } finally { setBusy(false); }
  };

  const payRun = async (run: PayrollRun, lineIds?: number[]) => {
    setBusy(true);
    setError('');
    try {
      await request(`/companies/${props.company.id}/payroll/${run.id}/pay/`, {
        method: 'POST',
        body: JSON.stringify(lineIds ? { line_ids: lineIds } : {}),
      });
      await refresh();
      await props.onRefresh();
      props.onMessage('Salary voucher(s) approved & posted cleanly against verified live Cash / Bank balances.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Salary payout blocked.');
    } finally { setBusy(false); }
  };

  const approveDraft = async (voucherId: number) => {
    setBusy(true);
    setError('');
    try {
      const res = await request<{ number: string }>(`/vouchers/${voucherId}/approve/`, { method: 'POST' });
      await refresh();
      await props.onRefresh();
      props.onMessage(`Approved & posted ${res.number} to unified General Ledger.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not approve voucher.');
    } finally { setBusy(false); }
  };

  const rejectDraft = async (voucherId: number) => {
    setBusy(true);
    setError('');
    try {
      const res = await request<{ number: string }>(`/vouchers/${voucherId}/reject/`, { method: 'POST' });
      await refresh();
      await props.onRefresh();
      props.onMessage(`Rejected ${res.number}.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not reject voucher.');
    } finally { setBusy(false); }
  };

  const toSlipData = (run: PayrollRun, worker: PayrollRun['workers'][number]): PayslipPrintData => ({
    employee: { name: worker.worker },
    employeeNumber: worker.voucher,
    payPeriod: `${run.title || 'Salary Sheet'} (${run.period_start} — ${run.period_end})`,
    paymentDate: worker.paid_date || run.period_end,
    currency: props.company.currency,
    grossAmount: Number(worker.gross),
    baseAmount: Number(worker.gross) - Number(worker.vacation_pay || 0),
    taxAmount: Number(worker.tax),
    otherCuts: Number(worker.other_cuts),
    vacationPay: Number(worker.vacation_pay || 0),
    pf: Number(worker.pf || 0),
    pt: Number(worker.pt || 0),
    esi: Number(worker.esi || 0),
    ded1Label: worker.ded1_label || 'PF',
    ded2Label: worker.ded2_label || 'PT',
    ded3Label: worker.ded3_label || 'ESI',
    advanceDeduction: Number(worker.advance_deduction || 0),
    payoutMode: worker.payout_mode || 'BANK',
    accountDetails: worker.account_details || '',
    workNote: worker.salary_type === 'DAILY'
      ? `Per-Day (${worker.working_days}d × ${worker.daily_rate})`
      : worker.salary_type === 'HOURLY'
      ? `Hourly (${worker.working_days}h × ${worker.daily_rate})`
      : 'Monthly Fixed',
    netPay: Number(worker.net),
    status: worker.voucher_status === 'POSTED' ? 'PAID' : 'UNPAID',
  });

  // Filtered Salary Runs & Treasury Register
  const visibleBalances = props.costCentre === 'ALL' || props.staffLocked
    ? treasury.unit_balances
    : treasury.unit_balances.filter((b) => b.code === props.costCentre);

  const runMonths = Array.from(new Set(runs.map((r) => r.period_end.slice(0, 7)))).sort().reverse();
  const filteredRuns = runs.filter((r) => {
    if (props.costCentre !== 'ALL' && !props.staffLocked && r.cost_centre !== props.costCentre) return false;
    if (reqMonthFilter !== 'ALL' && r.period_end.slice(0, 7) !== reqMonthFilter) return false;
    const q = reqSearch.trim().toLowerCase();
    if (!q) return true;
    const wNames = r.workers.map((w) => `${w.worker} ${w.voucher}`).join(' ').toLowerCase();
    return `${r.title || ''} ${r.cost_centre} ${r.period_end} ${wNames}`.toLowerCase().includes(q);
  });
  const runsFilteredNet = filteredRuns.reduce((acc, r) => acc + r.workers.reduce((s, w) => s + Number(w.net || 0), 0), 0);

  const filteredTxns = treasury.transactions.filter((t) => {
    if (props.costCentre !== 'ALL' && !props.staffLocked && t.cost_centre !== props.costCentre) return false;
    if (ledgerFilter !== 'ALL' && t.direction !== ledgerFilter) return false;
    const q = ledgerSearch.trim().toLowerCase();
    if (!q) return true;
    return `${t.number} ${t.expense_head} ${t.payee} ${t.cost_centre} ${t.narration}`.toLowerCase().includes(q);
  });

  const showCompanyBanks = !isStaff && (props.costCentre === 'ALL' || props.costCentre === 'HO');
  const companyBankBalance = treasury.bank_accounts.reduce((s, b) => s + Number(b.balance || 0), 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0, width: '100%' }}>
      {/* Header + 5 Treasury Action Buttons */}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h3>Cost-Centre Petty Cash, Wages &amp; Treasury</h3>
            <p>
              Maker-Checker TMP-* drafts: Bank Cash Withdrawals (+), Expenses &amp; Advances (-), Worker Salary Sheets &amp; Lumpsum Requests.
              {' '}
              <span style={{ display: 'inline-block', padding: '1px 7px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, background: '#e0f2fe', color: '#0369a1' }}>
                {props.company.country || 'Global'} · {props.company.currency} Standard
              </span>
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" className="button secondary small-button" onClick={() => { setError(''); setShowAddEmpModal(true); }}>
              <Plus size={14} /> Add Employee
            </button>
            <button type="button" className="button secondary small-button" onClick={() => { setError(''); setEmpListUnit('ALL'); setShowEmpListModal(true); }}>
              <Users size={14} /> Employee List ({workers.length})
            </button>
            <button type="button" className="button primary small-button" style={{ background: '#4f46e5', borderColor: '#4f46e5' }} onClick={openSalaryModal}>
              <Users size={14} /> + Salary &amp; Wages
            </button>
            <button type="button" className="button danger small-button" onClick={() => { setError(''); setExpCentre(defaultUnitCode); setExpCategory(EXPENSE_CATEGORIES[0]); setExpPaymentMode('CASH'); setActiveModal('EXPENSE'); }}>
              <ArrowDownCircle size={14} /> + Expense / Advance
            </button>
            <button type="button" className="button primary small-button" style={{ background: '#7c3aed', borderColor: '#7c3aed' }} onClick={() => { setError(''); setExpCentre(defaultUnitCode); setExpNotes('Monthly Lumpsum Unit Petty Cash Fund'); setActiveModal('LUMPSUM'); }}>
              <Send size={14} /> + Request Lumpsum Fund
            </button>
            <button type="button" className="button primary small-button" style={{ background: '#059669', borderColor: '#059669' }} onClick={() => { setError(''); setCbCentre(defaultUnitCode); setCbAction('BANK_WITHDRAWAL'); setActiveModal('CASH_BANK'); }}>
              <Landmark size={14} /> Cash &amp; Bank Transfer
            </button>
            <button type="button" className="button primary small-button" style={{ background: '#0284c7', borderColor: '#0284c7' }} onClick={() => { setError(''); setScrapCentre(defaultUnitCode); setActiveModal('SCRAP'); }}>
              <Plus size={14} /> + Scrap Cash (+)
            </button>
          </div>
        </div>

        {error && <div className="error-box">{error}</div>}

        {/* Live Unit Cash Counter & Company Bank Balance Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginTop: '6px' }}>
          {visibleBalances.map((b) => {
            const avail = Number(b.available_cash || 0);
            return (
              <div key={b.code} style={{ background: '#fff', padding: '14px', borderRadius: '10px', border: '1px solid #e2e8f0', borderLeft: '4px solid #d97706' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '11px', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>{b.name} — Cash Counter</span>
                  <Wallet size={15} color="#d97706" />
                </div>
                <div style={{ margin: '6px 0', fontSize: '20px', fontWeight: 800, color: avail >= 0 ? '#15803d' : '#dc2626' }}>
                  {fmt.format(avail)}
                </div>
                <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                  Cash In (+): {fmt.format(Number(b.cash_in || 0))} &nbsp;|&nbsp; Spent (-): {fmt.format(Number(b.cash_spent || 0))}
                </div>
              </div>
            );
          })}
          {showCompanyBanks && treasury.bank_accounts.map((bk) => {
            const bal = Number(bk.balance || 0);
            return (
              <div key={bk.code} style={{ background: '#fff', padding: '14px', borderRadius: '10px', border: '1px solid #e2e8f0', borderLeft: bk.is_restricted ? '4px solid #7c3aed' : '4px solid #0284c7' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '11px', fontWeight: 700, color: bk.is_restricted ? '#6d28d9' : '#0369a1', textTransform: 'uppercase' }}>{bk.name}</span>
                  <Landmark size={15} color={bk.is_restricted ? '#7c3aed' : '#0284c7'} />
                </div>
                <div style={{ margin: '6px 0', fontSize: '20px', fontWeight: 800, color: bal >= 0 ? (bk.is_restricted ? '#6d28d9' : '#0369a1') : '#dc2626' }}>
                  {fmt.format(bal)}
                </div>
                <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                  {bk.is_restricted ? 'Admin & CA Restricted' : 'Operating Bank Ledger'} • A/C {bk.code}••••
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Add Employee Modal */}
      {showAddEmpModal && (
        <div className="overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowAddEmpModal(false); }}>
          <section className="dialog" role="dialog" aria-modal="true" style={{ maxWidth: '520px' }}>
            <div className="dialog-heading">
              <div>
                <p className="eyebrow">{props.company.name} · {props.company.country}</p>
                <h3>Add Employee / Worker</h3>
              </div>
              <button type="button" className="icon-button" onClick={() => setShowAddEmpModal(false)}><X size={18} /></button>
            </div>
            <form className="form-grid" onSubmit={async (e) => { await handleCreateWorker(e); setShowAddEmpModal(false); }}>
              <label>Employee Name *<input required value={newWorkerName} onChange={(e) => setNewWorkerName(e.target.value)} placeholder="e.g. Ramesh Kumar" /></label>
              <label>Phone (10 digits)<input type="tel" inputMode="numeric" maxLength={10} pattern="\d{10}" value={newWorkerPhone} onChange={(e) => setNewWorkerPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="10-digit mobile" /></label>
              <label>Unit / Cost Centre
                <select disabled={props.staffLocked} value={newWorkerUnit} onChange={(e) => setNewWorkerUnit(e.target.value)}>
                  {props.costCentres.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
                </select>
              </label>
              <label>Designation<input value={newWorkerRole} onChange={(e) => setNewWorkerRole(e.target.value)} placeholder="e.g. Operator, Supervisor, Helper" /></label>
              <div className="dialog-actions form-wide">
                <button type="button" className="button secondary" onClick={() => setShowAddEmpModal(false)}>Cancel</button>
                <button className="button primary" disabled={busy}><Plus size={14} /> Save Employee</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Employee List Modal (Cost-Centre Filtered) */}
      {showEmpListModal && (
        <div className="overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowEmpListModal(false); }}>
          <section className="dialog" role="dialog" aria-modal="true" style={{ maxWidth: '680px' }}>
            <div className="dialog-heading">
              <div>
                <p className="eyebrow">{props.company.name} · {workers.length} Total</p>
                <h3>Employee List by Cost Centre</h3>
              </div>
              <button type="button" className="icon-button" onClick={() => setShowEmpListModal(false)}><X size={18} /></button>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
              <button type="button" className={empListUnit === 'ALL' ? 'button primary small-button' : 'button secondary small-button'} onClick={() => setEmpListUnit('ALL')}>
                All ({workers.length})
              </button>
              {props.costCentres.map((c) => {
                const cnt = workers.filter((w) => String(w.city || '').toUpperCase() === c.code.toUpperCase()).length;
                return (
                  <button key={c.code} type="button" className={empListUnit === c.code ? 'button primary small-button' : 'button secondary small-button'} onClick={() => setEmpListUnit(c.code)}>
                    {c.name} List ({cnt})
                  </button>
                );
              })}
            </div>
            <div className="table-scroll" style={{ maxHeight: '380px', overflowY: 'auto' }}>
              <table>
                <thead><tr><th>Name</th><th>Phone</th><th>Role / Designation</th><th>Unit / Cost Centre</th></tr></thead>
                <tbody>
                  {workers
                    .filter((w) => empListUnit === 'ALL' || String(w.city || '').toUpperCase() === empListUnit.toUpperCase())
                    .map((w) => (
                      <tr key={w.id}>
                        <td><strong>{w.name}</strong></td>
                        <td className="mono">{w.phone || '—'}</td>
                        <td>{w.address || '—'}</td>
                        <td>{w.city || '—'}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <div className="dialog-actions" style={{ marginTop: '12px' }}>
              <button type="button" className="button secondary" onClick={() => setShowEmpListModal(false)}>Close</button>
              <button type="button" className="button primary" onClick={() => { setShowEmpListModal(false); setShowAddEmpModal(true); }}>+ Add Employee</button>
            </div>
          </section>
        </div>
      )}

      {/* Salary Sheets, Worker Advances & Treasury Approvals Card */}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h3>Salary Sheets, Worker Advances &amp; Treasury Approvals ({filteredRuns.length})</h3>
            <p>Filtered Net Payroll Total: <strong>{fmt.format(runsFilteredNet)}</strong></p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <select value={reqMonthFilter} onChange={(e) => setReqMonthFilter(e.target.value)} style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px' }}>
              <option value="ALL">All Months</option>
              {runMonths.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <input type="text" placeholder="Search worker, voucher #..." value={reqSearch} onChange={(e) => setReqSearch(e.target.value)} style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px', width: '200px' }} />
          </div>
        </div>

        {filteredRuns.length === 0 ? (
          <div className="empty-state"><span>No matching salary sheets yet. Click <strong>+ Salary &amp; Wages</strong> to prepare a sheet.</span></div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {filteredRuns.map((run) => {
              const bankSum = Number(run.bank_sum || 0);
              const cashSum = Number(run.cash_sum || 0);
              const totalNet = bankSum + cashSum;
              const draftWorkers = run.workers.filter((w) => w.voucher_status === 'DRAFT');
              const unpaidCash = draftWorkers.filter((w) => (w.payout_mode || 'BANK') === 'CASH').reduce((s, w) => s + Number(w.net || 0), 0);
              const unpaidBank = draftWorkers.filter((w) => (w.payout_mode || 'BANK') !== 'CASH').reduce((s, w) => s + Number(w.net || 0), 0);
              const unitCashCard = treasury.unit_balances.find((u) => u.code === run.cost_centre);
              const unitAvailCash = Number(unitCashCard?.available_cash || 0);

              return (
                <div key={run.id} style={{ border: '1px solid #cbd5e1', borderRadius: '8px', padding: '14px', background: draftWorkers.length > 0 ? '#fffbeb' : '#f8fafc' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '15px', color: '#0f172a' }}>{run.title}</strong>
                        <span className="count-chip">{run.cost_centre_name || run.cost_centre}</span>
                        <span className={`status ${String(run.status || 'draft').toLowerCase()}`}>{run.status}</span>
                        <span style={{ fontSize: '12px', color: '#64748b' }}>{run.period_start} to {run.period_end}{run.created_by ? ` • by ${run.created_by}` : ''}</span>
                      </div>
                      <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#334155', marginTop: '5px' }}>
                        Payout Split: <span style={{ color: '#0369a1' }}>Bank/UPI: {fmt.format(bankSum)}</span> &nbsp;|&nbsp; <span style={{ color: '#b45309' }}>Unit Cash: {fmt.format(cashSum)}</span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px' }}>
                      <strong style={{ fontSize: '16px', color: '#0f172a' }}>{fmt.format(totalNet)}</strong>
                      <div className="button-row">
                        {run.workers.length > 0 && (
                          <button type="button" className="button secondary small-button" onClick={() => setSlipsPrint(run.workers.map((w) => toSlipData(run, w)))}>
                            <Printer size={13} /> Print Slips (3/page)
                          </button>
                        )}
                        {props.canPay && draftWorkers.length > 0 && (
                          <button type="button" className="button primary small-button" disabled={busy} onClick={() => void payRun(run)}>
                            <CheckCircle size={13} /> Approve &amp; Pay All ({draftWorkers.length})
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {draftWorkers.length > 0 && (
                    <div style={{ marginTop: '10px', padding: '8px 12px', borderRadius: '6px', background: '#fff', border: '1px solid #cbd5e1', display: 'flex', flexWrap: 'wrap', gap: '12px', fontSize: '12px' }}>
                      {unpaidCash > 0 && (
                        <span style={{ fontWeight: 700, color: unitAvailCash >= unpaidCash ? '#15803d' : '#b91c1c' }}>
                          Unit Cash Check: {fmt.format(unitAvailCash)} avail / {fmt.format(unpaidCash)} needed {unitAvailCash >= unpaidCash ? '✓ Cash OK' : '⚠ Short (Withdraw from Bank first)'}
                        </span>
                      )}
                      {!isStaff && unpaidBank > 0 && (
                        <span style={{ fontWeight: 700, color: companyBankBalance >= unpaidBank ? '#0369a1' : '#b91c1c' }}>
                          Bank Check: {fmt.format(companyBankBalance)} avail / {fmt.format(unpaidBank)} needed {companyBankBalance >= unpaidBank ? '✓ Bank OK' : '⚠ Short'}
                        </span>
                      )}
                    </div>
                  )}

                  <div style={{ background: '#fff', padding: '8px 12px', borderRadius: '6px', border: '1px solid #e2e8f0', fontSize: '12px', marginTop: '8px' }}>
                    {run.workers.map((w, idx) => (
                      <div key={w.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', padding: '6px 0', borderBottom: idx < run.workers.length - 1 ? '1px dashed #e2e8f0' : 'none', flexWrap: 'wrap' }}>
                        <span>
                          <strong>{w.worker}</strong>
                          <span className="mono" style={{ marginLeft: '6px', fontSize: '11px', color: '#475569' }}>{w.voucher}</span>
                          <span style={{ marginLeft: '6px', padding: '1px 6px', borderRadius: '4px', fontSize: '10px', fontWeight: 700, background: w.payout_mode === 'CASH' ? '#fef3c7' : '#e0f2fe', color: w.payout_mode === 'CASH' ? '#b45309' : '#0369a1' }}>
                            {w.payout_mode || 'BANK'}{w.account_details ? ` · ${w.account_details}` : ''}
                          </span>
                          <span className={`status ${String(w.voucher_status || 'draft').toLowerCase()}`} style={{ marginLeft: '6px' }}>{w.voucher_status}</span>
                          <span style={{ color: '#475569' }}>
                            {' '}— {w.salary_type === 'DAILY'
                              ? `Per-Day (${w.working_days || 0}d × ${fmt.format(Number(w.daily_rate || 0))})`
                              : w.salary_type === 'HOURLY'
                              ? `Hourly (${w.working_days || 0}h × ${fmt.format(Number(w.daily_rate || 0))})`
                              : 'Monthly Fixed'} | Gross {fmt.format(Number(w.gross))} | {w.ded1_label || 'PF'}/{w.ded2_label || 'PT'}/{w.ded3_label || 'ESI'}: {fmt.format(Number(w.tax))} | Adv/Other: {fmt.format(Number(w.other_cuts))}
                          </span>
                        </span>
                        <div className="button-row">
                          <strong>Net {fmt.format(Number(w.net))}</strong>
                          {props.canPay && w.voucher_status === 'DRAFT' && (
                            <>
                              <button type="button" className="button primary small-button" disabled={busy} onClick={() => void payRun(run, [w.id])}>Pay</button>
                              <button type="button" className="button danger small-button" disabled={busy} onClick={() => void rejectDraft(w.voucher_id)}>Reject</button>
                            </>
                          )}
                          <button type="button" className="button secondary small-button" onClick={() => setSlipsPrint([toSlipData(run, w)])}>
                            <Printer size={12} /> Slip
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Cost-Centre Petty Cash, Bank Withdrawals & Advances Register */}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h3>Cost-Centre Petty Cash, Bank Withdrawals &amp; Advances ({filteredTxns.length})</h3>
            <p>All inflows (+), counter expenses (-), worker advances (-), and lumpsum funding drafts &amp; posted vouchers.</p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <input type="text" placeholder="Search voucher, payee..." value={ledgerSearch} onChange={(e) => setLedgerSearch(e.target.value)} style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px' }} />
            {(['ALL', 'PLUS', 'MINUS'] as const).map((f) => (
              <button
                key={f}
                type="button"
                className={ledgerFilter === f ? 'button primary small-button' : 'button secondary small-button'}
                onClick={() => setLedgerFilter(f)}
              >
                {f === 'ALL' ? 'All' : f === 'PLUS' ? '+ Plus (Cash In)' : '- Minus (Expense/Advance)'}
              </button>
            ))}
          </div>
        </div>

        {filteredTxns.length === 0 ? (
          <div className="empty-state"><span>No matching petty cash or treasury entries yet.</span></div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Voucher</th><th>Date</th><th>Cost Centre</th><th>Head / Category</th>
                  <th>Payee / Worker</th><th>Mode</th><th>Status</th><th>Amount</th><th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredTxns.map((t) => (
                  <tr key={t.id}>
                    <td className="mono">{t.number}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{t.date}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{t.cost_centre}</td>
                    <td><strong>{t.expense_head}</strong>{t.narration && <div className="muted" style={{ fontSize: '11px' }}>{t.narration}</div>}</td>
                    <td>{t.payee || '—'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{t.payment_mode}</td>
                    <td><span className={`status ${t.status.toLowerCase()}`}>{t.status}</span></td>
                    <td style={{ fontWeight: 700, whiteSpace: 'nowrap', color: t.direction === 'PLUS' ? '#15803d' : '#dc2626' }}>
                      {t.direction === 'PLUS' ? '+' : '-'} {fmt.format(Number(t.amount || 0))}
                    </td>
                    <td>
                      <div className="button-row" style={{ flexWrap: 'nowrap' }}>
                        <button type="button" className="button secondary small-button" onClick={() => setVoucherPrint(t)}>
                          <Printer size={12} /> Print
                        </button>
                        {props.canPay && t.status === 'DRAFT' && (
                          <>
                            <button type="button" className="button primary small-button" disabled={busy} onClick={() => void approveDraft(t.id)}>Approve</button>
                            <button type="button" className="button danger small-button" disabled={busy} onClick={() => void rejectDraft(t.id)}>Reject</button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* MODAL 1: Full Salary & Wages Sheet */}
      {activeModal === 'SALARY' && (
        <div
          className="modal-backdrop"
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', overflowY: 'auto' }}
        >
          <section className="modal-card" style={{ width: '920px', maxWidth: '96vw', maxHeight: '92vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <h3>+ Salary &amp; Wages Payout Sheet (Regional Statutory Calculator)</h3>
              <button type="button" className="button secondary small-button" onClick={() => setActiveModal(null)}><X size={15} /></button>
            </div>
            <form onSubmit={(e) => void submitSalarySheet(e)} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="form-grid">
                <label>Cost Centre
                  <select disabled={props.staffLocked} value={salCentre} onChange={(e) => setSalCentre(e.target.value)}>
                    {props.costCentres.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
                  </select>
                </label>
                <label>Country / State Payroll Rules ({props.company.country} · {props.company.currency})
                  <select value={payrollRegionId} onChange={(e) => handleSelectRegion(e.target.value)}>
                    {activePayrollRegions.map((reg) => <option key={reg.id} value={reg.id}>{reg.label}</option>)}
                  </select>
                </label>
                <label>Salary Period / Sheet Title *
                  <input required value={salTitle} onChange={(e) => setSalTitle(e.target.value)} />
                </label>
                <label>Period Start<input type="date" required value={salPeriodStart} onChange={(e) => setSalPeriodStart(e.target.value)} /></label>
                <label>Period End<input type="date" required value={salPeriodEnd} onChange={(e) => setSalPeriodEnd(e.target.value)} /></label>
                <label>Company Bank A/C (for Bank/UPI lines)
                  <select value={salBankCode} onChange={(e) => setSalBankCode(e.target.value)}>
                    {bankOptions.map((bk) => (
                      <option key={bk.code} value={bk.code}>
                        {bk.code} · {bk.name}{bk.is_restricted ? ' [Admin/CA Only]' : ''}{!isStaff && bk.balance !== '' ? ` (${fmt.format(Number(bk.balance))})` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Statutory Rates Config */}
              <div style={{ background: '#eef2ff', border: '1px solid #c7d2fe', borderRadius: '8px', padding: '10px 12px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '8px', alignItems: 'end' }}>
                <label style={{ fontSize: '11px', fontWeight: 700 }}>{ded1Label} %<input type="number" step="0.01" min="0" value={pfPercent} onChange={(e) => { setPfPercent(e.target.value); setSalaryRows((p) => p.map((r) => applyStatutory(r, Number(e.target.value || 0)))); }} /></label>
                <label style={{ fontSize: '11px', fontWeight: 700 }}>{ded3Label} %<input type="number" step="0.01" min="0" value={esiPercent} onChange={(e) => { setEsiPercent(e.target.value); setSalaryRows((p) => p.map((r) => applyStatutory(r, Number(pfPercent || 0), Number(e.target.value || 0)))); }} /></label>
                <label style={{ fontSize: '11px', fontWeight: 700 }}>{ded3Label} Ceiling<input type="number" step="100" min="0" value={esiCeiling} onChange={(e) => { setEsiCeiling(e.target.value); setSalaryRows((p) => p.map((r) => applyStatutory(r, Number(pfPercent || 0), Number(esiPercent || 0), Number(e.target.value || 0)))); }} /></label>
                <label style={{ fontSize: '11px', fontWeight: 700 }}>{ded2Label} %<input type="number" step="0.01" min="0" value={ptTaxPercent} onChange={(e) => { setPtTaxPercent(e.target.value); setSalaryRows((p) => p.map((r) => applyStatutory(r, Number(pfPercent || 0), Number(esiPercent || 0), Number(esiCeiling || 0), autoPtSlab, Number(e.target.value || 0)))); }} /></label>
                <label style={{ fontSize: '11px', fontWeight: 700 }}>Vacation Pay +%<input type="number" step="0.1" min="0" value={vacationPayPct} onChange={(e) => { setVacationPayPct(e.target.value); setSalaryRows((p) => p.map((r) => applyStatutory(r, Number(pfPercent || 0), Number(esiPercent || 0), Number(esiCeiling || 0), autoPtSlab, Number(ptTaxPercent || 0), Number(e.target.value || 0)))); }} /></label>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Worker Lines ({salaryRows.length})</strong>
                <button type="button" className="button secondary small-button" onClick={() => setSalaryRows([...salaryRows, emptySalaryRow()])}>+ Add Worker Row</button>
              </div>

              {salaryRows.map((row, idx) => {
                const baseGross = computeBaseGross(row);
                const vacPay = Number(row.vacation_pay || 0);
                const gross = baseGross + vacPay;
                const totalDed = Number(row.pf || 0) + Number(row.pt || 0) + Number(row.esi || 0) + Number(row.advance_deduction || 0) + Number(row.other_deductions || 0);
                const net = Math.max(0, gross - totalDed);
                return (
                  <div key={idx} style={{ border: '1px solid #cbd5e1', borderRadius: '8px', padding: '10px', background: '#fff' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: salaryRows.length > 1 ? '1.4fr 1fr 0.9fr 1fr auto' : '1.4fr 1fr 0.9fr 1fr', gap: '8px', alignItems: 'end', marginBottom: '8px' }}>
                      <label>Staff / Worker *
                        <select
                          required
                          value={row.worker_id}
                          onChange={(e) => {
                            const wId = e.target.value;
                            const advBal = Number(treasury.worker_advances[wId] || 0);
                            const next = [...salaryRows];
                            next[idx] = applyStatutory({
                              ...next[idx],
                              worker_id: wId,
                              pending_advance: advBal,
                              advance_deduction: advBal > 0 ? String(advBal) : '0',
                            });
                            setSalaryRows(next);
                          }}
                        >
                          <option value="">Select Staff / Worker</option>
                          {workers.map((w) => {
                            const adv = Number(treasury.worker_advances[String(w.id)] || 0);
                            return <option key={w.id} value={w.id}>{w.name}{adv > 0 ? ` (Adv: ${fmt.format(adv)})` : ''}</option>;
                          })}
                        </select>
                      </label>
                      <label>Pay Basis
                        <select value={row.salary_type} onChange={(e) => { const n = [...salaryRows]; n[idx].salary_type = e.target.value as any; n[idx] = applyStatutory(n[idx]); setSalaryRows(n); }}>
                          <option value="MONTHLY">Monthly Salary</option>
                          <option value="DAILY">Per-Day Wages</option>
                          <option value="HOURLY">Hourly Wages</option>
                        </select>
                      </label>
                      <label>Payout Mode
                        <select value={row.payout_mode} onChange={(e) => { const n = [...salaryRows]; n[idx].payout_mode = e.target.value as any; setSalaryRows(n); }}>
                          <option value="BANK">Bank Transfer</option>
                          <option value="UPI">UPI / Interac</option>
                          <option value="CASH">Cash Counter</option>
                        </select>
                      </label>
                      <label>Account / Note
                        <input value={row.account_details} onChange={(e) => { const n = [...salaryRows]; n[idx].account_details = e.target.value; setSalaryRows(n); }} placeholder={row.payout_mode === 'CASH' ? 'Counter note' : 'A/C or UPI'} />
                      </label>
                      {salaryRows.length > 1 && (
                        <button type="button" className="button danger small-button" onClick={() => setSalaryRows(salaryRows.filter((_, i) => i !== idx))}><XCircle size={13} /></button>
                      )}
                    </div>

                    {row.pending_advance > 0 && (
                      <div style={{ background: '#fffbeb', border: '1px solid #fcd34d', padding: '4px 8px', borderRadius: '5px', fontSize: '11.5px', color: '#92400e', marginBottom: '8px' }}>
                        Pending Staff Advance on GL (Account 1400): <strong>{fmt.format(row.pending_advance)}</strong> — auto-applied to Adv. Recovery.
                      </div>
                    )}

                    <div style={{ display: 'grid', gridTemplateColumns: row.salary_type === 'MONTHLY' ? 'repeat(6, 1fr)' : 'repeat(7, 1fr)', gap: '7px' }}>
                      {row.salary_type === 'MONTHLY' ? (
                        <label>Base Gross<input type="number" min="0" step="0.01" value={row.gross_amount} onChange={(e) => { const n = [...salaryRows]; n[idx].gross_amount = e.target.value; n[idx] = applyStatutory(n[idx]); setSalaryRows(n); }} /></label>
                      ) : (
                        <>
                          <label>{row.salary_type === 'HOURLY' ? 'Hours' : 'Days'}<input type="number" min="0" step="0.25" value={row.working_days} onChange={(e) => { const n = [...salaryRows]; n[idx].working_days = e.target.value; n[idx] = applyStatutory(n[idx]); setSalaryRows(n); }} /></label>
                          <label>{row.salary_type === 'HOURLY' ? 'Hr Rate' : 'Day Rate'}<input type="number" min="0" step="0.01" value={row.daily_rate} onChange={(e) => { const n = [...salaryRows]; n[idx].daily_rate = e.target.value; n[idx] = applyStatutory(n[idx]); setSalaryRows(n); }} /></label>
                        </>
                      )}
                      <label>{ded1Label}<input type="number" min="0" step="0.01" value={row.pf} onChange={(e) => { const n = [...salaryRows]; n[idx].pf = e.target.value; setSalaryRows(n); }} /></label>
                      <label>{ded2Label}<input type="number" min="0" step="0.01" value={row.pt} onChange={(e) => { const n = [...salaryRows]; n[idx].pt = e.target.value; setSalaryRows(n); }} /></label>
                      <label>{ded3Label}<input type="number" min="0" step="0.01" value={row.esi} onChange={(e) => { const n = [...salaryRows]; n[idx].esi = e.target.value; setSalaryRows(n); }} /></label>
                      <label>Adv. Deduct<input type="number" min="0" step="0.01" value={row.advance_deduction} onChange={(e) => { const n = [...salaryRows]; n[idx].advance_deduction = e.target.value; setSalaryRows(n); }} /></label>
                      <label>Other Ded.<input type="number" min="0" step="0.01" value={row.other_deductions} onChange={(e) => { const n = [...salaryRows]; n[idx].other_deductions = e.target.value; setSalaryRows(n); }} /></label>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '6px', fontSize: '12px', borderTop: '1px dashed #e2e8f0', paddingTop: '6px' }}>
                      <span>Deductions: <strong style={{ color: '#dc2626' }}>{fmt.format(totalDed)}</strong></span>
                      <span>Gross: <strong>{fmt.format(gross)}</strong> | Net Pay: <strong style={{ color: '#15803d' }}>{fmt.format(net)}</strong></span>
                    </div>
                  </div>
                );
              })}

              {(() => {
                const rowNet = (r: SalaryRow) => Math.max(0, computeBaseGross(r) + Number(r.vacation_pay || 0) - Number(r.pf || 0) - Number(r.pt || 0) - Number(r.esi || 0) - Number(r.advance_deduction || 0) - Number(r.other_deductions || 0));
                const bankTotal = salaryRows.filter((r) => r.payout_mode === 'BANK' || r.payout_mode === 'UPI').reduce((s, r) => s + rowNet(r), 0);
                const cashTotal = salaryRows.filter((r) => r.payout_mode === 'CASH').reduce((s, r) => s + rowNet(r), 0);
                return (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#eef2ff', padding: '10px 14px', borderRadius: '8px', border: '1px solid #c7d2fe' }}>
                    <div style={{ display: 'flex', gap: '14px', fontWeight: 700, fontSize: '12.5px' }}>
                      <span style={{ color: '#0369a1' }}>Bank/UPI Split: {fmt.format(bankTotal)}</span>
                      <span style={{ color: '#b45309' }}>Cash Split: {fmt.format(cashTotal)}</span>
                    </div>
                    <strong style={{ fontSize: '15px', color: '#312e81' }}>Total Net Salary: {fmt.format(bankTotal + cashTotal)}</strong>
                  </div>
                );
              })()}

              <div className="dialog-actions">
                <button type="button" className="button secondary" onClick={() => setActiveModal(null)}>Cancel</button>
                <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save TMP-SAL Salary Drafts'}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* MODAL 2 & 3: + Expense / Worker Advance OR + Lumpsum Fund Request */}
      {(activeModal === 'EXPENSE' || activeModal === 'LUMPSUM') && (
        <div
          className="modal-backdrop"
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', overflowY: 'auto' }}
        >
          <section className="modal-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <h3>{activeModal === 'LUMPSUM' ? '+ Request Lumpsum Unit Fund' : '+ Cost-Centre Expense / Worker Advance'}</h3>
              <button type="button" className="button secondary small-button" onClick={() => setActiveModal(null)}><X size={15} /></button>
            </div>
            <form className="form-grid" onSubmit={(e) => void submitTreasuryModal(e, activeModal === 'LUMPSUM' ? 'LUMPSUM_REQUEST' : 'COUNTER_EXPENSE')}>
              <label>Cost Centre *
                <select disabled={props.staffLocked} value={expCentre} onChange={(e) => setExpCentre(e.target.value)}>
                  {props.costCentres.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
                </select>
              </label>
              <label>Date *<input type="date" required value={expDate} onChange={(e) => setExpDate(e.target.value)} /></label>

              {activeModal === 'EXPENSE' && (
                <>
                  <label className="form-wide">Expense Category *
                    <select value={expCategory} onChange={(e) => setExpCategory(e.target.value)}>
                      {EXPENSE_CATEGORIES.map((cat) => <option key={cat} value={cat}>{cat}</option>)}
                    </select>
                  </label>
                  <label>Payment Mode *
                    <select value={expPaymentMode} onChange={(e) => setExpPaymentMode(e.target.value as any)}>
                      <option value="CASH">Unit Cash Counter (-)</option>
                      <option value="BANK">Bank Transfer</option>
                      <option value="UPI">UPI / Interac</option>
                      <option value="CHEQUE">Cheque</option>
                    </select>
                  </label>
                </>
              )}

              {(activeModal === 'LUMPSUM' || expPaymentMode !== 'CASH') && (
                <label>Company Bank Account *
                  <select value={expBankCode} onChange={(e) => setExpBankCode(e.target.value)}>
                    {bankOptions.map((bk) => (
                      <option key={bk.code} value={bk.code}>
                        {bk.code} · {bk.name}{bk.is_restricted ? ' [Admin/CA Only]' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {activeModal === 'EXPENSE' && expCategory === 'Worker / Staff Salary Advance' ? (
                <label>Staff / Worker *
                  <select required value={expWorkerId} onChange={(e) => setExpWorkerId(e.target.value)}>
                    <option value="">Select Staff / Worker</option>
                    {workers.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                </label>
              ) : activeModal === 'EXPENSE' && (
                <label>Payee / Vendor Name
                  <input value={expPayee} onChange={(e) => setExpPayee(e.target.value)} placeholder="e.g. Hardware Store" />
                </label>
              )}

              <label>Amount ({props.company.currency}) *
                <input type="number" min="0.01" step="0.01" required value={expAmount} onChange={(e) => setExpAmount(e.target.value)} />
              </label>
              <label className="form-wide">Remarks / Bill Ref
                <input value={expNotes} onChange={(e) => setExpNotes(e.target.value)} />
              </label>
              <div className="dialog-actions form-wide">
                <button type="button" className="button secondary" onClick={() => setActiveModal(null)}>Cancel</button>
                <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save Treasury Draft'}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* MODAL 4: Cash & Bank Transfer */}
      {activeModal === 'CASH_BANK' && (
        <div
          className="modal-backdrop"
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', overflowY: 'auto' }}
        >
          <section className="modal-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <h3>Cash &amp; Bank Transfer (Contra)</h3>
              <button type="button" className="button secondary small-button" onClick={() => setActiveModal(null)}><X size={15} /></button>
            </div>
            <form className="form-grid" onSubmit={(e) => void submitTreasuryModal(e, cbAction)}>
              <label className="form-wide">Transfer Type *
                <select
                  value={cbAction}
                  onChange={(e) => {
                    const nextType = e.target.value as 'BANK_WITHDRAWAL' | 'CASH_DEPOSIT' | 'BANK_TO_BANK';
                    setCbAction(nextType);
                    if (nextType === 'BANK_TO_BANK') {
                      if (!props.staffLocked) setCbCentre('HO');
                      if (cbToBankCode === cbBankCode) {
                        const alt = bankOptions.find((b) => b.code !== cbBankCode);
                        if (alt) setCbToBankCode(alt.code);
                      }
                    }
                  }}
                >
                  <option value="BANK_WITHDRAWAL">Bank Cash Withdrawal to Cost-Centre Counter (+ Cash In)</option>
                  <option value="CASH_DEPOSIT">Deposit Counter Cash Back to Bank (- Cash Out)</option>
                  <option value="BANK_TO_BANK">Bank to Bank Transfer (From Bank → To Deposit Bank)</option>
                </select>
              </label>
              {cbAction !== 'BANK_TO_BANK' && (
                <label>Cost Centre *
                  <select disabled={props.staffLocked} value={cbCentre} onChange={(e) => setCbCentre(e.target.value)}>
                    {props.costCentres.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
                  </select>
                </label>
              )}
              <label>{cbAction === 'BANK_TO_BANK' ? 'From Bank Account *' : 'Company Bank Account *'}
                <select
                  value={cbBankCode}
                  onChange={(e) => {
                    const nextFrom = e.target.value;
                    setCbBankCode(nextFrom);
                    if (cbAction === 'BANK_TO_BANK' && nextFrom === cbToBankCode) {
                      const alt = bankOptions.find((b) => b.code !== nextFrom);
                      if (alt) setCbToBankCode(alt.code);
                    }
                  }}
                >
                  {bankOptions.map((bk) => (
                    <option key={bk.code} value={bk.code}>
                      {bk.code} · {bk.name}{bk.is_restricted ? ' [Admin/CA Only]' : ''}
                    </option>
                  ))}
                </select>
              </label>
              {cbAction === 'BANK_TO_BANK' && (
                <label>To Deposit Bank Account *
                  <select value={cbToBankCode} onChange={(e) => setCbToBankCode(e.target.value)}>
                    {bankOptions
                      .filter((bk) => bk.code !== cbBankCode)
                      .map((bk) => (
                        <option key={bk.code} value={bk.code}>
                          {bk.code} · {bk.name}{bk.is_restricted ? ' [Admin/CA Only]' : ''}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <label>Date *<input type="date" required value={cbDate} onChange={(e) => setCbDate(e.target.value)} /></label>
              <label>Amount ({props.company.currency}) *<input type="number" min="0.01" step="0.01" required value={cbAmount} onChange={(e) => setCbAmount(e.target.value)} /></label>
              <label className="form-wide">Remarks / Cheque Ref<input value={cbRemarks} onChange={(e) => setCbRemarks(e.target.value)} placeholder="e.g. Monthly cash counter replenishment" /></label>
              <div className="dialog-actions form-wide">
                <button type="button" className="button secondary" onClick={() => setActiveModal(null)}>Cancel</button>
                <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Create Contra Draft'}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* MODAL 5: Scrap Cash (+) */}
      {activeModal === 'SCRAP' && (
        <div
          className="modal-backdrop"
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', overflowY: 'auto' }}
        >
          <section className="modal-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <h3>+ Scrap / Miscellaneous Cash Receipt (+)</h3>
              <button type="button" className="button secondary small-button" onClick={() => setActiveModal(null)}><X size={15} /></button>
            </div>
            <form className="form-grid" onSubmit={(e) => void submitTreasuryModal(e, 'SCRAP_INCOME')}>
              <label>Cost Centre *
                <select disabled={props.staffLocked} value={scrapCentre} onChange={(e) => setScrapCentre(e.target.value)}>
                  {props.costCentres.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
                </select>
              </label>
              <label>Date *<input type="date" required value={scrapDate} onChange={(e) => setScrapDate(e.target.value)} /></label>
              <label>Scrap Buyer Name<input value={scrapBuyer} onChange={(e) => setScrapBuyer(e.target.value)} placeholder="e.g. City Metals" /></label>
              <label>Cash Amount ({props.company.currency}) *<input type="number" min="0.01" step="0.01" required value={scrapAmount} onChange={(e) => setScrapAmount(e.target.value)} /></label>
              <label className="form-wide">Material Details<input value={scrapDesc} onChange={(e) => setScrapDesc(e.target.value)} placeholder="e.g. Factory off-cut scrap sale" /></label>
              <div className="dialog-actions form-wide">
                <button type="button" className="button secondary" onClick={() => setActiveModal(null)}>Cancel</button>
                <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save Scrap Cash Draft'}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* A4 3-Per-Page Payslip Print Preview */}
      {slipsPrint && (
        <div className="print-preview">
          <button className="button secondary" onClick={() => setSlipsPrint(null)}>Close payslips preview</button>
          <PayslipPrint company={{ name: props.company.name }} slips={slipsPrint} />
        </div>
      )}

      {/* A4 3-Part Payment / Petty Cash Voucher Print Preview */}
      {voucherPrint && (
        <div className="print-preview">
          <button className="button secondary" onClick={() => setVoucherPrint(null)}>Close voucher preview</button>
          <PaymentVoucherPrint
            company={{ name: props.company.name }}
            voucherNumber={voucherPrint.number}
            date={voucherPrint.date}
            voucherTitle={voucherPrint.expense_head}
            partyName={voucherPrint.payee || 'Unit Cash / Bank Counter'}
            costCentre={voucherPrint.cost_centre_name || voucherPrint.cost_centre}
            paymentMode={voucherPrint.payment_mode}
            currency={props.company.currency}
            amountValue={Number(voucherPrint.amount || 0)}
            narration={voucherPrint.narration}
          />
        </div>
      )}
    </div>
  );
}
