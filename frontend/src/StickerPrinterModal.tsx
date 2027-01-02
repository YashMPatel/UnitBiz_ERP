import { useMemo, useState } from 'react';
import { Printer, Plus, Trash2, X } from 'lucide-react';
import type { CompanyDetails, InventoryLotRecord } from './types';

export type StickersPerPage = 6 | 8 | 10 | 12 | 14 | 15 | 16 | 18;

export const STICKER_LAYOUTS: Record<
  StickersPerPage,
  { cols: number; rows: number; label: string; density: 'lg' | 'md' | 'sm' | 'xs' }
> = {
  6: { cols: 2, rows: 3, label: '6 / page (2×3 Large)', density: 'lg' },
  8: { cols: 2, rows: 4, label: '8 / page (2×4 Standard)', density: 'md' },
  10: { cols: 2, rows: 5, label: '10 / page (2×5 Wide)', density: 'md' },
  12: { cols: 3, rows: 4, label: '12 / page (3×4 Carton)', density: 'sm' },
  14: { cols: 2, rows: 7, label: '14 / page (2×7 Strip)', density: 'xs' },
  15: { cols: 3, rows: 5, label: '15 / page (3×5 Compact)', density: 'xs' },
  16: { cols: 4, rows: 4, label: '16 / page (4×4 Square)', density: 'xs' },
  18: { cols: 3, rows: 6, label: '18 / page (3×6 Mini)', density: 'xs' },
};

export const MONTH_FIFO_COLORS: Record<number, { name: string; hex: string }> = {
  1: { name: 'Yellow', hex: '#d97706' },
  2: { name: 'Green', hex: '#16a34a' },
  3: { name: 'Blue', hex: '#2563eb' },
  4: { name: 'Orange', hex: '#ea580c' },
  5: { name: 'Purple', hex: '#9333ea' },
  6: { name: 'Teal', hex: '#0d9488' },
  7: { name: 'Pink', hex: '#db2777' },
  8: { name: 'Cyan', hex: '#0891b2' },
  9: { name: 'Lime', hex: '#65a30d' },
  10: { name: 'Red', hex: '#dc2626' },
  11: { name: 'Indigo', hex: '#4f46e5' },
  12: { name: 'Navy', hex: '#0f172a' },
};

export function getMonthFifoColor(dateStr?: string): { name: string; hex: string } {
  const m = Number(String(dateStr || '').slice(5, 7));
  return MONTH_FIFO_COLORS[m] || MONTH_FIFO_COLORS[12];
}

export const WORK_TYPE_OPTIONS = [
  { value: 'MFG', label: 'Manufacturing (MFG)' },
  { value: 'JOB', label: 'Jobwork (JOB)' },
  { value: 'TD', label: 'Trading (TD)' },
  { value: 'FAB', label: 'Fabrication (FAB)' },
  { value: 'ASM', label: 'Assembly (ASM)' },
] as const;

export const LOT_CATEGORY_OPTIONS = [
  { value: 'TDR', label: 'TDR (Trading / Direct Stock)', badge: 'TDR', color: '#0369a1', bg: '#e0f2fe' },
  { value: 'RM', label: 'RM (Raw Material)', badge: 'RM', color: '#92400e', bg: '#fef3c7' },
  { value: 'WIP', label: 'WIP (Work in Progress)', badge: 'WIP', color: '#6b21a8', bg: '#f3e8ff' },
  { value: 'FG', label: 'FG (Finished Goods)', badge: 'FG READY', color: '#166534', bg: '#dcfce7' },
] as const;

export const PACK_TYPE_OPTIONS = [
  'Roll', 'Box', 'Bag', 'Packet', 'Bundle', 'Drum', 'Coil', 'Carton', 'Pallet', 'Crate', 'Loose',
] as const;

export const QC_STATUS_OPTIONS = [
  { value: 'OK', label: 'QC OK (Ready to Use)' },
  { value: 'PENDING', label: 'QC Pending' },
  { value: 'HOLD', label: 'QC Hold' },
  { value: 'REJECT', label: 'Rejected' },
] as const;

export function getLotCategoryMeta(cat?: string) {
  return LOT_CATEGORY_OPTIONS.find((c) => c.value === String(cat || '').toUpperCase()) || null;
}

