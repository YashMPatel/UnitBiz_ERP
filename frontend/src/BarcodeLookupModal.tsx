import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Camera, CameraOff, CheckCircle2, Layers, Package, Printer, QrCode, Search, X,
} from 'lucide-react';
import { request } from './api';
import type { CompanyDetails, InventoryLotRecord, LotPieceRecord, StockItemRecord } from './types';

function parseScannedCode(raw: string): { full: string; lotPart: string; pieceNo: number | null } {
  const full = raw.trim().replace(/\s+/g, '');
  const m = /^(.+?)\/(\d+)$/.exec(full);
  if (m) return { full, lotPart: m[1], pieceNo: Number(m[2]) };
  return { full, lotPart: full, pieceNo: null };
}

export function BarcodeLookupModal(props: {
  company: CompanyDetails;
  lots: InventoryLotRecord[];
  items?: StockItemRecord[];
  onClose: () => void;
  onPrintSticker?: (lot: InventoryLotRecord) => void;
  onEditLot?: (lot: InventoryLotRecord) => void;
}) {
  const [query, setQuery] = useState('');
  const [pieces, setPieces] = useState<LotPieceRecord[]>([]);
  const [piecesLoading, setPiecesLoading] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);

  const stopCamera = () => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    inputRef.current?.focus();
    return () => stopCamera();
  }, []);

  const parsed = useMemo(() => parseScannedCode(query), [query]);

  const matchedLot = useMemo<InventoryLotRecord | null>(() => {
    if (!parsed.lotPart) return null;
    const key = parsed.lotPart.toLowerCase();
    const exact = props.lots.find((l) => l.lot_number.toLowerCase() === key);
    if (exact) return exact;
    const byPiecePrefix = props.lots.find((l) => key.endsWith(l.lot_number.toLowerCase()));
    if (byPiecePrefix) return byPiecePrefix;
    const partial = props.lots.filter((l) =>
      `${l.lot_number} ${l.sku} ${l.item} ${l.bill_ref || ''} ${l.supplier_name || ''} ${l.batch_specs || ''} ${l.rack_location || ''}`.toLowerCase().includes(key),
    );
    return partial.length === 1 ? partial[0] : null;
  }, [parsed.lotPart, props.lots]);

  const suggestions = useMemo(() => {
    if (!parsed.lotPart || matchedLot) return [];
    const key = parsed.lotPart.toLowerCase();
    return props.lots
      .filter((l) => `${l.lot_number} ${l.sku} ${l.item} ${l.rack_location || ''} ${l.bill_ref || ''} ${l.supplier_name || ''} ${l.batch_specs || ''}`.toLowerCase().includes(key))
      .slice(0, 8);
  }, [parsed.lotPart, matchedLot, props.lots]);

  const matchedItem = useMemo(() => {
    if (matchedLot && props.items) {
      return props.items.find((i) => i.id === matchedLot.item_id) || null;
    }
    if (!parsed.lotPart || !props.items) return null;
    const key = parsed.lotPart.toLowerCase();
    return props.items.find((i) => i.sku.toLowerCase() === key || i.name.toLowerCase() === key) || null;
  }, [matchedLot, props.items, parsed.lotPart]);

  const oldestLotForSameItem = useMemo(() => {
    if (!matchedLot) return null;
    const availSame = props.lots
      .filter((l) => l.item_id === matchedLot.item_id && Number(l.available_quantity) > 0)
      .sort((a, b) => a.received_date.localeCompare(b.received_date) || a.lot_number.localeCompare(b.lot_number));
    return availSame[0] || null;
  }, [matchedLot, props.lots]);

  useEffect(() => {
    if (!matchedLot) {
      setPieces([]);
      return;
    }
    let alive = true;
    setPiecesLoading(true);
    request<LotPieceRecord[]>(`/companies/${props.company.id}/lots/${matchedLot.id}/pieces/`)
      .then((rows) => { if (alive) setPieces(rows || []); })
      .catch(() => { if (alive) setPieces([]); })
      .finally(() => { if (alive) setPiecesLoading(false); });
    return () => { alive = false; };
  }, [matchedLot?.id, props.company.id]);

  const startCamera = async () => {
    setCameraError('');
    const Detector = (window as any).BarcodeDetector;
    if (!Detector) {
      setCameraError('Your browser does not support live camera barcode scanning yet. Use Chrome/Edge on Android/PC, or scan using a USB scanner / type the code above.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera permission is unavailable (requires HTTPS or localhost).');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setCameraActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);
      const detector = new Detector({ formats: ['code_39', 'code_128', 'qr_code', 'ean_13', 'ean_8'] });
      scanTimerRef.current = window.setInterval(async () => {
        if (!videoRef.current || videoRef.current.readyState < 2) return;
        try {
          const hits = await detector.detect(videoRef.current);
          if (hits && hits.length > 0 && hits[0].rawValue) {
            setQuery(String(hits[0].rawValue));
            stopCamera();
          }
        } catch {
          /* ignore transient frame decode error */
        }
      }, 350);
    } catch (reason) {
      setCameraError(reason instanceof Error ? reason.message : 'Could not open camera.');
      stopCamera();
    }
  };

  const inStockPieces = pieces.filter((p) => p.status === 'IN_STOCK');
  const dispatchedPieces = pieces.filter((p) => p.status === 'DISPATCHED');
  const scannedPiece = parsed.pieceNo !== null ? pieces.find((p) => p.piece_no === parsed.pieceNo) || null : null;
  const isOldest = Boolean(matchedLot && oldestLotForSameItem && matchedLot.id === oldestLotForSameItem.id);
  const showPadatar = !(String(props.company.role || '').toUpperCase() === 'STAFF' && props.company.default_cost_centre === 'FACTORY');

  return (
    <div className="modal-backdrop" style={{ zIndex: 85 }} onClick={() => { stopCamera(); props.onClose(); }}>
      <section className="modal-card" style={{ maxWidth: '720px' }} onClick={(e) => e.stopPropagation()}>
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">BARCODE / QR QUICK LOOKUP</p>
            <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <QrCode size={21} color="#0284c7" /> Scan Lot Sticker or SKU
            </h2>
          </div>
          <button type="button" className="icon-button" aria-label="Close scanner" onClick={() => { stopCamera(); props.onClose(); }}>
            <X size={16} />
          </button>
        </div>

        <div style={{ display: 'flex', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: '1 1 280px' }}>
            <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#64748b' }} />
            <input
              ref={inputRef}
              type="text"
              placeholder="Scan barcode or search Lot #, Challan #, Invoice #, Supplier, Rack..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{ paddingLeft: '34px', fontFamily: 'monospace', fontWeight: 700 }}
            />
          </div>
          {!cameraActive ? (
            <button type="button" className="button secondary" onClick={() => void startCamera()}>
              <Camera size={15} /> Camera Scan
            </button>
          ) : (
            <button type="button" className="button danger" onClick={stopCamera}>
              <CameraOff size={15} /> Stop Camera
            </button>
          )}
          {query && (
            <button type="button" className="button secondary" onClick={() => { setQuery(''); inputRef.current?.focus(); }}>
              Clear
            </button>
          )}
        </div>

        {cameraError && <div className="error-box" style={{ marginBottom: '10px', fontSize: '12.5px' }}>{cameraError}</div>}

        {cameraActive && (
          <div style={{ marginBottom: '12px', borderRadius: '10px', overflow: 'hidden', border: '2px solid #0284c7', background: '#000' }}>
            <video ref={videoRef} playsInline muted style={{ width: '100%', maxHeight: '240px', objectFit: 'cover', display: 'block' }} />
            <div style={{ padding: '6px 10px', background: '#0f172a', color: '#fff', fontSize: '11.5px', textAlign: 'center' }}>
              Point camera at Code-39 sticker barcode or QR code...
            </div>
          </div>
        )}

        {!query.trim() && (
          <div style={{ padding: '18px', border: '1px dashed #cbd5e1', borderRadius: '10px', background: '#f8fafc', fontSize: '13px', color: '#475569' }}>
            <strong>Works with USB Barcode Scanners, Phone Camera &amp; Manual Typing:</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>
              <li>Full sticker barcode: <code className="mono">LOT-BOM001-0001/3</code> (highlights exact piece <strong>/3</strong> + remaining pieces!)</li>
              <li>Lot number only: <code className="mono">LOT-RM002-261218-01</code> (shows Rack, QC, FIFO oldest warning, Qty!)</li>
              <li>Item SKU: <code className="mono">FG-001</code> (shows item info &amp; matching lots!)</li>
            </ul>
          </div>
        )}

        {suggestions.length > 0 && (
          <div style={{ display: 'grid', gap: '6px', marginTop: '8px' }}>
            <div className="muted" style={{ fontSize: '11.5px', fontWeight: 700 }}>Matching Lots ({suggestions.length}) — click to open:</div>
            {suggestions.map((lt) => (
              <button
                key={lt.id}
                type="button"
                onClick={() => setQuery(lt.lot_number)}
                style={{
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px',
                  padding: '9px 12px', border: '1px solid #cbd5e1', borderRadius: '8px',
                  background: '#fff', cursor: 'pointer', textAlign: 'left',
                }}
              >
                <span>
                  <strong className="mono" style={{ color: '#0369a1' }}>{lt.lot_number}</strong>
                  {' · '}<strong>{lt.item}</strong> ({lt.sku})
                  {lt.rack_location && <span style={{ marginLeft: '6px', fontSize: '11px', background: '#e0f2fe', color: '#0369a1', padding: '1px 6px', borderRadius: '5px', fontWeight: 700 }}>Rack: {lt.rack_location}</span>}
                </span>
                <strong>{Number(lt.available_quantity)} {lt.unit}</strong>
              </button>
            ))}
          </div>
        )}

        {matchedLot && (
          <div style={{ border: '1px solid #bae6fd', borderRadius: '12px', overflow: 'hidden', background: '#fff' }}>
            <div style={{ padding: '12px 14px', background: '#f0f9ff', borderBottom: '1px solid #bae6fd', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <div className="mono" style={{ fontSize: '16px', fontWeight: 900, color: '#0f172a' }}>
                  {matchedLot.lot_number}{parsed.pieceNo !== null ? ` / ${parsed.pieceNo}` : ''}
                </div>
                <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0369a1' }}>
                  <Package size={13} style={{ verticalAlign: '-2px' }} /> {matchedLot.item} ({matchedLot.sku})
                </div>
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {matchedLot.work_type && <span className="status info">{matchedLot.work_type}</span>}
                {matchedLot.lot_category && <span className="status neutral">{matchedLot.lot_category}</span>}
                <span className={`status ${matchedLot.qc_status === 'HOLD' || matchedLot.qc_status === 'REJECT' ? 'unpaid' : 'posted'}`}>
                  QC: {matchedLot.qc_status || 'OK'}
                </span>
              </div>
            </div>

            <div style={{ padding: '14px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
              <div style={{ padding: '9px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                <div className="muted" style={{ fontSize: '10.5px', fontWeight: 700 }}>AVAILABLE QTY</div>
                <div style={{ fontSize: '17px', fontWeight: 900, color: Number(matchedLot.available_quantity) > 0 ? '#15803d' : '#dc2626' }}>
                  {Number(matchedLot.available_quantity)} {matchedLot.unit}
                </div>
              </div>
              <div style={{ padding: '9px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                <div className="muted" style={{ fontSize: '10.5px', fontWeight: 700 }}>RACK / LOCATION</div>
                <div style={{ fontSize: '15px', fontWeight: 800, color: '#0369a1' }}>{matchedLot.rack_location || '—'}</div>
              </div>
              <div style={{ padding: '9px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                <div className="muted" style={{ fontSize: '10.5px', fontWeight: 700 }}>RECEIVED DATE</div>
                <div style={{ fontSize: '14px', fontWeight: 700 }}>{matchedLot.received_date}</div>
              </div>
              {matchedItem?.hsn_code && (
                <div style={{ padding: '9px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <div className="muted" style={{ fontSize: '10.5px', fontWeight: 700 }}>HSN / GST</div>
                  <div style={{ fontSize: '14px', fontWeight: 700 }} className="mono">{matchedItem.hsn_code} ({matchedItem.gst_rate || 0}%)</div>
                </div>
              )}
              {showPadatar && (
                <div style={{ padding: '9px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <div className="muted" style={{ fontSize: '10.5px', fontWeight: 700 }}>UNIT COST (PADATAR)</div>
                  <div style={{ fontSize: '14px', fontWeight: 700 }}>₹{Number(matchedLot.unit_cost || 0).toFixed(2)} / {matchedLot.unit}</div>
                </div>
              )}
              {matchedLot.packing_text && (
                <div style={{ padding: '9px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <div className="muted" style={{ fontSize: '10.5px', fontWeight: 700 }}>PACKING</div>
                  <div style={{ fontSize: '13px', fontWeight: 700 }}>{matchedLot.packing_text}</div>
                </div>
              )}
              {matchedLot.supplier_name && (
                <div style={{ padding: '9px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <div className="muted" style={{ fontSize: '10.5px', fontWeight: 700 }}>SUPPLIER</div>
                  <div style={{ fontSize: '13px', fontWeight: 700 }}>{matchedLot.supplier_name}</div>
                </div>
              )}
              {matchedLot.bill_ref && (
                <div style={{ padding: '9px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <div className="muted" style={{ fontSize: '10.5px', fontWeight: 700 }}>CHALLAN / INVOICE #</div>
                  <div style={{ fontSize: '13px', fontWeight: 800, color: '#0369a1' }} className="mono">{matchedLot.bill_ref}</div>
                </div>
              )}
              {matchedLot.notes && (
                <div style={{ padding: '9px', background: '#ecfdf5', borderRadius: '8px', border: '1px solid #86efac', gridColumn: '1 / -1' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#166534' }}>GRN / AUDIT NOTE</div>
                  <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#14532d' }}>{matchedLot.notes}</div>
                </div>
              )}
            </div>

            {Number(matchedLot.available_quantity) > 0 && oldestLotForSameItem && (
              <div style={{ margin: '0 14px 12px', padding: '9px 12px', borderRadius: '8px', fontSize: '12.5px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px', background: isOldest ? '#ecfdf5' : '#fffbeb', border: `1px solid ${isOldest ? '#86efac' : '#fcd34d'}`, color: isOldest ? '#166534' : '#92400e' }}>
                {isOldest ? (
                  <><CheckCircle2 size={15} /> OLDEST LOT • FIFO — Safe to dispatch FIRST!</>
                ) : (
                  <><AlertTriangle size={15} /> FIFO Warning: Older lot <span className="mono">{oldestLotForSameItem.lot_number}</span> ({oldestLotForSameItem.received_date} · {Number(oldestLotForSameItem.available_quantity)} {oldestLotForSameItem.unit}{oldestLotForSameItem.rack_location ? ` · Rack ${oldestLotForSameItem.rack_location}` : ''}) should be dispatched first!</>
                )}
              </div>
            )}

            {parsed.pieceNo !== null && (
              <div style={{ margin: '0 14px 12px', padding: '9px 12px', borderRadius: '8px', fontSize: '12.5px', fontWeight: 700, background: scannedPiece?.status === 'IN_STOCK' ? '#e0f2fe' : '#fef2f2', border: `1px solid ${scannedPiece?.status === 'IN_STOCK' ? '#7dd3fc' : '#fecaca'}`, color: scannedPiece?.status === 'IN_STOCK' ? '#0369a1' : '#b91c1c' }}>
                {scannedPiece ? (
                  <>Sticker <strong>/{scannedPiece.piece_no}</strong>: {Number(scannedPiece.quantity)} {matchedLot.unit} — Status: <strong>{scannedPiece.status}</strong>{scannedPiece.dispatched_voucher ? ` (Dispatched via ${scannedPiece.dispatched_voucher} on ${scannedPiece.dispatched_date || ''})` : ''}</>
                ) : (
                  <>Sticker <strong>/{parsed.pieceNo}</strong> not found as a tracked sub-lot piece in this lot.</>
                )}
              </div>
            )}

            <div style={{ padding: '0 14px 14px' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Layers size={13} /> Sub-Lot Pieces / Stickers ({piecesLoading ? 'Loading…' : `${inStockPieces.length} in stock · ${dispatchedPieces.length} dispatched`})
              </div>
              {pieces.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                  {pieces.map((p) => {
                    const isScanned = parsed.pieceNo === p.piece_no;
                    const inStk = p.status === 'IN_STOCK';
                    return (
                      <span
                        key={p.piece_no}
                        title={p.dispatched_voucher ? `Dispatched: ${p.dispatched_voucher} (${p.dispatched_date || ''})` : 'In Stock'}
                        style={{
                          padding: '3px 8px', borderRadius: '6px', fontSize: '11.5px', fontWeight: 700,
                          border: isScanned ? '2px solid #0284c7' : `1px solid ${inStk ? '#86efac' : '#cbd5e1'}`,
                          background: isScanned ? '#bae6fd' : inStk ? '#ecfdf5' : '#f1f5f9',
                          color: inStk ? '#166534' : '#64748b',
                          textDecoration: inStk ? 'none' : 'line-through',
                        }}
                      >
                        /{p.piece_no} ({Number(p.quantity)})
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="dialog-actions" style={{ padding: '10px 14px', borderTop: '1px solid #e2e8f0', background: '#f8fafc', margin: 0 }}>
              {props.onPrintSticker && (
                <button type="button" className="button secondary" onClick={() => { stopCamera(); props.onPrintSticker!(matchedLot); }}>
                  <Printer size={14} /> Print A4 Sticker
                </button>
              )}
              {props.onEditLot && (
                <button type="button" className="button secondary" onClick={() => { stopCamera(); props.onEditLot!(matchedLot); }}>
                  Edit Lot / Rack
                </button>
              )}
              <button type="button" className="button primary" onClick={() => { stopCamera(); props.onClose(); }}>
                Done
              </button>
            </div>
          </div>
        )}

        {query.trim() && !matchedLot && suggestions.length === 0 && (
          <div className="error-box" style={{ marginTop: '8px' }}>
            No matching lot or SKU found for <strong>{query}</strong>. Check the code and try again.
          </div>
        )}
      </section>
    </div>
  );
}
