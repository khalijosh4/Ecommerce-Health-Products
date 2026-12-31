import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api/client';
import { formatKES, formatPhone } from '../lib/format';
import { PhoneIcon } from './Icons';
import { Spinner, TextInput } from './ui';

interface Props {
  orderNumber: string;
  amount: number;
  defaultPhone?: string | null;
  guestToken?: string | null;
  onPaid: () => void;
}

type Stage = 'form' | 'waiting' | 'failed';

export default function MpesaPay({ orderNumber, amount, defaultPhone, guestToken, onPaid }: Props) {
  const [phone, setPhone] = useState(formatPhone(defaultPhone));
  const [stage, setStage] = useState<Stage>('form');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [checkoutId, setCheckoutId] = useState<string | null>(null);
  const [simulated, setSimulated] = useState(false);
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | null>(null);

  const stopPolling = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stopPolling, []);

  const poll = (id: string, startedAt: number) => {
    timer.current = window.setTimeout(async () => {
      try {
        const r = await api.get<{ status: string; description: string | null }>(`/payments/mpesa/status/${encodeURIComponent(id)}`, guestToken ? { guestToken } : undefined);
        if (r.status === 'paid') {
          stopPolling();
          onPaid();
          return;
        }
        if (r.status === 'failed' || r.status === 'cancelled') {
          stopPolling();
          setStage('failed');
          setError(r.description || 'The payment was not completed.');
          return;
        }
      } catch {
        /* transient error – keep polling */
      }
      if (Date.now() - startedAt < 4 * 60 * 1000) poll(id, startedAt);
      else {
        setStage('failed');
        setError('We did not receive confirmation in time. If money left your account, contact us with your order number.');
      }
    }, 4000);
  };

  const start = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api.post<{ checkoutRequestId: string; message: string; simulated?: boolean }>('/payments/mpesa/stk', { orderNumber, phone, guestToken: guestToken || undefined });
      setCheckoutId(r.checkoutRequestId);
      setSimulated(!!r.simulated);
      setMessage(r.message);
      setStage('waiting');
      stopPolling();
      poll(r.checkoutRequestId, Date.now());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const simulate = async (outcome: 'success' | 'fail') => {
    if (!checkoutId) return;
    try {
      await api.post(`/payments/mpesa/simulate/${encodeURIComponent(checkoutId)}`, { outcome, guestToken: guestToken || undefined });
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <div className="mpesa-box">
      <div className="mpesa-head">
        <span className="mpesa-logo">
          <PhoneIcon size={20} />
        </span>
        <div>
          <strong>Pay {formatKES(Math.ceil(amount))} with M-Pesa</strong>
          <span className="muted small">Order {orderNumber}</span>
        </div>
      </div>

      {stage === 'waiting' ? (
        <div className="mpesa-waiting">
          <Spinner />
          <p>
            <strong>Check your phone.</strong> {message}
          </p>
          <p className="muted small">This page will update automatically once payment is confirmed.</p>
          {simulated && (
            <div className="dev-box">
              <span className="small">Development mode — no real M-Pesa request was sent.</span>
              <div className="form-actions">
                <button className="btn btn-sm btn-primary" onClick={() => simulate('success')}>
                  Simulate success
                </button>
                <button className="btn btn-sm btn-outline" onClick={() => simulate('fail')}>
                  Simulate failure
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <form className="form" onSubmit={start} noValidate>
          {error && <div className="alert alert-error">{error}</div>}
          <TextInput label="M-Pesa phone number" type="tel" placeholder="0712 345 678" value={phone} onChange={(e) => setPhone(e.target.value)} hint="You’ll get a prompt on this phone to enter your M-Pesa PIN." />
          <button className="btn btn-mpesa btn-block btn-lg" disabled={busy || !phone.trim()}>
            {busy ? 'Sending request…' : stage === 'failed' ? 'Try again' : 'Send payment request'}
          </button>
        </form>
      )}
    </div>
  );
}