export function buildPackSummary(lot: InventoryLotRecord): string {
  if (lot.packing_text && lot.packing_text.trim()) return lot.packing_text.trim();
  const parts: string[] = [];
  if (lot.pack_type && Number(lot.qty_per_pack || 0) > 0) {
    parts.push(`1 ${lot.pack_type} = ${Number(lot.qty_per_pack)} ${lot.unit}`);
  }
  const b: string[] = [];
  if (lot.pack_type && Number(lot.pack_count || 0) > 0) b.push(`${lot.pack_count} ${lot.pack_type}`);
  if (Number(lot.loose_qty || 0) > 0) b.push(`${Number(lot.loose_qty)} loose`);
  if (b.length) parts.push(b.join(' + '));
  return parts.join(' | ');
}

export function getPerPackBar(lot: InventoryLotRecord): string {
  if (lot.pack_type && Number(lot.qty_per_pack || 0) > 0) {
    return `1 ${lot.pack_type} = ${Number(lot.qty_per_pack)} ${lot.unit}`;
  }
  if (lot.packing_text && lot.packing_text.includes('=')) {
    return lot.packing_text.split('|')[0].trim();
  }
  return '';
}

const CODE39_MAP: Record<string, string> = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn',
  F: 'nnwnwwnnn', G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn',
  K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn',
  P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn', S: 'nnwnnnwwn', T: 'nnnnwnwwn',
  U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn',
  Z: 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '$': 'nwnwnwnnn',
  '/': 'nwnwnnnwn', '+': 'nwnnnwnwn', '%': 'nnnwnwnwn', '*': 'nwnnwnwnn',
};

function code39SvgString(raw: string, heightPx = 30): string {
  const clean = String(raw || '').toUpperCase().replace(/[^0-9A-Z\- .$/+%]/g, '-').slice(0, 26);
  const text = `*${clean}*`;
  const narrow = 2;
  const wide = 5;
  let x = 0;
  const rects: string[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const pattern = CODE39_MAP[text[i]] || CODE39_MAP['-'];
    for (let j = 0; j < 9; j += 1) {
      const w = pattern[j] === 'w' ? wide : narrow;
      if (j % 2 === 0) {
        rects.push(`<rect x="${x}" y="0" width="${w}" height="${heightPx}" fill="#0f172a"/>`);
      }
      x += w;
    }
    x += narrow;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x} ${heightPx}" preserveAspectRatio="none" style="width:100%;height:100%;display:block">${rects.join('')}</svg>`;
}

const escHtml = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

function formatShortDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export interface StickerQueueItem {
  key: string;
  lot: InventoryLotRecord;
  copies: number;
  startSerial: number;
}

interface PrintableSticker {
  lot: InventoryLotRecord;
  serialNo: number | null;
  codeText: string;
}

const MAX_STICKER_COPIES = 5000;

function getStickerQtyDisplay(lt: InventoryLotRecord): { label: string; value: string } {
  const avail = Number(lt.available_quantity || 0);
  if (avail > 0) {
    return { label: 'BALANCE', value: `${lt.available_quantity} ${lt.unit}` };
  }
  const planned = Number(lt.pack_count || 0) * Number(lt.qty_per_pack || 0) + Number(lt.loose_qty || 0);
  if (planned > 0) {
    return { label: 'QTY', value: `${Number(planned.toFixed(3))} ${lt.unit}` };
  }
  return { label: 'QTY', value: `${lt.available_quantity} ${lt.unit}` };
}

function getStickerRefText(lt: InventoryLotRecord): string {
  const bill = String(lt.bill_ref || '').trim();
  const specs = String(lt.batch_specs || '').trim();
  const dtMatch = specs.match(/Challan\s+[^·()]+\(([^)]+)\)/i);
  const dtSuffix = dtMatch && dtMatch[1] ? ` · ${dtMatch[1].trim()}` : '';
  if (bill) return `${bill}${dtSuffix && !bill.includes(dtMatch![1].trim()) ? dtSuffix : ''}`;
  return '';
}

