import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertTriangle, CheckCircle2, Edit2, Eye, Factory, Layers, Plus, RefreshCw, Trash2, X,
} from 'lucide-react';
import { request } from './api';
import type { CompanyDetails, StockItemRecord } from './types';

type LotRecord = {
  id: number;
  item_id: number;
  sku: string;
  item: string;
  unit: string;
  unit_cost: string;
  lot_number: string;
  received_date: string;
  available_quantity: string;
  batch_specs: string;
};

export type BomLineRecord = {
  item_id: number;
  item: string;
  sku: string;
  unit: string;
  category: string;
  purchase_rate: string;
  quantity: string;
  wastage_percent: string;
  effective_quantity?: string;
};

export type BomRecord = {
  id: number;
  code: string;
  name: string;
  output_item_id: number;
  output_item: string;
  output_sku: string;
  output_unit: string;
  output_alt_unit?: string;
  alt_unit_factor?: string;
  output_quantity: string;
  alt_output_quantity: string;
  labor_cost: string;
  overhead_cost: string;
  notes?: string;
  raw_material_cost: string;
  unit_cost: string;
  cost_centre: string;
  lines: BomLineRecord[];
};

type ConsumptionRecord = {
  lot_id: number;
  lot_number: string;
  item_id: number;
  item_name: string;
  sku: string;
  unit: string;
  quantity: string;
  rate: string;
  amount: string;
};

type ProductionOrderRecord = {
  id: number;
  order_number: string;
  bom_id: number;
  bom: string;
  bom_name: string;
  output_item_id: number;
  output_item: string;
  output_sku: string;
  output_unit: string;
  output_alt_unit?: string;
  alt_unit_factor?: string;
  bom_output_quantity: string;
  bom_alt_output_quantity: string;
  output_lot: string;
  output_quantity: string;
  order_type: 'OWN' | 'JOB_WORK';
  party_name: string;
  party_challan_no: string;
  posting_date: string;
  labor_cost: string;
  overhead_cost: string;
  total_raw_cost: string;
  net_production_cost: string;
  unit_cost: string;
  remarks: string;
  status: 'DRAFT' | 'COMPLETED';
  cost_centre: string;
  voucher_id: number | null;
  voucher_number: string;
  voucher_status: string;
  consumptions: ConsumptionRecord[];
};

