import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  CheckCircle2, Download, Edit2, Eye, Mail, MessageCircle, PhoneCall,
  Plus, RefreshCw, Settings2, Trash2, UserPlus, X,
} from 'lucide-react';
import { request } from './api';
import {
  buildLeadFollowupMsg, buildMailtoUrl, buildWhatsAppUrl, type CommLang,
} from './commTemplates';
import type { CompanyDetails, CrmLeadRecord } from './types';

const DEFAULT_SOURCES = [
  'IndiaMART', 'TradeIndia', 'Justdial', 'WhatsApp', 'Email',
  'Website', 'Walk-in', 'Reference', 'Exhibition', 'Cold Call',
];

const STAGES: { key: CrmLeadRecord['status']; label: string; cls: string }[] = [
  { key: 'NEW', label: 'New', cls: 'info' },
  { key: 'CONTACTED', label: 'Contacted', cls: 'draft' },
  { key: 'QUOTED', label: 'Quoted / PI', cls: 'partial' },
  { key: 'NEGOTIATION', label: 'Negotiation', cls: 'draft' },
  { key: 'WON', label: 'Won', cls: 'posted' },
  { key: 'LOST', label: 'Lost', cls: 'unpaid' },
];

const todayIso = () => new Date().toISOString().slice(0, 10);

