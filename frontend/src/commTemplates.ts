export type CommLang = 'en' | 'gu' | 'hi';

export function normalizeWhatsAppPhone(raw: string | undefined | null, defaultCountryCode = '91'): string {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `${defaultCountryCode}${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `${defaultCountryCode}${digits.slice(1)}`;
  return digits;
}

export function buildWhatsAppUrl(phone: string | undefined | null, message: string): string {
  const cleaned = normalizeWhatsAppPhone(phone);
  const encoded = encodeURIComponent(message);
  return cleaned ? `https://wa.me/${cleaned}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildMailtoUrl(email: string | undefined | null, subject: string, body: string): string {
  const to = encodeURIComponent(String(email || '').trim());
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function buildLeadFollowupMsg(
  lang: CommLang,
  opts: {
    companyName: string;
    leadName: string;
    contactPerson?: string;
    source?: string;
    productInterest?: string;
  },
): { subject: string; body: string } {
  const who = opts.contactPerson || opts.leadName;
  const prod = opts.productInterest || 'your inquiry';
  const src = opts.source ? ` (${opts.source})` : '';
  if (lang === 'gu') {
    return {
      subject: `Follow-up: ${prod} — ${opts.companyName}`,
      body: `નમસ્તે ${who},\n\n${opts.companyName} તરફથી સંપર્ક કરી રહ્યા છીએ.\nતમારી ${prod}${src} માટેની પૂછપરછ વિશે આગળ વાત કરવા માંગીએ છીએ.\nકૃપા કરીને તમારી જરૂરિયાત (જથ્થો / સાઈઝ / ડિલિવરી લોકેશન) જણાવશો તો અમે તમને શ્રેષ્ઠ ભાવ (Quotation) મોકલી આપીશું.\n\nઆભાર,\n${opts.companyName}`,
    };
  }
  if (lang === 'hi') {
    return {
      subject: `Follow-up: ${prod} — ${opts.companyName}`,
      body: `नमस्ते ${who},\n\nहम ${opts.companyName} से संपर्क कर रहे हैं।\nआपकी ${prod}${src} से जुड़ी पूछताछ के संबंध में फॉलो-अप करना चाहते हैं।\nकृपया अपनी आवश्यकता (मात्रा / साइज / डिलीवरी स्थान) बताएं ताकि हम आपको बेहतर कोटेशन भेज सकें।\n\nधन्यवाद,\n${opts.companyName}`,
    };
  }
  return {
    subject: `Follow-up on ${prod} — ${opts.companyName}`,
    body: `Hello ${who},\n\nGreetings from ${opts.companyName}.\nFollowing up on your inquiry regarding ${prod}${src}.\nPlease share your required quantity, specifications, and delivery location so we can send you our best quotation.\n\nBest regards,\n${opts.companyName}`,
  };
}

export function buildQuotationMsg(
  lang: CommLang,
  opts: {
    companyName: string;
    partyName: string;
    docNumber: string;
    date: string;
    amountText: string;
    isProforma?: boolean;
  },
): { subject: string; body: string } {
  const label = opts.isProforma ? 'Proforma Invoice / Quotation' : 'Tax Invoice';
  if (lang === 'gu') {
    return {
      subject: `${label} ${opts.docNumber} — ${opts.companyName}`,
      body: `નમસ્તે ${opts.partyName},\n\n${opts.companyName} તરફથી તમારું ${label} નીચે મુજબ છે:\n• નંબર: ${opts.docNumber}\n• તારીખ: ${opts.date}\n• કુલ રકમ: ${opts.amountText}\n\nકૃપા કરીને વિગતો તપાસી confirmation આપશો.\n\nઆભાર,\n${opts.companyName}`,
    };
  }
  if (lang === 'hi') {
    return {
      subject: `${label} ${opts.docNumber} — ${opts.companyName}`,
      body: `नमस्ते ${opts.partyName},\n\n${opts.companyName} की ओर से आपका ${label} विवरण:\n• नंबर: ${opts.docNumber}\n• तारीख: ${opts.date}\n• कुल राशि: ${opts.amountText}\n\nकृपया विवरण देखकर पुष्टि करें।\n\nधन्यवाद,\n${opts.companyName}`,
    };
  }
  return {
    subject: `${label} ${opts.docNumber} — ${opts.companyName}`,
    body: `Hello ${opts.partyName},\n\nPlease find your ${label} summary from ${opts.companyName}:\n• Document #: ${opts.docNumber}\n• Date: ${opts.date}\n• Total Amount: ${opts.amountText}\n\nPlease review and let us know if you have any questions.\n\nBest regards,\n${opts.companyName}`,
  };
}

export function buildPaymentReminderMsg(
  lang: CommLang,
  opts: {
    companyName: string;
    partyName: string;
    docNumber: string;
    dueDate?: string;
    amountText: string;
    upiId?: string;
  },
): { subject: string; body: string } {
  const dueLine = opts.dueDate ? `\n• Due Date: ${opts.dueDate}` : '';
  const upiLine = opts.upiId ? `\n• UPI ID: ${opts.upiId}` : '';
  if (lang === 'gu') {
    return {
      subject: `Payment Reminder: ${opts.docNumber} — ${opts.companyName}`,
      body: `નમસ્તે ${opts.partyName},\n\nનમ્ર વિનંતી: ${opts.companyName} નું નીચેનું બિલ ચૂકવણી માટે બાકી છે:\n• બિલ નંબર: ${opts.docNumber}\n• બાકી રકમ: ${opts.amountText}${opts.dueDate ? `\n• ડ્યુ તારીખ: ${opts.dueDate}` : ''}${upiLine}\n\nચૂકવણી થઈ ગઈ હોય તો કૃપા કરીને UTR / screenshot મોકલશો.\n\nઆભાર,\n${opts.companyName}`,
    };
  }
  if (lang === 'hi') {
    return {
      subject: `Payment Reminder: ${opts.docNumber} — ${opts.companyName}`,
      body: `नमस्ते ${opts.partyName},\n\nविनम्र अनुस्मारक: ${opts.companyName} का निम्न बिल भुगतान हेतु लंबित है:\n• बिल नंबर: ${opts.docNumber}\n• देय राशि: ${opts.amountText}${opts.dueDate ? `\n• देय तिथि: ${opts.dueDate}` : ''}${upiLine}\n\nयदि भुगतान हो चुका है तो कृपया UTR / स्क्रीनशॉट साझा करें।\n\nधन्यवाद,\n${opts.companyName}`,
    };
  }
  return {
    subject: `Payment Reminder: ${opts.docNumber} — ${opts.companyName}`,
    body: `Hello ${opts.partyName},\n\nThis is a gentle payment reminder from ${opts.companyName}:\n• Invoice #: ${opts.docNumber}\n• Amount Due: ${opts.amountText}${dueLine}${upiLine}\n\nIf already paid, please share the UTR / payment confirmation.\n\nThank you,\n${opts.companyName}`,
  };
}

export function buildDispatchAlertMsg(
  lang: CommLang,
  opts: {
    companyName: string;
    partyName: string;
    refNo: string;
    date: string;
    lrRef: string;
    parcels?: string;
    weightKg?: string;
  },
): { subject: string; body: string } {
  if (lang === 'gu') {
    return {
      subject: `Dispatch Update: ${opts.refNo} — ${opts.companyName}`,
      body: `નમસ્તે ${opts.partyName},\n\n${opts.companyName} તરફથી તમારો માલ રવાના (Dispatch) કરી દેવામાં આવ્યો છે:\n• રેફરન્સ નંબર: ${opts.refNo}\n• તારીખ: ${opts.date}\n• LR / વાહન નંબર: ${opts.lrRef || '—'}${opts.parcels ? `\n• કુલ પાર્સલ: ${opts.parcels}` : ''}${opts.weightKg ? `\n• કુલ વજન: ${opts.weightKg}` : ''}\n\nઆભાર,\n${opts.companyName}`,
    };
  }
  if (lang === 'hi') {
    return {
      subject: `Dispatch Update: ${opts.refNo} — ${opts.companyName}`,
      body: `नमस्ते ${opts.partyName},\n\n${opts.companyName} से आपका माल डिस्पैच कर दिया गया है:\n• संदर्भ नंबर: ${opts.refNo}\n• तारीख: ${opts.date}\n• LR / वाहन नंबर: ${opts.lrRef || '—'}${opts.parcels ? `\n• कुल पार्सल: ${opts.parcels}` : ''}${opts.weightKg ? `\n• कुल वजन: ${opts.weightKg}` : ''}\n\nधन्यवाद,\n${opts.companyName}`,
    };
  }
  return {
    subject: `Dispatch Update: ${opts.refNo} — ${opts.companyName}`,
    body: `Hello ${opts.partyName},\n\nYour order from ${opts.companyName} has been dispatched:\n• Reference #: ${opts.refNo}\n• Date: ${opts.date}\n• LR / Vehicle Details: ${opts.lrRef || '—'}${opts.parcels ? `\n• Total Parcels: ${opts.parcels}` : ''}${opts.weightKg ? `\n• Total Net Weight: ${opts.weightKg}` : ''}\n\nThank you for your business,\n${opts.companyName}`,
  };
}
