import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

type State = { hasError: boolean; message: string };

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Unexpected application error.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UnitBiz UI error boundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: '#f1f5f9', padding: '24px', fontFamily: 'system-ui, sans-serif',
        }}>
          <div style={{
            maxWidth: '460px', width: '100%', background: '#fff', border: '1px solid #cbd5e1',
            borderRadius: '14px', padding: '24px', boxShadow: '0 10px 30px rgba(15,23,42,0.1)',
          }}>
            <h2 style={{ margin: '0 0 8px', color: '#0f172a' }}>Something went wrong</h2>
            <p style={{ margin: '0 0 16px', color: '#475569', fontSize: '14px' }}>{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                background: '#0f172a', color: '#fff', border: 'none', borderRadius: '8px',
                padding: '10px 18px', fontWeight: 700, cursor: 'pointer',
              }}
            >
              Reload UnitBiz ERP
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