const csvCell = (val: unknown): string => {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export function CrmPanel(props: {
  company: CompanyDetails;
  onMessage: (value: string) => void;
  onRefresh: () => Promise<void>;
}) {
  const fmt = useMemo(() => new Intl.NumberFormat(props.company.currency === 'INR' ? 'en-IN' : undefined, {
    style: 'currency', currency: props.company.currency || 'INR', maximumFractionDigits: 2,
  }), [props.company.currency]);
  const roleUpper = String(props.company.role || '').toUpperCase();
  const canDelete = ['ADMIN', 'OWNER', 'MANAGER', 'GM', 'CEO'].includes(roleUpper);
  const canManageSources = ['ADMIN', 'OWNER', 'MANAGER', 'GM', 'CEO', 'ACCOUNTANT'].includes(roleUpper);

  const [leads, setLeads] = useState<CrmLeadRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<'ALL' | CrmLeadRecord['status']>('ALL');
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [fuFilter, setFuFilter] = useState<'ALL' | 'TODAY' | 'OVERDUE'>('ALL');

  const sourcesList = useMemo(() => {
    const raw = props.company.features?.crm_sources;
    const base = Array.isArray(raw) && raw.length > 0 ? raw : DEFAULT_SOURCES;
    const set = new Set<string>(base);
    leads.forEach((l) => { if (l.source) set.add(l.source); });
    return Array.from(set);
  }, [props.company.features?.crm_sources, leads]);

  // Add / Edit Lead modal
  const [showForm, setShowForm] = useState(false);
  const [editingLead, setEditingLead] = useState<CrmLeadRecord | null>(null);
  const [customSourceMode, setCustomSourceMode] = useState(false);
  const [form, setForm] = useState({
    name: '', contact_person: '', phone: '', email: '', city: '', state: '',
    address: '', gstin: '', source: 'IndiaMART', source_ref: '',
    product_interest: '', estimated_value: '', priority: 'MEDIUM' as CrmLeadRecord['priority'],
    status: 'NEW' as CrmLeadRecord['status'], next_followup_date: todayIso(), notes: '',
  });

  // View / Activity Timeline modal
  const [activeLead, setActiveLead] = useState<CrmLeadRecord | null>(null);
  const [actType, setActType] = useState<'NOTE' | 'CALL' | 'VISIT' | 'QUOTE' | 'WHATSAPP' | 'EMAIL'>('CALL');
  const [actSummary, setActSummary] = useState('');
  const [actFollowup, setActFollowup] = useState('');
  const [actStatus, setActStatus] = useState<CrmLeadRecord['status']>('CONTACTED');

  // Share (WhatsApp / Email) composer modal
  const [shareLead, setShareLead] = useState<CrmLeadRecord | null>(null);
  const [shareLang, setShareLang] = useState<CommLang>('gu');
  const [shareSubject, setShareSubject] = useState('');
  const [shareBody, setShareBody] = useState('');

  // Manage Sources modal
  const [showSourcesModal, setShowSourcesModal] = useState(false);
  const [newSourceInput, setNewSourceInput] = useState('');
  const [draftSources, setDraftSources] = useState<string[]>([]);

  const fetchLeads = async () => {
    setLoading(true);
    setError('');
    try {
      const rows = await request<CrmLeadRecord[]>(`/companies/${props.company.id}/crm/leads/`);
      setLeads(rows || []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load CRM leads.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchLeads();
  }, [props.company.id]);

  const today = todayIso();
  const isOverdue = (l: CrmLeadRecord) =>
    Boolean(l.next_followup_date && l.next_followup_date < today && !['WON', 'LOST'].includes(l.status));
  const isDueToday = (l: CrmLeadRecord) =>
    Boolean(l.next_followup_date && l.next_followup_date === today && !['WON', 'LOST'].includes(l.status));

  const kpis = useMemo(() => ({
    total: leads.length,
    dueToday: leads.filter(isDueToday).length,
    overdue: leads.filter(isOverdue).length,
    pipeline: leads.filter((l) => !['WON', 'LOST'].includes(l.status)).reduce((s, l) => s + Number(l.estimated_value || 0), 0),
    won: leads.filter((l) => l.status === 'WON').length,
  }), [leads, today]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (stageFilter !== 'ALL' && l.status !== stageFilter) return false;
      if (sourceFilter !== 'ALL' && l.source.toLowerCase() !== sourceFilter.toLowerCase()) return false;
      if (fuFilter === 'TODAY' && !isDueToday(l)) return false;
      if (fuFilter === 'OVERDUE' && !isOverdue(l)) return false;
      if (!q) return true;
      return `${l.lead_no} ${l.name} ${l.contact_person} ${l.phone} ${l.email} ${l.source} ${l.source_ref} ${l.product_interest} ${l.city}`.toLowerCase().includes(q);
    });
  }, [leads, search, stageFilter, sourceFilter, fuFilter, today]);

  const openNewLead = () => {
    setEditingLead(null);
    setCustomSourceMode(false);
    setForm({
      name: '', contact_person: '', phone: '', email: '', city: '', state: '',
      address: '', gstin: '', source: sourcesList[0] || 'IndiaMART', source_ref: '',
      product_interest: '', estimated_value: '', priority: 'MEDIUM',
      status: 'NEW', next_followup_date: todayIso(), notes: '',
    });
    setError('');
    setShowForm(true);
  };

  const openEditLead = (lead: CrmLeadRecord) => {
    setEditingLead(lead);
    setCustomSourceMode(false);
    setForm({
      name: lead.name,
      contact_person: lead.contact_person || '',
      phone: lead.phone || '',
      email: lead.email || '',
      city: lead.city || '',
      state: lead.state || '',
      address: lead.address || '',
      gstin: lead.gstin || '',
      source: lead.source || 'IndiaMART',
      source_ref: lead.source_ref || '',
      product_interest: lead.product_interest || '',
      estimated_value: Number(lead.estimated_value || 0) > 0 ? String(Number(lead.estimated_value)) : '',
      priority: lead.priority || 'MEDIUM',
      status: lead.status,
      next_followup_date: lead.next_followup_date || '',
      notes: lead.notes || '',
    });
    setError('');
    setShowForm(true);
  };

  const handleSaveLead = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setError('Lead / Company name is required.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const payload = {
        ...form,
        estimated_value: form.estimated_value || '0',
      };
      if (editingLead) {
        await request(`/companies/${props.company.id}/crm/leads/${editingLead.id}/`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        props.onMessage(`Updated lead ${editingLead.lead_no} (${form.name.trim()}).`);
      } else {
        const created = await request<CrmLeadRecord>(`/companies/${props.company.id}/crm/leads/`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        props.onMessage(`Created lead ${created.lead_no} from ${created.source}.`);
      }
      setShowForm(false);
      await Promise.all([fetchLeads(), props.onRefresh()]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save lead.');
    } finally {
      setBusy(false);
    }
  };

  const openLeadDetail = async (lead: CrmLeadRecord) => {
    setActiveLead(lead);
    setActType('CALL');
    setActSummary('');
    setActFollowup(lead.next_followup_date || '');
    setActStatus(lead.status);
    try {
      const full = await request<CrmLeadRecord>(`/companies/${props.company.id}/crm/leads/${lead.id}/`);
      setActiveLead(full);
    } catch {
      /* keep lightweight copy */
    }
  };

  const handleAddActivity = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeLead || !actSummary.trim()) return;
    setBusy(true);
    try {
      const updated = await request<CrmLeadRecord>(`/companies/${props.company.id}/crm/leads/${activeLead.id}/activities/`, {
        method: 'POST',
        body: JSON.stringify({
          activity_type: actType,
          summary: actSummary.trim(),
          next_followup_date: actFollowup,
          status: actStatus,
        }),
      });
      setActiveLead(updated);
      setActSummary('');
      await fetchLeads();
      props.onMessage(`Logged ${actType} on ${updated.lead_no}.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not log activity.');
    } finally {
      setBusy(false);
    }
  };

  const openShareModal = (lead: CrmLeadRecord, lang: CommLang = 'gu') => {
    const tpl = buildLeadFollowupMsg(lang, {
      companyName: props.company.name,
      leadName: lead.name,
      contactPerson: lead.contact_person,
      source: lead.source,
      productInterest: lead.product_interest,
    });
    setShareLead(lead);
    setShareLang(lang);
    setShareSubject(tpl.subject);
    setShareBody(tpl.body);
  };

  const switchShareLang = (lang: CommLang) => {
    setShareLang(lang);
    if (!shareLead) return;
    const tpl = buildLeadFollowupMsg(lang, {
      companyName: props.company.name,
      leadName: shareLead.name,
      contactPerson: shareLead.contact_person,
      source: shareLead.source,
      productInterest: shareLead.product_interest,
    });
    setShareSubject(tpl.subject);
    setShareBody(tpl.body);
  };

  const logCommAndOpen = async (channel: 'WHATSAPP' | 'EMAIL') => {
    if (!shareLead) return;
    const targetUrl = channel === 'WHATSAPP'
      ? buildWhatsAppUrl(shareLead.phone, shareBody)
      : buildMailtoUrl(shareLead.email, shareSubject, shareBody);
    window.open(targetUrl, channel === 'WHATSAPP' ? '_blank' : '_self', 'noopener,noreferrer');
    try {
      await request(`/companies/${props.company.id}/crm/leads/${shareLead.id}/activities/`, {
        method: 'POST',
        body: JSON.stringify({
          activity_type: channel,
          summary: `${channel === 'WHATSAPP' ? 'WhatsApp' : 'Email'} sent (${shareLang.toUpperCase()}): ${shareSubject}`,
        }),
      });
      await fetchLeads();
      if (activeLead?.id === shareLead.id) {
        const refreshed = await request<CrmLeadRecord>(`/companies/${props.company.id}/crm/leads/${shareLead.id}/`);
        setActiveLead(refreshed);
      }
    } catch {
      /* don't block opened chat/email */
    }
    setShareLead(null);
  };

  const handleConvert = async (lead: CrmLeadRecord) => {
    if (!window.confirm(`Convert "${lead.name}" (${lead.lead_no}) into a Customer record?`)) return;
    setBusy(true);
    try {
      const res = await request<{ party_id: number; party_name: string; created_new: boolean; lead: CrmLeadRecord }>(
        `/companies/${props.company.id}/crm/leads/${lead.id}/convert/`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      props.onMessage(`Lead ${lead.lead_no} converted to Customer "${res.party_name}" (${res.created_new ? 'New Customer added' : 'Linked existing'}). Open Selling → Proforma (PI) to quote!`);
      if (activeLead?.id === lead.id) setActiveLead(res.lead);
      await Promise.all([fetchLeads(), props.onRefresh()]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not convert lead.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (lead: CrmLeadRecord) => {
    if (!window.confirm(`Delete lead ${lead.lead_no} (${lead.name})?`)) return;
    try {
      await request(`/companies/${props.company.id}/crm/leads/${lead.id}/`, { method: 'DELETE' });
      props.onMessage(`Deleted ${lead.lead_no}.`);
      if (activeLead?.id === lead.id) setActiveLead(null);
      await fetchLeads();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not delete lead.');
    }
  };

  const saveSources = async () => {
    const clean = draftSources.map((s) => s.trim()).filter(Boolean);
    if (clean.length === 0) return;
    setBusy(true);
    try {
      await request(`/companies/${props.company.id}/`, {
        method: 'PATCH',
        body: JSON.stringify({
          features: { ...(props.company.features || {}), crm_sources: clean },
        }),
      });
      props.onMessage(`Saved ${clean.length} lead sources.`);
      setShowSourcesModal(false);
      await props.onRefresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save sources.');
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = () => {
    const headers = [
      'Lead #', 'Name', 'Contact Person', 'Phone', 'Email', 'City', 'State', 'GSTIN',
      'Source', 'Source Ref / Query ID', 'Product Interest', 'Est. Value', 'Priority',
      'Stage', 'Next Follow-up', 'Converted Customer', 'Notes',
    ];
    const rows = filtered.map((l) => [
      l.lead_no, l.name, l.contact_person, l.phone, l.email, l.city, l.state, l.gstin,
      l.source, l.source_ref, l.product_interest, Number(l.estimated_value || 0).toFixed(2),
      l.priority, l.status, l.next_followup_date, l.converted_party_name, l.notes,
    ]);
    const csv = ['\uFEFF' + headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CRM_Leads_${String(props.company.name || 'UnitBiz').replace(/[^a-zA-Z0-9]+/g, '_')}_${today}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section className="panel" style={{ background: 'transparent', border: 'none', boxShadow: 'none', padding: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '16px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '23px', fontWeight: 800, color: '#0f172a' }}>CRM — Leads, Follow-ups, WhatsApp &amp; Email</h2>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#475569' }}>
            Track IndiaMART, TradeIndia, Justdial, Email &amp; custom sources · ₹0 Click-to-Chat WhatsApp &amp; Email templates (no paid subscription).
          </p>
        </div>
        <div className="button-row" style={{ gap: '8px' }}>
          <button type="button" className="button secondary" onClick={() => void fetchLeads()}><RefreshCw size={14} /> Refresh</button>
          {canManageSources && (
            <button type="button" className="button secondary" onClick={() => { setDraftSources([...sourcesList]); setNewSourceInput(''); setShowSourcesModal(true); }}>
              <Settings2 size={14} /> Sources ({sourcesList.length})
            </button>
          )}
          <button type="button" className="button secondary" disabled={filtered.length === 0} onClick={exportCsv}><Download size={14} /> Export CSV</button>
          <button type="button" className="button primary" onClick={openNewLead}><Plus size={15} /> New Lead / Inquiry</button>
        </div>
      </div>

      {error && <div className="error-box" style={{ marginBottom: '12px' }}>{error}</div>}

      {/* KPI Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '12px', marginBottom: '16px' }}>
        <div style={{ background: '#fff', padding: '14px', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
          <div className="muted" style={{ fontSize: '12px', fontWeight: 700 }}>Total Leads</div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#0f172a' }}>{kpis.total}</div>
        </div>
        <button type="button" onClick={() => setFuFilter(fuFilter === 'TODAY' ? 'ALL' : 'TODAY')} style={{ textAlign: 'left', background: fuFilter === 'TODAY' ? '#fffbeb' : '#fff', padding: '14px', borderRadius: '12px', border: fuFilter === 'TODAY' ? '1.5px solid #f59e0b' : '1px solid #e2e8f0', cursor: 'pointer' }}>
          <div className="muted" style={{ fontSize: '12px', fontWeight: 700, color: '#b45309' }}>Follow-ups Today</div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#d97706' }}>{kpis.dueToday}</div>
        </button>
        <button type="button" onClick={() => setFuFilter(fuFilter === 'OVERDUE' ? 'ALL' : 'OVERDUE')} style={{ textAlign: 'left', background: fuFilter === 'OVERDUE' ? '#fef2f2' : '#fff', padding: '14px', borderRadius: '12px', border: fuFilter === 'OVERDUE' ? '1.5px solid #ef4444' : '1px solid #e2e8f0', cursor: 'pointer' }}>
          <div className="muted" style={{ fontSize: '12px', fontWeight: 700, color: '#b91c1c' }}>Overdue Follow-ups</div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#dc2626' }}>{kpis.overdue}</div>
        </button>
        <div style={{ background: '#fff', padding: '14px', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
          <div className="muted" style={{ fontSize: '12px', fontWeight: 700 }}>Active Pipeline</div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#0284c7' }}>{fmt.format(kpis.pipeline)}</div>
        </div>
        <div style={{ background: '#fff', padding: '14px', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
          <div className="muted" style={{ fontSize: '12px', fontWeight: 700 }}>Won / Converted</div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#16a34a' }}>{kpis.won}</div>
        </div>
      </div>

      {/* Filters */}
      <div className="panel" style={{ padding: '12px', marginBottom: '14px' }}>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '10px' }}>
          <input
            type="text"
            placeholder="Search name, phone, email, IndiaMART/Query ID, product, city..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: '1 1 260px', minHeight: '36px' }}
          />
          <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} style={{ width: '190px', minHeight: '36px' }}>
            <option value="ALL">All Sources ({sourcesList.length})</option>
            {sourcesList.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select value={fuFilter} onChange={(e) => setFuFilter(e.target.value as any)} style={{ width: '170px', minHeight: '36px' }}>
            <option value="ALL">All Follow-ups</option>
            <option value="TODAY">Due Today ({kpis.dueToday})</option>
            <option value="OVERDUE">Overdue ({kpis.overdue})</option>
          </select>
        </div>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <button type="button" className={`button small-button ${stageFilter === 'ALL' ? 'primary' : 'secondary'}`} onClick={() => setStageFilter('ALL')}>
            All ({leads.length})
          </button>
          {STAGES.map((st) => {
            const cnt = leads.filter((l) => l.status === st.key).length;
            return (
              <button key={st.key} type="button" className={`button small-button ${stageFilter === st.key ? 'primary' : 'secondary'}`} onClick={() => setStageFilter(st.key)}>
                {st.label} ({cnt})
              </button>
            );
          })}
        </div>
      </div>

      {/* Table */}
      <div className="panel" style={{ padding: 0, overflowX: 'auto' }}>
        {loading ? (
          <div style={{ padding: '28px', textAlign: 'center', color: '#475569' }}>Loading CRM leads...</div>
        ) : filtered.length === 0 ? (
          <div className="empty-state" style={{ margin: '14px' }}>
            No leads found. Click <strong>+ New Lead / Inquiry</strong> to add an inquiry from IndiaMART, TradeIndia, Justdial, Email, WhatsApp, or any custom source.
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Lead #</th>
                <th>Name / Contact</th>
                <th>Source &amp; Ref ID</th>
                <th>Product Interest</th>
                <th style={{ textAlign: 'right' }}>Est. Value</th>
                <th>Follow-up</th>
                <th>Stage</th>
                <th>Quick Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((lead) => {
                const stMeta = STAGES.find((s) => s.key === lead.status) || STAGES[0];
                const overdue = isOverdue(lead);
                const dueToday = isDueToday(lead);
                return (
                  <tr key={lead.id}>
                    <td className="mono" style={{ whiteSpace: 'nowrap', fontWeight: 700 }}>{lead.lead_no}</td>
                    <td>
                      <div style={{ fontWeight: 700, color: '#0f172a' }}>{lead.name}</div>
                      <div className="muted" style={{ fontSize: '11.5px' }}>
                        {[lead.contact_person, lead.phone, lead.email, lead.city].filter(Boolean).join(' · ') || '—'}
                      </div>
                    </td>
                    <td>
                      <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, background: '#f1f5f9', border: '1px solid #cbd5e1', color: '#0f172a' }}>
                        {lead.source}
                      </span>
                      {lead.source_ref && <div className="muted mono" style={{ fontSize: '10.5px', marginTop: '2px' }}>Ref: {lead.source_ref}</div>}
                    </td>
                    <td style={{ maxWidth: '210px', fontSize: '12.5px' }}>{lead.product_interest || '—'}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 700 }}>
                      {Number(lead.estimated_value || 0) > 0 ? fmt.format(Number(lead.estimated_value)) : '—'}
                    </td>
                    <td style={{ whiteSpace: 'nowrap', fontSize: '12px' }}>
                      {lead.next_followup_date || '—'}
                      {overdue && <div style={{ color: '#dc2626', fontWeight: 800, fontSize: '10.5px' }}>OVERDUE</div>}
                      {dueToday && <div style={{ color: '#d97706', fontWeight: 800, fontSize: '10.5px' }}>DUE TODAY</div>}
                    </td>
                    <td>
                      <span className={`status ${stMeta.cls}`}>{stMeta.label}</span>
                      {lead.converted_party_name && (
                        <div style={{ fontSize: '10.5px', color: '#15803d', fontWeight: 700, marginTop: '2px' }}>
                          ✓ Customer Linked
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="button-row" style={{ gap: '5px', flexWrap: 'nowrap' }}>
                        <button type="button" className="button secondary small-button" title="Send WhatsApp / Email (₹0)" onClick={() => openShareModal(lead, 'gu')}>
                          <MessageCircle size={13} color="#16a34a" /> WA / Email
                        </button>
                        <button type="button" className="button secondary small-button" title="Activity log & details" onClick={() => void openLeadDetail(lead)}>
                          <Eye size={13} /> Log
                        </button>
                        {!lead.converted_party_id && lead.status !== 'LOST' && (
                          <button type="button" className="button primary small-button" title="Convert to Customer Master" disabled={busy} onClick={() => void handleConvert(lead)}>
                            <UserPlus size={12} /> Customer
                          </button>
                        )}
                        <button type="button" className="button secondary small-button" title="Edit Lead" onClick={() => openEditLead(lead)}>
                          <Edit2 size={12} />
                        </button>
                        {canDelete && (
                          <button type="button" className="button danger small-button" title="Delete Lead" onClick={() => void handleDelete(lead)}>
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* ADD / EDIT LEAD MODAL */}
      {showForm && (
        <div className="modal-backdrop" onClick={() => setShowForm(false)}>
          <section className="modal-card" style={{ maxWidth: '780px' }} onClick={(e) => e.stopPropagation()}>
            <div className="dialog-heading">
              <div>
                <p className="eyebrow">CRM INQUIRY</p>
                <h2 style={{ margin: 0 }}>{editingLead ? `Edit Lead · ${editingLead.lead_no}` : 'New Lead / Inquiry'}</h2>
              </div>
              <button type="button" className="icon-button" onClick={() => setShowForm(false)}><X size={16} /></button>
            </div>
            <form onSubmit={(e) => void handleSaveLead(e)}>
              <div className="form-grid">
                <label>Company / Lead Name *<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Patel Industries" /></label>
                <label>Contact Person<input value={form.contact_person} onChange={(e) => setForm({ ...form, contact_person: e.target.value })} placeholder="e.g. Rajeshbhai" /></label>
                <label>Phone / WhatsApp<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="e.g. +91 9876543210" /></label>
                <label>Email<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="buyer@company.com" /></label>
                <label>
                  Lead Source *
                  {!customSourceMode ? (
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <select value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })}>
                        {sourcesList.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                      <button type="button" className="button secondary small-button" style={{ whiteSpace: 'nowrap' }} onClick={() => { setCustomSourceMode(true); setForm({ ...form, source: '' }); }}>+ Custom</button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <input required value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} placeholder="e.g. ExportersIndia, Alibaba, Instagram" />
                      <button type="button" className="button secondary small-button" onClick={() => { setCustomSourceMode(false); setForm({ ...form, source: sourcesList[0] || 'IndiaMART' }); }}>List</button>
                    </div>
                  )}
                </label>
                <label>Source Ref / Query ID<input value={form.source_ref} onChange={(e) => setForm({ ...form, source_ref: e.target.value })} placeholder="e.g. IM-Q-88241" /></label>
                <label>Product / Service Interest<input value={form.product_interest} onChange={(e) => setForm({ ...form, product_interest: e.target.value })} placeholder="e.g. Cotton Fabrics 1000 Mtr" /></label>
                <label>Estimated Value<input type="number" min="0" step="0.01" value={form.estimated_value} onChange={(e) => setForm({ ...form, estimated_value: e.target.value })} placeholder="0.00" /></label>
                <label>Stage<select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as any })}>{STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
                <label>Priority<select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as any })}><option value="HIGH">High</option><option value="MEDIUM">Medium</option><option value="LOW">Low</option></select></label>
                <label>Next Follow-up Date<input type="date" value={form.next_followup_date} onChange={(e) => setForm({ ...form, next_followup_date: e.target.value })} /></label>
                <label>GSTIN (Optional)<input value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} placeholder="24AAAAA0000A1Z5" /></label>
                <label>City<input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="Ahmedabad" /></label>
                <label>State<input value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} placeholder="Gujarat, Code : 24" /></label>
                <label className="form-wide">Address<input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Optional billing / delivery address" /></label>
                <label className="form-wide">Notes / Requirement<textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Buyer requirements, sizes, expected timeline..." /></label>
              </div>
              <div className="dialog-actions">
                <button type="button" className="button secondary" onClick={() => setShowForm(false)}>Cancel</button>
                <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : editingLead ? 'Update Lead' : 'Create Lead'}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* LEAD DETAIL & ACTIVITY TIMELINE MODAL */}
      {activeLead && (
        <div className="modal-backdrop" onClick={() => setActiveLead(null)}>
          <section className="modal-card" style={{ maxWidth: '780px' }} onClick={(e) => e.stopPropagation()}>
            <div className="dialog-heading">
              <div>
                <p className="eyebrow">{activeLead.lead_no} · {activeLead.source}{activeLead.source_ref ? ` (${activeLead.source_ref})` : ''}</p>
                <h2 style={{ margin: 0 }}>{activeLead.name}</h2>
              </div>
              <button type="button" className="icon-button" onClick={() => setActiveLead(null)}><X size={16} /></button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px', padding: '12px', background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0', marginBottom: '12px', fontSize: '12.5px' }}>
              <div><strong>Contact:</strong> {activeLead.contact_person || '—'} · {activeLead.phone || 'No phone'}</div>
              <div><strong>Email:</strong> {activeLead.email || '—'}</div>
              <div><strong>Interest:</strong> {activeLead.product_interest || '—'}</div>
              <div><strong>Est. Value:</strong> {fmt.format(Number(activeLead.estimated_value || 0))}</div>
            </div>
            <div className="button-row" style={{ gap: '8px', marginBottom: '14px' }}>
              <button type="button" className="button secondary small-button" onClick={() => openShareModal(activeLead, 'gu')}>
                <MessageCircle size={13} color="#16a34a" /> Send WhatsApp / Email
              </button>
              {!activeLead.converted_party_id ? (
                <button type="button" className="button primary small-button" onClick={() => void handleConvert(activeLead)}>
                  <UserPlus size={13} /> Convert → Customer
                </button>
              ) : (
                <span className="status posted"><CheckCircle2 size={12} /> Customer: {activeLead.converted_party_name}</span>
              )}
            </div>

            <form onSubmit={(e) => void handleAddActivity(e)} style={{ padding: '12px', background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '10px', marginBottom: '14px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '130px 150px 150px', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
                <select value={actType} onChange={(e) => setActType(e.target.value as any)}>
                  <option value="CALL">Phone Call</option>
                  <option value="NOTE">Note</option>
                  <option value="VISIT">Meeting / Visit</option>
                  <option value="QUOTE">Quotation / PI</option>
                  <option value="WHATSAPP">WhatsApp</option>
                  <option value="EMAIL">Email</option>
                </select>
                <select value={actStatus} onChange={(e) => setActStatus(e.target.value as any)}>
                  {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
                <input type="date" value={actFollowup} onChange={(e) => setActFollowup(e.target.value)} title="Next Follow-up Date" />
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input required placeholder="Log call summary, quote discussion, or next step..." value={actSummary} onChange={(e) => setActSummary(e.target.value)} />
                <button type="submit" className="button primary" disabled={busy}><PhoneCall size={14} /> Log</button>
              </div>
            </form>

            <h4 style={{ margin: '0 0 8px' }}>Activity Timeline</h4>
            <div style={{ display: 'grid', gap: '8px', maxHeight: '260px', overflowY: 'auto' }}>
              {(activeLead.activities || []).length === 0 ? (
                <div className="muted" style={{ fontSize: '12.5px' }}>No activities logged yet.</div>
              ) : (activeLead.activities || []).map((a) => (
                <div key={a.id} style={{ padding: '8px 11px', border: '1px solid #e2e8f0', borderRadius: '8px', background: '#fff', fontSize: '12.5px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', marginBottom: '2px' }}>
                    <strong style={{ color: '#0369a1' }}>{a.activity_type}</strong>
                    <span className="muted" style={{ fontSize: '11px' }}>{a.created_by} · {a.created_at.slice(0, 16).replace('T', ' ')}</span>
                  </div>
                  <div>{a.summary}</div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* ₹0 WHATSAPP & EMAIL SHARE MODAL */}
      {shareLead && (
        <div className="modal-backdrop" onClick={() => setShareLead(null)}>
          <section className="modal-card" style={{ maxWidth: '620px' }} onClick={(e) => e.stopPropagation()}>
            <div className="dialog-heading">
              <div>
                <p className="eyebrow">₹0 FREE WHATSAPP &amp; EMAIL COMPOSER</p>
                <h2 style={{ margin: 0 }}>{shareLead.name}</h2>
              </div>
              <button type="button" className="icon-button" onClick={() => setShareLead(null)}><X size={16} /></button>
            </div>
            <div style={{ display: 'flex', gap: '6px', marginBottom: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="muted" style={{ fontSize: '12px', fontWeight: 700 }}>Template Language:</span>
              {(['gu', 'en', 'hi'] as CommLang[]).map((lc) => (
                <button key={lc} type="button" className={`button small-button ${shareLang === lc ? 'primary' : 'secondary'}`} onClick={() => switchShareLang(lc)}>
                  {lc === 'gu' ? 'ગુજરાતી' : lc === 'hi' ? 'हिन्दी' : 'English'}
                </button>
              ))}
            </div>
            <div className="form-grid" style={{ gridTemplateColumns: '1fr', gap: '10px' }}>
              <label>Email Subject<input value={shareSubject} onChange={(e) => setShareSubject(e.target.value)} /></label>
              <label>Message (Editable before sending)<textarea rows={6} value={shareBody} onChange={(e) => setShareBody(e.target.value)} /></label>
            </div>
            <div className="muted" style={{ fontSize: '11.5px', marginTop: '6px' }}>
              Phone: <strong>{shareLead.phone || 'Missing'}</strong> · Email: <strong>{shareLead.email || 'Missing'}</strong> · Automatically logs activity in CRM!
            </div>
            <div className="dialog-actions">
              <button type="button" className="button primary" disabled={!shareLead.phone} style={{ background: '#16a34a' }} onClick={() => void logCommAndOpen('WHATSAPP')}>
                <MessageCircle size={15} /> Open WhatsApp (Free)
              </button>
              <button type="button" className="button secondary" disabled={!shareLead.email} onClick={() => void logCommAndOpen('EMAIL')}>
                <Mail size={15} /> Open Email
              </button>
              <button type="button" className="button secondary" onClick={() => setShareLead(null)}>Close</button>
            </div>
          </section>
        </div>
      )}

      {/* MANAGE CUSTOM LEAD SOURCES MODAL */}
      {showSourcesModal && (
        <div className="modal-backdrop" onClick={() => setShowSourcesModal(false)}>
          <section className="modal-card" style={{ maxWidth: '520px' }} onClick={(e) => e.stopPropagation()}>
            <div className="dialog-heading">
              <div>
                <p className="eyebrow">CUSTOM LEAD SOURCES</p>
                <h2 style={{ margin: 0 }}>Manage Inquiry Sources</h2>
              </div>
              <button type="button" className="icon-button" onClick={() => setShowSourcesModal(false)}><X size={16} /></button>
            </div>
            <p className="muted" style={{ fontSize: '12.5px', marginTop: 0 }}>
              Add any portal or channel (IndiaMART, TradeIndia, Justdial, ExportersIndia, Alibaba, Google Ads, Instagram, etc.).
            </p>
            <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
              <input
                placeholder="Type new source name..."
                value={newSourceInput}
                onChange={(e) => setNewSourceInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    const v = newSourceInput.trim();
                    if (v && !draftSources.some((x) => x.toLowerCase() === v.toLowerCase())) {
                      setDraftSources([...draftSources, v]);
                    }
                    setNewSourceInput('');
                  }
                }}
              />
              <button
                type="button"
                className="button primary"
                onClick={() => {
                  const v = newSourceInput.trim();
                  if (v && !draftSources.some((x) => x.toLowerCase() === v.toLowerCase())) {
                    setDraftSources([...draftSources, v]);
                  }
                  setNewSourceInput('');
                }}
              >
                + Add
              </button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '14px' }}>
              {draftSources.map((s) => (
                <span key={s} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '4px 9px', borderRadius: '999px', background: '#f1f5f9', border: '1px solid #cbd5e1', fontSize: '12px', fontWeight: 700 }}>
                  {s}
                  <button type="button" onClick={() => setDraftSources(draftSources.filter((x) => x !== s))} style={{ border: 'none', background: 'none', cursor: 'pointer', padding: 0, color: '#64748b', fontWeight: 900 }}>×</button>
                </span>
              ))}
            </div>
            <div className="dialog-actions">
              <button type="button" className="button secondary" onClick={() => setShowSourcesModal(false)}>Cancel</button>
              <button type="button" className="button primary" disabled={busy} onClick={() => void saveSources()}>Save Sources</button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
