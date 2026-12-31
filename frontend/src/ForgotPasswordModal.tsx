import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { KeyRound, Mail, ShieldCheck, X } from 'lucide-react';
import { API } from './api';

type RecoveryTab = 'otp' | 'reminder';

interface Props {
  initialIdentifier?: string;
  onClose: () => void;
  onResetComplete: (username: string, message: string) => void;
}

export function ForgotPasswordModal({ initialIdentifier = '', onClose, onResetComplete }: Props) {
  const [tab, setTab] = useState<RecoveryTab>('otp');
  const [step, setStep] = useState<'request' | 'verify'>('request');
  const [identifier, setIdentifier] = useState(initialIdentifier);
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [smtpConfigured, setSmtpConfigured] = useState<boolean | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    let active = true;
    fetch(`${API}/auth/email-status/`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { smtp_configured?: boolean } | null) => {
        if (active && data && typeof data.smtp_configured === 'boolean') {
          setSmtpConfigured(data.smtp_configured);
        }
      })
      .catch(() => {
        if (active) setSmtpConfigured(null);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const callAuthEndpoint = async (path: string, body: Record<string, unknown>) => {
    const res = await fetch(`${API}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new Error(String(data.error || data.detail || `Request failed (${res.status})`));
    }
    return data;
  };

  const handleRequestOtp = async (event?: FormEvent) => {
    if (event) event.preventDefault();
    const id = identifier.trim();
    if (!id) {
      setError('Please enter your Username or Registered Email.');
      return;
    }
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const data = await callAuthEndpoint('/auth/forgot-password/', { identifier: id });
      setNotice(String(data.message || 'If an active account matches, a 6-digit OTP has been emailed.'));
      setStep('verify');
      setCooldown(Number(data.cooldown_seconds || 60));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to send OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (event: FormEvent) => {
    event.preventDefault();
    const cleanOtp = otp.replace(/\D/g, '').slice(0, 6);
    if (cleanOtp.length !== 6) {
      setError('Enter the 6-digit OTP sent to your registered email.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and Confirm password do not match.');
      return;
    }
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const data = await callAuthEndpoint('/auth/reset-password/', {
        identifier: identifier.trim(),
        otp: cleanOtp,
        new_password: newPassword,
      });
      const resolvedUser = String(data.username || identifier.trim());
      const msg = String(data.message || 'Password reset successfully! Please sign in.');
      onResetComplete(resolvedUser, msg);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to reset password.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendReminder = async (event: FormEvent) => {
    event.preventDefault();
    const id = identifier.trim();
    if (!id) {
      setError('Please enter your Username or Registered Email.');
      return;
    }
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const data = await callAuthEndpoint('/auth/forgot-email/', { identifier: id });
      setNotice(String(data.message || 'If an active account matches, a login reminder has been emailed.'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to send reminder email.');
    } finally {
      setLoading(false);
    }
  };

  const switchTab = (next: RecoveryTab) => {
    setTab(next);
    setError('');
    setNotice('');
  };

  return (
    <div className="overlay" role="presentation">
      <section className="dialog compact" role="dialog" aria-modal="true" style={{ maxWidth: 460, width: '94vw' }}>
        <div className="dialog-heading">
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 8, margin: 0 }}>
            <KeyRound size={18} /> Account Recovery
          </h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 14 }}>
          <button
            type="button"
            className="button"
            onClick={() => switchTab('otp')}
            style={{
              background: tab === 'otp' ? '#0f172a' : '#f1f5f9',
              color: tab === 'otp' ? '#fff' : '#0f172a',
              border: `1px solid ${tab === 'otp' ? '#0f172a' : '#cbd5e1'}`,
              fontSize: 13,
              fontWeight: 600,
              padding: '9px 10px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <ShieldCheck size={15} /> Reset Password (OTP)
          </button>
          <button
            type="button"
            className="button"
            onClick={() => switchTab('reminder')}
            style={{
              background: tab === 'reminder' ? '#0369a1' : '#f0f9ff',
              color: tab === 'reminder' ? '#fff' : '#0369a1',
              border: `1px solid ${tab === 'reminder' ? '#0369a1' : '#bae6fd'}`,
              fontSize: 13,
              fontWeight: 600,
              padding: '9px 10px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <Mail size={15} /> Forgot Username / Email
          </button>
        </div>

        {smtpConfigured === false && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 8,
              background: '#fffbeb',
              border: '1px solid #fcd34d',
              color: '#92400e',
              fontSize: 12,
              lineHeight: 1.5,
              marginBottom: 12,
            }}
          >
            <strong>Email OTP is not configured yet on this server.</strong> Ask your Company Admin to add SMTP
            settings (<code>EMAIL_HOST</code>, <code>EMAIL_HOST_USER</code>, <code>EMAIL_HOST_PASSWORD</code>) or
            reset your password from <strong>Users &amp; Roles</strong>.
          </div>
        )}

        {error && <div className="error-box" style={{ marginBottom: 12 }}>{error}</div>}
        {notice && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 8,
              background: '#f0fdf4',
              border: '1px solid #86efac',
              color: '#166534',
              fontSize: 12,
              lineHeight: 1.5,
              marginBottom: 12,
            }}
          >
            {notice}
          </div>
        )}

        {tab === 'otp' && step === 'request' && (
          <form onSubmit={(e) => void handleRequestOtp(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p className="muted" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5 }}>
              Enter your <strong>Username</strong> or <strong>Registered Email</strong>. We will email a secure{' '}
              <strong>6-digit OTP</strong> (valid for 10 minutes). Your current password stays unchanged until you
              verify the OTP.
            </p>
            <div className="login-field" style={{ margin: 0 }}>
              <label htmlFor="forgot-identifier">Username or Registered Email</label>
              <input
                id="forgot-identifier"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="e.g. manis or user@company.com"
                autoComplete="username"
                required
              />
            </div>
            <button
              type="submit"
              className="button primary full"
              disabled={loading || smtpConfigured === false}
            >
              {loading ? 'Sending OTP...' : 'Send 6-Digit OTP'}
            </button>
          </form>
        )}

        {tab === 'otp' && step === 'verify' && (
          <form onSubmit={(e) => void handleResetPassword(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="login-field" style={{ margin: 0 }}>
              <label htmlFor="otp-code">6-Digit OTP Code</label>
              <input
                id="otp-code"
                inputMode="numeric"
                maxLength={6}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                style={{ letterSpacing: '0.35em', fontWeight: 700, fontSize: 18, textAlign: 'center' }}
                required
              />
            </div>
            <div className="login-field" style={{ margin: 0 }}>
              <label htmlFor="otp-new-password">New Password</label>
              <div className="password-field">
                <input
                  id="otp-new-password"
                  type={showPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  autoComplete="new-password"
                  required
                />
                <button type="button" onClick={() => setShowPassword((v) => !v)}>
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>
            <div className="login-field" style={{ margin: 0 }}>
              <label htmlFor="otp-confirm-password">Confirm New Password</label>
              <input
                id="otp-confirm-password"
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                autoComplete="new-password"
                required
              />
            </div>
            <button type="submit" className="button primary full" disabled={loading}>
              {loading ? 'Verifying & Resetting...' : 'Verify OTP & Reset Password'}
            </button>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
              <button
                type="button"
                className="text-button"
                onClick={() => { setStep('request'); setError(''); setOtp(''); }}
              >
                ← Change Username / Email
              </button>
              <button
                type="button"
                className="text-button"
                disabled={loading || cooldown > 0}
                onClick={() => void handleRequestOtp()}
              >
                {cooldown > 0 ? `Resend OTP (${cooldown}s)` : 'Resend OTP'}
              </button>
            </div>
          </form>
        )}

        {tab === 'reminder' && (
          <form onSubmit={(e) => void handleSendReminder(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p className="muted" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5 }}>
              Forgot your <strong>Username</strong> or forgot which inbox is registered? Enter your{' '}
              <strong>Email</strong> or <strong>Username</strong> below to send a login reminder to the registered email
              address.
            </p>
            <div className="login-field" style={{ margin: 0 }}>
              <label htmlFor="reminder-identifier">Email or Username</label>
              <input
                id="reminder-identifier"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="e.g. user@company.com or manis"
                required
              />
            </div>
            <button
              type="submit"
              className="button primary full"
              disabled={loading || smtpConfigured === false}
            >
              {loading ? 'Sending Reminder...' : 'Send Login Reminder Email'}
            </button>
            <p className="muted" style={{ margin: 0, fontSize: 11.5, lineHeight: 1.45 }}>
              Lost access to both your email and username? Contact your Company Admin — they can verify or update your
              account under <strong>Users &amp; Roles</strong>.
            </p>
          </form>
        )}

        <button type="button" className="button secondary full" style={{ marginTop: 12 }} onClick={onClose}>
          Close
        </button>
      </section>
    </div>
  );
}
