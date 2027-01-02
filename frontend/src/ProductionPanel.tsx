import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertTriangle, CheckCircle2, Download, Edit2, Eye, Factory, Layers, Mail, MessageCircle, Plus, Printer, QrCode, RefreshCw, Trash2, X,
} from 'lucide-react';
import { request } from './api';
import { BarcodeLookupModal } from './BarcodeLookupModal';
import { JobWorkMaterialPanel } from './JobWorkMaterialPanel';
import { buildDispatchAlertMsg, buildMailtoUrl, buildWhatsAppUrl } from './commTemplates';
import { InwardGrnModal } from './InwardGrnModal';
import { StickerPrinterModal } from './StickerPrinterModal';
import type { CompanyDetails, InventoryLotRecord, LotPieceRecord, PartyRecord, StockItemRecord } from './types';

type LotRecord = InventoryLotRecord;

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
  order_type: 'OWN' | 'JOB_WORK' | 'FABRICATION' | 'ASSEMBLY';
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

  const [subTab, setSubTab] = useState<'orders' | 'boms' | 'requests' | 'jobwork' | 'dispatch'>('boms');
  const [items, setItems] = useState<StockItemRecord[]>([]);
  const [lots, setLots] = useState<LotRecord[]>([]);
  const [suppliers, setSuppliers] = useState<PartyRecord[]>([]);
  const [showInwardGrn, setShowInwardGrn] = useState(false);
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
  const [orderType, setOrderType] = useState<'OWN' | 'JOB_WORK' | 'FABRICATION' | 'ASSEMBLY'>('OWN');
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
  const [orderScrapItemId, setOrderScrapItemId] = useState('');
  const [orderScrapQty, setOrderScrapQty] = useState('');
  const [orderScrapValue, setOrderScrapValue] = useState('');
  const [mrpLoading, setMrpLoading] = useState(false);
  const [mrpResult, setMrpResult] = useState<{
    max_producible_qty: string; ready_to_produce: boolean; shortage_count: number;
    est_raw_cost: string; est_total_cost: string; est_unit_cost: string; output_unit: string;
    components: { item_id: number; sku: string; name: string; unit: string; required_qty: string; effective_available: string; reserved_qty: string; shortage_qty: string; status: string }[];
  } | null>(null);
  const [picked, setPicked] = useState<Record<number, string>>({});
  const [viewOrder, setViewOrder] = useState<ProductionOrderRecord | null>(null);
  const [stickerLot, setStickerLot] = useState<LotRecord | null>(null);
  const [showBarcodeModal, setShowBarcodeModal] = useState(false);
  const findOutputLot = (order: ProductionOrderRecord): LotRecord | null => (
    lots.find((lt) => lt.lot_number === order.output_lot) || null
  );
  const [dispatches, setDispatches] = useState<any[]>([]);
  const [dispatchRefs, setDispatchRefs] = useState<Record<number, string>>({});
  const [dispatchParcels, setDispatchParcels] = useState<Record<number, string>>({});
  const [viewDispatch, setViewDispatch] = useState<any | null>(null);
  const [dispatchLotsDraft, setDispatchLotsDraft] = useState<Record<number, string>>({});
  const [dispatchPiecesDraft, setDispatchPiecesDraft] = useState<Record<number, number[]>>({});
  const [dispatchCutPieces, setDispatchCutPieces] = useState<Record<number, Record<number, string>>>({});
  const [dispatchQuickRange, setDispatchQuickRange] = useState<Record<number, string>>({});
  const [dispatchGenQtyPerPack, setDispatchGenQtyPerPack] = useState<Record<number, string>>({});
  const [dispatchGenBusy, setDispatchGenBusy] = useState<number | null>(null);
  const [dispatchPiecesCache, setDispatchPiecesCache] = useState<Record<number, LotPieceRecord[]>>({});
  const [dispatchOpenLotPiece, setDispatchOpenLotPiece] = useState<number | null>(null);
  const [dispatchNotesDraft, setDispatchNotesDraft] = useState('');
  const [dispatchLinePacks, setDispatchLinePacks] = useState<Record<number, { pkgs_text: string; piece_nos: string }>>({});
  const [dispatchModalError, setDispatchModalError] = useState('');
  const [dispatchSubmitting, setDispatchSubmitting] = useState(false);

  const isFactoryStaffOnly = roleUpper === 'STAFF' && props.company.default_cost_centre === 'FACTORY';
  const canSeeDispatchPrices = (d: any) => !isFactoryStaffOnly && !d?.metadata?._prices_hidden;
  const cleanDispatchNarr = (raw: unknown) => String(raw || '').replace(/(\s*\[DISPATCHED:[^\]]*\])+/g, (m) => {
    const matches = m.match(/\[DISPATCHED:[^\]]*\]/g) || [];
    return matches.length ? ` ${matches[matches.length - 1]}` : '';
  }).trim();

  const fetchData = async () => {
    setLoading(true);
    setError('');
    try {
      const [itemRows, lotRows, bomRows, orderRows, vRows, partyRows] = await Promise.all([
        request<StockItemRecord[]>(`/companies/${props.company.id}/items/`),
        request<LotRecord[]>(`/companies/${props.company.id}/lots/`),
        request<BomRecord[]>(`/companies/${props.company.id}/boms/`),
        request<ProductionOrderRecord[]>(`/companies/${props.company.id}/production-orders/`),
        request<any[]>(`/companies/${props.company.id}/vouchers/`).catch(() => []),
        request<any[]>(`/companies/${props.company.id}/parties/`).catch(() => []),
      ]);
      const partyObjMap = Object.fromEntries((partyRows || []).map((pt: any) => [String(pt.id), pt]));
      setItems(itemRows);
      setLots(lotRows);
      setBoms(bomRows);
      setOrders(orderRows);
      setSuppliers((partyRows || []).filter((pt: any) => String(pt.party_type || '').toUpperCase() === 'SUPPLIER'));
      setDispatches(
        (vRows || [])
          .filter((v: any) => {
            const vType = String(v.type || v.voucher_type || '').toUpperCase();
            const docType = String(v.metadata?.doc_type || '').toUpperCase();
            const narr = String(v.narration || '').toUpperCase();
            return (vType === 'SAL' || vType === 'SALES' || !vType) &&
              (docType === 'CHALLAN' || narr.includes('[FACTORY DISPATCH]') || narr.includes('[DELIVERY CHALLAN]'));
          })
          .map((v: any) => {
            const pObj = partyObjMap[String(v.party_id || '')] || null;
            return {
              ...v,
              _partyObj: pObj,
              _partyName: pObj?.name || v.party || v.metadata?.party_name || '—',
            };
          })
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load manufacturing data.');
    } finally {
      setLoading(false);
    }
  };

  const openDispatchModal = (d: any) => {
    const allocs: any[] = Array.isArray(d.lot_allocations) ? d.lot_allocations.filter((a: any) => a.direction === 'OUT') : [];
    const lotDraft: Record<number, string> = {};
    allocs.forEach((a: any) => {
      const prev = Number(lotDraft[a.lot_id] || 0);
      lotDraft[a.lot_id] = String(Number((prev + Number(a.quantity || 0)).toFixed(3)));
    });
    const savedPieces = (d.metadata?.selected_pieces && typeof d.metadata.selected_pieces === 'object')
      ? d.metadata.selected_pieces as Record<string, number[]>
      : {};
    const pieceDraft: Record<number, number[]> = {};
    Object.entries(savedPieces).forEach(([k, arr]) => {
      if (Array.isArray(arr)) pieceDraft[Number(k)] = arr.map((x) => Number(x)).filter((n) => Number.isFinite(n));
    });
    setDispatchLotsDraft(lotDraft);
    setDispatchPiecesDraft(pieceDraft);
    const savedCuts = (d.metadata?.cut_pieces && typeof d.metadata.cut_pieces === 'object')
      ? d.metadata.cut_pieces as Record<string, Record<string, string>>
      : {};
    const cutDraft: Record<number, Record<number, string>> = {};
    Object.entries(savedCuts).forEach(([lid, mp]) => {
      if (mp && typeof mp === 'object') {
        const inner: Record<number, string> = {};
        Object.entries(mp).forEach(([pn, q]) => { inner[Number(pn)] = String(q); });
        cutDraft[Number(lid)] = inner;
      }
    });
    setDispatchCutPieces(cutDraft);
    setDispatchQuickRange({});
    setDispatchModalError('');
    setViewDispatch(d);
    // Auto-open the first allocated lot that already has sticker pieces so /1, /2, /3… chips appear instantly!
    const firstPieceLotId = allocs.map((a: any) => Number(a.lot_id)).find((lid) => {
      const lt = lots.find((l) => l.id === lid);
      return lt && (lt.pieces_in_stock || 0) > 0;
    });
    if (firstPieceLotId) {
      setDispatchOpenLotPiece(firstPieceLotId);
      if (!dispatchPiecesCache[firstPieceLotId]) {
        void request<LotPieceRecord[]>(`/companies/${props.company.id}/lots/${firstPieceLotId}/pieces/`)
          .then((rows) => setDispatchPiecesCache((prev) => ({ ...prev, [firstPieceLotId]: rows })))
          .catch(() => {});
      }
    } else {
      setDispatchOpenLotPiece(null);
    }
    setDispatchNotesDraft(String(d.metadata?.dispatch_notes || ''));
    const savedLinePackNotes = (d.metadata?.line_pack_notes && typeof d.metadata.line_pack_notes === 'object')
      ? d.metadata.line_pack_notes as Record<string, { pkgs_text?: string; piece_nos?: string }>
      : {};
    const lpDraft: Record<number, { pkgs_text: string; piece_nos: string }> = {};
    (Array.isArray(d.metadata?.line_items) ? d.metadata.line_items : []).forEach((li: any, idx: number) => {
      const ov = savedLinePackNotes[String(idx)] || {};
      lpDraft[idx] = {
        pkgs_text: String(ov.pkgs_text ?? li.pkgs_text ?? ''),
        piece_nos: String(ov.piece_nos ?? li.piece_nos ?? ''),
      };
    });
    setDispatchLinePacks(lpDraft);
    setDispatchModalError('');
    setViewDispatch(d);
  };

  const generatePiecesForDispatchLot = async (lt: LotRecord) => {
    const avail = Number(lt.available_quantity || 0);
    const defaultPer = Number(lt.qty_per_pack || 0) || (avail >= 250 ? 250 : avail);
    const perPack = Number((dispatchGenQtyPerPack[lt.id] ?? String(defaultPer)).trim());
    if (!Number.isFinite(perPack) || perPack <= 0) {
      setDispatchModalError(`Enter a valid Qty per ${lt.pack_type || 'Roll/Box'} for ${lt.lot_number}.`);
      return;
    }
    const packCount = Math.floor(avail / perPack);
    const looseQty = Number((avail - packCount * perPack).toFixed(3));
    if (packCount <= 0 && looseQty <= 0) {
      setDispatchModalError(`Available quantity in ${lt.lot_number} is 0.`);
      return;
    }
    if (packCount > 500) {
      setDispatchModalError(`That would create ${packCount} pieces (max 500 per batch). Enter a larger Qty per Pack (e.g. ${Math.ceil(avail / 200)}).`);
      return;
    }
    setDispatchGenBusy(lt.id);
    setDispatchModalError('');
    try {
      await request(`/companies/${props.company.id}/lots/${lt.id}/pieces/`, {
        method: 'POST',
        body: JSON.stringify({
          mode: 'generate',
          pack_count: packCount,
          qty_per_pack: perPack.toFixed(3),
          loose_qty: looseQty > 0 ? looseQty.toFixed(3) : '0.000',
        }),
      });
      const [rows, updatedLots] = await Promise.all([
        request<LotPieceRecord[]>(`/companies/${props.company.id}/lots/${lt.id}/pieces/`),
        request<LotRecord[]>(`/companies/${props.company.id}/lots/`),
      ]);
      setDispatchPiecesCache((prev) => ({ ...prev, [lt.id]: rows }));
      setLots(updatedLots);
      setDispatchOpenLotPiece(lt.id);
    } catch (reason) {
      setDispatchModalError(reason instanceof Error ? reason.message : 'Could not generate sticker pieces.');
    } finally {
      setDispatchGenBusy(null);
    }
  };

  const toggleDispatchPiecePicker = async (lotId: number) => {
    if (dispatchOpenLotPiece === lotId) {
      setDispatchOpenLotPiece(null);
      return;
    }
    setDispatchOpenLotPiece(lotId);
    if (!dispatchPiecesCache[lotId]) {
      try {
        const rows = await request<LotPieceRecord[]>(`/companies/${props.company.id}/lots/${lotId}/pieces/`);
        setDispatchPiecesCache((prev) => ({ ...prev, [lotId]: rows }));
      } catch (reason) {
        setDispatchModalError(reason instanceof Error ? reason.message : 'Could not load lot sticker pieces.');
      }
    }
  };

  const recomputeLotQtyFromPieces = (
    lotId: number,
    selectedNos: number[],
    cutsMap: Record<number, string>,
  ) => {
    const pieces = dispatchPiecesCache[lotId] || [];
    const sumQty = pieces
      .filter((p) => p.status === 'IN_STOCK' && selectedNos.includes(p.piece_no))
      .reduce((s, p) => {
        const cutRaw = cutsMap[p.piece_no];
        const useQty = cutRaw !== undefined && cutRaw.trim() !== '' ? Number(cutRaw) : Number(p.quantity || 0);
        return s + (Number.isFinite(useQty) && useQty > 0 ? useQty : 0);
      }, 0);
    setDispatchLotsDraft((prev) => ({ ...prev, [lotId]: sumQty > 0 ? Number(sumQty.toFixed(3)).toString() : '' }));
  };

  const toggleDispatchPieceNo = (lotId: number, pieceNo: number) => {
    const cur = dispatchPiecesDraft[lotId] || [];
    const next = cur.includes(pieceNo) ? cur.filter((x) => x !== pieceNo) : [...cur, pieceNo].sort((a, b) => a - b);
    const cutsForLot = { ...(dispatchCutPieces[lotId] || {}) };
    if (!next.includes(pieceNo)) delete cutsForLot[pieceNo];
    setDispatchPiecesDraft((prev) => ({ ...prev, [lotId]: next }));
    setDispatchCutPieces((prev) => ({ ...prev, [lotId]: cutsForLot }));
    recomputeLotQtyFromPieces(lotId, next, cutsForLot);
  };

  const applyQuickRangeToLot = (lotId: number, rangeStr: string) => {
    const pieces = (dispatchPiecesCache[lotId] || []).filter((p) => p.status === 'IN_STOCK');
    const availableNos = new Set(pieces.map((p) => p.piece_no));
    const chosen = new Set<number>();
    rangeStr.split(',').forEach((part) => {
      const token = part.trim();
      if (!token) return;
      const m = token.match(/^(\d+)\s*-\s*(\d+)$/);
      if (m) {
        const start = Math.min(Number(m[1]), Number(m[2]));
        const end = Math.max(Number(m[1]), Number(m[2]));
        for (let i = start; i <= end; i++) {
          if (availableNos.has(i)) chosen.add(i);
        }
      } else if (/^\d+$/.test(token)) {
        const n = Number(token);
        if (availableNos.has(n)) chosen.add(n);
      }
    });
    const next = Array.from(chosen).sort((a, b) => a - b);
    const cutsForLot = dispatchCutPieces[lotId] || {};
    setDispatchPiecesDraft((prev) => ({ ...prev, [lotId]: next }));
    recomputeLotQtyFromPieces(lotId, next, cutsForLot);
  };

  const setPieceCutQty = (lotId: number, pieceNo: number, rawVal: string, maxQty: number) => {
    const trimmed = rawVal.trim();
    const num = trimmed === '' ? NaN : Number(trimmed);
    const safeVal = trimmed === '' ? '' : (Number.isFinite(num) && num > maxQty ? String(maxQty) : trimmed);
    const cutsForLot = { ...(dispatchCutPieces[lotId] || {}) };
    if (safeVal === '') delete cutsForLot[pieceNo];
    else cutsForLot[pieceNo] = safeVal;
    const cur = dispatchPiecesDraft[lotId] || [];
    const next = cur.includes(pieceNo) ? cur : [...cur, pieceNo].sort((a, b) => a - b);
    setDispatchCutPieces((prev) => ({ ...prev, [lotId]: cutsForLot }));
    setDispatchPiecesDraft((prev) => ({ ...prev, [lotId]: next }));
    recomputeLotQtyFromPieces(lotId, next, cutsForLot);
  };

  const submitFullDispatch = async (v: any) => {
    const lrText = (dispatchRefs[v.id] ?? String(v.metadata?.transport_ref || '')).trim();
    const parcelsText = (dispatchParcels[v.id] ?? String(v.metadata?.total_parcels || '')).trim();
    if (!lrText) {
      setDispatchModalError('Please enter LR No. / Tempo / Vehicle details before submitting dispatch.');
      return;
    }
    const isDraft = v.status === 'DRAFT';
    const canEditLots = isDraft && !Boolean(v.metadata?.challan_gl_posted);
    let lotAllocPayload: { lot_id: number; quantity: string; direction: 'OUT' }[] | undefined;
    let selectedPiecesPayload: Record<string, number[]> | undefined;
    let cutPiecesPayload: Record<string, Record<string, string>> | undefined;
    if (canEditLots) {
      const entries = Object.entries(dispatchLotsDraft)
        .map(([lid, q]) => ({ lot_id: Number(lid), qty: Number(q || 0) }))
        .filter((e) => e.qty > 0);
      if (entries.length === 0) {
        setDispatchModalError('Please allocate at least one Lot / Rack with quantity > 0.');
        return;
      }
      // Validate per-item total matches required line qty
      const lineItems: any[] = Array.isArray(v.metadata?.line_items) ? v.metadata.line_items : [];
      const reqByItem = new Map<number, number>();
      lineItems.forEach((li: any) => {
        const iid = Number(li.item_id || 0);
        if (iid) reqByItem.set(iid, Number(((reqByItem.get(iid) || 0) + Number(li.quantity || 0)).toFixed(3)));
      });
      const allocByItem = new Map<number, number>();
      entries.forEach((e) => {
        const lt = lots.find((l) => l.id === e.lot_id);
        if (lt) allocByItem.set(lt.item_id, Number(((allocByItem.get(lt.item_id) || 0) + e.qty).toFixed(3)));
      });
      for (const [iid, reqQty] of reqByItem.entries()) {
        const gotQty = allocByItem.get(iid) || 0;
        if (Math.abs(gotQty - reqQty) > 0.0005) {
          const itObj = items.find((i) => i.id === iid);
          setDispatchModalError(
            `${itObj?.name || `Item #${iid}`}: allocated ${gotQty} must match required ${reqQty} ${itObj?.unit || ''}.`
          );
          return;
        }
      }
      lotAllocPayload = entries.map((e) => ({ lot_id: e.lot_id, quantity: e.qty.toFixed(3), direction: 'OUT' }));
      selectedPiecesPayload = {};
      cutPiecesPayload = {};
      entries.forEach((e) => {
        const pnos = dispatchPiecesDraft[e.lot_id];
        if (Array.isArray(pnos) && pnos.length > 0) {
          selectedPiecesPayload![String(e.lot_id)] = pnos;
          const cuts = dispatchCutPieces[e.lot_id];
          if (cuts) {
            const cleanCuts: Record<string, string> = {};
            pnos.forEach((pn) => {
              const cv = cuts[pn];
              if (cv !== undefined && String(cv).trim() !== '' && Number(cv) > 0) {
                cleanCuts[String(pn)] = Number(cv).toFixed(3);
              }
            });
            if (Object.keys(cleanCuts).length > 0) cutPiecesPayload![String(e.lot_id)] = cleanCuts;
          }
        }
      });
    }
    setDispatchSubmitting(true);
    setDispatchModalError('');
    try {
      const bodyObj: Record<string, unknown> = {
        dispatch_only: true,
        post_challan_gl: canEditLots,
        metadata: {
          doc_type: 'CHALLAN',
          transport_ref: lrText,
          total_parcels: parcelsText,
          dispatch_notes: dispatchNotesDraft.trim(),
          dispatch_status: 'DISPATCHED',
          dispatched_from: 'FACTORY',
          line_pack_notes: Object.fromEntries(
            Object.entries(dispatchLinePacks).map(([k, val]) => [k, { pkgs_text: val.pkgs_text.trim(), piece_nos: val.piece_nos.trim() }])
          ),
          ...(selectedPiecesPayload ? { selected_pieces: selectedPiecesPayload } : {}),
          ...(cutPiecesPayload && Object.keys(cutPiecesPayload).length > 0 ? { cut_pieces: cutPiecesPayload } : {}),
        },
      };
      if (lotAllocPayload) bodyObj.lot_allocations = lotAllocPayload;
      await request(`/vouchers/${v.id}/`, {
        method: 'PATCH',
        body: JSON.stringify(bodyObj),
      });
      const label = v.metadata?.source_proforma_number
        ? `${v.metadata.source_proforma_number} (${v.number})`
        : v.number;
      props.onMessage(`Dispatch submitted for ${label} — LR: ${lrText}${parcelsText ? ` · ${parcelsText}` : ''}. ${isDraft ? 'Ready for Accounts Tax Invoice approval!' : ''}`);
      setViewDispatch(null);
      await Promise.all([fetchData(), props.onRefresh()]);
    } catch (reason) {
      setDispatchModalError(reason instanceof Error ? reason.message : 'Could not submit dispatch.');
    } finally {
      setDispatchSubmitting(false);
    }
  };

  const submitFactoryDispatch = async (v: any) => {
    const lrText = (dispatchRefs[v.id] ?? String(v.metadata?.transport_ref || '')).trim();
    const parcelsText = (dispatchParcels[v.id] ?? String(v.metadata?.total_parcels || '')).trim();
    if (!lrText) {
      props.onMessage('Please enter LR No. / Tempo / Vehicle details before submitting.');
      return;
    }
    try {
      await request(`/vouchers/${v.id}/`, {
        method: 'PATCH',
        body: JSON.stringify({
          dispatch_only: true,
          metadata: {
            doc_type: 'CHALLAN',
            transport_ref: lrText,
            total_parcels: parcelsText,
            dispatch_status: 'DISPATCHED',
            dispatched_from: 'FACTORY',
          },
        }),
      });
      props.onMessage(`Dispatch updated for ${v.metadata?.source_proforma_number || v.number} (${lrText}${parcelsText ? ` · ${parcelsText}` : ''}). Ready for Sales Tax Invoice.`);
      await Promise.all([fetchData(), props.onRefresh()]);
    } catch (reason) {
      props.onMessage(reason instanceof Error ? reason.message : 'Could not update dispatch details.');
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

  const escHtml = (v: unknown) => String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const openPrintWindow = (title: string, bodyHtml: string) => {
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) {
      setError('Please allow pop-ups to print or save as PDF.');
      return;
    }
    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escHtml(title)}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    html, body { height: 100%; }
    body { font-family: Arial, sans-serif; color: #0f172a; margin: 0; font-size: 12.5px; min-height: 268mm; display: flex; flex-direction: column; }
    .page-body { flex: 1; }
    .hdr { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px; }
    .hdr h1 { margin: 0; font-size: 18px; }
    .hdr .sub { font-size: 11px; color: #475569; margin-top: 2px; }
    .badge { display: inline-block; padding: 3px 9px; border: 1px solid #0f172a; border-radius: 4px; font-weight: 700; font-size: 11px; }
    .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; margin-bottom: 14px; }
    .card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
    .card .lbl { font-size: 10px; text-transform: uppercase; color: #64748b; font-weight: 700; }
    .card .val { font-size: 13px; font-weight: 700; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
    th { background: #f1f5f9; font-size: 11px; text-transform: uppercase; }
    .num { text-align: right; }
    .sum-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; margin-bottom: 14px; }
    .total-box { border: 2px solid #0f172a; border-radius: 6px; padding: 8px 12px; display: flex; justify-content: space-between; font-size: 14px; font-weight: 800; background: #f8fafc; }
    .remarks { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; margin-bottom: 18px; background: #fffbeb; }
    .signs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; margin-top: auto; padding-top: 30px; padding-bottom: 6px; text-align: center; }
    .sign-line { border-top: 1px solid #0f172a; padding-top: 5px; font-size: 11px; font-weight: 700; }
  </style>
</head>
<body>
  <div class="page-body">${bodyHtml}</div>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`);
    win.document.close();
  };

  const printBomJobCard = (bom: any) => {
    const rawLines = bom.lines || [];
    let totalInputQty = 0;
    let totalRawCost = 0;
    const linesHtml = rawLines.map((ln: any, idx: number) => {
      const qty = Number(ln.quantity || 0);
      const itemObj = items.find((it) => String(it.id) === String(ln.item || ln.item_id));
      const rate = Number(ln.unit_cost || ln.rate || itemObj?.purchase_rate || 0);
      const amt = qty * rate;
      totalInputQty += qty;
      totalRawCost += amt;
      const sku = ln.item_sku || ln.sku || itemObj?.sku || '';
      const name = ln.item_name || itemObj?.name || '';
      const unit = ln.unit || itemObj?.unit || '';
      return `
      <tr>
        <td>${idx + 1}</td>
        <td>${sku ? escHtml(sku) + ' · ' : ''}${escHtml(name)}</td>
        <td class="num">${qty.toFixed(3)} ${escHtml(unit)}</td>
        <td class="num">${Number(ln.wastage_percent || 0)}%</td>
        <td class="num">${fmt.format(rate)}</td>
        <td class="num">${fmt.format(amt)}</td>
      </tr>`;
    }).join('');

    const outQty = Number(bom.output_quantity || 1);
    const outUnit = bom.output_unit || 'Unit';
    const wastePct = Number(rawLines[0]?.wastage_percent || bom.wastage_percent || 0);
    const wasteQty = (totalInputQty * wastePct) / 100;
    const netFinishWt = Math.max(0, totalInputQty - wasteQty);
    const laborPerUnit = Number(bom.labor_cost_per_unit ?? bom.labor_cost ?? 0);
    const overheadPerUnit = Number(bom.overhead_cost_per_unit ?? bom.overhead_cost ?? 0);
    const matCostPerUnit = outQty > 0 ? totalRawCost / outQty : 0;
    const expPerUnit = laborPerUnit + overheadPerUnit;
    const finalUnitCostPerUnit = matCostPerUnit + expPerUnit;

    const rawNote = String(bom.notes || '').trim();
    const cleanNote = rawNote.toLowerCase().includes('copied from tallybiz') ? '' : rawNote;

    const html = `
      <div class="hdr">
        <div>
          <h1>${escHtml(props.company.name)}</h1>
          <div class="sub">BILL OF MATERIALS (BOM SHEET) · STANDARD JOB CARD</div>
        </div>
        <div class="badge">${escHtml(bom.code)}</div>
      </div>
      <div class="grid">
        <div class="card"><div class="lbl">Recipe / BOM Name</div><div class="val">${escHtml(bom.name)}</div></div>
        <div class="card"><div class="lbl">Finished Product</div><div class="val">${escHtml(bom.output_item_name || bom.output_item || '')}</div></div>
        <div class="card"><div class="lbl">Standard Output Qty</div><div class="val">${outQty} ${escHtml(outUnit)}</div></div>
        <div class="card"><div class="lbl">Cost Centre</div><div class="val">FACTORY</div></div>
      </div>
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#334155;margin-bottom:4px;">1. Raw Material Mix</div>
      <table>
        <thead>
          <tr>
            <th style="width:28px">#</th>
            <th>Raw Material / Utility</th>
            <th class="num">Qty</th>
            <th class="num">Waste %</th>
            <th class="num">Rate (₹)</th>
            <th class="num">Amount (₹)</th>
          </tr>
        </thead>
        <tbody>
          ${linesHtml || '<tr><td colspan="6">No material lines</td></tr>'}
          <tr style="font-weight:700;background:#f8fafc;">
            <td colspan="2">Total Raw Input</td>
            <td class="num">${totalInputQty.toFixed(2)}</td>
            <td class="num">—</td>
            <td class="num">—</td>
            <td class="num">${fmt.format(totalRawCost)}</td>
          </tr>
        </tbody>
      </table>
      <div class="sum-grid">
        <div class="card">
          <div class="lbl" style="margin-bottom:6px;">2. Process Waste &amp; Finish Output</div>
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span>Waste (${wastePct}%):</span><strong style="color:#dc2626">-${wasteQty.toFixed(3)}</strong></div>
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span>Net Finish Weight:</span><strong>${netFinishWt.toFixed(3)}</strong></div>
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span>Output Qty:</span><strong>${outQty} ${outUnit}</strong></div>
          <div style="display:flex;justify-content:space-between;"><span>Weight per 1 ${outUnit}:</span><strong>${outQty > 0 ? ((netFinishWt / outQty) * 1000).toFixed(1) + ' gm' : '—'}</strong></div>
        </div>
        <div class="card">
          <div class="lbl" style="margin-bottom:6px;">3. Labour, Expense &amp; Costing (/ ${outUnit})</div>
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span>Labour Work / ${outUnit}:</span><strong>${fmt.format(laborPerUnit)}</strong></div>
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span>Factory Expense / ${outUnit}:</span><strong>${fmt.format(overheadPerUnit)}</strong></div>
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span>Cost of Material / ${outUnit}:</span><strong>${fmt.format(matCostPerUnit)}</strong></div>
          <div style="display:flex;justify-content:space-between;"><span>Total Expense / ${outUnit}:</span><strong>${fmt.format(expPerUnit)}</strong></div>
        </div>
      </div>
      <div class="total-box">
        <span>Final Unit Cost (Per ${outUnit})</span>
        <span>${fmt.format(finalUnitCostPerUnit)} / ${outUnit}</span>
      </div>
      ${cleanNote ? `<div class="remarks" style="margin-top:12px;"><strong>Notes / Instructions:</strong> ${escHtml(cleanNote)}</div>` : ''}
    `;
    const preparedName = bom.created_by_name || bom.created_by_username || bom.prepared_by || 'Factory Staff';
    const signsHtml = `<div class="signs" style="margin-top:auto;padding-top:20px;"><div><div style="font-weight:600;margin-bottom:6px;font-size:11px;color:#0f172a;min-height:15px;">${escHtml(preparedName)}</div><div class="sign-line">Prepared By</div></div><div><div style="min-height:15px;margin-bottom:6px;"></div><div class="sign-line">Production Manager</div></div><div><div style="min-height:15px;margin-bottom:6px;"></div><div class="sign-line">Approved By</div></div></div>`;
    openPrintWindow(`BOM-${bom.code}`, html + '</div>' + signsHtml + '<div>');
  };

  const printBatchJobCard = (order: any) => {
    const consHtml = (order.consumptions || []).map((c: any, idx: number) => `
      <tr>
        <td>${idx + 1}</td>
        <td>${escHtml(c.sku)} · ${escHtml(c.item_name)}</td>
        <td>${escHtml(c.lot_number)}</td>
        <td class="num">${escHtml(c.quantity)} ${escHtml(c.unit)}</td>
        <td class="num">${escHtml(c.rate)}</td>
        <td class="num">${fmt.format(Number(c.amount || 0))}</td>
      </tr>`).join('');
    const html = `
      <div class="hdr">
        <div>
          <h1>${escHtml(props.company.name)}</h1>
          <div class="sub">PRODUCTION BATCH JOB CARD (FACTORY COST CENTRE)</div>
        </div>
        <div class="badge">${escHtml(order.order_number)} · ${escHtml(order.status)}</div>
      </div>
      <div class="grid">
        <div class="card"><div class="lbl">BOM Recipe</div><div class="val">${escHtml(order.bom)}</div></div>
        <div class="card"><div class="lbl">Posting Date</div><div class="val">${escHtml(order.posting_date)}</div></div>
        <div class="card"><div class="lbl">Finished Item</div><div class="val">${escHtml(order.output_item)}</div></div>
        <div class="card"><div class="lbl">New Batch Lot #</div><div class="val">${escHtml(order.output_lot)}</div></div>
        <div class="card"><div class="lbl">Output Quantity</div><div class="val">${Number(order.output_quantity)} ${escHtml(order.output_unit)}</div></div>
        <div class="card"><div class="lbl">Batch Unit Cost</div><div class="val">${fmt.format(Number(order.unit_cost || 0))} / ${escHtml(order.output_unit)}</div></div>
      </div>
      <table>
        <thead><tr><th style="width:30px">#</th><th>Raw Material</th><th>Consumed Lot #</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Amount</th></tr></thead>
        <tbody>${consHtml || '<tr><td colspan="6">No raw material consumptions</td></tr>'}</tbody>
      </table>
      <div class="sum-grid">
        <div class="card"><div class="lbl">Raw Material Cost</div><div class="val">${fmt.format(Number(order.total_raw_cost || 0))}</div></div>
        <div class="card"><div class="lbl">Direct Labour</div><div class="val">${fmt.format(Number(order.labor_cost || 0))}</div></div>
        <div class="card"><div class="lbl">Factory Overhead</div><div class="val">${fmt.format(Number(order.overhead_cost || 0))}</div></div>
        <div class="card"><div class="lbl">Labour + Overhead Total</div><div class="val">${fmt.format(Number(order.labor_cost || 0) + Number(order.overhead_cost || 0))}</div></div>
      </div>
      <div class="total-box"><span>Net Production Batch Cost</span><span>${fmt.format(Number(order.net_production_cost || 0))}</span></div>
      ${order.remarks ? `<div class="remarks" style="margin-top:12px"><strong>Remarks / Narration:</strong> ${escHtml(order.remarks)}</div>` : ''}
    `;
    const batchPreparedName = order.created_by_name || order.created_by_username || order.prepared_by || 'Factory Staff';
    const batchSigns = `<div class="signs" style="margin-top:auto;padding-top:20px;"><div><div style="font-weight:600;margin-bottom:6px;font-size:11px;color:#0f172a;min-height:15px;">${escHtml(batchPreparedName)}</div><div class="sign-line">Prepared By</div></div><div><div style="min-height:15px;margin-bottom:6px;"></div><div class="sign-line">Production Supervisor</div></div><div><div style="min-height:15px;margin-bottom:6px;"></div><div class="sign-line">QC / Approved By</div></div></div>`;
    openPrintWindow(`Batch-${order.order_number}`, html + '</div>' + batchSigns + '<div>');
  };

  const getDispatchLineWeightKg = (li: any): number => {
    const q = Number(li?.quantity || 0);
    if (!Number.isFinite(q) || q <= 0) return 0;
    const itObj = items.find((it) => String(it.id) === String(li?.item_id || '') || (li?.sku && it.sku === li.sku));
    const u = String(li?.unit || itObj?.unit || '').trim().toLowerCase();
    if (['kg', 'kgs', 'kilogram', 'kilograms'].includes(u)) return q;
    if (['g', 'gm', 'gms', 'gram', 'grams'].includes(u)) return q * 0.001;
    if (['ton', 'tons', 'mt'].includes(u)) return q * 1000;
    const au = String(itObj?.alt_unit || '').trim().toLowerCase();
    const factor = Number(itObj?.alt_unit_factor || 0);
    if (factor > 0) {
      if (['kg', 'kgs', 'kilogram', 'kilograms'].includes(au)) return q * factor;
      if (['g', 'gm', 'gms', 'gram', 'grams'].includes(au)) return q * factor * 0.001;
      if (['ton', 'tons', 'mt'].includes(au)) return q * factor * 1000;
    }
    return 0;
  };

  const getDispatchTotalWeightKg = (d: any): number => {
    const lineItems = Array.isArray(d?.metadata?.line_items) ? d.metadata.line_items : [];
    return lineItems.reduce((sum: number, li: any) => sum + getDispatchLineWeightKg(li), 0);
  };

  const formatParcelsDisplay = (raw: unknown): string => {
    const t = String(raw || '').trim();
    if (!t) return '—';
    if (/^\d+(\.\d+)?$/.test(t)) return Number(t) === 1 ? '1 Parcel' : `${t} Parcels`;
    return t;
  };

  const getDispatchLiveRef = (d: any) => (dispatchRefs[d.id] ?? String(d.metadata?.transport_ref || '')).trim();
  const getDispatchLiveParcels = (d: any) => (dispatchParcels[d.id] ?? String(d.metadata?.total_parcels || '')).trim();

  const formatPartyAddress = (pObj: any): string => {
    if (!pObj) return '';
    const cleanAddr = String(pObj.address || '').replace(/\s+/g, ' ').replace(/,\s*,+/g, ', ').replace(/[\s,]+$/, '').trim();
    const cleanCity = String(pObj.city || '').replace(/\s+/g, ' ').replace(/,\s*,+/g, ', ').replace(/[\s,]+$/, '').trim();
    const cleanPin = String(pObj.postal_code || '').trim();
    const cityPin = [
      cleanCity && cleanAddr.toLowerCase().includes(cleanCity.toLowerCase()) ? '' : cleanCity,
      cleanPin && cleanAddr.includes(cleanPin) ? '' : cleanPin,
    ].filter(Boolean).join(' - ');
    return [cleanAddr, cityPin].filter(Boolean).join(', ').replace(/,\s*,+/g, ', ');
  };

  const csvCell = (val: unknown): string => {
    let s = String(val ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };

  const triggerCsvDownload = (filename: string, headers: string[], rows: unknown[][]) => {
    const csv = ['\uFEFF' + headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const getLotRackSummaryForItem = (d: any, itemId: number): string => {
    const allocs: any[] = Array.isArray(d?.lot_allocations)
      ? d.lot_allocations.filter((a: any) => a.direction === 'OUT' && Number(a.item_id) === Number(itemId))
      : [];
    const savedPieces = (d?.metadata?.selected_pieces && typeof d.metadata.selected_pieces === 'object')
      ? d.metadata.selected_pieces as Record<string, number[]>
      : {};
    if (allocs.length > 0) {
      return allocs.map((a: any) => {
        const ltObj = lots.find((l) => l.id === a.lot_id);
        const lotNo = a.lot_number || ltObj?.lot_number || `Lot#${a.lot_id}`;
        const rack = a.rack_location || ltObj?.rack_location || '';
        const pnos = savedPieces[String(a.lot_id)];
        const pcsTxt = Array.isArray(pnos) && pnos.length > 0 ? ` [Pcs: ${pnos.map((p) => `/${p}`).join(',')}]` : '';
        return `${lotNo}${rack ? ` @ ${rack}` : ''} (${Number(a.quantity || 0)})${pcsTxt}`;
      }).join(', ');
    }
    const liMatch = (Array.isArray(d?.metadata?.line_items) ? d.metadata.line_items : [])
      .find((li: any) => Number(li?.item_id) === Number(itemId));
    return String(liMatch?.lot_summary || '');
  };

  const exportDispatchRegisterCsv = () => {
    const cleanCo = String(props.company.name || 'Company').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    const hideVals = isFactoryStaffOnly;
    const headers = [
      'Source PI #', 'Challan / Tax Inv #', 'Voucher Status', 'Date', 'Customer', 'Customer GSTIN',
      'Items & Qty', 'Total Weight (Kg)', 'Total Parcels', 'LR No. / Vehicle Details',
      'Dispatch Status',
      ...(hideVals ? [] : ['Taxable Base', 'GST Tax', 'Total Amount']),
    ];
    const rows = dispatches.map((d: any) => {
      const lineItems = Array.isArray(d.metadata?.line_items) ? d.metadata.line_items : [];
      const itemsText = lineItems.length > 0
        ? lineItems.map((it: any) => {
            const lotInfo = getLotRackSummaryForItem(d, Number(it.item_id || 0));
            return `${it.item_name || it.name || 'Item'} (${Number(it.quantity || 0)} ${it.unit || ''})${lotInfo ? ` [${lotInfo}]` : ''}`;
          }).join('; ')
        : cleanDispatchNarr(d.narration);
      const wt = getDispatchTotalWeightKg(d);
      const showMoney = !hideVals && !d.metadata?._prices_hidden;
      return [
        d.metadata?.source_proforma_number || '',
        d.number || '',
        d.status || '',
        d.date || '',
        d._partyName || '',
        d._partyObj?.tax_id || d.party_tax_id || '',
        itemsText,
        wt > 0 ? Number(wt.toFixed(2)) : '',
        formatParcelsDisplay(getDispatchLiveParcels(d)).replace(/^—$/, ''),
        getDispatchLiveRef(d),
        d.metadata?.dispatch_status === 'DISPATCHED' ? 'DISPATCHED' : 'PENDING LR',
        ...(hideVals ? [] : showMoney ? [
          Number(d.base || 0).toFixed(2),
          Number(d.tax || 0).toFixed(2),
          Number(d.gross || 0).toFixed(2),
        ] : ['', '', '']),
      ];
    });
    triggerCsvDownload(`Dispatch_Register_${cleanCo}_${today()}.csv`, headers, rows);
  };

  const exportSingleDispatchCsv = (d: any) => {
    const refNo = String(d.metadata?.source_proforma_number || d.number || 'Challan').replace(/^#/, '').replace(/[^a-zA-Z0-9_-]+/g, '_');
    const cleanParty = String(d._partyName || 'Customer').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    const lineItems = Array.isArray(d.metadata?.line_items) ? d.metadata.line_items : [];
    const showMoney = canSeeDispatchPrices(d);
    const headers = [
      'Source PI #', 'Challan / Tax Inv #', 'Date', 'Customer', 'LR / Vehicle', 'Total Parcels',
      'Status', 'Sl No', 'SKU', 'Item Description', 'HSN/SAC', 'Lots & Rack',
      'Qty', 'Unit', 'Weight (Kg)', 'Pkgs', 'Piece Nos',
      ...(showMoney ? ['Rate', 'Disc %', 'Line Amount'] : []),
    ];
    const rows = (lineItems.length ? lineItems : [{ item_name: cleanDispatchNarr(d.narration) || 'Dispatch Items', quantity: 1, unit: '', unit_price: d.base, line_total: d.base }]).map((li: any, idx: number) => {
      const itObj = items.find((it) => String(it.id) === String(li?.item_id || '') || (li?.sku && it.sku === li.sku));
      const rawHsn = String(li.hsn_code || '').trim();
      const masterHsn = String(itObj?.hsn_code || '').trim();
      const bestHsn = masterHsn.length > rawHsn.length ? masterHsn : (rawHsn || masterHsn || '');
      const wt = getDispatchLineWeightKg(li);
      const lotRack = getLotRackSummaryForItem(d, Number(li.item_id || 0));
      return [
        d.metadata?.source_proforma_number || '',
        d.number || '',
        d.date || '',
        d._partyName || '',
        getDispatchLiveRef(d),
        formatParcelsDisplay(getDispatchLiveParcels(d)).replace(/^—$/, ''),
        d.metadata?.dispatch_status === 'DISPATCHED' ? 'DISPATCHED' : 'PENDING LR',
        idx + 1,
        li.sku || itObj?.sku || '',
        li.item_name || li.name || '',
        bestHsn,
        lotRack,
        Number(li.quantity || 0).toFixed(2),
        li.unit || itObj?.unit || '',
        wt > 0 ? Number(wt.toFixed(2)) : '',
        li.pkgs_text || '',
        li.piece_nos || '',
        ...(showMoney ? [
          Number(li.unit_price || 0).toFixed(2),
          Number(li.discount_percentage || 0),
          Number(li.line_total || 0).toFixed(2),
        ] : []),
      ];
    });
    triggerCsvDownload(`Dispatch_${refNo}_${cleanParty}.csv`, headers, rows);
  };

  const getDispatchLinePackInfo = (d: any, li: any, idx?: number): { count: number; packType: string; summary: string; stickerText: string } => {
    const itemIdNum = Number(li?.item_id || 0);
    const allocs: any[] = Array.isArray(d?.lot_allocations)
      ? d.lot_allocations.filter((a: any) => a.direction === 'OUT' && Number(a.item_id) === itemIdNum)
      : [];
    const savedPieces = (d?.metadata?.selected_pieces && typeof d.metadata.selected_pieces === 'object')
      ? d.metadata.selected_pieces as Record<string, number[]>
      : {};
    const savedLP = (d?.metadata?.line_pack_notes && typeof d.metadata.line_pack_notes === 'object' && idx !== undefined)
      ? d.metadata.line_pack_notes[String(idx)]
      : undefined;
    const manualPkgs = String(savedLP?.pkgs_text ?? li?.pkgs_text ?? '').trim();
    const manualStickers = String(savedLP?.piece_nos ?? li?.piece_nos ?? '').trim();

    let totalCount = 0;
    const parts: string[] = [];
    const stickerParts: string[] = [];
    let primaryType = '';

    allocs.forEach((a: any) => {
      const lt = lots.find((l) => l.id === a.lot_id);
      const qty = Number(a.quantity || 0);
      if (qty <= 0) return;
      const pType = String(lt?.pack_type || '').trim();
      const qpp = Number(lt?.qty_per_pack || 0);
      const pnos = savedPieces[String(a.lot_id)];
      if (Array.isArray(pnos) && pnos.length > 0) {
        totalCount += pnos.length;
        if (!primaryType) primaryType = pType || 'Pc';
        parts.push(`${pnos.length} ${pType || 'Pc'}`);
        stickerParts.push(pnos.map((p) => `/${p}`).join(', '));
      } else if (pType && qpp > 0) {
        const full = Math.floor((qty + 1e-6) / qpp);
        const rem = Number((qty - full * qpp).toFixed(3));
        const cnt = full + (rem > 0.001 ? 1 : 0);
        totalCount += cnt;
        if (!primaryType) primaryType = pType;
        if (rem > 0.001) {
          parts.push(`${full} ${pType} + ${rem} Loose (${cnt} ${pType})`);
        } else {
          parts.push(`${full} ${pType} × ${qpp} ${lt?.unit || li?.unit || ''}`.trim());
        }
      }
    });

    if (manualPkgs && parts.length === 0) {
      const m = /^(\d+)/.exec(manualPkgs);
      if (m) totalCount = Number(m[1]);
      parts.push(manualPkgs);
    }
    const finalStickers = manualStickers || stickerParts.join(', ');
    return {
      count: totalCount,
      packType: primaryType || 'Pkg',
      summary: parts.join(' + ') || manualPkgs,
      stickerText: finalStickers,
    };
  };

  const getDispatchTotalPackSummary = (d: any): { totalCount: number; breakdown: string; byType: Record<string, number> } => {
    const lineItems: any[] = Array.isArray(d?.metadata?.line_items) ? d.metadata.line_items : [];
    let totalCount = 0;
    const byType: Record<string, number> = {};
    lineItems.forEach((li: any, idx: number) => {
      const info = getDispatchLinePackInfo(d, li, idx);
      if (info.count > 0) {
        totalCount += info.count;
        const key = info.packType || 'Pkg';
        byType[key] = (byType[key] || 0) + info.count;
      }
    });
    const typeParts = Object.entries(byType).map(([k, v]) => `${v} ${k}`);
    const breakdown = totalCount > 0 ? `${totalCount} Pkgs${typeParts.length > 0 ? ` (${typeParts.join(' · ')})` : ''}` : '';
    return { totalCount, breakdown, byType };
  };

  const printDispatchChallan = (d: any) => {
    const lineItems = Array.isArray(d.metadata?.line_items) ? d.metadata.line_items : [];
    const lrText = getDispatchLiveRef(d);
    const parcelsRaw = getDispatchLiveParcels(d);
    const parcelsDisp = formatParcelsDisplay(parcelsRaw);
    const packTot = getDispatchTotalPackSummary(d);
    const totalWt = getDispatchTotalWeightKg(d);
    const isDispatched = d.metadata?.dispatch_status === 'DISPATCHED';
    const srcPi = String(d.metadata?.source_proforma_number || '').trim();
    const pObj = d._partyObj;
    const partyAddr = formatPartyAddress(pObj);
    const hsnDigits = Number(props.company.features?.hsn_digits || 8);
    const logoHtml = props.company.logo_data_url
      ? `<img src="${escHtml(props.company.logo_data_url)}" alt="${escHtml(props.company.name)}" style="width:62px;height:62px;object-fit:contain;flex-shrink:0;" />`
      : String(props.company.name || '').toLowerCase().includes('unitbiz')
        ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="24 22 192 204" width="56" height="60" style="flex-shrink:0;display:block;"><rect width="240" height="240" fill="#fff"/><rect x="64" y="96" width="20" height="48" rx="4" fill="#bae6fd"/><rect x="92" y="74" width="20" height="70" rx="4" fill="#7dd3fc"/><rect x="120" y="52" width="20" height="92" rx="4" fill="#38bdf8"/><path d="M36 42 H66 V108 C66 130 80 142 98 142 C116 142 126 131 126 112 V42 H154 V114 C154 148 132 168 96 168 C58 168 36 146 36 110 Z" fill="#1e3a8a"/><path d="M122 42 H166 C192 42 206 54 206 74 C206 87 199 97 186 101 C202 105 212 117 212 134 C212 156 195 168 166 168 H122 V42 Z M150 66 V93 H164 C174 93 179 88 179 79 C179 71 174 66 164 66 H150 Z M150 115 V144 H166 C177 144 184 139 184 129 C184 120 177 115 166 115 H150 Z" fill="#0369a1"/><path d="M38 140 C78 132 126 98 176 44 L162 40 L204 28 L194 70 L185 56 C138 112 88 146 42 152 Z" fill="#0ea5e9" stroke="#fff" stroke-width="4" stroke-linejoin="round"/><text x="120" y="216" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="48" font-weight="900" font-style="italic" letter-spacing="-1"><tspan fill="#0f172a">Unit</tspan><tspan fill="#0284c7">Biz</tspan></text></svg>`
        : '';
    const rowsHtml = (lineItems.length ? lineItems : [{ item_name: cleanDispatchNarr(d.narration) || 'Dispatch', quantity: 1, unit: '' }]).map((li: any, idx: number) => {
      const itObj = items.find((it) => String(it.id) === String(li?.item_id || '') || (li?.sku && it.sku === li.sku));
      const rawHsn = String(li.hsn_code || '').trim();
      const masterHsn = String(itObj?.hsn_code || '').trim();
      const fullHsn = masterHsn.length > rawHsn.length ? masterHsn : (rawHsn || masterHsn || '-');
      const dispHsn = fullHsn !== '-' && fullHsn.length > hsnDigits ? fullHsn.slice(0, hsnDigits) : fullHsn;
      const wt = getDispatchLineWeightKg(li);
      const lotRack = getLotRackSummaryForItem(d, Number(li.item_id || 0));
      const pkInfo = getDispatchLinePackInfo(d, li, idx);
      return `
        <tr>
          <td style="text-align:center">${idx + 1}</td>
          <td>
            <strong>${escHtml(li.item_name || li.name || 'Item')}</strong>
            ${li.sku || itObj?.sku ? `<span style="font-size:10px;color:#475569;margin-left:5px;">(${escHtml(li.sku || itObj?.sku)})</span>` : ''}
            ${lotRack ? `<div style="font-size:10px;color:#0369a1;font-weight:700;margin-top:2px;">Lot / Rack: ${escHtml(lotRack)}</div>` : ''}
            ${pkInfo.stickerText ? `<div style="font-size:10px;color:#0f172a;font-weight:700;margin-top:1px;">Sticker Nos: ${escHtml(pkInfo.stickerText)}</div>` : ''}
          </td>
          <td style="text-align:center;font-family:monospace">${escHtml(dispHsn)}</td>
          <td class="num" style="font-weight:700;white-space:nowrap;">${Number(li.quantity || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${escHtml(li.unit || itObj?.unit || '')}</td>
          <td class="num" style="white-space:nowrap;">${wt > 0 ? `${Number(wt.toFixed(2))} Kg` : '—'}</td>
          <td style="font-size:10.5px;font-weight:700;color:#0f172a;">
            ${pkInfo.count > 0 ? `${pkInfo.count} ${escHtml(pkInfo.packType)}` : '—'}
            ${pkInfo.summary ? `<div style="font-size:9.5px;font-weight:500;color:#475569;">${escHtml(pkInfo.summary)}</div>` : ''}
          </td>
        </tr>`;
    }).join('');

    const totalPkgLine = [
      packTot.breakdown || '',
      parcelsDisp !== '—' && (!packTot.totalCount || String(packTot.totalCount) !== parcelsRaw.replace(/\D+/g, ''))
        ? `Manual Parcels: ${parcelsDisp}`
        : (!packTot.breakdown && parcelsDisp !== '—' ? parcelsDisp : ''),
      totalWt > 0 ? `${Number(totalWt.toFixed(2))} Kg` : '',
    ].filter(Boolean).join(' · ') || '—';

    const html = `
      <div class="hdr" style="align-items:center;">
        <div style="display:flex;align-items:center;gap:12px;">
          ${logoHtml}
          <div>
            <h1>${escHtml(props.company.name)}</h1>
            <div class="sub">
              ${props.company.address ? `${escHtml(props.company.address)}<br/>` : ''}
              ${props.company.gstin ? `GSTIN: <strong>${escHtml(props.company.gstin)}</strong>` : ''}${props.company.phone ? ` · Ph: ${escHtml(props.company.phone)}` : ''}
            </div>
          </div>
        </div>
        <div style="text-align:right;flex-shrink:0;">
          <div class="badge" style="background:#f0f9ff;border-color:#0284c7;color:#0369a1;">DISPATCH CHALLAN / GATE PASS</div>
          <div style="margin-top:5px;font-weight:800;font-size:15px">${escHtml(srcPi || d.number)}</div>
          <div class="sub">${srcPi ? `Ref: <strong>${escHtml(d.number)}</strong> · ` : ''}Status: <strong>${isDispatched ? 'DISPATCHED' : 'PENDING LR'}</strong></div>
        </div>
      </div>
      <div class="grid">
        <div class="card">
          <div class="lbl">Customer / Consignee (Ship To)</div>
          <div class="val">${escHtml(d._partyName || '—')}</div>
          ${partyAddr ? `<div style="font-size:11px;color:#334155;margin-top:2px">${escHtml(partyAddr)}</div>` : ''}
          ${pObj?.tax_id || d.party_tax_id ? `<div style="font-size:11px;margin-top:2px">GSTIN: <strong>${escHtml(pObj?.tax_id || d.party_tax_id)}</strong></div>` : ''}
          ${pObj?.phone ? `<div style="font-size:11px">Contact: ${escHtml(pObj.phone)}</div>` : ''}
        </div>
        <div class="card">
          <div class="lbl">Dispatch &amp; Transport Details</div>
          <div style="font-size:11.5px;line-height:1.65;margin-top:2px">
            ${srcPi ? `<div>Proforma (PI): <strong>${escHtml(srcPi)}</strong></div>` : ''}
            <div>${d.status === 'POSTED' ? 'Tax Invoice #' : 'Challan Draft #'}: <strong>${escHtml(d.number)}</strong></div>
            <div>Dispatch Date: <strong>${escHtml(d.date || '—')}</strong></div>
            <div>LR No. / Vehicle: <strong>${escHtml(lrText || '—')}</strong></div>
            <div>Total Roll / Bag / Box: <strong>${escHtml(packTot.breakdown || parcelsDisp)}</strong></div>
            ${packTot.totalCount > 0 && parcelsDisp !== '—' && String(packTot.totalCount) !== parcelsRaw.replace(/\D+/g, '') ? `<div>Outer / Bundled Parcels: <strong>${escHtml(parcelsDisp)}</strong></div>` : ''}
            <div>Total Net Weight: <strong>${totalWt > 0 ? `${Number(totalWt.toFixed(2))} Kg` : '—'}</strong></div>
          </div>
        </div>
      </div>
      <table>
        <thead>
          <tr>
            <th style="width:32px;text-align:center">#</th>
            <th>Item Description, Lot / Rack &amp; Sticker Nos</th>
            <th style="width:76px;text-align:center">HSN/SAC</th>
            <th class="num" style="width:98px">Quantity</th>
            <th class="num" style="width:74px">Weight</th>
            <th style="width:128px">Roll / Bag / Box</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
      <div class="total-box" style="font-size:12.5px;gap:10px;flex-wrap:wrap;">
        <span>Total Packages &amp; Net Weight</span>
        <span>${escHtml(totalPkgLine)}</span>
      </div>
      ${d.metadata?.dispatch_notes ? `<div class="remarks" style="margin-top:12px"><strong>Dispatch Notes:</strong> ${escHtml(d.metadata.dispatch_notes)}</div>` : ''}
      ${d.narration ? `<div class="remarks" style="margin-top:8px"><strong>Ref:</strong> ${escHtml(cleanDispatchNarr(d.narration))}</div>` : ''}
    `;
    const signsHtml = `<div class="signs" style="margin-top:auto;padding-top:24px;"><div><div style="min-height:15px;margin-bottom:6px;"></div><div class="sign-line">Dispatched By (Factory)</div></div><div><div style="min-height:15px;margin-bottom:6px;"></div><div class="sign-line">Transporter / Driver Sign</div></div><div><div style="min-height:15px;margin-bottom:6px;"></div><div class="sign-line">Received By (Customer)</div></div></div>`;
    openPrintWindow(`GatePass_${String(srcPi || d.number || '').replace(/^#/, '')}_${d._partyName || 'Customer'}`, html + '</div>' + signsHtml + '<div>');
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
      const outQty = Number(orderOutputQty || 0);
      if (!Number.isFinite(outQty) || outQty <= 0) {
        throw new Error('Output quantity must be greater than 0.');
      }
      const materials = Object.entries(picked)
        .filter(([, q]) => Number(q) > 0)
        .map(([lot_id, quantity]) => ({ lot_id: Number(lot_id), quantity }));
      for (const m of materials) {
        const q = Number(m.quantity);
        if (!Number.isFinite(q) || q <= 0) throw new Error('Picked lot quantity must be positive.');
        const lotObj = lots.find((l) => l.id === m.lot_id);
        if (lotObj && q > Number(lotObj.available_quantity) + 1e-6) {
          throw new Error(`Lot ${lotObj.lot_number} has only ${lotObj.available_quantity} available.`);
        }
      }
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
            ...(orderScrapItemId && Number(orderScrapQty || 0) > 0 ? {
              scrap_item_id: Number(orderScrapItemId),
              scrap_qty: orderScrapQty,
              scrap_value: orderScrapValue || '0',
            } : {}),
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

  // Live Unit Cost calculation for Order modal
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
            Bill of Materials (BOM), raw material FIFO lot consumption, distinct batch lots &amp; Costing costing
          </p>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setShowInwardGrn(true)}
            className="button primary"
            style={{ background: '#0369a1', borderColor: '#0369a1' }}
            title="Receive material against supplier challan (no rates / zero GL impact)"
          >
            <Plus size={15} /> Inward / GRN (No Rates)
          </button>
          <button
            type="button"
            onClick={() => setShowBarcodeModal(true)}
            className="button secondary"
            style={{ background: '#fff' }}
            title="Scan Lot Sticker Barcode / QR"
          >
            <QrCode size={15} /> Scan Barcode
          </button>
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
        <button
          type="button"
          onClick={() => setSubTab('dispatch')}
          style={{
            padding: '8px 16px',
            borderRadius: '8px',
            border: 'none',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: '13px',
            background: subTab === 'dispatch' ? '#0284c7' : '#e0f2fe',
            color: subTab === 'dispatch' ? '#fff' : '#0369a1',
          }}
        >
          Dispatch Queue — Challans ({dispatches.length})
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
                        {props.company.features?.a4_stickers !== false && findOutputLot(order) && (
                          <button
                            type="button"
                            className="button secondary small-button"
                            title="Print FG Lot Sticker (6–18/page)"
                            onClick={() => setStickerLot(findOutputLot(order))}
                          >
                            <Printer size={13} /> Sticker
                          </button>
                        )}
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
                          <button type="button" className="button secondary small-button" onClick={() => printBomJobCard(b)}>
                            <Printer size={12} /> Print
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
      ) : subTab === 'dispatch' ? (
        <div className="panel" style={{ border: '1px solid #bae6fd', background: '#f8fafc', marginTop: '14px' }}>
          <div className="panel-heading" style={{ marginBottom: '12px' }}>
            <div>
              <h3 style={{ margin: 0, color: '#0369a1' }}>Factory Dispatch Queue (Delivery Challans)</h3>
              <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#475569' }}>
                Enter LR No. &amp; Tempo / Vehicle details and submit so Sales can convert to Tax Invoice.
              </p>
            </div>
            <div className="button-row" style={{ gap: '8px', alignItems: 'center' }}>
              <button
                type="button"
                className="button secondary small-button"
                disabled={dispatches.length === 0}
                onClick={exportDispatchRegisterCsv}
              >
                <Download size={13} /> Export CSV
              </button>
              <span className="count-chip">{dispatches.length} challans</span>
            </div>
          </div>
          {dispatches.length === 0 ? (
            <div className="empty-state">
              No pending Factory Delivery Challans. Use <strong>Send to Factory</strong> from a Proforma Invoice in Selling.
            </div>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>PI / Challan #</th>
                    <th>Date</th>
                    <th>Customer</th>
                    <th>Items &amp; Qty</th>
                    {!isFactoryStaffOnly && <th>Amount</th>}
                    <th>Status</th>
                    <th>LR No. / Tempo / Vehicle Details</th>
                    <th>Total Parcels</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {dispatches.map((d: any) => {
                    const isDispatched = d.metadata?.dispatch_status === 'DISPATCHED';
                    const isPosted = d.status === 'POSTED';
                    const srcPi = String(d.metadata?.source_proforma_number || '').trim();
                    const canSubmitDispatch = !props.staffLocked || props.company.default_cost_centre === 'FACTORY';
                    const showRowMoney = canSeeDispatchPrices(d);
                    const lineItems = Array.isArray(d.metadata?.line_items) ? d.metadata.line_items : [];
                    const itemsText = lineItems.length > 0
                      ? lineItems.map((it: any) => `${it.item_name || it.name || 'Item'} (${Number(it.quantity || 0)} ${it.unit || ''})`).join(', ')
                      : cleanDispatchNarr(d.narration) || '—';
                    return (
                      <tr key={d.id}>
                        <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                          {srcPi ? (
                            <>
                              <div style={{ fontWeight: 800, color: '#0f172a' }}>{srcPi}</div>
                              <div style={{ fontSize: '11px', fontWeight: 700, color: isPosted ? '#15803d' : '#b45309' }}>
                                {isPosted ? `Tax Inv: ${d.number}` : d.number}
                              </div>
                            </>
                          ) : (
                            <div style={{ fontWeight: 700, color: isPosted ? '#15803d' : '#0f172a' }}>{d.number}</div>
                          )}
                          {d.cost_centre && (
                            <span style={{ display: 'inline-block', marginTop: '2px', fontSize: '9.5px', fontWeight: 800, padding: '1px 5px', borderRadius: '4px', background: d.cost_centre === 'FACTORY' ? '#dcfce7' : '#e0f2fe', color: d.cost_centre === 'FACTORY' ? '#166534' : '#0369a1' }}>
                              {d.cost_centre}
                            </span>
                          )}
                        </td>
                        <td>{d.date}</td>
                        <td>{d._partyName || '—'}</td>
                        <td style={{ maxWidth: '280px', fontSize: '12.5px' }}>
                          <div>{itemsText}</div>
                          {lineItems.length > 0 && (() => {
                            const tags = lineItems
                              .map((it: any) => getLotRackSummaryForItem(d, Number(it.item_id || 0)))
                              .filter(Boolean);
                            return tags.length > 0 ? (
                              <div style={{ marginTop: '3px', fontSize: '10.8px', color: '#0369a1', fontWeight: 700 }}>
                                {tags.join(' · ')}
                              </div>
                            ) : null;
                          })()}
                        </td>
                        {!isFactoryStaffOnly && (
                          <td>{showRowMoney ? `₹${Number(d.gross || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '—'}</td>
                        )}
                        <td>
                          <span className={`status ${isDispatched ? 'posted' : 'draft'}`}>
                            {isDispatched ? 'DISPATCHED' : 'PENDING LR'}
                          </span>
                          {!isPosted && isDispatched && (
                            <div style={{ fontSize: '10.5px', color: '#0369a1', fontWeight: 700, marginTop: '2px' }}>
                              Awaiting Tax Inv
                            </div>
                          )}
                        </td>
                        <td>
                          <input
                            type="text"
                            readOnly={!canSubmitDispatch}
                            disabled={!canSubmitDispatch}
                            placeholder="e.g. VRL LR-8841 · GJ-01-AB-1234"
                            value={dispatchRefs[d.id] ?? String(d.metadata?.transport_ref || '')}
                            onChange={(e) => setDispatchRefs({ ...dispatchRefs, [d.id]: e.target.value })}
                            style={{ width: '215px', padding: '5px 8px', fontSize: '12.5px', background: canSubmitDispatch ? '#ffffff' : '#f1f5f9' }}
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            readOnly={!canSubmitDispatch}
                            disabled={!canSubmitDispatch}
                            placeholder="e.g. 2 Parcels"
                            value={dispatchParcels[d.id] ?? String(d.metadata?.total_parcels || '')}
                            onChange={(e) => setDispatchParcels({ ...dispatchParcels, [d.id]: e.target.value })}
                            style={{ width: '100px', padding: '5px 8px', fontSize: '12.5px', background: canSubmitDispatch ? '#ffffff' : '#f1f5f9' }}
                          />
                        </td>
                        <td>
                          <div className="button-row" style={{ gap: '6px', flexWrap: 'nowrap' }}>
                            <button
                              type="button"
                              className={`button small-button ${!isPosted && !isDispatched && canSubmitDispatch ? 'primary' : 'secondary'}`}
                              title={isPosted ? 'View Lot/Rack, Print Gate Pass or Download CSV' : 'Pick Lots / Rack / Sticker Pieces & Submit Dispatch'}
                              onClick={() => openDispatchModal(d)}
                            >
                              <Eye size={13} /> {!isPosted && canSubmitDispatch ? (isDispatched ? 'Edit Lots' : 'Pick Lots & Dispatch') : 'View'}
                            </button>
                            {canSubmitDispatch && (isPosted || isDispatched) && (
                              <button
                                type="button"
                                className="button primary small-button"
                                onClick={() => void submitFactoryDispatch(d)}
                              >
                                Update LR
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <>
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
        <JobWorkMaterialPanel company={props.company} onMessage={props.onMessage} />
        </>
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
                  Raw Material Mix, Process Waste %, Finish Output &amp; Per-Unit Unit Cost Calculation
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
                const finalUnitCostPerOut = materialPerOut + totalExpensePerOut;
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

                    {/* Two Side-by-Side Unit Cost Summary Cards */}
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

                      {/* 3. Labour, Expense & Costing */}
                      <div style={{ border: '1px solid #cbd5e1', borderRadius: '10px', padding: '14px', background: '#f8fafc' }}>
                        <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#0f172a', marginBottom: '10px' }}>
                          3. Labour, Expense &amp; Costing ({symbol} / {fUnit})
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
                            <span style={{ color: '#166534', fontWeight: 700, fontSize: '13px' }}>Final Unit Cost ({hasAlt ? fAlt : fUnit}):</span>
                            <div style={{ textAlign: 'right' }}>
                              <div style={{ color: '#15803d', fontWeight: 800, fontSize: '16px' }}>
                                {symbol}{(hasAlt ? (finalUnitCostPerOut * batchOut) / resolvedAltOut : finalUnitCostPerOut).toFixed(2)} / {hasAlt ? fAlt : fUnit}
                              </div>
                              {hasAlt && (
                                <div style={{ color: '#475569', fontWeight: 700, fontSize: '12px' }}>
                                  = {symbol}{finalUnitCostPerOut.toFixed(2)} / {fUnit}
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
                    <select value={orderType} onChange={(e) => setOrderType(e.target.value as 'OWN' | 'JOB_WORK' | 'FABRICATION' | 'ASSEMBLY')}>
                      <option value="OWN">Own Production / Manufacturing (MFG)</option>
                      <option value="JOB_WORK">Job Work (Party Material — Labour Only)</option>
                      <option value="FABRICATION">Fabrication (FAB — Company FIFO Stock)</option>
                      <option value="ASSEMBLY">Assembly (ASM — Company FIFO Stock)</option>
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
                  <div style={{ background: '#f1f5f9', padding: '9px 14px', fontSize: '13px', fontWeight: 800, color: '#0f172a', borderBottom: '1px solid #cbd5e1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                    <span>Raw Material FIFO Lot Allocation (Auto-picked oldest lot first)</span>
                    <button
                      type="button"
                      className="button secondary small-button"
                      disabled={mrpLoading}
                      onClick={async () => {
                        setMrpLoading(true);
                        try {
                          const res = await request<NonNullable<typeof mrpResult>>(
                            `/companies/${props.company.id}/mrp-check/?bom_id=${selectedBomId}&quantity=${encodeURIComponent(orderOutputQty || '1')}`,
                          );
                          setMrpResult(res);
                        } catch (reason) {
                          setModalError(reason instanceof Error ? reason.message : 'MRP check failed.');
                        } finally {
                          setMrpLoading(false);
                        }
                      }}
                    >
                      {mrpLoading ? 'Checking…' : 'Run MRP Shortage Check'}
                    </button>
                  </div>
                  {mrpResult && (
                    <div style={{ padding: '10px 14px', background: mrpResult.ready_to_produce ? '#f0fdf4' : '#fef2f2', borderBottom: '1px solid #cbd5e1', fontSize: '12px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', fontWeight: 700, color: mrpResult.ready_to_produce ? '#166534' : '#b91c1c', marginBottom: mrpResult.components.length ? '6px' : 0 }}>
                        <span>{mrpResult.ready_to_produce ? '✓ All raw materials available for this batch!' : `⚠ ${mrpResult.shortage_count} material shortage(s) found`}</span>
                        <span>Max Producible: {mrpResult.max_producible_qty} {mrpResult.output_unit} · Est. Unit Cost: {fmt.format(Number(mrpResult.est_unit_cost || 0))}</span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {mrpResult.components.map((c) => (
                          <span key={c.item_id} style={{ padding: '2px 8px', borderRadius: '6px', background: '#fff', border: `1px solid ${c.status === 'SHORTAGE' ? '#fca5a5' : '#86efac'}`, color: c.status === 'SHORTAGE' ? '#b91c1c' : '#166534', fontWeight: 600 }}>
                            {c.sku}: Req {Number(c.required_qty)} / Avail {Number(c.effective_available)} {c.unit}{Number(c.shortage_qty) > 0 ? ` (Short ${Number(c.shortage_qty)})` : ' ✓'}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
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
                              <span style={{ fontSize: '13px', fontWeight: 700, color: Math.abs(pickedForItem - Number(reqQty)) < 0.0005 ? '#15803d' : '#b45309' }}>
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
                                          {(lt.pieces_in_stock || 0) > 0 && (
                                            <div style={{ fontSize: '10.5px', color: '#b45309', fontWeight: 600, marginTop: '2px' }}>
                                              ⚠ Piece-tracked ({lt.pieces_in_stock}/{lt.pieces_total}) — update pieces after issue if needed
                                            </div>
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

              <div style={{ padding: '10px 12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', marginBottom: '12px' }}>
                <div style={{ fontSize: '12px', fontWeight: 800, color: '#334155', marginBottom: '6px' }}>
                  Optional Scrap / Waste Recovery (Posts to Inventory &amp; reduces FG unit cost)
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: '8px' }}>
                  <label style={{ fontSize: '12px' }}>
                    Scrap Item
                    <select value={orderScrapItemId} onChange={(e) => setOrderScrapItemId(e.target.value)}>
                      <option value="">None (No scrap recovery)</option>
                      {items.map((it) => (
                        <option key={it.id} value={it.id}>{it.sku} · {it.name} ({it.unit})</option>
                      ))}
                    </select>
                  </label>
                  <label style={{ fontSize: '12px' }}>
                    Scrap Qty
                    <input type="number" min="0" step="0.001" value={orderScrapQty} onChange={(e) => setOrderScrapQty(e.target.value)} placeholder="0.000" />
                  </label>
                  <label style={{ fontSize: '12px' }}>
                    Scrap Value ({symbol})
                    <input type="number" min="0" step="0.01" value={orderScrapValue} onChange={(e) => setOrderScrapValue(e.target.value)} placeholder="0.00" />
                  </label>
                </div>
              </div>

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
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '10px', marginBottom: '14px', padding: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
              <div><div className="muted" style={{ fontSize: '11px', fontWeight: 700 }}>FINISHED ITEM</div><div style={{ fontWeight: 700 }}>{viewOrder.output_item}</div></div>
              <div><div className="muted" style={{ fontSize: '11px', fontWeight: 700 }}>NEW BATCH LOT #</div><div className="mono" style={{ fontWeight: 800, color: '#0369a1' }}>{viewOrder.output_lot}</div></div>
              <div><div className="muted" style={{ fontSize: '11px', fontWeight: 700 }}>OUTPUT QUANTITY</div><div style={{ fontWeight: 700 }}>{Number(viewOrder.output_quantity)} {viewOrder.output_unit}</div></div>
              <div><div className="muted" style={{ fontSize: '11px', fontWeight: 700 }}>POSTING DATE</div><div style={{ fontWeight: 700 }}>{viewOrder.posting_date}</div></div>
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
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '10px', marginBottom: '12px', padding: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', fontSize: '13px' }}>
              <div><div className="muted" style={{ fontSize: '11px', fontWeight: 700 }}>RAW MATERIAL</div><div style={{ fontWeight: 700 }}>{fmt.format(Number(viewOrder.total_raw_cost || 0))}</div></div>
              <div><div className="muted" style={{ fontSize: '11px', fontWeight: 700 }}>DIRECT LABOUR</div><div style={{ fontWeight: 700 }}>{fmt.format(Number(viewOrder.labor_cost || 0))}</div></div>
              <div><div className="muted" style={{ fontSize: '11px', fontWeight: 700 }}>FACTORY OVERHEAD</div><div style={{ fontWeight: 700 }}>{fmt.format(Number(viewOrder.overhead_cost || 0))}</div></div>
              <div><div className="muted" style={{ fontSize: '11px', fontWeight: 700 }}>BATCH UNIT COST</div><div style={{ fontWeight: 800, color: '#0369a1' }}>{fmt.format(Number(viewOrder.unit_cost || 0))} / {viewOrder.output_unit}</div></div>
              <div style={{ gridColumn: '1 / -1', borderTop: '1px solid #cbd5e1', paddingTop: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 700 }}>Net Production Batch Cost (Labour + Overhead: {fmt.format(Number(viewOrder.labor_cost || 0) + Number(viewOrder.overhead_cost || 0))})</span>
                <strong style={{ fontSize: '15px', color: '#0f172a' }}>{fmt.format(Number(viewOrder.net_production_cost || 0))}</strong>
              </div>
              {viewOrder.remarks && (
                <div style={{ gridColumn: '1 / -1', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '8px', padding: '8px 10px' }}>
                  <strong>Remarks:</strong> {viewOrder.remarks}
                </div>
              )}
            </div>
            <div className="dialog-actions">
              <button type="button" className="button secondary" onClick={() => printBatchJobCard(viewOrder)}>
                <Printer size={14} /> Print / PDF Job Card
              </button>
              {props.company.features?.a4_stickers !== false && findOutputLot(viewOrder) && (
                <button type="button" className="button secondary" onClick={() => { const found = findOutputLot(viewOrder); setViewOrder(null); setStickerLot(found); }}>
                  <Printer size={14} /> Print FG Sticker
                </button>
              )}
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
      {/* DISPATCH CHALLAN VIEW / LOT PICKER / DOWNLOAD MODAL */}
      {viewDispatch && (() => {
        const d = viewDispatch;
        const lineItems = Array.isArray(d.metadata?.line_items) ? d.metadata.line_items : [];
        const isDispatched = d.metadata?.dispatch_status === 'DISPATCHED';
        const isDraft = d.status === 'DRAFT';
        const srcPi = String(d.metadata?.source_proforma_number || '').trim();
        const canSubmitDispatch = !props.staffLocked || props.company.default_cost_centre === 'FACTORY';
        const showMoney = canSeeDispatchPrices(d);
        const lrText = getDispatchLiveRef(d);
        const parcelsDisp = formatParcelsDisplay(getDispatchLiveParcels(d));
        const totalWt = getDispatchTotalWeightKg(d);
        const pObj = d._partyObj;
        const partyAddr = formatPartyAddress(pObj);
        const hsnDigits = Number(props.company.features?.hsn_digits || 8);
        return (
          <div
            className="modal-backdrop"
            style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 75, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', overflowY: 'auto' }}
            onClick={() => setViewDispatch(null)}
          >
            <section className="modal-card" style={{ width: '100%', maxWidth: '940px' }} onClick={(e) => e.stopPropagation()}>
              <div className="dialog-heading">
                <div>
                  <p className="eyebrow">DISPATCH CHALLAN / GATE PASS RECORD</p>
                  <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    {srcPi ? `${srcPi} → ${d.number}` : d.number} · {d._partyName || '—'}
                    <span className={`status ${isDispatched ? 'posted' : 'draft'}`}>
                      {isDispatched ? 'DISPATCHED' : 'PENDING LR'}
                    </span>
                    {d.status === 'POSTED' && (
                      <span className="status posted">TAX INV POSTED</span>
                    )}
                  </h2>
                </div>
                <button type="button" className="icon-button" aria-label="Close dispatch details" onClick={() => setViewDispatch(null)}>
                  <X size={16} />
                </button>
              </div>

              {dispatchModalError && (
                <div className="error-box" style={{ marginBottom: '12px' }}>
                  <AlertTriangle size={15} /> {dispatchModalError}
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '12px', marginBottom: '14px' }}>
                <div style={{ padding: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', fontSize: '13px', lineHeight: 1.5 }}>
                  <div className="muted" style={{ fontSize: '11px', fontWeight: 700, marginBottom: '3px' }}>CUSTOMER / CONSIGNEE</div>
                  <div style={{ fontWeight: 800, color: '#0f172a' }}>{d._partyName || '—'}</div>
                  {partyAddr && <div style={{ color: '#334155', fontSize: '12.5px' }}>{partyAddr}</div>}
                  {(pObj?.tax_id || d.party_tax_id) && <div>GSTIN: <strong>{pObj?.tax_id || d.party_tax_id}</strong></div>}
                  {pObj?.phone && <div>Contact: {pObj.phone}</div>}
                </div>
                <div style={{ padding: '12px', background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '10px', fontSize: '13px', lineHeight: 1.55 }}>
                  <div className="muted" style={{ fontSize: '11px', fontWeight: 700, color: '#0369a1', marginBottom: '3px' }}>DISPATCH &amp; TRANSPORT</div>
                  {srcPi && <div>Proforma (PI): <strong>{srcPi}</strong></div>}
                  <div>{d.status === 'POSTED' ? 'Tax Invoice #:' : 'Challan Draft #:'} <strong>{d.number}</strong></div>
                  <div>Date: <strong>{d.date || '—'}</strong></div>
                  <div>Total Net Weight: <strong>{totalWt > 0 ? `${Number(totalWt.toFixed(2))} Kg` : '—'}</strong></div>
                  {!isDraft && <div>LR / Vehicle: <strong>{lrText || '—'}</strong> · Parcels: <strong>{parcelsDisp}</strong></div>}
                </div>
              </div>

              {isDraft && canSubmitDispatch && (
                <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 0.7fr 1fr', gap: '10px', marginBottom: '14px', padding: '12px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '10px' }}>
                  <label style={{ fontSize: '12px', fontWeight: 700 }}>
                    LR No. / Tempo / Vehicle Details *
                    <input
                      type="text"
                      placeholder="e.g. VRL-LR-8841 GJ-01-AB-1234"
                      value={dispatchRefs[d.id] ?? String(d.metadata?.transport_ref || '')}
                      onChange={(e) => setDispatchRefs({ ...dispatchRefs, [d.id]: e.target.value })}
                    />
                  </label>
                  <label style={{ fontSize: '12px', fontWeight: 700 }}>
                    Total Parcels
                    <input
                      type="text"
                      placeholder="e.g. 5"
                      value={dispatchParcels[d.id] ?? String(d.metadata?.total_parcels || '')}
                      onChange={(e) => setDispatchParcels({ ...dispatchParcels, [d.id]: e.target.value })}
                    />
                  </label>
                  <label style={{ fontSize: '12px', fontWeight: 700 }}>
                    Dispatch / Loading Notes
                    <input
                      type="text"
                      placeholder="Optional note for Accounts / Driver"
                      value={dispatchNotesDraft}
                      onChange={(e) => setDispatchNotesDraft(e.target.value)}
                    />
                  </label>
                </div>
              )}

              <div className="table-scroll" style={{ marginBottom: '14px', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Item Description &amp; Lot / Rack / Sticker</th>
                      <th>HSN/SAC</th>
                      <th style={{ textAlign: 'right' }}>Qty</th>
                      <th style={{ textAlign: 'right' }}>Weight</th>
                      <th>Roll / Bag / Box</th>
                      {showMoney && <th style={{ textAlign: 'right' }}>Rate</th>}
                      {showMoney && <th style={{ textAlign: 'right' }}>Amount</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {lineItems.length > 0 ? lineItems.map((li: any, idx: number) => {
                      const itObj = items.find((it) => String(it.id) === String(li?.item_id || '') || (li?.sku && it.sku === li.sku));
                      const itemIdNum = Number(li.item_id || itObj?.id || 0);
                      const rawHsn = String(li.hsn_code || '').trim();
                      const masterHsn = String(itObj?.hsn_code || '').trim();
                      const fullHsn = masterHsn.length > rawHsn.length ? masterHsn : (rawHsn || masterHsn || '-');
                      const dispHsn = fullHsn !== '-' && fullHsn.length > hsnDigits ? fullHsn.slice(0, hsnDigits) : fullHsn;
                      const wt = getDispatchLineWeightKg(li);
                      const lotRackReadonly = getLotRackSummaryForItem(d, itemIdNum);
                      const pkInfo = getDispatchLinePackInfo(d, li, idx);
                      const availLots = lots.filter((lt) => lt.item_id === itemIdNum && Number(lt.available_quantity) > 0);
                      const allocForItem = availLots.reduce((s, lt) => s + Number(dispatchLotsDraft[lt.id] || 0), 0);
                      const reqQty = Number(li.quantity || 0);
                      const lpDraft = dispatchLinePacks[idx] || { pkgs_text: '', piece_nos: '' };
                      return (
                        <tr key={idx}>
                          <td>{idx + 1}</td>
                          <td>
                            <strong>{li.item_name || li.name || 'Item'}</strong>
                            {(li.sku || itObj?.sku) && <span className="muted" style={{ fontSize: '11.5px', marginLeft: '6px' }}>({li.sku || itObj?.sku})</span>}
                            {!isDraft || !canSubmitDispatch || Boolean(d.metadata?.challan_gl_posted) ? (
                              <>
                                {lotRackReadonly && (
                                  <div style={{ fontSize: '11.5px', color: '#0369a1', fontWeight: 700, marginTop: '3px' }}>
                                    Lot / Rack: {lotRackReadonly}
                                  </div>
                                )}
                                {pkInfo.stickerText && (
                                  <div style={{ fontSize: '11.5px', color: '#0f172a', fontWeight: 700, marginTop: '2px' }}>
                                    Sticker Nos: {pkInfo.stickerText}
                                  </div>
                                )}
                              </>
                            ) : (
                              <div style={{ marginTop: '6px', padding: '7px 9px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '8px' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', fontWeight: 700, marginBottom: '5px', color: Math.abs(allocForItem - reqQty) < 0.0005 ? '#15803d' : '#b45309' }}>
                                  <span>Select Lot / Rack / Sticker Piece:</span>
                                  <span>Allocated: {Number(allocForItem.toFixed(3))} / {reqQty} {li.unit || itObj?.unit || ''}</span>
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginBottom: '6px' }}>
                                  <input
                                    type="text"
                                    placeholder={`Packs override (auto: ${pkInfo.count || 0} ${pkInfo.packType})`}
                                    value={lpDraft.pkgs_text}
                                    onChange={(e) => setDispatchLinePacks((prev) => ({ ...prev, [idx]: { ...lpDraft, pkgs_text: e.target.value } }))}
                                    style={{ minHeight: '28px', padding: '3px 6px', fontSize: '11.5px' }}
                                  />
                                  <input
                                    type="text"
                                    placeholder="Sticker # (e.g. /1, /2 or 11-26)"
                                    value={lpDraft.piece_nos}
                                    onChange={(e) => setDispatchLinePacks((prev) => ({ ...prev, [idx]: { ...lpDraft, piece_nos: e.target.value } }))}
                                    style={{ minHeight: '28px', padding: '3px 6px', fontSize: '11.5px' }}
                                  />
                                </div>
                                {availLots.length === 0 ? (
                                  <div style={{ fontSize: '11.5px', color: '#b91c1c' }}>No available stock lots for this item.</div>
                                ) : availLots.map((lt, ltIdx) => {
                                  const pickedNos = dispatchPiecesDraft[lt.id] || [];
                                  const pcsOpen = dispatchOpenLotPiece === lt.id;
                                  const pcsList = dispatchPiecesCache[lt.id] || [];
                                  return (
                                    <div key={lt.id} style={{ padding: '4px 0', borderTop: ltIdx > 0 ? '1px dashed #cbd5e1' : 'none' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', fontSize: '11.5px' }}>
                                        <span className="mono" style={{ fontWeight: 800, color: '#0f172a' }}>{lt.lot_number}</span>
                                        {lt.rack_location && (
                                          <span style={{ background: '#e0f2fe', color: '#0369a1', padding: '1px 6px', borderRadius: '5px', fontWeight: 700, fontSize: '10.5px' }}>
                                            Rack: {lt.rack_location}
                                          </span>
                                        )}
                                        {ltIdx === 0 && availLots.length > 1 && (
                                          <span style={{ background: '#fef3c7', color: '#92400e', padding: '1px 6px', borderRadius: '999px', fontWeight: 800, fontSize: '10px' }}>
                                            FIFO
                                          </span>
                                        )}
                                        <span className="muted" style={{ fontSize: '11px' }}>
                                          Avail: {Number(lt.available_quantity)} {lt.unit}
                                        </span>
                                        <input
                                          type="number"
                                          min="0"
                                          step="0.001"
                                          max={lt.available_quantity}
                                          placeholder="Qty"
                                          value={dispatchLotsDraft[lt.id] ?? ''}
                                          onChange={(e) => {
                                            setDispatchLotsDraft((prev) => ({ ...prev, [lt.id]: e.target.value }));
                                            if (pickedNos.length > 0) setDispatchPiecesDraft((prev) => ({ ...prev, [lt.id]: [] }));
                                          }}
                                          style={{ width: '92px', maxWidth: '96px', flexShrink: 0, marginLeft: 'auto', minHeight: '28px', padding: '3px 6px', fontSize: '12px' }}
                                        />
                                        <button
                                          type="button"
                                          className="button secondary small-button"
                                          style={{ padding: '2px 8px', fontSize: '10.5px', flexShrink: 0 }}
                                          onClick={() => void toggleDispatchPiecePicker(lt.id)}
                                        >
                                          {pcsOpen
                                            ? 'Hide'
                                            : (lt.pieces_in_stock || 0) > 0
                                              ? `Pick /1.. (${pickedNos.length}/${lt.pieces_in_stock})`
                                              : '+ /1, /2… Pcs'}
                                        </button>
                                      </div>
                                      {pcsOpen && (
                                        <div style={{ marginTop: '6px', padding: '7px 8px', background: '#fff', border: '1px solid #cbd5e1', borderRadius: '8px' }}>
                                          {pcsList.length === 0 ? (
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '11.5px' }}>
                                              <span style={{ color: '#475569', fontWeight: 600 }}>
                                                No <code>/1, /2, /3…</code> pieces generated for <strong>{lt.lot_number}</strong> yet.
                                              </span>
                                              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px' }}>
                                                Qty/{lt.pack_type || 'Roll'}:
                                                <input
                                                  type="number"
                                                  min="0.001"
                                                  step="0.001"
                                                  value={dispatchGenQtyPerPack[lt.id] ?? String(Number(lt.qty_per_pack || 0) || (Number(lt.available_quantity) >= 250 ? 250 : Number(lt.available_quantity)))}
                                                  onChange={(e) => setDispatchGenQtyPerPack((prev) => ({ ...prev, [lt.id]: e.target.value }))}
                                                  style={{ width: '80px', maxWidth: '82px', minHeight: '24px', padding: '2px 5px', fontSize: '11px' }}
                                                />
                                              </label>
                                              <button
                                                type="button"
                                                className="button primary small-button"
                                                disabled={dispatchGenBusy === lt.id}
                                                style={{ padding: '3px 9px', fontSize: '11px' }}
                                                onClick={() => void generatePiecesForDispatchLot(lt)}
                                              >
                                                {dispatchGenBusy === lt.id ? 'Generating…' : 'Generate /1, /2… Chips'}
                                              </button>
                                            </div>
                                          ) : (
                                          <>
                                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
                                            <span style={{ fontSize: '11px', fontWeight: 700, color: '#0f172a' }}>
                                              Pick /1, /2, /3… ({pickedNos.length > 0 ? `${pickedNos.length} selected` : 'None selected'})
                                            </span>
                                            <input
                                              type="text"
                                              placeholder="Quick e.g. 1,2,7-9"
                                              value={dispatchQuickRange[lt.id] ?? ''}
                                              onChange={(e) => {
                                                const val = e.target.value;
                                                setDispatchQuickRange((prev) => ({ ...prev, [lt.id]: val }));
                                                applyQuickRangeToLot(lt.id, val);
                                              }}
                                              style={{ width: '132px', maxWidth: '140px', minHeight: '24px', padding: '2px 6px', fontSize: '11px' }}
                                            />
                                          </div>
                                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', maxHeight: '165px', overflowY: 'auto' }}>
                                            {pcsList.map((p) => {
                                              const isOut = p.status !== 'IN_STOCK';
                                              const active = !isOut && pickedNos.includes(p.piece_no);
                                              const cutVal = dispatchCutPieces[lt.id]?.[p.piece_no] ?? '';
                                              const isCut = !isOut && cutVal !== '' && Number(cutVal) > 0 && Number(cutVal) < Number(p.quantity);
                                              return (
                                                <button
                                                  key={p.piece_no}
                                                  type="button"
                                                  disabled={isOut}
                                                  title={isOut ? `Already dispatched${p.dispatched_voucher ? ` on ${p.dispatched_voucher}` : ''}` : `Click to select /${p.piece_no}`}
                                                  onClick={() => toggleDispatchPieceNo(lt.id, p.piece_no)}
                                                  style={{
                                                    padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 700,
                                                    cursor: isOut ? 'not-allowed' : 'pointer',
                                                    textDecoration: isOut ? 'line-through' : 'none',
                                                    border: isOut ? '1px solid #fecaca' : isCut ? '1.5px solid #d97706' : active ? '1.5px solid #0284c7' : '1px solid #86efac',
                                                    background: isOut ? '#fef2f2' : isCut ? '#fef3c7' : active ? '#e0f2fe' : '#f0fdf4',
                                                    color: isOut ? '#dc2626' : isCut ? '#92400e' : active ? '#0369a1' : '#166534',
                                                    opacity: isOut ? 0.72 : 1,
                                                  }}
                                                >
                                                  /{p.piece_no} ({isCut ? `${Number(cutVal)}/${Number(p.quantity)} CUT` : Number(p.quantity)})
                                                </button>
                                              );
                                            })}
                                          </div>
                                          {pickedNos.length > 0 && (
                                            <div style={{ marginTop: '7px', paddingTop: '6px', borderTop: '1px dashed #cbd5e1' }}>
                                              <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
                                                ✂ Cut / Half Box (optional — leave blank for full piece, remainder stays OPEN/CUT in stock):
                                              </div>
                                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                                {pickedNos.map((pn) => {
                                                  const pObj = pcsList.find((x) => x.piece_no === pn);
                                                  if (!pObj) return null;
                                                  const maxQ = Number(pObj.quantity || 0);
                                                  return (
                                                    <label key={pn} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '6px', padding: '2px 6px' }}>
                                                      <strong>/{pn}:</strong>
                                                      <input
                                                        type="number"
                                                        min="0.001"
                                                        max={maxQ}
                                                        step="0.001"
                                                        placeholder={`${maxQ}`}
                                                        value={dispatchCutPieces[lt.id]?.[pn] ?? ''}
                                                        onChange={(e) => setPieceCutQty(lt.id, pn, e.target.value, maxQ)}
                                                        style={{ width: '62px', maxWidth: '64px', minHeight: '22px', padding: '1px 4px', fontSize: '11px' }}
                                                      />
                                                      <span className="muted">/ {maxQ}</span>
                                                    </label>
                                                  );
                                                })}
                                              </div>
                                            </div>
                                          )}
                                          </>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </td>
                          <td className="mono">{dispHsn}</td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            <strong>{reqQty.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong> {li.unit || itObj?.unit || ''}
                          </td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{wt > 0 ? `${Number(wt.toFixed(2))} Kg` : '—'}</td>
                          <td style={{ fontSize: '12px', whiteSpace: 'nowrap' }}>
                            <strong>{pkInfo.count > 0 ? `${pkInfo.count} ${pkInfo.packType}` : '—'}</strong>
                            {pkInfo.summary && <div className="muted" style={{ fontSize: '10.5px', whiteSpace: 'normal', maxWidth: '140px' }}>{pkInfo.summary}</div>}
                          </td>
                          {showMoney && (
                            <>
                              <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{symbol}{Number(li.unit_price || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                              <td style={{ textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 700 }}>{symbol}{Number(li.line_total || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                            </>
                          )}
                        </tr>
                      );
                    }) : (
                      <tr><td colSpan={showMoney ? 8 : 6} style={{ textAlign: 'center', color: '#64748b' }}>No line items stored on this challan.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', padding: '10px 14px', background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '10px', marginBottom: '12px', fontSize: '12.5px', color: '#0369a1', fontWeight: 700 }}>
                <span>Total Roll / Bag / Box: <strong>{getDispatchTotalPackSummary(d).breakdown || '—'}</strong></span>
                <span>Weight: <strong>{totalWt > 0 ? `${Number(totalWt.toFixed(2))} Kg` : '—'}</strong></span>
                <span>Outer / Manual Parcels: <strong>{parcelsDisp}</strong></span>
                <span className="muted" style={{ fontSize: '11px', fontWeight: 500 }}>(Tip: 25 box in 1 master box or 250m + 150m wrapped together = enter <strong>1</strong> Parcel)</span>
                {isDraft && canSubmitDispatch && getDispatchTotalPackSummary(d).totalCount > 0 && (
                  <div style={{ display: 'flex', gap: '5px' }}>
                    <button
                      type="button"
                      className="button secondary small-button"
                      style={{ padding: '2px 8px', fontSize: '11px' }}
                      onClick={() => setDispatchParcels({ ...dispatchParcels, [d.id]: '1' })}
                    >
                      1 Bundle Parcel
                    </button>
                    <button
                      type="button"
                      className="button secondary small-button"
                      style={{ padding: '2px 8px', fontSize: '11px' }}
                      onClick={() => setDispatchParcels({ ...dispatchParcels, [d.id]: String(getDispatchTotalPackSummary(d).totalCount) })}
                    >
                      Use Auto ({getDispatchTotalPackSummary(d).totalCount})
                    </button>
                  </div>
                )}
              </div>
              {showMoney && (
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', padding: '12px 14px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '10px', marginBottom: '12px', fontSize: '13.5px' }}>
                  <span>Taxable Value: <strong>{fmt.format(Number(d.base || 0))}</strong></span>
                  <span>GST Tax: <strong>{fmt.format(Number(d.tax || 0))}</strong></span>
                  <span style={{ color: '#0369a1' }}>Total Value: <strong style={{ fontSize: '15px' }}>{fmt.format(Number(d.gross || 0))}</strong></span>
                </div>
              )}

              {d.narration && (
                <div style={{ padding: '9px 12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '12px', color: '#334155', marginBottom: '14px' }}>
                  <strong>Ref:</strong> {cleanDispatchNarr(d.narration)}
                </div>
              )}

              <div className="dialog-actions" style={{ flexWrap: 'wrap' }}>
                {isDraft && canSubmitDispatch && (
                  <button
                    type="button"
                    className="button primary"
                    disabled={dispatchSubmitting}
                    onClick={() => void submitFullDispatch(d)}
                  >
                    <CheckCircle2 size={14} /> {dispatchSubmitting ? 'Saving…' : isDispatched ? 'Update Dispatch & Lots' : 'Submit Dispatch'}
                  </button>
                )}
                <button type="button" className="button secondary" onClick={() => printDispatchChallan(d)}>
                  <Printer size={14} /> Print Dispatch Gate Pass (No Rates)
                </button>
                <button
                  type="button"
                  className="button secondary"
                  title="Send Dispatch LR / Vehicle update on WhatsApp (₹0 Free)"
                  onClick={() => {
                    const tpl = buildDispatchAlertMsg('gu', {
                      companyName: props.company.name,
                      partyName: d._partyName || 'Customer',
                      refNo: srcPi ? `${srcPi} / ${d.number}` : d.number,
                      date: d.date || '',
                      lrRef: lrText,
                      parcels: parcelsDisp !== '—' ? parcelsDisp : '',
                      weightKg: totalWt > 0 ? `${Number(totalWt.toFixed(2))} Kg` : '',
                    });
                    window.open(buildWhatsAppUrl(pObj?.phone, tpl.body), '_blank', 'noopener,noreferrer');
                  }}
                >
                  <MessageCircle size={14} color="#16a34a" /> WA LR
                </button>
                <button
                  type="button"
                  className="button secondary"
                  disabled={!pObj?.email}
                  title={pObj?.email ? `Email Dispatch LR to ${pObj.email}` : 'Customer email not set'}
                  onClick={() => {
                    const tpl = buildDispatchAlertMsg('gu', {
                      companyName: props.company.name,
                      partyName: d._partyName || 'Customer',
                      refNo: srcPi ? `${srcPi} / ${d.number}` : d.number,
                      date: d.date || '',
                      lrRef: lrText,
                      parcels: parcelsDisp !== '—' ? parcelsDisp : '',
                      weightKg: totalWt > 0 ? `${Number(totalWt.toFixed(2))} Kg` : '',
                    });
                    window.open(buildMailtoUrl(pObj?.email, tpl.subject, tpl.body), '_self');
                  }}
                >
                  <Mail size={14} /> Email LR
                </button>
                <button type="button" className="button secondary" onClick={() => exportSingleDispatchCsv(d)}>
                  <Download size={14} /> Download CSV
                </button>
                <button type="button" className="button secondary" onClick={() => setViewDispatch(null)}>
                  Close
                </button>
              </div>
            </section>
          </div>
        );
      })()}

      {showInwardGrn && (
        <InwardGrnModal
          company={props.company}
          items={items}
          suppliers={suppliers}
          defaultCostCentre={props.staffLocked ? (props.company.default_cost_centre || 'FACTORY') : 'FACTORY'}
          onClose={() => setShowInwardGrn(false)}
          onCreated={async (grn) => {
            props.onMessage(`Inward ${grn.number} saved (0 GL impact · Pending Bill in Buying)!`);
            await Promise.all([fetchData(), props.onRefresh()]);
          }}
        />
      )}
      {stickerLot && (
        <StickerPrinterModal
          company={props.company}
          lots={lots}
          initialLot={stickerLot}
          onClose={() => setStickerLot(null)}
        />
      )}
      {showBarcodeModal && (
        <BarcodeLookupModal
          company={props.company}
          lots={lots}
          items={items}
          onClose={() => setShowBarcodeModal(false)}
          onPrintSticker={(lot) => setStickerLot(lot)}
        />
      )}
    </section>
  );
}