export function StickerPrinterModal({
  company,
  lots,
  initialLot,
  initialLots,
  onClose,
}: {
  company: CompanyDetails;
  lots: InventoryLotRecord[];
  initialLot?: InventoryLotRecord | null;
  initialLots?: InventoryLotRecord[];
  onClose: () => void;
}) {
  const features = company.features || {
    packing_details: true,
    qc_and_month_color: true,
    sub_lot_pieces: false,
    a4_stickers: true,
    default_stickers_per_page: 6 as StickersPerPage,
  };
  const initSpp = (
    features.default_stickers_per_page in STICKER_LAYOUTS ? features.default_stickers_per_page : 6
  ) as StickersPerPage;

  const [stickersPerPage, setStickersPerPage] = useState<StickersPerPage>(initSpp);
  const [numberSubLots, setNumberSubLots] = useState(true);
  const [startSlot, setStartSlot] = useState(1);
  const [pickLotId, setPickLotId] = useState<string>(initialLot ? String(initialLot.id) : (initialLots?.[0] ? String(initialLots[0].id) : (lots[0] ? String(lots[0].id) : '')));
  const [pickCopies, setPickCopies] = useState(initialLot && Number(initialLot.pack_count || 0) > 0 ? Math.min(Number(initialLot.pack_count), 60) : 1);
  const [queue, setQueue] = useState<StickerQueueItem[]>(() => {
    const seed = initialLots && initialLots.length > 0 ? initialLots : (initialLot ? [initialLot] : []);
    if (seed.length === 0) return [];
    return seed.map((lt) => {
      const pc = Number(lt.pack_count || 0);
      const hasLoose = Number(lt.loose_qty || 0) > 0;
      const defaultCopies = pc > 0 ? Math.min(pc + (hasLoose ? 1 : 0), MAX_STICKER_COPIES) : 1;
      return { key: `${lt.id}-init`, lot: lt, copies: defaultCopies, startSerial: 1 };
    });
  });

  const layout = STICKER_LAYOUTS[stickersPerPage];

  const expandedSlots = useMemo(() => {
    const items: (PrintableSticker | null)[] = [];
    for (let i = 1; i < Math.min(startSlot, stickersPerPage); i += 1) items.push(null);
    for (const q of queue) {
      for (let i = 0; i < q.copies; i += 1) {
        const serial = numberSubLots ? q.startSerial + i : null;
        items.push({
          lot: q.lot,
          serialNo: serial,
          codeText: serial !== null ? `${q.lot.lot_number}/${serial}` : q.lot.lot_number,
        });
      }
    }
    return items;
  }, [queue, startSlot, stickersPerPage, numberSubLots]);

  const totalStickers = queue.reduce((s, q) => s + q.copies, 0);
  const totalPages = Math.max(1, Math.ceil(expandedSlots.length / stickersPerPage));
  const previewSlots: (PrintableSticker | null)[] = Array.from({ length: stickersPerPage }, (_, idx) => expandedSlots[idx] ?? null);

  const addToQueue = () => {
    const found = lots.find((l) => String(l.id) === pickLotId);
    if (!found) return;
    const copies = Math.max(1, Math.min(MAX_STICKER_COPIES, Math.floor(Number(pickCopies) || 1)));
    setQueue((prev) => {
      const existing = prev.find((p) => p.lot.id === found.id);
      if (existing) {
        return prev.map((p) => (p.lot.id === found.id ? { ...p, copies: Math.min(MAX_STICKER_COPIES, p.copies + copies) } : p));
      }
      return [...prev, { key: `${found.id}-${Date.now()}`, lot: found, copies, startSerial: 1 }];
    });
  };

  const printSheet = () => {
    if (totalStickers === 0) return;
    const win = window.open('', '_blank', 'width=1024,height=800');
    if (!win) return;

    const { cols, rows, density } = layout;
    const padMap = { lg: '3.2mm', md: '2.4mm', sm: '1.9mm', xs: '1.4mm' };
    const titleSz = { lg: '8.5pt', md: '7.5pt', sm: '6.8pt', xs: '6pt' }[density];
    const lotSz = { lg: '11.5pt', md: '9.8pt', sm: '8.2pt', xs: '7.2pt' }[density];
    const itemSz = { lg: '10.5pt', md: '9pt', sm: '7.8pt', xs: '6.8pt' }[density];
    const barSz = { lg: '8.5pt', md: '7.4pt', sm: '6.5pt', xs: '5.8pt' }[density];
    const metaSz = { lg: '7.4pt', md: '6.5pt', sm: '5.8pt', xs: '5.2pt' }[density];
    const bcH = { lg: '10mm', md: '8mm', sm: '6.2mm', xs: '4.6mm' }[density];
    const showDetailedMeta = density === 'lg' || density === 'md';
    const showFooter = density !== 'xs';
    const pagesHtml: string[] = [];

    for (let p = 0; p < totalPages; p += 1) {
      const cells: string[] = [];
      for (let i = 0; i < stickersPerPage; i += 1) {
        const slot = expandedSlots[p * stickersPerPage + i] ?? null;
        if (!slot) {
          cells.push(`<div class="stk-cell stk-empty"></div>`);
          continue;
        }
        const lt = slot.lot;
        const mColor = features.qc_and_month_color ? getMonthFifoColor(lt.received_date) : { name: '', hex: '#0f172a' };
        const catMeta = getLotCategoryMeta(lt.lot_category);
        const packBar = features.packing_details ? getPerPackBar(lt) : '';
        const packSummary = features.packing_details ? buildPackSummary(lt) : '';
        const wtBadge = lt.work_type ? escHtml(lt.work_type) : '';
        const catBadgeHtml = catMeta
          ? `<span class="badge" style="color:${catMeta.color};background:${catMeta.bg};border-color:${catMeta.color}44">${escHtml(catMeta.badge)}</span>`
          : (wtBadge ? `<span class="badge">${wtBadge}</span>` : '');
        const qcText = features.qc_and_month_color ? (lt.qc_status || 'OK') : '';
        const headRight = [wtBadge, mColor.name ? mColor.name.toUpperCase() : ''].filter(Boolean).join(' · ');
        const qtyInfo = getStickerQtyDisplay(lt);
        const refText = getStickerRefText(lt);

        cells.push(`
          <div class="stk-cell">
            <div class="stk-card">
              <div class="stk-head" style="background:${mColor.hex}">
                <span class="stk-co">${escHtml(company.name)}</span>
                <span class="stk-hr">${escHtml(headRight)}</span>
              </div>
              <div class="stk-body">
                <div class="stk-lot-row">
                  <span class="stk-lot">${escHtml(slot.codeText)}</span>
                  ${catBadgeHtml}
                </div>
                <div class="stk-sku">${escHtml(lt.sku)}${lt.rack_location && features.packing_details ? ` · Rack ${escHtml(lt.rack_location)}` : ''}</div>
                <div class="stk-item">${escHtml(lt.item)}</div>
                ${packBar ? `<div class="stk-bar">${escHtml(packBar)}</div>` : ''}
                ${showDetailedMeta ? `
                  <div class="stk-meta">
                    <div><span class="lbl">${escHtml(qtyInfo.label)}</span><strong>${escHtml(qtyInfo.value)}</strong></div>
                    <div><span class="lbl">DATE</span><strong>${escHtml(formatShortDate(lt.received_date))}</strong></div>
                    ${packSummary ? `<div class="full"><span class="lbl">PACKING</span><span>${escHtml(packSummary)}</span></div>` : ''}
                    ${lt.supplier_name ? `<div><span class="lbl">SUPPLIER</span><span>${escHtml(lt.supplier_name)}</span></div>` : ''}
                    ${refText ? `<div><span class="lbl">CHALLAN / REF</span><span>${escHtml(refText)}</span></div>` : ''}
                  </div>
                ` : `
                  <div class="stk-meta-compact">
                    <strong>${escHtml(qtyInfo.value)}</strong>
                    <span>${escHtml(formatShortDate(lt.received_date))}</span>
                  </div>
                `}
                <div class="stk-bc" style="height:${bcH}">${code39SvgString(slot.codeText, 30)}</div>
                ${showFooter ? `
                  <div class="stk-foot">
                    <span>${qcText ? `☐ QC ${escHtml(qcText)}` : '☐ OK'}</span>
                    <span>☐ OPEN</span>
                    <span>Rem: ____</span>
                  </div>
                ` : ''}
              </div>
            </div>
          </div>
        `);
      }
      pagesHtml.push(`<div class="a4-page">${cells.join('')}</div>`);
    }

    win.document.write(`<!doctype html><html><head><title>${escHtml(company.name)} — A4 Stickers (${stickersPerPage}/pg)</title>
      <style>
        @page { size: A4 portrait; margin: 3mm; }
        * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        html, body { margin: 0; padding: 0; font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; background: #fff; }
        .a4-page {
          width: 204mm;
          height: 289mm;
          display: grid;
          grid-template-columns: repeat(${cols}, minmax(0, 1fr));
          grid-template-rows: repeat(${rows}, minmax(0, 1fr));
          border: 0.3mm dashed #94a3b8;
          page-break-after: always;
          overflow: hidden;
        }
        .a4-page:last-child { page-break-after: auto; }
        .stk-cell {
          padding: ${padMap[density]};
          border-right: 0.3mm dashed #64748b;
          border-bottom: 0.3mm dashed #64748b;
          display: flex;
          min-width: 0;
          min-height: 0;
          overflow: hidden;
        }
        .stk-empty { background: transparent; }
        .stk-card {
          width: 100%;
          height: 100%;
          border: 0.35mm solid #cbd5e1;
          border-radius: 1.5mm;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          background: #fff;
        }
        .stk-head {
          color: #fff;
          padding: 1mm 1.8mm;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 1.5mm;
          font-size: ${titleSz};
          font-weight: 700;
          line-height: 1.1;
        }
        .stk-co { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .stk-hr { white-space: nowrap; opacity: 0.95; font-size: 0.88em; }
        .stk-body {
          flex: 1;
          padding: 1.1mm 1.8mm;
          display: flex;
          flex-direction: column;
          gap: 0.65mm;
          min-height: 0;
          overflow: hidden;
        }
        .stk-lot-row { display: flex; justify-content: space-between; align-items: center; gap: 1mm; }
        .stk-lot { font-family: Consolas, monospace; font-size: ${lotSz}; font-weight: 800; line-height: 1.05; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .badge { font-size: 0.72em; font-weight: 800; padding: 0.3mm 1.2mm; border-radius: 1mm; border: 0.25mm solid #cbd5e1; background: #f1f5f9; color: #0f172a; white-space: nowrap; font-size: ${metaSz}; }
        .stk-sku { font-size: ${metaSz}; color: #475569; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.1; }
        .stk-item { font-size: ${itemSz}; font-weight: 800; line-height: 1.1; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
        .stk-bar { background: #fef9c3; border: 0.25mm solid #f59e0b; border-radius: 1mm; text-align: center; font-size: ${barSz}; font-weight: 800; padding: 0.45mm 1mm; color: #78350f; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .stk-meta { display: grid; grid-template-columns: 1fr 1fr; gap: 0.4mm 1.5mm; font-size: ${metaSz}; line-height: 1.15; overflow: hidden; }
        .stk-meta .full { grid-column: 1 / -1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .stk-meta div { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .stk-meta .lbl { display: inline-block; font-size: 0.8em; color: #64748b; font-weight: 700; margin-right: 1mm; }
        .stk-meta-compact { display: flex; justify-content: space-between; font-size: ${metaSz}; line-height: 1.1; gap: 1mm; white-space: nowrap; overflow: hidden; }
        .stk-bc { margin-top: auto; width: 100%; overflow: hidden; padding-top: 0.5mm; }
        .stk-foot { border-top: 0.25mm solid #cbd5e1; padding-top: 0.5mm; display: flex; justify-content: space-between; font-size: ${metaSz}; font-weight: 700; color: #334155; }
      </style></head><body>${pagesHtml.join('')}<script>window.onload = () => { window.print(); };</script></body></html>`);
    win.document.close();
  };

  return (
    <div
      className="modal-backdrop"
      style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.58)', zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', overflowY: 'auto' }}
      onClick={onClose}
    >
      <div
        className="modal-card"
        style={{ width: 'min(1060px, 96vw)', maxHeight: '92vh', overflowY: 'auto', background: '#fff', borderRadius: '14px', padding: '18px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="panel-heading" style={{ marginBottom: '12px' }}>
          <div>
            <p className="eyebrow" style={{ margin: 0 }}>A4 STICKER SHEET PRINTER · 6 TO 18 PER PAGE</p>
            <h2 style={{ margin: '2px 0 0' }}>
              {company.name} — {totalStickers} sticker{totalStickers === 1 ? '' : 's'} ({totalPages} A4 page{totalPages === 1 ? '' : 's'})
            </h2>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <button type="button" className="button primary" disabled={totalStickers === 0} onClick={printSheet}>
              <Printer size={15} /> Print A4 Sheet ({totalPages} pg)
            </button>
            <button type="button" className="icon-button" aria-label="Close sticker printer" onClick={onClose}>
              <X size={18} />
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px', marginBottom: '14px', padding: '12px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '10px' }}>
          <label style={{ fontSize: '12px', fontWeight: 600 }}>
            Stickers per A4 Page
            <select
              value={stickersPerPage}
              onChange={(e) => {
                const next = Number(e.target.value) as StickersPerPage;
                setStickersPerPage(next);
                if (startSlot > next) setStartSlot(1);
              }}
            >
              {(Object.keys(STICKER_LAYOUTS) as unknown as StickersPerPage[]).map((n) => (
                <option key={n} value={n}>{STICKER_LAYOUTS[n].label}</option>
              ))}
            </select>
          </label>
          <label style={{ fontSize: '12px', fontWeight: 600 }}>
            Start at A4 Slot (1–{stickersPerPage})
            <select value={startSlot} onChange={(e) => setStartSlot(Number(e.target.value))}>
              {Array.from({ length: stickersPerPage }, (_, idx) => idx + 1).map((s) => (
                <option key={s} value={s}>Slot {s}{s === 1 ? ' (Full Sheet)' : ''}</option>
              ))}
            </select>
          </label>
          <label style={{ fontSize: '12px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px', paddingTop: '18px' }}>
            <input type="checkbox" checked={numberSubLots} onChange={(e) => setNumberSubLots(e.target.checked)} />
            Number /1, /2, /3…
          </label>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 1fr) 110px auto', gap: '10px', alignItems: 'end', marginBottom: '14px' }}>
          <label style={{ fontSize: '12px', fontWeight: 600 }}>
            Add Lot to Sheet Queue
            <select value={pickLotId} onChange={(e) => setPickLotId(e.target.value)}>
              {lots.map((l) => {
                const qi = getStickerQtyDisplay(l);
                return (
                  <option key={l.id} value={l.id}>
                    {l.lot_number} — {l.item} ({qi.value})
                  </option>
                );
              })}
            </select>
          </label>
          <label style={{ fontSize: '12px', fontWeight: 600 }}>
            Copies
            <input
              type="number"
              min="1"
              max={MAX_STICKER_COPIES}
              value={pickCopies}
              onChange={(e) => setPickCopies(Number(e.target.value))}
            />
          </label>
          <button type="button" className="button secondary" disabled={!pickLotId} onClick={addToQueue}>
            <Plus size={15} /> Add to Sheet
          </button>
        </div>

        {queue.length > 0 && (
          <div className="table-scroll" style={{ marginBottom: '16px' }}>
            <table>
              <thead>
                <tr>
                  <th>Lot No.</th>
                  <th>Item &amp; Packing</th>
                  <th style={{ width: '90px' }}>Start #</th>
                  <th style={{ width: '110px' }}>Copies</th>
                  <th style={{ width: '70px' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {queue.map((q) => {
                  const mColor = features.qc_and_month_color ? getMonthFifoColor(q.lot.received_date) : { hex: '#0f172a', name: '' };
                  const pack = features.packing_details ? buildPackSummary(q.lot) : '';
                  return (
                    <tr key={q.key}>
                      <td>
                        <span style={{ display: 'inline-block', width: '9px', height: '9px', borderRadius: '2px', background: mColor.hex, marginRight: '6px' }} />
                        <strong className="mono">{q.lot.lot_number}</strong>
                        {numberSubLots && (
                          <span style={{ marginLeft: '6px', fontSize: '11px', color: '#0369a1', fontWeight: 700 }}>
                            /{q.startSerial}{q.copies > 1 ? `–/${q.startSerial + q.copies - 1}` : ''}
                          </span>
                        )}
                      </td>
                      <td>
                        <strong>{q.lot.item}</strong>
                        {pack && <div style={{ fontSize: '11px', color: '#475569' }}>{pack}</div>}
                      </td>
                      <td>
                        <input
                          type="number"
                          min="1"
                          value={q.startSerial}
                          onChange={(e) => {
                            const val = Math.max(1, Math.floor(Number(e.target.value) || 1));
                            setQueue((prev) => prev.map((x) => (x.key === q.key ? { ...x, startSerial: val } : x)));
                          }}
                          style={{ width: '68px' }}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min="1"
                          max={MAX_STICKER_COPIES}
                          value={q.copies}
                          onChange={(e) => {
                            const val = Math.max(1, Math.min(MAX_STICKER_COPIES, Math.floor(Number(e.target.value) || 1)));
                            setQueue((prev) => prev.map((x) => (x.key === q.key ? { ...x, copies: val } : x)));
                          }}
                          style={{ width: '80px' }}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="icon-button"
                          title="Remove from queue"
                          onClick={() => setQueue((prev) => prev.filter((x) => x.key !== q.key))}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {totalStickers > 300 && (
          <div style={{ marginBottom: '10px', padding: '8px 12px', background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: '8px', fontSize: '12px', color: '#92400e' }}>
            <strong>Large batch:</strong> {totalStickers.toLocaleString()} stickers ({totalPages} A4 pages). Browser Print preview may take a few seconds to render. Tip: use <strong>Start #</strong> to print in smaller batches (e.g. 1–200, 201–400) if needed.
          </div>
        )}

        <div style={{ fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
          Live Preview — Page 1 ({STICKER_LAYOUTS[stickersPerPage].label} · Equal Margin + Dotted Cut Lines)
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${layout.cols}, minmax(0, 1fr))`,
            gap: layout.density === 'xs' ? '4px' : '8px',
            padding: '10px',
            background: '#e2e8f0',
            borderRadius: '10px',
          }}
        >
          {previewSlots.map((slot, idx) => {
            if (!slot) {
              return (
                <div
                  key={`empty-${idx}`}
                  style={{
                    minHeight: layout.density === 'lg' ? '120px' : layout.density === 'md' ? '92px' : '68px',
                    border: '1px dashed #94a3b8',
                    borderRadius: '6px',
                    background: 'rgba(255,255,255,0.55)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '10px',
                    color: '#64748b',
                    fontWeight: 600,
                  }}
                >
                  EMPTY ({idx + 1})
                </div>
              );
            }
            const lt = slot.lot;
            const mColor = features.qc_and_month_color ? getMonthFifoColor(lt.received_date) : { hex: '#0f172a', name: '' };
            const packBar = features.packing_details ? getPerPackBar(lt) : '';
            const catMeta = getLotCategoryMeta(lt.lot_category);
            return (
              <div
                key={`pv-${idx}`}
                style={{
                  border: '1px solid #cbd5e1',
                  borderRadius: '6px',
                  overflow: 'hidden',
                  background: '#fff',
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                <div
                  style={{
                    background: mColor.hex,
                    color: '#fff',
                    padding: '3px 6px',
                    fontSize: layout.density === 'xs' ? '9px' : '10px',
                    fontWeight: 700,
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: '4px',
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{company.name}</span>
                  <span>{lt.work_type || ''}{mColor.name ? ` · ${mColor.name}` : ''}</span>
                </div>
                <div style={{ padding: '5px 6px', display: 'flex', flexDirection: 'column', gap: '3px', fontSize: layout.density === 'xs' ? '9px' : '11px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '4px' }}>
                    <strong className="mono" style={{ fontSize: layout.density === 'xs' ? '9.5px' : '11.5px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {slot.codeText}
                    </strong>
                    {catMeta && (
                      <span style={{ fontSize: '9px', fontWeight: 800, padding: '1px 4px', borderRadius: '4px', color: catMeta.color, background: catMeta.bg }}>
                        {catMeta.badge}
                      </span>
                    )}
                  </div>
                  <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lt.item}</strong>
                  {packBar && (
                    <div style={{ background: '#fef9c3', border: '1px solid #f59e0b', borderRadius: '4px', textAlign: 'center', fontSize: '9.5px', fontWeight: 800, padding: '1px 4px', color: '#78350f' }}>
                      {packBar}
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569', fontSize: '9.5px' }}>
                    <span><strong>{getStickerQtyDisplay(lt).value}</strong></span>
                    <span>{formatShortDate(lt.received_date)}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
