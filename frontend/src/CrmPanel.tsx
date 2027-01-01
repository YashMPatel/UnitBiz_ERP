import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertCircle, CalendarClock, CheckCircle2, Download, Edit2, Eye, Kanban,
  LayoutList, Mail, MessageCircle, PhoneCall, Plus, RefreshCw, Settings2,
  Sparkles, Trash2, TrendingUp, Trophy, UserPlus, Users, X,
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
  const [viewMode, setViewMode] = useState<'table' | 'board'>('table');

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
  const [showPortalGuide, setShowPortalGuide] = useState(true);
  const [guidePortal, setGuidePortal] = useState('IndiaMART');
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

  const kpis = useMemo(() => {
    const activeLeads = leads.filter((l) => !['WON', 'LOST'].includes(l.status));
    const wonLeads = leads.filter((l) => l.status === 'WON');
    const lostLeads = leads.filter((l) => l.status === 'LOST');
    const pipeline = activeLeads.reduce((s, l) => s + Number(l.estimated_value || 0), 0);
    const wonValue = wonLeads.reduce((s, l) => s + Number(l.estimated_value || 0), 0);
    const closedCount = wonLeads.length + lostLeads.length;
    const winRate = closedCount > 0 ? Math.round((wonLeads.length / closedCount) * 100) : (wonLeads.length > 0 ? 100 : 0);
    const avgDeal = activeLeads.length > 0 ? pipeline / activeLeads.length : 0;
    return {
      total: leads.length,
      active: activeLeads.length,
      dueToday: leads.filter(isDueToday).length,
      overdue: leads.filter(isOverdue).length,
      pipeline,
      won: wonLeads.length,
      wonValue,
      winRate,
      avgDeal,
      lost: lostLeads.length,
    };
  }, [leads, today]);

  const SOURCE_COLORS = ['#4f46e5', '#0284c7', '#059669', '#d97706', '#e11d48', '#7c3aed', '#0891b2', '#64748b'];
  const STAGE_COLORS: Record<CrmLeadRecord['status'], string> = {
    NEW: '#3b82f6',
    CONTACTED: '#6366f1',
    QUOTED: '#f59e0b',
    NEGOTIATION: '#8b5cf6',
    WON: '#10b981',
    LOST: '#ef4444',
  };

  const sourceBreakdown = useMemo(() => {
    const map = new Map<string, { source: string; count: number; value: number }>();
    leads.forEach((l) => {
      const k = l.source || 'Other';
      const cur = map.get(k) || { source: k, count: 0, value: 0 };
      cur.count += 1;
      cur.value += Number(l.estimated_value || 0);
      map.set(k, cur);
    });
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count || b.value - a.value)
      .map((item, idx) => ({ ...item, color: SOURCE_COLORS[idx % SOURCE_COLORS.length] }));
  }, [leads]);

  const funnelStages = useMemo(() => {
    const order: CrmLeadRecord['status'][] = ['NEW', 'CONTACTED', 'QUOTED', 'NEGOTIATION', 'WON', 'LOST'];
    const raw = order.map((key) => {
      const st = STAGES.find((s) => s.key === key)!;
      const items = leads.filter((l) => l.status === key);
      return {
        key,
        label: st.label,
        count: items.length,
        value: items.reduce((s, l) => s + Number(l.estimated_value || 0), 0),
        color: STAGE_COLORS[key],
      };
    });
    const maxVal = Math.max(1, ...raw.map((r) => r.value || r.count));
    return raw.map((r) => ({
      ...r,
      pct: Math.max(r.count > 0 ? 14 : 4, Math.round(((r.value || r.count) / maxVal) * 100)),
    }));
  }, [leads]);

  const urgentLeads = useMemo(
    () => leads.filter((l) => isOverdue(l) || isDueToday(l))
      .sort((a, b) => String(a.next_followup_date || '').localeCompare(String(b.next_followup_date || '')))
      .slice(0, 4),
    [leads, today],
  );

  const initialsOf = (name: string) => {
    const parts = String(name || '').replace(/\(demo\)/i, '').trim().split(/\s+/).filter(Boolean);
    return ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase() || 'LD';
  };

  const quickMoveStage = async (lead: CrmLeadRecord, nextStatus: CrmLeadRecord['status']) => {
    if (lead.status === nextStatus) return;
    setBusy(true);
    try {
      await request(`/companies/${props.company.id}/crm/leads/${lead.id}/`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      props.onMessage(`${lead.lead_no} moved to ${STAGES.find((s) => s.key === nextStatus)?.label || nextStatus}.`);
      await fetchLeads();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update lead stage.');
    } finally {
      setBusy(false);
    }
  };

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

  const addDaysIso = (offset: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return d.toISOString().slice(0, 10);
  };

  const isDemoLead = (l: CrmLeadRecord) =>
    String(l.source_ref || '').startsWith('DEMO-') || String(l.notes || '').startsWith('[DEMO]');

  const demoLeadsCount = useMemo(() => leads.filter(isDemoLead).length, [leads]);

  const loadDemoLeads = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    const samples = [
      {
        name: 'Patel Agro Plast (Demo)', contact_person: 'Rajesh Patel', phone: '9800000001',
        email: 'rajesh.demo@example.com', city: 'Ahmedabad', state: 'Gujarat',
        source: 'IndiaMART', source_ref: 'DEMO-IM-1001', product_interest: 'Shade Net 50% Green — 20 Rolls',
        estimated_value: '185000', priority: 'HIGH', status: 'NEW', next_followup_date: addDaysIso(-2),
        notes: '[DEMO] Sample IndiaMART overdue inquiry for walkthrough.',
      },
      {
        name: 'Mehta Hardware Corp (Demo)', contact_person: 'Kiran Mehta', phone: '9800000002',
        email: 'kiran.demo@example.com', city: 'Surat', state: 'Gujarat',
        source: 'TradeIndia', source_ref: 'DEMO-TI-1002', product_interest: 'Iron Rod 330gm — 500 Nos',
        estimated_value: '92000', priority: 'MEDIUM', status: 'CONTACTED', next_followup_date: addDaysIso(0),
        notes: '[DEMO] Sample TradeIndia follow-up due today.',
      },
      {
        name: 'Shree Krishna Traders (Demo)', contact_person: 'Hitesh Shah', phone: '9800000003',
        email: 'hitesh.demo@example.com', city: 'Rajkot', state: 'Gujarat',
        source: 'Justdial', source_ref: 'DEMO-JD-1003', product_interest: 'Cotton Fabric White Denim — 1000 Mtr',
        estimated_value: '240000', priority: 'HIGH', status: 'QUOTED', next_followup_date: addDaysIso(2),
        notes: '[DEMO] Quotation sent; awaiting buyer PO confirmation.',
      },
      {
        name: 'Global Tech Fab (Demo)', contact_person: 'Neha Joshi', phone: '9800000004',
        email: 'neha.demo@example.com', city: 'Vadodara', state: 'Gujarat',
        source: 'WhatsApp', source_ref: 'DEMO-WA-1004', product_interest: 'Epoxy Shield Paint — 120 Ltr',
        estimated_value: '315000', priority: 'HIGH', status: 'NEGOTIATION', next_followup_date: addDaysIso(0),
        notes: '[DEMO] Rate negotiation active via WhatsApp.',
      },
      {
        name: 'Sunrise Exports LLP (Demo)', contact_person: 'Vikram Desai', phone: '9800000005',
        email: 'vikram.demo@example.com', city: 'Mumbai', state: 'Maharashtra',
        source: 'Website', source_ref: 'DEMO-WEB-1005', product_interest: 'Polyester Lycra Yarn — 1500 Kg',
        estimated_value: '450000', priority: 'MEDIUM', status: 'WON', next_followup_date: '',
        notes: '[DEMO] Converted won deal example.',
      },
      {
        name: 'Orbit Packaging (Demo)', contact_person: 'Sanjay Verma', phone: '9800000006',
        email: 'sanjay.demo@example.com', city: 'Pune', state: 'Maharashtra',
        source: 'Email', source_ref: 'DEMO-EM-1006', product_interest: 'Industrial Base Resin — 2 Barrels',
        estimated_value: '65000', priority: 'LOW', status: 'LOST', next_followup_date: '',
        notes: '[DEMO] Closed lost sample inquiry (price mismatch).',
      },
    ];
    try {
      for (const s of samples) {
        await request(`/companies/${props.company.id}/crm/leads/`, {
          method: 'POST',
          body: JSON.stringify(s),
        });
      }
      props.onMessage('Loaded 6 sample [DEMO] CRM leads (0 GL impact). Click "Remove Demo Leads" anytime to clear them.');
      await fetchLeads();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load demo leads.');
    } finally {
      setBusy(false);
    }
  };

  const clearDemoLeads = async () => {
    const targets = leads.filter(isDemoLead);
    if (targets.length === 0) return;
    if (!window.confirm(`Remove all ${targets.length} [DEMO] sample leads? Real leads will NOT be touched.`)) return;
    setBusy(true);
    setError('');
    try {
      for (const l of targets) {
        await request(`/companies/${props.company.id}/crm/leads/${l.id}/`, { method: 'DELETE' });
      }
      props.onMessage(`Removed ${targets.length} sample demo leads.`);
      setActiveLead(null);
      await fetchLeads();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not remove demo leads.');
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
      {/* EXECUTIVE HERO HEADER */}
      <div
        style={{
          background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 55%, #312e81 100%)',
          borderRadius: '16px',
          padding: '20px 22px',
          marginBottom: '16px',
          color: '#fff',
          boxShadow: '0 10px 28px rgba(15, 23, 42, 0.16)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '14px',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '10.5px', fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', padding: '2px 8px', borderRadius: '999px', background: 'rgba(99,102,241,0.35)', border: '1px solid rgba(165,180,252,0.45)', color: '#e0e7ff' }}>
              CRM COMMAND DESK
            </span>
            {kpis.total > 0 && (
              <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 9px', borderRadius: '999px', background: 'rgba(16,185,129,0.22)', border: '1px solid rgba(110,231,183,0.45)', color: '#a7f3d0' }}>
                Win Rate: {kpis.winRate}%
              </span>
            )}
          </div>
          <h2 style={{ margin: 0, fontSize: '22px', fontWeight: 800, letterSpacing: '-0.02em', color: '#fff' }}>
            Leads, Pipeline &amp; Follow-up Hub
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: '#cbd5e1' }}>
            IndiaMART · TradeIndia · Justdial · WhatsApp · Email · Custom Sources — ₹0 Click-to-Chat (No Paid API Required)
          </p>
        </div>
        <div className="button-row" style={{ gap: '8px' }}>
          <button type="button" onClick={() => void fetchLeads()} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 12px', borderRadius: '9px', border: '1px solid rgba(255,255,255,0.22)', background: 'rgba(255,255,255,0.1)', color: '#fff', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer' }}>
            <RefreshCw size={14} /> Refresh
          </button>
          {leads.length === 0 && (
            <button type="button" disabled={busy} onClick={() => void loadDemoLeads()} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 13px', borderRadius: '9px', border: '1px solid #fbbf24', background: 'rgba(251,191,36,0.18)', color: '#fef3c7', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}>
              <Sparkles size={14} /> Load 6 Demo Leads
            </button>
          )}
          {canDelete && demoLeadsCount > 0 && (
            <button type="button" disabled={busy} onClick={() => void clearDemoLeads()} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 12px', borderRadius: '9px', border: '1px solid rgba(248,113,113,0.6)', background: 'rgba(239,68,68,0.2)', color: '#fecaca', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}>
              <Trash2 size={14} /> Remove Demo ({demoLeadsCount})
            </button>
          )}
          {canManageSources && (
            <button type="button" onClick={() => { setDraftSources([...sourcesList]); setNewSourceInput(''); setShowSourcesModal(true); }} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 12px', borderRadius: '9px', border: '1px solid rgba(255,255,255,0.22)', background: 'rgba(255,255,255,0.1)', color: '#fff', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer' }}>
              <Settings2 size={14} /> Sources ({sourcesList.length})
            </button>
          )}
          <button type="button" disabled={filtered.length === 0} onClick={exportCsv} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 12px', borderRadius: '9px', border: '1px solid rgba(255,255,255,0.22)', background: 'rgba(255,255,255,0.1)', color: '#fff', fontSize: '12.5px', fontWeight: 600, cursor: filtered.length === 0 ? 'not-allowed' : 'pointer', opacity: filtered.length === 0 ? 0.55 : 1 }}>
            <Download size={14} /> CSV
          </button>
          <button type="button" onClick={openNewLead} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '9px 15px', borderRadius: '9px', border: 'none', background: '#4f46e5', color: '#fff', fontSize: '13px', fontWeight: 700, cursor: 'pointer', boxShadow: '0 4px 12px rgba(79,70,229,0.45)' }}>
            <Plus size={15} /> New Lead / Inquiry
          </button>
        </div>
      </div>

      {error && <div className="error-box" style={{ marginBottom: '12px' }}>{error}</div>}

      {/* 5 EXECUTIVE KPI CARDS */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))', gap: '12px', marginBottom: '16px' }}>
        <div style={{ background: '#fff', padding: '15px 16px', borderRadius: '14px', border: '1px solid #e2e8f0', borderTop: '3.5px solid #334155', boxShadow: '0 2px 8px rgba(15,23,42,0.04)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Total Leads</span>
            <span style={{ width: '32px', height: '32px', borderRadius: '9px', background: '#f1f5f9', display: 'grid', placeItems: 'center', color: '#334155' }}><Users size={16} /></span>
          </div>
          <div style={{ fontSize: '26px', fontWeight: 800, color: '#0f172a', lineHeight: 1.1 }}>{kpis.total}</div>
          <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '5px' }}>{kpis.active} active · {kpis.lost} lost</div>
        </div>

        <div style={{ background: '#fff', padding: '15px 16px', borderRadius: '14px', border: '1px solid #e2e8f0', borderTop: '3.5px solid #0284c7', boxShadow: '0 2px 8px rgba(15,23,42,0.04)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#0369a1', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Active Pipeline</span>
            <span style={{ width: '32px', height: '32px', borderRadius: '9px', background: '#e0f2fe', display: 'grid', placeItems: 'center', color: '#0284c7' }}><TrendingUp size={16} /></span>
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#0284c7', lineHeight: 1.15 }}>{fmt.format(kpis.pipeline)}</div>
          <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '5px' }}>Avg deal: {fmt.format(kpis.avgDeal)}</div>
        </div>

        <div style={{ background: '#fff', padding: '15px 16px', borderRadius: '14px', border: '1px solid #e2e8f0', borderTop: '3.5px solid #10b981', boxShadow: '0 2px 8px rgba(15,23,42,0.04)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#047857', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Won / Converted</span>
            <span style={{ width: '32px', height: '32px', borderRadius: '9px', background: '#dcfce7', display: 'grid', placeItems: 'center', color: '#16a34a' }}><Trophy size={16} /></span>
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#059669', lineHeight: 1.15 }}>{fmt.format(kpis.wonValue)}</div>
          <div style={{ fontSize: '11.5px', color: '#047857', fontWeight: 600, marginTop: '5px' }}>{kpis.won} deal(s) · {kpis.winRate}% win rate</div>
        </div>

        <button type="button" onClick={() => setFuFilter(fuFilter === 'TODAY' ? 'ALL' : 'TODAY')} style={{ textAlign: 'left', background: fuFilter === 'TODAY' ? '#fffbeb' : '#fff', padding: '15px 16px', borderRadius: '14px', border: fuFilter === 'TODAY' ? '1.5px solid #f59e0b' : '1px solid #e2e8f0', borderTop: '3.5px solid #f59e0b', boxShadow: '0 2px 8px rgba(15,23,42,0.04)', cursor: 'pointer' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#b45309', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Due Today</span>
            <span style={{ width: '32px', height: '32px', borderRadius: '9px', background: '#fef3c7', display: 'grid', placeItems: 'center', color: '#d97706' }}><CalendarClock size={16} /></span>
          </div>
          <div style={{ fontSize: '26px', fontWeight: 800, color: '#d97706', lineHeight: 1.1 }}>{kpis.dueToday}</div>
          <div style={{ fontSize: '11.5px', color: '#b45309', marginTop: '5px' }}>{fuFilter === 'TODAY' ? 'Filter active (click to clear)' : 'Click to filter'}</div>
        </button>

        <button type="button" onClick={() => setFuFilter(fuFilter === 'OVERDUE' ? 'ALL' : 'OVERDUE')} style={{ textAlign: 'left', background: fuFilter === 'OVERDUE' ? '#fef2f2' : '#fff', padding: '15px 16px', borderRadius: '14px', border: fuFilter === 'OVERDUE' ? '1.5px solid #ef4444' : '1px solid #e2e8f0', borderTop: '3.5px solid #ef4444', boxShadow: kpis.overdue > 0 ? '0 2px 12px rgba(239,68,68,0.12)' : '0 2px 8px rgba(15,23,42,0.04)', cursor: 'pointer' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#b91c1c', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Overdue</span>
            <span style={{ width: '32px', height: '32px', borderRadius: '9px', background: '#fee2e2', display: 'grid', placeItems: 'center', color: '#dc2626' }}><AlertCircle size={16} /></span>
          </div>
          <div style={{ fontSize: '26px', fontWeight: 800, color: '#dc2626', lineHeight: 1.1 }}>{kpis.overdue}</div>
          <div style={{ fontSize: '11.5px', color: '#b91c1c', marginTop: '5px' }}>{fuFilter === 'OVERDUE' ? 'Filter active (click to clear)' : kpis.overdue > 0 ? 'Needs immediate call' : 'All caught up ✓'}</div>
        </button>
      </div>

      {/* VISUAL ANALYTICS ROW: PIPELINE FUNNEL + SOURCE DONUT */}
      {leads.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '14px', marginBottom: '16px' }}>
          {/* Sales Pipeline Funnel */}
          <div style={{ background: '#fff', borderRadius: '14px', border: '1px solid #e2e8f0', padding: '16px 18px', boxShadow: '0 2px 8px rgba(15,23,42,0.03)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '14.5px', fontWeight: 800, color: '#0f172a' }}>Sales Pipeline Funnel</h3>
                <p style={{ margin: '2px 0 0', fontSize: '11.5px', color: '#64748b' }}>Click any stage to filter leads below</p>
              </div>
              {stageFilter !== 'ALL' && (
                <button type="button" className="text-button" style={{ fontSize: '11.5px' }} onClick={() => setStageFilter('ALL')}>Clear</button>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '9px' }}>
              {funnelStages.map((st) => {
                const active = stageFilter === st.key;
                return (
                  <button
                    key={st.key}
                    type="button"
                    onClick={() => setStageFilter(active ? 'ALL' : st.key)}
                    style={{ border: 'none', background: 'transparent', padding: 0, textAlign: 'left', cursor: 'pointer' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '3px' }}>
                      <span style={{ fontWeight: active ? 800 : 700, color: active ? st.color : '#334155' }}>
                        {st.label} <span style={{ color: '#64748b', fontWeight: 600 }}>({st.count})</span>
                      </span>
                      <span style={{ fontWeight: 700, color: '#0f172a', fontVariantNumeric: 'tabular-nums' }}>{fmt.format(st.value)}</span>
                    </div>
                    <div style={{ width: '100%', height: '10px', borderRadius: '999px', background: '#f1f5f9', overflow: 'hidden', outline: active ? `2px solid ${st.color}` : 'none' }}>
                      <div style={{ width: `${st.pct}%`, height: '100%', borderRadius: '999px', background: st.color, transition: 'width 0.3s ease' }} />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Lead Source Breakdown Donut */}
          <div style={{ background: '#fff', borderRadius: '14px', border: '1px solid #e2e8f0', padding: '16px 18px', boxShadow: '0 2px 8px rgba(15,23,42,0.03)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '14.5px', fontWeight: 800, color: '#0f172a' }}>Lead Sources</h3>
                <p style={{ margin: '2px 0 0', fontSize: '11.5px', color: '#64748b' }}>Channel distribution ({sourceBreakdown.length} active)</p>
              </div>
              {sourceFilter !== 'ALL' && (
                <button type="button" className="text-button" style={{ fontSize: '11.5px' }} onClick={() => setSourceFilter('ALL')}>Clear</button>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '18px', flexWrap: 'wrap' }}>
              <svg width="132" height="132" viewBox="0 0 42 42" style={{ flexShrink: 0 }}>
                <circle cx="21" cy="21" r="15.915" fill="transparent" stroke="#f1f5f9" strokeWidth="6" />
                {(() => {
                  const totalCount = Math.max(1, leads.length);
                  let cumulative = 25;
                  return sourceBreakdown.map((item) => {
                    const pct = (item.count / totalCount) * 100;
                    const dashOffset = cumulative;
                    cumulative -= pct;
                    return (
                      <circle
                        key={item.source}
                        cx="21"
                        cy="21"
                        r="15.915"
                        fill="transparent"
                        stroke={item.color}
                        strokeWidth={sourceFilter === item.source ? '7.2' : '6'}
                        strokeDasharray={`${pct} ${100 - pct}`}
                        strokeDashoffset={dashOffset}
                        style={{ cursor: 'pointer', transition: 'stroke-width 0.2s' }}
                        onClick={() => setSourceFilter(sourceFilter === item.source ? 'ALL' : item.source)}
                      />
                    );
                  });
                })()}
                <text x="21" y="20" textAnchor="middle" style={{ fontSize: '7.5px', fontWeight: 800, fill: '#0f172a' }}>{leads.length}</text>
                <text x="21" y="25.5" textAnchor="middle" style={{ fontSize: '3.4px', fontWeight: 700, fill: '#64748b' }}>LEADS</text>
              </svg>
              <div style={{ flex: 1, minWidth: '150px', maxHeight: '155px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {sourceBreakdown.map((item) => {
                  const active = sourceFilter === item.source;
                  const share = Math.round((item.count / Math.max(1, leads.length)) * 100);
                  return (
                    <button
                      key={item.source}
                      type="button"
                      onClick={() => setSourceFilter(active ? 'ALL' : item.source)}
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', border: active ? `1px solid ${item.color}` : '1px solid transparent', background: active ? '#f8fafc' : 'transparent', borderRadius: '7px', padding: '3px 6px', cursor: 'pointer', fontSize: '12px' }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', color: '#334155', fontWeight: 600 }}>
                        <span style={{ width: '9px', height: '9px', borderRadius: '50%', background: item.color }} />
                        {item.source}
                      </span>
                      <span style={{ fontWeight: 700, color: '#0f172a', fontVariantNumeric: 'tabular-nums' }}>{item.count} ({share}%)</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* URGENT FOLLOW-UPS STRIP */}
      {urgentLeads.length > 0 && (
        <div style={{ background: '#fff', borderRadius: '14px', border: '1px solid #fed7aa', borderLeft: '4px solid #f59e0b', padding: '12px 16px', marginBottom: '14px' }}>
          <div style={{ fontSize: '12px', fontWeight: 800, color: '#9a3412', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <CalendarClock size={14} /> Priority Follow-ups (Overdue &amp; Today)
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(225px, 1fr))', gap: '8px' }}>
            {urgentLeads.map((ul) => {
              const ov = isOverdue(ul);
              return (
                <div key={ul.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '8px 10px', borderRadius: '10px', background: ov ? '#fef2f2' : '#fffbeb', border: `1px solid ${ov ? '#fecaca' : '#fde68a'}` }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{ul.name}</div>
                    <div style={{ fontSize: '11px', color: ov ? '#dc2626' : '#b45309', fontWeight: 700 }}>
                      {ov ? 'OVERDUE' : 'TODAY'} · {ul.source} · {fmt.format(Number(ul.estimated_value || 0))}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
                    <button type="button" className="button secondary small-button" style={{ padding: '4px 6px' }} title="WhatsApp / Email" onClick={() => openShareModal(ul, 'gu')}><MessageCircle size={12} color="#16a34a" /></button>
                    <button type="button" className="button secondary small-button" style={{ padding: '4px 6px' }} title="Open Log" onClick={() => void openLeadDetail(ul)}><Eye size={12} /></button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* FILTER BAR + TABLE / KANBAN SWITCHER */}
      <div className="panel" style={{ padding: '12px 14px', marginBottom: '14px', borderRadius: '14px' }}>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '10px' }}>
          <input
            type="text"
            placeholder="Search name, phone, email, IndiaMART/Query ID, product, city..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: '1 1 250px', minHeight: '36px' }}
          />
          <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} style={{ width: '175px', minHeight: '36px' }}>
            <option value="ALL">All Sources ({sourcesList.length})</option>
            {sourcesList.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select value={fuFilter} onChange={(e) => setFuFilter(e.target.value as any)} style={{ width: '165px', minHeight: '36px' }}>
            <option value="ALL">All Follow-ups</option>
            <option value="TODAY">Due Today ({kpis.dueToday})</option>
            <option value="OVERDUE">Overdue ({kpis.overdue})</option>
          </select>
          <div style={{ display: 'inline-flex', background: '#f1f5f9', borderRadius: '9px', padding: '3px', border: '1px solid #cbd5e1' }}>
            <button type="button" onClick={() => setViewMode('table')} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '5px 10px', borderRadius: '7px', border: 'none', fontSize: '12px', fontWeight: 700, cursor: 'pointer', background: viewMode === 'table' ? '#fff' : 'transparent', color: viewMode === 'table' ? '#0f172a' : '#64748b', boxShadow: viewMode === 'table' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none' }}>
              <LayoutList size={13} /> Table
            </button>
            <button type="button" onClick={() => setViewMode('board')} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '5px 10px', borderRadius: '7px', border: 'none', fontSize: '12px', fontWeight: 700, cursor: 'pointer', background: viewMode === 'board' ? '#fff' : 'transparent', color: viewMode === 'board' ? '#0f172a' : '#64748b', boxShadow: viewMode === 'board' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none' }}>
              <Kanban size={13} /> Board
            </button>
          </div>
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

      {/* DATA VIEW: TABLE OR KANBAN PIPELINE BOARD */}
      {loading ? (
        <div className="panel" style={{ padding: '32px', textAlign: 'center', color: '#475569' }}>Loading CRM dashboard...</div>
      ) : filtered.length === 0 ? (
        <div className="panel" style={{ padding: '34px 20px', textAlign: 'center', borderRadius: '14px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
          <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: '#eef2ff', color: '#4f46e5', display: 'grid', placeItems: 'center' }}><Sparkles size={22} /></div>
          <div style={{ fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>Ready to showcase your CRM pipeline</div>
          <div className="muted" style={{ maxWidth: '480px', fontSize: '12.5px' }}>
            No leads found. Add a real inquiry or load <strong>6 realistic sample leads</strong> (IndiaMART, TradeIndia, Justdial, WhatsApp, Website &amp; Email) with zero GL impact.
          </div>
          {leads.length === 0 && (
            <button type="button" className="button primary" disabled={busy} onClick={() => void loadDemoLeads()}>
              <Sparkles size={14} /> {busy ? 'Loading Demo Leads...' : 'Load 6 Demo Leads (0 GL Impact)'}
            </button>
          )}
        </div>
      ) : viewMode === 'board' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))', gap: '10px', alignItems: 'start' }}>
          {(['NEW', 'CONTACTED', 'QUOTED', 'NEGOTIATION', 'WON', 'LOST'] as CrmLeadRecord['status'][]).map((stKey) => {
            const stMeta = STAGES.find((s) => s.key === stKey)!;
            const colLeads = filtered.filter((l) => l.status === stKey);
            const colVal = colLeads.reduce((s, l) => s + Number(l.estimated_value || 0), 0);
            const colColor = STAGE_COLORS[stKey];
            return (
              <div key={stKey} style={{ background: '#f8fafc', borderRadius: '13px', border: '1px solid #e2e8f0', borderTop: `3.5px solid ${colColor}`, padding: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '8px', padding: '0 2px' }}>
                  <strong style={{ fontSize: '12.5px', color: '#0f172a', textTransform: 'uppercase', letterSpacing: '0.02em' }}>{stMeta.label}</strong>
                  <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748b' }}>{colLeads.length} · {fmt.format(colVal)}</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {colLeads.length === 0 ? (
                    <div style={{ padding: '16px 8px', textAlign: 'center', fontSize: '11.5px', color: '#94a3b8', border: '1px dashed #cbd5e1', borderRadius: '9px' }}>No deals</div>
                  ) : colLeads.map((lead) => {
                    const ov = isOverdue(lead);
                    const dt = isDueToday(lead);
                    return (
                      <div key={lead.id} style={{ background: '#fff', borderRadius: '10px', border: '1px solid #e2e8f0', padding: '10px', boxShadow: '0 1px 4px rgba(15,23,42,0.04)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', marginBottom: '4px' }}>
                          <span className="mono" style={{ fontSize: '10px', fontWeight: 700, color: '#64748b' }}>{lead.lead_no}</span>
                          <span style={{ fontSize: '10px', fontWeight: 700, padding: '1px 6px', borderRadius: '999px', background: '#eef2ff', color: '#4338ca' }}>{lead.source}</span>
                        </div>
                        <div style={{ fontSize: '13px', fontWeight: 800, color: '#0f172a', marginBottom: '2px' }}>{lead.name}</div>
                        <div style={{ fontSize: '11.5px', color: '#64748b', marginBottom: '6px' }}>{lead.product_interest || lead.contact_person || '—'}</div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '7px' }}>
                          <strong style={{ fontSize: '13px', color: '#0284c7' }}>{Number(lead.estimated_value || 0) > 0 ? fmt.format(Number(lead.estimated_value)) : '—'}</strong>
                          {(ov || dt) && (
                            <span style={{ fontSize: '10px', fontWeight: 800, padding: '1px 6px', borderRadius: '999px', background: ov ? '#fee2e2' : '#fef3c7', color: ov ? '#dc2626' : '#b45309' }}>
                              {ov ? 'OVERDUE' : 'TODAY'}
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                          <select
                            aria-label="Move stage"
                            value={lead.status}
                            disabled={busy}
                            onChange={(e) => void quickMoveStage(lead, e.target.value as CrmLeadRecord['status'])}
                            style={{ flex: 1, minHeight: '26px', padding: '2px 5px', fontSize: '11px' }}
                          >
                            {STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                          </select>
                          <button type="button" className="button secondary small-button" style={{ padding: '4px 6px' }} onClick={() => openShareModal(lead, 'gu')} title="WA / Email"><MessageCircle size={12} color="#16a34a" /></button>
                          <button type="button" className="button secondary small-button" style={{ padding: '4px 6px' }} onClick={() => void openLeadDetail(lead)} title="Open"><Eye size={12} /></button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="panel" style={{ padding: 0, overflowX: 'auto', borderRadius: '14px' }}>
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
                const avColor = STAGE_COLORS[lead.status] || '#4f46e5';
                return (
                  <tr key={lead.id}>
                    <td className="mono" style={{ whiteSpace: 'nowrap', fontWeight: 700 }}>{lead.lead_no}</td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span style={{ width: '32px', height: '32px', borderRadius: '999px', flexShrink: 0, display: 'grid', placeItems: 'center', background: `${avColor}1a`, color: avColor, fontSize: '11.5px', fontWeight: 800, border: `1px solid ${avColor}44` }}>
                          {initialsOf(lead.name)}
                        </span>
                        <div>
                          <div style={{ fontWeight: 700, color: '#0f172a' }}>{lead.name}</div>
                          <div className="muted" style={{ fontSize: '11.5px' }}>
                            {[lead.contact_person, lead.phone, lead.email, lead.city].filter(Boolean).join(' · ') || '—'}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span style={{ display: 'inline-block', padding: '2px 9px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, background: '#eef2ff', border: '1px solid #c7d2fe', color: '#3730a3' }}>
                        {lead.source}
                      </span>
                      {lead.source_ref && <div className="muted mono" style={{ fontSize: '10.5px', marginTop: '2px' }}>Ref: {lead.source_ref}</div>}
                    </td>
                    <td style={{ maxWidth: '210px', fontSize: '12.5px' }}>{lead.product_interest || '—'}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 800, color: '#0f172a', fontVariantNumeric: 'tabular-nums' }}>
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
        </div>
      )}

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
          <section className="modal-card" style={{ maxWidth: '680px', width: '95vw' }} onClick={(e) => e.stopPropagation()}>
            <div className="dialog-heading">
              <div>
                <p className="eyebrow">CUSTOM LEAD SOURCES</p>
                <h2 style={{ margin: 0 }}>Manage Inquiry Sources &amp; Portal Guide</h2>
              </div>
              <button type="button" className="icon-button" onClick={() => setShowSourcesModal(false)}><X size={16} /></button>
            </div>
            <p className="muted" style={{ fontSize: '12.5px', marginTop: 0 }}>
              Add any portal or channel tag to track leads, filter reports &amp; view Donut analytics (<strong>₹0 Free</strong> — no paid API subscription required).
            </p>
            <div style={{ display: 'flex', gap: '8px', marginBottom: '10px' }}>
              <input
                placeholder="Type new source name (e.g. ExportersIndia, Instagram)..."
                value={newSourceInput}
                onChange={(e) => setNewSourceInput(e.target.value)}
                style={{ flex: 1 }}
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
                style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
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

            <div style={{ marginBottom: '12px' }}>
              <div className="muted" style={{ fontSize: '11px', fontWeight: 700, marginBottom: '5px' }}>QUICK ADD POPULAR PORTALS:</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                {['ExportersIndia', 'Alibaba', 'Google Ads', 'Instagram', 'Facebook', 'LinkedIn', 'YouTube', 'Direct Call'].map((p) => {
                  const exists = draftSources.some((x) => x.toLowerCase() === p.toLowerCase());
                  return (
                    <button
                      key={p}
                      type="button"
                      disabled={exists}
                      onClick={() => setDraftSources([...draftSources, p])}
                      style={{ padding: '3px 9px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, cursor: exists ? 'default' : 'pointer', border: `1px solid ${exists ? '#86efac' : '#c7d2fe'}`, background: exists ? '#f0fdf4' : '#eef2ff', color: exists ? '#15803d' : '#3730a3' }}
                    >
                      {exists ? `✓ ${p}` : `+ ${p}`}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ marginBottom: '12px' }}>
              <div className="muted" style={{ fontSize: '11px', fontWeight: 700, marginBottom: '5px' }}>ACTIVE SOURCES ({draftSources.length}):</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {draftSources.map((s) => (
                  <span key={s} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '4px 9px', borderRadius: '999px', background: '#f1f5f9', border: '1px solid #cbd5e1', fontSize: '12px', fontWeight: 700 }}>
                    {s}
                    <button type="button" onClick={() => setDraftSources(draftSources.filter((x) => x !== s))} style={{ border: 'none', background: 'none', cursor: 'pointer', padding: 0, color: '#64748b', fontWeight: 900 }}>×</button>
                  </span>
                ))}
              </div>
            </div>

            <div style={{ border: '1px solid #cbd5e1', borderRadius: '10px', overflow: 'hidden', marginBottom: '14px' }}>
              <button
                type="button"
                onClick={() => setShowPortalGuide((v) => !v)}
                style={{ width: '100%', textAlign: 'left', padding: '9px 12px', border: 'none', background: '#f8fafc', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', fontWeight: 800, color: '#0f172a' }}
              >
                <span>? Portal Example &amp; Setup Guide (કેવી રીતે link/lead લાવવું)</span>
                <span>{showPortalGuide ? '▾ Hide' : '▸ Show'}</span>
              </button>
              {showPortalGuide && (
                <div style={{ padding: '10px 12px', fontSize: '12px', lineHeight: 1.55, color: '#334155' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginBottom: '9px' }}>
                    {['IndiaMART', 'TradeIndia', 'Justdial', 'WhatsApp / Email', 'Google / Social', 'API / Webhook (Future)'].map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setGuidePortal(k)}
                        style={{ padding: '3px 9px', borderRadius: '6px', fontSize: '11px', fontWeight: 700, cursor: 'pointer', border: `1px solid ${guidePortal === k ? '#4f46e5' : '#cbd5e1'}`, background: guidePortal === k ? '#4f46e5' : '#fff', color: guidePortal === k ? '#fff' : '#334155' }}
                      >
                        {k}
                      </button>
                    ))}
                  </div>
                  {guidePortal === 'IndiaMART' && (
                    <div style={{ background: '#f8fafc', padding: '9px 11px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                      <strong>IndiaMART — Lead લાવવાની રીત (₹0 Free):</strong><br />
                      1. <strong>seller.indiamart.com</strong> → <em>Lead Manager / BuyLeads</em> ખોલો.<br />
                      2. Buyer નું નામ, Mobile, Product અને <strong>Query ID</strong> (e.g. <code>IM-9845123</code>) copy કરો.<br />
                      3. UnitBiz CRM → <strong>+ New Lead</strong> → Source: <code>IndiaMART</code>, Ref ID: <code>IM-9845123</code> paste કરો → 1-click <strong>WA / Email</strong> reply મોકલો!
                    </div>
                  )}
                  {guidePortal === 'TradeIndia' && (
                    <div style={{ background: '#f8fafc', padding: '9px 11px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                      <strong>TradeIndia — Lead લાવવાની રીત (₹0 Free):</strong><br />
                      1. <strong>my.tradeindia.com</strong> → <em>Inquiries / Buy Leads</em> ખોલો.<br />
                      2. Inquiry ID (e.g. <code>TI-441022</code>), Buyer details &amp; requirement copy કરો.<br />
                      3. UnitBiz CRM → <strong>+ New Lead</strong> → Source: <code>TradeIndia</code>, Ref ID: <code>TI-441022</code> save કરો.
                    </div>
                  )}
                  {guidePortal === 'Justdial' && (
                    <div style={{ background: '#f8fafc', padding: '9px 11px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                      <strong>Justdial — Lead લાવવાની રીત (₹0 Free):</strong><br />
                      1. <strong>JD Business App / Web</strong> → <em>Leads / Notifications</em> ખોલો.<br />
                      2. Caller Name, Phone અને Product note copy કરો.<br />
                      3. UnitBiz CRM → <strong>+ New Lead</strong> → Source: <code>Justdial</code> save કરો અને Follow-up date set કરો.
                    </div>
                  )}
                  {guidePortal === 'WhatsApp / Email' && (
                    <div style={{ background: '#f8fafc', padding: '9px 11px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                      <strong>WhatsApp / Email / Website (₹0 Built-in):</strong><br />
                      1. Direct message અથવા Email inquiry મળે એટલે CRM માં <strong>+ New Lead</strong> ઉમેરો.<br />
                      2. દરેક Lead ની સામે <strong>WA / Email</strong> બટન દબાવતા જ Gujarati / English / Hindi ready template સાથે સીધું WhatsApp કે Gmail ખુલી જશે!
                    </div>
                  )}
                  {guidePortal === 'Google / Social' && (
                    <div style={{ background: '#f8fafc', padding: '9px 11px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                      <strong>Google Ads / Instagram / Facebook / ExportersIndia / Alibaba:</strong><br />
                      1. ઉપર <strong>Quick Add</strong> બટનથી એ channel tag ઉમેરી <strong>Save Sources</strong> કરો.<br />
                      2. Ad કે comment inquiry નું campaign/ref ID <code>Ref ID</code> માં લખશો તો <strong>Lead Sources Donut</strong> માં exact ROI દેખાશે!
                    </div>
                  )}
                  {guidePortal === 'API / Webhook (Future)' && (
                    <div style={{ background: '#fffbeb', padding: '9px 11px', borderRadius: '8px', border: '1px solid #fde68a', color: '#92400e' }}>
                      <strong>Auto-Sync API Note:</strong> અત્યારે અહીં ફક્ત <strong>Source Labels</strong> save થાય છે (કોઈ paid API link અહીં paste કરવાની નથી). ભવિષ્યમાં જ્યારે તમે IndiaMART Paid <em>CRM Push/Pull API Key</em> કે TradeIndia API લેશો, ત્યારે આપણે backend માં auto-import webhook endpoint જોડી દઈશું.
                    </div>
                  )}
                </div>
              )}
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