const newIdemKey = () => (typeof crypto !== 'undefined' && crypto.randomUUID
  ? crypto.randomUUID()
  : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

const today = () => new Date().toISOString().slice(0, 10);

const moneyFmt = (currency: string) => {
  const isInr = !currency || currency === 'INR';
  return new Intl.NumberFormat(isInr ? 'en-IN' : 'en-CA', {
    style: 'currency',
    currency: currency || 'INR',
    maximumFractionDigits: 2,
  });
};

export function ProductionPanel(props: {
  company: CompanyDetails;
  staffLocked: boolean;
  onMessage: (value: string) => void;
  onRefresh: () => Promise<void>;
}) {
  const fmt = moneyFmt(props.company.currency);
  const symbol = props.company.currency === 'CAD' ? 'C$' : props.company.currency === 'USD' ? '$' : '₹';
  const roleUpper = String(props.company.role || '').trim().toUpperCase();
  const canApprove = ['ADMIN', 'OWNER', 'ACCOUNTANT', 'CA', 'MANAGER', 'GM', 'CEO'].includes(roleUpper);

  const [subTab, setSubTab] = useState<'orders' | 'boms' | 'requests' | 'jobwork'>('boms');
  const [items, setItems] = useState<StockItemRecord[]>([]);
  const [lots, setLots] = useState<LotRecord[]>([]);
  const [boms, setBoms] = useState<BomRecord[]>([]);
  const [orders, setOrders] = useState<ProductionOrderRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [bomSearch, setBomSearch] = useState('');
  const [idemKey, setIdemKey] = useState(() => newIdemKey());

  // BOM Modal state
  const [showBomModal, setShowBomModal] = useState(false);
  const [editingBomId, setEditingBomId] = useState<number | null>(null);
  const [bomCode, setBomCode] = useState('');
  const [bomName, setBomName] = useState('');
  const [finishedItemId, setFinishedItemId] = useState('');
  const [outputQty, setOutputQty] = useState('1');
  const [bomAltOutputQty, setBomAltOutputQty] = useState('');
  const [bomLaborCost, setBomLaborCost] = useState('0');
  const [bomOverheadCost, setBomOverheadCost] = useState('0');
  const [bomNotes, setBomNotes] = useState('');
  const [bomComponents, setBomComponents] = useState<Array<{ item_id: string; quantity: string; wastage_percent: string }>>([
    { item_id: '', quantity: '1', wastage_percent: '0' },
  ]);

  // Production Order Modal state
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [orderType, setOrderType] = useState<'OWN' | 'JOB_WORK'>('OWN');
  const [selectedBomId, setSelectedBomId] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [outputLot, setOutputLot] = useState('');
  const [orderPostingDate, setOrderPostingDate] = useState(today);
  const [orderOutputQty, setOrderOutputQty] = useState('1');
  const [orderLaborRate, setOrderLaborRate] = useState('0');
  const [orderOverheadRate, setOrderOverheadRate] = useState('0');
  const [orderLaborCost, setOrderLaborCost] = useState('0');
  const [orderOverheadCost, setOrderOverheadCost] = useState('0');
  const [orderPartyName, setOrderPartyName] = useState('');
  const [orderPartyChallan, setOrderPartyChallan] = useState('');
  const [orderRemarks, setOrderRemarks] = useState('');
  const [picked, setPicked] = useState<Record<number, string>>({});
  const [viewOrder, setViewOrder] = useState<ProductionOrderRecord | null>(null);

  const fetchData = async () => {
    setLoading(true);
    setError('');
    try {
      const [itemRows, lotRows, bomRows, orderRows] = await Promise.all([
        request<StockItemRecord[]>(`/companies/${props.company.id}/items/`),
        request<LotRecord[]>(`/companies/${props.company.id}/lots/`),
        request<BomRecord[]>(`/companies/${props.company.id}/boms/`),
        request<ProductionOrderRecord[]>(`/companies/${props.company.id}/production-orders/`),
      ]);
      setItems(itemRows);
      setLots(lotRows);
      setBoms(bomRows);
      setOrders(orderRows);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load manufacturing data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchData();
  }, [props.company.id]);

  const nextRefsForBom = (bom: BomRecord) => {
    const orderNums = orders.map((o) => {
      const m = /^MFG-(\d+)$/i.exec(o.order_number || '');
      return m ? Number(m[1]) : 0;
    });
    const nextOrderNum = `MFG-${String(Math.max(0, orders.length, ...orderNums) + 1).padStart(4, '0')}`;
    const cleanCode = (bom.code || 'BOM').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'BOM';
    const prefix = `LOT-${cleanCode}-`;
    const lotNums = [
      ...lots.map((l) => l.lot_number || ''),
      ...orders.map((o) => o.output_lot || ''),
    ].map((num) => {
      if (!num.toUpperCase().startsWith(prefix)) return 0;
      const tail = Number(num.slice(prefix.length));
      return Number.isFinite(tail) ? tail : 0;
    });
    const nextLotNum = `${prefix}${String(Math.max(0, ...lotNums) + 1).padStart(4, '0')}`;
    return { nextOrderNum, nextLotNum };
  };

  const computeFifoPicks = (bom: BomRecord, qtyStr: string) => {
    const outQty = Number(qtyStr || 0);
    const bomOut = Number(bom.output_quantity || 1) || 1;
    const picks: Record<number, string> = {};
    if (outQty <= 0) return picks;
    for (const line of bom.lines) {
      if (line.category === 'UTILITY') continue;
      const wasteMult = 1 + Number(line.wastage_percent || 0) / 100;
      let remaining = Number(((Number(line.quantity) * wasteMult * outQty) / bomOut).toFixed(3));
      const itemLots = lots.filter((lt) => lt.item_id === line.item_id && Number(lt.available_quantity) > 0);
      for (const lt of itemLots) {
        if (remaining <= 0) break;
        const avail = Number(lt.available_quantity);
        const take = Number(Math.min(remaining, avail).toFixed(3));
        if (take > 0) {
          picks[lt.id] = String(take);
          remaining = Number((remaining - take).toFixed(3));
        }
      }
    }
    return picks;
  };

  const openNewBomModal = () => {
    setModalError('');
    setEditingBomId(null);
    const maxBom = boms.reduce((acc, b) => {
      const m = /^BOM-(\d+)$/i.exec(b.code || '');
      return m ? Math.max(acc, Number(m[1])) : acc;
    }, boms.length);
    setBomCode(`BOM-${String(maxBom + 1).padStart(3, '0')}`);
    setBomName('');
    setFinishedItemId('');
    setOutputQty('1');
    setBomAltOutputQty('');
    setBomLaborCost('0');
    setBomOverheadCost('0');
    setBomNotes('');
    setBomComponents([{ item_id: '', quantity: '1', wastage_percent: '0' }]);
    setShowBomModal(true);
  };

  const openEditBomModal = (bom: BomRecord) => {
    setModalError('');
    setEditingBomId(bom.id);
    setBomCode(bom.code || '');
    setBomName(bom.name || '');
    setFinishedItemId(String(bom.output_item_id || ''));
    setOutputQty(String(Number(bom.output_quantity || 1)));
    const altOut = Number(bom.alt_output_quantity || 0);
    setBomAltOutputQty(altOut > 0 ? String(altOut) : '');
    setBomLaborCost(String(Number(bom.labor_cost || 0)));
    setBomOverheadCost(String(Number(bom.overhead_cost || 0)));
    setBomNotes(bom.notes || '');
    setBomComponents(
      bom.lines.length > 0
        ? bom.lines.map((ln) => ({
            item_id: String(ln.item_id),
            quantity: String(Number(ln.quantity)),
            wastage_percent: String(Number(ln.wastage_percent || 0)),
          }))
        : [{ item_id: '', quantity: '1', wastage_percent: '0' }],
    );
    setShowBomModal(true);
  };

  const handleDeleteBom = async (bom: BomRecord) => {
    if (!window.confirm(`Delete BOM recipe ${bom.code} (${bom.name})?`)) return;
    setError('');
    try {
      await request(`/companies/${props.company.id}/boms/${bom.id}/`, { method: 'DELETE' });
      props.onMessage(`Deleted BOM recipe ${bom.code}.`);
      await fetchData();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not delete BOM.');
    }
  };

  const handleSaveBom = async (event: FormEvent) => {
    event.preventDefault();
    setModalError('');
    const validLines = bomComponents
      .filter((c) => c.item_id && Number(c.quantity) > 0)
      .map((c) => ({
        item_id: Number(c.item_id),
        quantity: Number(c.quantity).toFixed(3),
        wastage_percent: Number(c.wastage_percent || 0).toFixed(2),
      }));
    if (!finishedItemId || validLines.length === 0) {
      setModalError('Select a Finished Product and at least one Raw Material.');
      return;
    }
    setBusy(true);
    try {
      const url = editingBomId
        ? `/companies/${props.company.id}/boms/${editingBomId}/`
        : `/companies/${props.company.id}/boms/`;
      const saved = await request<BomRecord>(url, {
        method: editingBomId ? 'PUT' : 'POST',
        body: JSON.stringify({
          code: bomCode.trim(),
          name: bomName.trim(),
          output_item_id: Number(finishedItemId),
          output_quantity: outputQty || '1',
          alt_output_quantity: bomAltOutputQty || '0',
          labor_cost: bomLaborCost || '0',
          overhead_cost: bomOverheadCost || '0',
          notes: bomNotes,
          cost_centre: 'FACTORY',
          lines: validLines,
        }),
      });
      setShowBomModal(false);
      props.onMessage(`BOM ${saved.code} (${saved.name}) saved.`);
      await fetchData();
    } catch (reason) {
      setModalError(reason instanceof Error ? reason.message : 'Could not save BOM recipe.');
    } finally {
      setBusy(false);
    }
  };

  const syncOrderFromBom = (bom: BomRecord, qtyStr: string, customLaborRate?: string, customOhRate?: string) => {
    const qtyNum = Number(qtyStr || bom.output_quantity || 1);
    const lr = customLaborRate !== undefined ? Number(customLaborRate || 0) : Number(bom.labor_cost || 0);
    const orate = customOhRate !== undefined ? Number(customOhRate || 0) : Number(bom.overhead_cost || 0);
    if (customLaborRate === undefined) setOrderLaborRate(String(lr));
    if (customOhRate === undefined) setOrderOverheadRate(String(orate));
    setOrderLaborCost((lr * qtyNum).toFixed(2));
    setOrderOverheadCost((orate * qtyNum).toFixed(2));
    setPicked(computeFifoPicks(bom, qtyStr));
  };

  const openOrderForBom = (bomOrId?: BomRecord | number) => {
    setError('');
    setModalError('');
    const chosen = typeof bomOrId === 'object' && bomOrId !== null
      ? bomOrId
      : bomOrId !== undefined
        ? boms.find((b) => b.id === bomOrId)
        : boms[0];
    if (!chosen) {
      setError('Create a Bill of Materials (BOM) recipe first before recording a production order.');
      setSubTab('boms');
      return;
    }
    const defQty = String(Number(chosen.output_quantity || 1));
    const { nextOrderNum, nextLotNum } = nextRefsForBom(chosen);
    setOrderType('OWN');
    setSelectedBomId(String(chosen.id));
    setOrderNumber(nextOrderNum);
    setOutputLot(nextLotNum);
    setOrderPostingDate(today());
    setOrderOutputQty(defQty);
    setOrderPartyName('');
    setOrderPartyChallan('');
    setOrderRemarks('');
    syncOrderFromBom(chosen, defQty);
    setShowOrderModal(true);
  };

  const submitProductionOrder = async (event: FormEvent) => {
    event.preventDefault();
    setModalError('');
    setBusy(true);
    try {
      const materials = Object.entries(picked)
        .filter(([, q]) => Number(q) > 0)
        .map(([lot_id, quantity]) => ({ lot_id: Number(lot_id), quantity }));
      const res = await request<{ id: number; voucher_id: number; number: string; order_number: string; output_lot: string }>(
        `/companies/${props.company.id}/production-orders/`,
        {
          method: 'POST',
          headers: { 'Idempotency-Key': idemKey },
          body: JSON.stringify({
            bom_id: Number(selectedBomId),
            order_number: orderNumber.trim(),
            output_lot: outputLot.trim(),
            output_quantity: orderOutputQty,
            order_type: orderType,
            party_name: orderPartyName.trim(),
            party_challan_no: orderPartyChallan.trim(),
            posting_date: orderPostingDate,
            labor_cost: orderLaborCost || '0',
            overhead_cost: orderOverheadCost || '0',
            remarks: orderRemarks.trim(),
            materials,
            cost_centre: 'FACTORY',
          }),
        },
      );
      setIdemKey(newIdemKey());
      setShowOrderModal(false);
      setSubTab('orders');
      await Promise.all([fetchData(), props.onRefresh()]);
      props.onMessage(
        `Production draft ${res.order_number} (${res.number}) created for new batch lot ${res.output_lot}. Approve it to move FIFO stock & post GL.`,
      );
    } catch (reason) {
      setModalError(reason instanceof Error ? reason.message : 'Could not save production order draft.');
    } finally {
      setBusy(false);
    }
  };

  const approveOrderVoucher = async (order: ProductionOrderRecord) => {
    if (!order.voucher_id) return;
    setBusy(true);
    setError('');
    try {
      const res = await request<{ number: string }>(`/vouchers/${order.voucher_id}/approve/`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await Promise.all([fetchData(), props.onRefresh()]);
      props.onMessage(`Production order ${order.order_number} approved (${res.number}). Batch lot ${order.output_lot} is now live in Stock!`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not approve production order.');
    } finally {
      setBusy(false);
    }
  };

  const approvedCount = orders.filter((o) => o.status === 'COMPLETED').length;
  const pendingCount = orders.filter((o) => o.status !== 'COMPLETED').length;
  const totalProdValue = orders
    .filter((o) => o.status === 'COMPLETED')
    .reduce((sum, o) => sum + Number(o.net_production_cost || 0), 0);
  const jobWorkOrders = orders.filter((o) => o.order_type === 'JOB_WORK');

  const selectedBomObj = boms.find((b) => String(b.id) === selectedBomId) || null;
  const filteredBoms = boms.filter((b) => {
    const q = bomSearch.trim().toLowerCase();
    return !q || `${b.code} ${b.name} ${b.output_item} ${b.output_sku}`.toLowerCase().includes(q);
  });

  // Live Padtar calculation for Order modal
  const estOrderRawCost = selectedBomObj && orderType === 'OWN'
    ? lots.reduce((sum, lt) => sum + Number(picked[lt.id] || 0) * Number(lt.unit_cost || 0), 0)
    : 0;
  const estOrderNetCost = Math.max(0, estOrderRawCost + Number(orderLaborCost || 0) + Number(orderOverheadCost || 0));
  const estOrderUnitCost = Number(orderOutputQty || 0) > 0 ? estOrderNetCost / Number(orderOutputQty) : 0;

  return (
    <section className="panel" style={{ background: 'transparent', border: 'none', boxShadow: 'none', padding: 0 }}>
      {/* Top Executive Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ fontSize: '23px', fontWeight: 800, color: '#0f172a', margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Factory size={24} color="#0284c7" /> Production &amp; BOM
          </h2>
          <p style={{ color: '#475569', fontSize: '13.5px', margin: '4px 0 0' }}>
            Bill of Materials (BOM), raw material FIFO lot consumption, distinct batch lots &amp; Padtar costing
          </p>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => void fetchData()}
            className="button secondary"
            style={{ background: '#fff' }}
          >
            <RefreshCw size={15} /> Refresh
          </button>
          <button
            type="button"
            onClick={openNewBomModal}
            style={{
              padding: '8px 14px',
              borderRadius: '8px',
              border: '1px solid #0284c7',
              background: '#f0f9ff',
              color: '#0369a1',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              fontSize: '13.5px',
              fontWeight: 700,
            }}
          >
            <Layers size={15} /> + New BOM Recipe
          </button>
          <button
            type="button"
            onClick={() => openOrderForBom()}
            className="button primary"
          >
            <Plus size={16} /> New Production Order
          </button>
        </div>
      </div>

      {error && (
        <div className="error-box" style={{ marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <AlertTriangle size={16} /> {error}
        </div>
      )}

      {/* 4 KPI Summary Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '14px', marginBottom: '18px' }}>
        <div style={{ background: '#fff', padding: '16px', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: '12.5px', color: '#475569', fontWeight: 700 }}>Active BOM Recipes</div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#0284c7', marginTop: '4px' }}>{boms.length}</div>
        </div>
        <div style={{ background: '#fff', padding: '16px', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: '12.5px', color: '#475569', fontWeight: 700 }}>Approved Batches</div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#16a34a', marginTop: '4px' }}>{approvedCount}</div>
        </div>
        <div style={{ background: '#fff', padding: '16px', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: '12.5px', color: '#475569', fontWeight: 700 }}>Pending Approval</div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#d97706', marginTop: '4px' }}>{pendingCount}</div>
        </div>
        <div style={{ background: '#fff', padding: '16px', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: '12.5px', color: '#475569', fontWeight: 700 }}>Total Production Value</div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>
            {fmt.format(totalProdValue)}
          </div>
        </div>
      </div>

      {/* 4 TallyBIZ Sub-Tab Pills */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '16px', borderBottom: '1px solid #e2e8f0', paddingBottom: '10px', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => setSubTab('orders')}
          style={{
            padding: '8px 14px',
            borderRadius: '8px',
            border: 'none',
            background: subTab === 'orders' ? '#0f172a' : '#e2e8f0',
            color: subTab === 'orders' ? '#fff' : '#334155',
            fontWeight: 700,
            fontSize: '13.5px',
            cursor: 'pointer',
          }}
        >
          Production Journal ({orders.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('boms')}
          style={{
            padding: '8px 14px',
            borderRadius: '8px',
            border: 'none',
            background: subTab === 'boms' ? '#0f172a' : '#e2e8f0',
            color: subTab === 'boms' ? '#fff' : '#334155',
            fontWeight: 700,
            fontSize: '13.5px',
            cursor: 'pointer',
          }}
        >
          Bill of Materials / Recipes ({boms.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('requests')}
          style={{
            padding: '8px 14px',
            borderRadius: '8px',
            border: 'none',
            background: subTab === 'requests' ? '#7c3aed' : '#f3e8ff',
            color: subTab === 'requests' ? '#fff' : '#6b21a8',
            fontWeight: 700,
            fontSize: '13.5px',
            cursor: 'pointer',
          }}
        >
          Incoming Sales Requests (0)
        </button>
        <button
          type="button"
          onClick={() => setSubTab('jobwork')}
          style={{
            padding: '8px 14px',
            borderRadius: '8px',
            border: 'none',
            background: subTab === 'jobwork' ? '#0284c7' : '#e0f2fe',
            color: subTab === 'jobwork' ? '#fff' : '#0369a1',
            fontWeight: 700,
            fontSize: '13.5px',
            cursor: 'pointer',
          }}
        >
          Job Work Orders — SAC 9988 ({jobWorkOrders.length})
        </button>
      </div>

      {loading ? (
        <div style={{ background: '#fff', padding: '32px', borderRadius: '12px', border: '1px solid #e2e8f0', textAlign: 'center', color: '#475569' }}>
          Loading manufacturing data...
        </div>
      ) : subTab === 'orders' ? (
        <div style={{ background: '#fff', borderRadius: '12px', border: '1px solid #e2e8f0', overflowX: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th>Order / Voucher #</th>
                <th>Date</th>
                <th>Finished Item (BOM)</th>
                <th>Batch Lot #</th>
                <th style={{ textAlign: 'right' }}>Produced Qty</th>
                <th style={{ textAlign: 'right' }}>Net Cost</th>
                <th style={{ textAlign: 'right' }}>Unit Cost</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ padding: '28px', textAlign: 'center', color: '#64748b' }}>
                    No production orders yet. Click a BOM Code or <strong>+ New Production Order</strong> to start a distinct batch lot.
                  </td>
                </tr>
              ) : (
                orders.map((order) => (
                  <tr key={order.id}>
                    <td>
                      <button
                        type="button"
                        onClick={() => setViewOrder(order)}
                        style={{ background: 'none', border: 'none', padding: 0, color: '#0284c7', fontWeight: 800, cursor: 'pointer', fontSize: 'inherit' }}
                      >
                        {order.order_number}
                      </button>
                      {order.voucher_number && <div className="muted mono" style={{ fontSize: '0.8rem' }}>{order.voucher_number}</div>}
                    </td>
                    <td>{order.posting_date}</td>
                    <td>
                      <div style={{ fontWeight: 700, color: '#0f172a' }}>{order.output_item}</div>
                      <div style={{ fontSize: '12px', color: '#475569' }}>
                        {order.bom}
                        {order.consumptions.length > 0 && ` • ${order.consumptions.map((c) => `${c.item_name} (${c.quantity} ${c.unit} · ${c.lot_number})`).join(', ')}`}
                      </div>
                    </td>
                    <td className="mono" style={{ fontWeight: 700, color: '#0369a1' }}>{order.output_lot}</td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }}>{Number(order.output_quantity)} {order.output_unit}</td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }}>{fmt.format(Number(order.net_production_cost || 0))}</td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }}>{fmt.format(Number(order.unit_cost || 0))} / {order.output_unit}</td>
                    <td>
                      <span className={`status ${order.status === 'COMPLETED' ? 'posted' : 'draft'}`}>
                        {order.status === 'COMPLETED' ? 'APPROVED' : 'DRAFT'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: '6px' }}>
                        <button type="button" className="button secondary small-button" onClick={() => setViewOrder(order)}>
                          <Eye size={13} /> View
                        </button>
                        {order.status !== 'COMPLETED' && canApprove && order.voucher_id && (
                          <button
                            type="button"
                            className="button primary small-button"
                            disabled={busy}
                            onClick={() => void approveOrderVoucher(order)}
                          >
                            <CheckCircle2 size={13} /> Approve
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : subTab === 'boms' ? (
        <div style={{ background: '#fff', borderRadius: '12px', border: '1px solid #e2e8f0', overflowX: 'auto' }}>
          <div style={{ padding: '12px 14px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', background: '#f8fafc' }}>
            <input
              type="text"
              value={bomSearch}
              onChange={(e) => setBomSearch(e.target.value)}
              placeholder="Search by Finished Item Name, Recipe Name, or BOM Code..."
              style={{ width: '100%', maxWidth: '420px', padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13.5px', background: '#fff' }}
            />
            <span style={{ fontSize: '12.5px', color: '#475569', fontWeight: 600 }}>
              Click any BOM Code to run a new batch lot · Multiple BOMs supported per item
            </span>
          </div>
          <table>
            <thead>
              <tr>
                <th>BOM Code</th>
                <th>Recipe Name</th>
                <th>Finished Item</th>
                <th style={{ textAlign: 'right' }}>Output Qty</th>
                <th style={{ textAlign: 'right' }}>Raw Cost</th>
                <th style={{ textAlign: 'right' }}>Unit Cost</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredBoms.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: '26px', textAlign: 'center', color: '#64748b' }}>
                    No matching BOM recipes found.
                  </td>
                </tr>
              ) : (
                filteredBoms.map((b) => {
                  const outQty = Number(b.output_quantity || 1);
                  const altFactor = Number(b.alt_unit_factor || 0);
                  const bomAltQty = Number(b.alt_output_quantity || 0);
                  const altOut = bomAltQty > 0 ? bomAltQty : (b.output_alt_unit && altFactor > 0 ? outQty * altFactor : 0);
                  const altLbl = b.output_alt_unit || (altOut > 0 ? 'Nos' : '');
                  const hasAlt = Boolean(altLbl && altOut > 0 && altLbl.toLowerCase() !== b.output_unit.toLowerCase());
                  const uCost = Number(b.unit_cost || 0);
                  const perAltCost = hasAlt && altOut > 0 ? (uCost * outQty) / altOut : 0;
                  return (
                    <tr key={b.id}>
                      <td>
                        <button
                          type="button"
                          onClick={() => openOrderForBom(b)}
                          title="Click to start a Production Order with a new batch lot"
                          style={{ background: 'none', border: 'none', padding: 0, color: '#0284c7', fontWeight: 800, cursor: 'pointer', fontSize: 'inherit' }}
                        >
                          {b.code}
                        </button>
                      </td>
                      <td style={{ fontWeight: 700, color: '#0f172a' }}>{b.name}</td>
                      <td>{b.output_item} ({b.output_unit})</td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          <span style={{ fontWeight: 700 }}>{Number(b.output_quantity)} {b.output_unit}</span>
                          {hasAlt && (
                            <span style={{ fontSize: '11.5px', background: '#eff6ff', color: '#0369a1', border: '1px solid #bae6fd', padding: '1px 7px', borderRadius: '999px', fontWeight: 700 }}>
                              {altOut.toLocaleString('en-IN', { maximumFractionDigits: 2 })} {altLbl}
                            </span>
                          )}
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }}>{symbol}{Number(b.raw_material_cost || 0).toFixed(2)}</td>
                      <td style={{ textAlign: 'right', fontWeight: 700 }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          <span>{symbol}{(hasAlt ? perAltCost : uCost).toFixed(2)} / {hasAlt ? altLbl : b.output_unit}</span>
                          {hasAlt && (
                            <span style={{ fontSize: '11.5px', background: '#f1f5f9', color: '#334155', border: '1px solid #cbd5e1', padding: '1px 7px', borderRadius: '999px', fontWeight: 700 }}>
                              {symbol}{uCost.toFixed(2)} / {b.output_unit}
                            </span>
                          )}
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: '6px' }}>
                          <button type="button" className="button primary small-button" onClick={() => openOrderForBom(b)}>
                            + Order
                          </button>
                          <button type="button" className="button secondary small-button" onClick={() => openEditBomModal(b)}>
                            <Edit2 size={12} /> Edit
                          </button>
                          <button type="button" className="button danger small-button" onClick={() => void handleDeleteBom(b)}>
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      ) : subTab === 'requests' ? (
        <div style={{ background: '#fff', borderRadius: '12px', border: '1px solid #e2e8f0', padding: '28px', textAlign: 'center', color: '#475569' }}>
          <strong style={{ display: 'block', marginBottom: '6px', color: '#0f172a' }}>Incoming Sales Production Requests (0)</strong>
          Create Production Orders directly from <strong>Bill of Materials / Recipes</strong> to manufacture distinct FIFO lots for Sales dispatch.
        </div>
      ) : (
        <div style={{ background: '#fff', borderRadius: '12px', border: '1px solid #e2e8f0', overflowX: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th>Order #</th>
                <th>Date</th>
                <th>Party / Customer</th>
                <th>Challan #</th>
                <th>Finished Item</th>
                <th>Output Lot #</th>
                <th style={{ textAlign: 'right' }}>Qty</th>
                <th style={{ textAlign: 'right' }}>Labour + OH</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {jobWorkOrders.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ padding: '28px', textAlign: 'center', color: '#64748b' }}>
                    No Job Work orders yet. Select <strong>Job Work (Party Material — Labour Only)</strong> inside New Production Order to record SAC 9988 job work.
                  </td>
                </tr>
              ) : (
                jobWorkOrders.map((o) => (
                  <tr key={o.id}>
                    <td className="mono" style={{ fontWeight: 700, color: '#0284c7' }}>{o.order_number}</td>
                    <td>{o.posting_date}</td>
                    <td style={{ fontWeight: 700 }}>{o.party_name}</td>
                    <td>{o.party_challan_no || '—'}</td>
                    <td>{o.output_item}</td>
                    <td className="mono">{o.output_lot}</td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }}>{Number(o.output_quantity)} {o.output_unit}</td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }}>{fmt.format(Number(o.labor_cost) + Number(o.overhead_cost))}</td>
                    <td><span className={`status ${o.status === 'COMPLETED' ? 'posted' : 'draft'}`}>{o.status === 'COMPLETED' ? 'APPROVED' : 'DRAFT'}</span></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* CENTERED BOM RECIPE SHEET MODAL (Matching TallyBIZ Screenshot 2) */}
      {showBomModal && (
        <div
          className="modal-backdrop"
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 70, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', overflowY: 'auto' }}
          onClick={() => setShowBomModal(false)}
        >
          <section
            className="modal-card"
            style={{ width: '100%', maxWidth: '940px', maxHeight: '92vh', overflowY: 'auto' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dialog-heading">
              <div>
                <h2 style={{ margin: 0 }}>{editingBomId ? 'Edit Bill of Materials (BOM Sheet)' : 'Create Bill of Materials (BOM Sheet)'}</h2>
                <div className="muted" style={{ fontSize: '13px', marginTop: '2px' }}>
                  Raw Material Mix, Process Waste %, Finish Output &amp; Per-Unit Padtar Calculation
                </div>
              </div>
              <button type="button" className="icon-button" aria-label="Close BOM modal" onClick={() => setShowBomModal(false)}>
                <X size={16} />
              </button>
            </div>
            {modalError && <div className="error-box" style={{ marginBottom: '12px' }}>{modalError}</div>}

            <form onSubmit={(e) => void handleSaveBom(e)}>
              <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1.4fr 0.8fr', gap: '12px', marginBottom: '16px' }}>
                <label>
                  Finished Product *
                  <select
                    required
                    value={finishedItemId}
                    onChange={(e) => {
                      setFinishedItemId(e.target.value);
                      const it = items.find((x) => String(x.id) === e.target.value);
                      if (it && !bomName) setBomName(`${it.name} Standard BOM`);
                    }}
                  >
                    <option value="">-- Select Finished Product --</option>
                    {items
                      .filter((it) => String(it.id) === finishedItemId || !['RAW_MATERIAL', 'UTILITY'].includes(String(it.category || '')))
                      .map((it) => (
                        <option key={it.id} value={it.id}>{it.sku} — {it.name} ({it.unit})</option>
                      ))}
                  </select>
                </label>
                <label>
                  Recipe / BOM Name *
                  <input required value={bomName} onChange={(e) => setBomName(e.target.value)} placeholder="e.g. Cotton Fabrics(196gm) BOM" />
                </label>
                <label>
                  BOM Code *
                  <input required value={bomCode} onChange={(e) => setBomCode(e.target.value)} placeholder="BOM-001" />
                </label>
              </div>

              {(() => {
                const fIt = items.find((x) => String(x.id) === finishedItemId);
                const fUnit = fIt?.unit || 'Unit';
                const fAlt = fIt?.alt_unit || 'Nos';
                const fConv = fIt?.alt_unit ? Number(fIt?.alt_unit_factor || 0) : 0;
                const typedAltOut = parseFloat(bomAltOutputQty) || 0;
                const batchOut = Math.max(parseFloat(outputQty) || 1, 0.0001);
                const resolvedAltOut = typedAltOut > 0 ? typedAltOut : (batchOut * fConv);
                const hasAlt = Boolean(fIt?.alt_unit && resolvedAltOut > 0 && fAlt.toLowerCase() !== fUnit.toLowerCase());
                const wastePct = parseFloat(bomComponents[0]?.wastage_percent || '0') || 0;

                let totalInputQty = 0;
                let baseRawAmt = 0;
                const lineRows = bomComponents.map((c) => {
                  const rIt = items.find((x) => String(x.id) === c.item_id);
                  const qty = parseFloat(c.quantity) || 0;
                  const isUtil = rIt?.category === 'UTILITY';
                  const rate = rIt && !isUtil ? Number(rIt.purchase_rate || 0) : 0;
                  const amt = qty * rate;
                  totalInputQty += qty;
                  baseRawAmt += amt;
                  return { rIt, qty, rate, amt, isUtil };
                });

                const wasteQty = totalInputQty * (wastePct / 100);
                const netFinishWeight = Math.max(totalInputQty - wasteQty, 0);
                const effectiveRawCost = baseRawAmt * (1 + wastePct / 100);
                const materialPerOut = effectiveRawCost / batchOut;
                const labourPerOut = parseFloat(bomLaborCost) || 0;
                const overheadPerOut = parseFloat(bomOverheadCost) || 0;
                const totalExpensePerOut = labourPerOut + overheadPerOut;
                const finalPadtarPerOut = materialPerOut + totalExpensePerOut;
                const firstRawUnit = lineRows.find((r) => r.rIt)?.rIt?.unit || 'Kg';
                const weightPerUnit = netFinishWeight > 0 && batchOut > 0 ? netFinishWeight / batchOut : 0;

                return (
                  <>
                    {/* 1. Raw Material Mix */}
                    <div style={{ border: '1px solid #cbd5e1', borderRadius: '10px', overflow: 'hidden', marginBottom: '16px' }}>
                      <div style={{ background: '#f1f5f9', padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #cbd5e1' }}>
                        <span style={{ fontSize: '13.5px', fontWeight: 800, color: '#0f172a' }}>1. Raw Material Mix</span>
                        <button
                          type="button"
                          onClick={() => setBomComponents([...bomComponents, { item_id: '', quantity: '1', wastage_percent: String(wastePct) }])}
                          style={{ padding: '5px 12px', borderRadius: '6px', border: '1px solid #0284c7', background: '#fff', color: '#0369a1', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          + Add Raw Material
                        </button>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '2.2fr 0.8fr 0.9fr 0.6fr 0.9fr 1fr 32px', gap: '8px', padding: '8px 14px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', fontSize: '11.5px', fontWeight: 700, color: '#334155', textTransform: 'uppercase' }}>
                        <span>Raw Material</span>
                        <span>Code</span>
                        <span style={{ textAlign: 'right' }}>Qty</span>
                        <span>Unit</span>
                        <span style={{ textAlign: 'right' }}>Rate ({symbol})</span>
                        <span style={{ textAlign: 'right' }}>Amount ({symbol})</span>
                        <span />
                      </div>
                      {bomComponents.map((comp, idx) => {
                        const rowMeta = lineRows[idx];
                        return (
                          <div key={idx} style={{ display: 'grid', gridTemplateColumns: '2.2fr 0.8fr 0.9fr 0.6fr 0.9fr 1fr 32px', gap: '8px', padding: '8px 14px', alignItems: 'center', borderBottom: '1px solid #f1f5f9' }}>
                            <select
                              required
                              value={comp.item_id}
                              onChange={(e) => {
                                const copy = [...bomComponents];
                                copy[idx].item_id = e.target.value;
                                setBomComponents(copy);
                              }}
                            >
                              <option value="">-- Select Raw Material --</option>
                              {items
                                .filter((it) => String(it.id) === comp.item_id || (String(it.id) !== finishedItemId && it.category !== 'FINISHED_GOODS'))
                                .map((it) => (
                                  <option key={it.id} value={it.id}>
                                    {it.name} {it.category === 'UTILITY' ? `[Free / Utility — ${it.unit}]` : `(Stock: ${Number(it.available_stock || 0)} ${it.unit})`}
                                  </option>
                                ))}
                            </select>
                            <span className="mono" style={{ fontSize: '12.5px', color: '#475569' }}>{rowMeta?.rIt?.sku || '-'}</span>
                            <input
                              type="number"
                              step="0.001"
                              min="0.001"
                              required
                              value={comp.quantity}
                              onChange={(e) => {
                                const copy = [...bomComponents];
                                copy[idx].quantity = e.target.value;
                                setBomComponents(copy);
                              }}
                              style={{ textAlign: 'right', fontWeight: 700 }}
                            />
                            <span style={{ fontSize: '12.5px', fontWeight: 700 }}>{rowMeta?.rIt?.unit || '-'}</span>
                            <span style={{ fontSize: '12.5px', textAlign: 'right', color: '#475569' }}>
                              {rowMeta?.rate ? `${symbol}${rowMeta.rate.toFixed(2)}` : '-'}
                            </span>
                            <span style={{ fontSize: '12.5px', textAlign: 'right', fontWeight: 700 }}>
                              {symbol}{(rowMeta?.amt || 0).toFixed(2)}
                            </span>
                            {bomComponents.length > 1 ? (
                              <button
                                type="button"
                                onClick={() => setBomComponents(bomComponents.filter((_, i) => i !== idx))}
                                style={{ border: 'none', background: 'transparent', color: '#dc2626', cursor: 'pointer', padding: 0 }}
                              >
                                <Trash2 size={15} />
                              </button>
                            ) : <span />}
                          </div>
                        );
                      })}
                      <div style={{ display: 'grid', gridTemplateColumns: '2.2fr 0.8fr 0.9fr 0.6fr 0.9fr 1fr 32px', gap: '8px', padding: '10px 14px', background: '#f8fafc', fontSize: '13.5px', fontWeight: 800, color: '#0f172a' }}>
                        <span>Total Raw Input</span>
                        <span />
                        <span style={{ textAlign: 'right', color: '#0369a1' }}>{totalInputQty.toFixed(2)}</span>
                        <span style={{ color: '#0369a1' }}>{firstRawUnit}</span>
                        <span />
                        <span style={{ textAlign: 'right' }}>{symbol}{baseRawAmt.toFixed(2)}</span>
                        <span />
                      </div>
                    </div>

                    {/* Two Side-by-Side Padtar Summary Cards */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px', marginBottom: '12px' }}>
                      {/* 2. Process Waste & Finish Output */}
                      <div style={{ border: '1px solid #cbd5e1', borderRadius: '10px', padding: '14px', background: '#f8fafc' }}>
                        <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#0f172a', marginBottom: '10px' }}>
                          2. Process Waste &amp; Finish Output
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '0.8fr 1fr 1fr', gap: '8px', marginBottom: '10px' }}>
                          <label style={{ fontSize: '12px' }}>
                            Waste %
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              max="99"
                              value={bomComponents[0]?.wastage_percent ?? '0'}
                              onChange={(e) => setBomComponents(bomComponents.map((c) => ({ ...c, wastage_percent: e.target.value })))}
                            />
                          </label>
                          <label style={{ fontSize: '12px' }}>
                            Output ({fUnit}) *
                            <input
                              type="number"
                              step="0.001"
                              min="0.001"
                              required
                              value={outputQty}
                              onChange={(e) => setOutputQty(e.target.value)}
                            />
                          </label>
                          <label style={{ fontSize: '12px', color: '#15803d' }}>
                            Output ({fAlt})
                            <input
                              type="number"
                              step="0.001"
                              min="0"
                              placeholder={fConv > 0 ? (batchOut * fConv).toFixed(2) : 'e.g. 4'}
                              value={bomAltOutputQty}
                              onChange={(e) => setBomAltOutputQty(e.target.value)}
                              style={{ borderColor: '#86efac', background: '#f0fdf4', color: '#15803d', fontWeight: 700 }}
                            />
                          </label>
                        </div>
                        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px', fontSize: '12.5px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span style={{ color: '#475569' }}>Waste ({wastePct}%):</span>
                            <strong style={{ color: '#dc2626' }}>-{wasteQty.toFixed(3)} {firstRawUnit}</strong>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span style={{ color: '#475569' }}>Net Finish Weight:</span>
                            <strong style={{ color: '#0f172a' }}>{netFinishWeight.toFixed(3)} {firstRawUnit}</strong>
                          </div>
                          {firstRawUnit.toLowerCase() === 'kg' && fUnit.toLowerCase() !== 'kg' && weightPerUnit > 0 && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed #e2e8f0', paddingTop: '6px' }}>
                              <span style={{ color: '#0369a1', fontWeight: 600 }}>Weight per 1 {fUnit}:</span>
                              <strong style={{ color: '#0369a1' }}>{(weightPerUnit * 1000).toFixed(1)} gram ({weightPerUnit.toFixed(3)} Kg)</strong>
                            </div>
                          )}
                          {hasAlt && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed #e2e8f0', paddingTop: '6px' }}>
                              <span style={{ color: '#15803d', fontWeight: 600 }}>1 {fAlt} Weight &amp; Ratio:</span>
                              <strong style={{ color: '#15803d' }}>
                                {netFinishWeight > 0 ? `${((netFinishWeight / resolvedAltOut) * 1000).toFixed(0)}g / ${fAlt} • ` : ''}
                                {batchOut} {fUnit} = {resolvedAltOut.toLocaleString('en-IN', { maximumFractionDigits: 2 })} {fAlt}
                              </strong>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* 3. Labour, Expense & Padtar */}
                      <div style={{ border: '1px solid #cbd5e1', borderRadius: '10px', padding: '14px', background: '#f8fafc' }}>
                        <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#0f172a', marginBottom: '10px' }}>
                          3. Labour, Expense &amp; Padtar ({symbol} / {fUnit})
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '10px' }}>
                          <label style={{ fontSize: '12px' }}>
                            Labour Work ({symbol} / {fUnit})
                            <input type="number" step="0.01" min="0" value={bomLaborCost} onChange={(e) => setBomLaborCost(e.target.value)} />
                          </label>
                          <label style={{ fontSize: '12px' }}>
                            Factory Expense ({symbol} / {fUnit})
                            <input type="number" step="0.01" min="0" value={bomOverheadCost} onChange={(e) => setBomOverheadCost(e.target.value)} />
                          </label>
                        </div>
                        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px', fontSize: '12.5px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span style={{ color: '#475569' }}>Cost of Material / {fUnit}:</span>
                            <strong>{symbol}{materialPerOut.toFixed(2)}</strong>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span style={{ color: '#475569' }}>Total Expense / {fUnit} (Labour + Exp):</span>
                            <strong style={{ color: '#0369a1' }}>{symbol}{totalExpensePerOut.toFixed(2)}</strong>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f0fdf4', border: '1px solid #86efac', padding: '8px 10px', borderRadius: '6px', marginTop: '2px' }}>
                            <span style={{ color: '#166534', fontWeight: 700, fontSize: '13px' }}>Final Padtar ({hasAlt ? fAlt : fUnit}):</span>
                            <div style={{ textAlign: 'right' }}>
                              <div style={{ color: '#15803d', fontWeight: 800, fontSize: '16px' }}>
                                {symbol}{(hasAlt ? (finalPadtarPerOut * batchOut) / resolvedAltOut : finalPadtarPerOut).toFixed(2)} / {hasAlt ? fAlt : fUnit}
                              </div>
                              {hasAlt && (
                                <div style={{ color: '#475569', fontWeight: 700, fontSize: '12px' }}>
                                  = {symbol}{finalPadtarPerOut.toFixed(2)} / {fUnit}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                );
              })()}

              <div className="dialog-actions">
                <button type="button" className="button secondary" onClick={() => setShowBomModal(false)}>Cancel</button>
                <button type="submit" className="button primary" disabled={busy}>
                  {busy ? 'Saving…' : editingBomId ? 'Update BOM Recipe' : 'Save BOM Recipe'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* CENTERED PRODUCTION ORDER MODAL (Unique Output Lot per Batch + FIFO Lot Picker) */}
      {showOrderModal && (
        <div
          className="modal-backdrop"
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 70, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', overflowY: 'auto' }}
          onClick={() => setShowOrderModal(false)}
        >
          <section
            className="modal-card"
            style={{ width: '100%', maxWidth: '920px', maxHeight: '92vh', overflowY: 'auto' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dialog-heading">
              <div>
                <h2 style={{ margin: 0 }}>Record Production Order (Batch Lot Journal)</h2>
                <div className="muted" style={{ fontSize: '13px', marginTop: '2px' }}>
                  Reusing a BOM always creates a distinct Finished Lot # and deducts Raw Materials from FIFO lots on approval.
                </div>
              </div>
              <button type="button" className="icon-button" aria-label="Close order modal" onClick={() => setShowOrderModal(false)}>
                <X size={16} />
              </button>
            </div>
            {modalError && <div className="error-box" style={{ marginBottom: '12px' }}>{modalError}</div>}

            <form onSubmit={(e) => void submitProductionOrder(e)}>
              <div style={{ background: orderType === 'JOB_WORK' ? '#fef3c7' : '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px', marginBottom: '12px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: orderType === 'JOB_WORK' ? '1fr 1.2fr 1fr' : '1fr', gap: '10px' }}>
                  <label>
                    Production Mode *
                    <select value={orderType} onChange={(e) => setOrderType(e.target.value as 'OWN' | 'JOB_WORK')}>
                      <option value="OWN">Own Production (Company FIFO Stock)</option>
                      <option value="JOB_WORK">Job Work (Party Material — Labour Only)</option>
                    </select>
                  </label>
                  {orderType === 'JOB_WORK' && (
                    <>
                      <label>
                        Party / Customer Name *
                        <input required value={orderPartyName} onChange={(e) => setOrderPartyName(e.target.value)} placeholder="e.g. Shreeji Polymers" />
                      </label>
                      <label>
                        Party Challan #
                        <input value={orderPartyChallan} onChange={(e) => setOrderPartyChallan(e.target.value)} placeholder="e.g. CH-101" />
                      </label>
                    </>
                  )}
                </div>
              </div>

              <div className="form-grid" style={{ marginBottom: '12px' }}>
                <label className="form-wide">
                  BOM Recipe *
                  <select
                    required
                    value={selectedBomId}
                    onChange={(e) => {
                      const nextBom = boms.find((b) => String(b.id) === e.target.value);
                      setSelectedBomId(e.target.value);
                      if (nextBom) {
                        const defQty = String(Number(nextBom.output_quantity || 1));
                        const { nextLotNum } = nextRefsForBom(nextBom);
                        setOutputLot(nextLotNum);
                        setOrderOutputQty(defQty);
                        syncOrderFromBom(nextBom, defQty);
                      }
                    }}
                  >
                    {boms.map((b) => (
                      <option key={b.id} value={b.id}>{b.code} — {b.output_item} ({b.name})</option>
                    ))}
                  </select>
                </label>
                <label>
                  Production Order # *
                  <input required value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)} placeholder="MFG-0001" />
                </label>
                <label>
                  New Batch Output Lot # *
                  <input required value={outputLot} onChange={(e) => setOutputLot(e.target.value)} placeholder="LOT-BOM001-0001" />
                </label>
                <label>
                  Posting Date *
                  <input type="date" required value={orderPostingDate} onChange={(e) => setOrderPostingDate(e.target.value)} />
                </label>
                <label>
                  Output Quantity ({selectedBomObj?.output_unit || 'Unit'}) *
                  <input
                    type="number"
                    min="0.001"
                    step="0.001"
                    required
                    value={orderOutputQty}
                    onChange={(e) => {
                      setOrderOutputQty(e.target.value);
                      if (selectedBomObj) syncOrderFromBom(selectedBomObj, e.target.value, orderLaborRate, orderOverheadRate);
                    }}
                  />
                </label>
              </div>

              {/* Raw Material FIFO Lot Picker */}
              {orderType === 'OWN' && selectedBomObj && (
                <div style={{ border: '1px solid #cbd5e1', borderRadius: '10px', overflow: 'hidden', marginBottom: '14px' }}>
                  <div style={{ background: '#f1f5f9', padding: '9px 14px', fontSize: '13px', fontWeight: 800, color: '#0f172a', borderBottom: '1px solid #cbd5e1' }}>
                    Raw Material FIFO Lot Allocation (Auto-picked oldest lot first)
                  </div>
                  <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {selectedBomObj.lines.map((line) => {
                      const bomOut = Number(selectedBomObj.output_quantity || 1) || 1;
                      const wasteMult = 1 + Number(line.wastage_percent || 0) / 100;
                      const reqQty = ((Number(line.quantity) * wasteMult * Number(orderOutputQty || 0)) / bomOut).toFixed(3);
                      const isUtility = line.category === 'UTILITY';
                      const itemLots = lots.filter((lt) => lt.item_id === line.item_id && Number(lt.available_quantity) > 0);
                      const pickedForItem = itemLots.reduce((s, lt) => s + Number(picked[lt.id] || 0), 0);
                      return (
                        <div key={line.item_id} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px 12px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: isUtility ? 0 : '8px' }}>
                            <strong>{line.sku} · {line.item} ({line.unit})</strong>
                            {isUtility ? (
                              <span className="pill" style={{ background: '#ecfdf5', color: '#15803d', borderColor: '#bbf7d0' }}>
                                Free / Utility — Unlimited ({reqQty} {line.unit})
                              </span>
                            ) : (
                              <span style={{ fontSize: '13px', fontWeight: 700, color: Math.abs(pickedForItem - Number(reqQty)) < 0.002 ? '#15803d' : '#b45309' }}>
                                Required: {reqQty} {line.unit} | Allocated: {pickedForItem.toFixed(3)} {line.unit}
                              </span>
                            )}
                          </div>
                          {!isUtility && (
                            itemLots.length === 0 ? (
                              <div className="error-box" style={{ padding: '8px 10px', fontSize: '12.5px' }}>
                                No available FIFO stock lots for {line.item}. Receive stock via Buying / Stock Master first.
                              </div>
                            ) : (
                              <div className="table-scroll" style={{ background: '#fff' }}>
                                <table>
                                  <thead>
                                    <tr>
                                      <th>Lot No.</th>
                                      <th>Received Date</th>
                                      <th>Available</th>
                                      <th>Unit Cost</th>
                                      <th>Allocate Qty</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {itemLots.map((lt, ltIdx) => (
                                      <tr key={lt.id}>
                                        <td className="mono" style={{ fontWeight: 700 }}>
                                          {lt.lot_number}{' '}
                                          {ltIdx === 0 && itemLots.length > 1 && (
                                            <span style={{ fontSize: '10.5px', background: '#fef3c7', color: '#92400e', padding: '1px 6px', borderRadius: '999px', fontWeight: 800 }}>
                                              OLDEST (1st)
                                            </span>
                                          )}
                                        </td>
                                        <td>{lt.received_date}</td>
                                        <td>{lt.available_quantity} {lt.unit}</td>
                                        <td>{lt.unit_cost}</td>
                                        <td>
                                          <input
                                            type="number"
                                            min="0"
                                            step="0.001"
                                            max={lt.available_quantity}
                                            value={picked[lt.id] || ''}
                                            onChange={(e) => setPicked({ ...picked, [lt.id]: e.target.value })}
                                            style={{ maxWidth: '120px' }}
                                          />
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="form-grid" style={{ marginBottom: '12px' }}>
                <label>
                  Direct Labour / {selectedBomObj?.output_unit || 'Unit'} ({symbol})
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={orderLaborRate}
                    onChange={(e) => {
                      setOrderLaborRate(e.target.value);
                      setOrderLaborCost((Number(e.target.value || 0) * Number(orderOutputQty || 0)).toFixed(2));
                    }}
                  />
                  <small className="muted">Total Labour: {fmt.format(Number(orderLaborCost || 0))}</small>
                </label>
                <label>
                  Factory Overhead / {selectedBomObj?.output_unit || 'Unit'} ({symbol})
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={orderOverheadRate}
                    onChange={(e) => {
                      setOrderOverheadRate(e.target.value);
                      setOrderOverheadCost((Number(e.target.value || 0) * Number(orderOutputQty || 0)).toFixed(2));
                    }}
                  />
                  <small className="muted">Total Overhead: {fmt.format(Number(orderOverheadCost || 0))}</small>
                </label>
                <label>
                  Remarks
                  <input value={orderRemarks} onChange={(e) => setOrderRemarks(e.target.value)} placeholder="Optional batch notes" />
                </label>
              </div>

              <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '8px', padding: '12px 14px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', fontSize: '13.5px', marginBottom: '14px' }}>
                <span>Raw Material: <strong>{fmt.format(estOrderRawCost)}</strong></span>
                <span>Labour + Overhead: <strong>{fmt.format(Number(orderLaborCost || 0) + Number(orderOverheadCost || 0))}</strong></span>
                <span>Net Batch Cost: <strong>{fmt.format(estOrderNetCost)}</strong></span>
                <span style={{ color: '#0369a1' }}>
                  Batch Unit Cost: <strong>{fmt.format(estOrderUnitCost)} / {selectedBomObj?.output_unit || 'Unit'}</strong>
                </span>
              </div>

              <div className="dialog-actions">
                <button type="button" className="button secondary" onClick={() => setShowOrderModal(false)}>Cancel</button>
                <button type="submit" className="button primary" disabled={busy}>
                  {busy ? 'Saving Draft…' : 'Save Production Order Draft'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* PRODUCTION ORDER DETAIL MODAL */}
      {viewOrder && (
        <div
          className="modal-backdrop"
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 75, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', overflowY: 'auto' }}
          onClick={() => setViewOrder(null)}
        >
          <section className="modal-card" style={{ width: '100%', maxWidth: '680px' }} onClick={(e) => e.stopPropagation()}>
            <div className="dialog-heading">
              <div>
                <p className="eyebrow">PRODUCTION BATCH DETAIL</p>
                <h2 style={{ margin: 0 }}>{viewOrder.order_number} · {viewOrder.bom}</h2>
              </div>
              <button type="button" className="icon-button" aria-label="Close detail" onClick={() => setViewOrder(null)}>
                <X size={16} />
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px', marginBottom: '14px', fontSize: '13.5px' }}>
              <div><strong>Finished Item:</strong> {viewOrder.output_item}</div>
              <div><strong>New Batch Lot #:</strong> <span className="mono" style={{ fontWeight: 800, color: '#0369a1' }}>{viewOrder.output_lot}</span></div>
              <div><strong>Output Quantity:</strong> {Number(viewOrder.output_quantity)} {viewOrder.output_unit}</div>
              <div><strong>Date:</strong> {viewOrder.posting_date}</div>
              <div><strong>Raw Cost:</strong> {fmt.format(Number(viewOrder.total_raw_cost))}</div>
              <div><strong>Labour + Overhead:</strong> {fmt.format(Number(viewOrder.labor_cost) + Number(viewOrder.overhead_cost))}</div>
              <div><strong>Net Production Cost:</strong> <strong>{fmt.format(Number(viewOrder.net_production_cost))}</strong></div>
              <div><strong>Batch Unit Cost:</strong> <strong>{fmt.format(Number(viewOrder.unit_cost))} / {viewOrder.output_unit}</strong></div>
            </div>
            {viewOrder.consumptions.length > 0 && (
              <div className="table-scroll" style={{ marginBottom: '14px' }}>
                <table>
                  <thead><tr><th>Raw Material</th><th>Consumed Lot</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead>
                  <tbody>
                    {viewOrder.consumptions.map((c, i) => (
                      <tr key={i}>
                        <td>{c.sku} · {c.item_name}</td>
                        <td className="mono">{c.lot_number}</td>
                        <td>{c.quantity} {c.unit}</td>
                        <td>{c.rate}</td>
                        <td><strong>{fmt.format(Number(c.amount))}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="dialog-actions">
              {viewOrder.status !== 'COMPLETED' && canApprove && viewOrder.voucher_id && (
                <button
                  type="button"
                  className="button primary"
                  disabled={busy}
                  onClick={() => {
                    const target = viewOrder;
                    setViewOrder(null);
                    void approveOrderVoucher(target);
                  }}
                >
                  <CheckCircle2 size={14} /> Approve &amp; Post Batch
                </button>
              )}
              <button type="button" className="button secondary" onClick={() => setViewOrder(null)}>Close</button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
