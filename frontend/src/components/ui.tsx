import { useId, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { formatKES, mediaUrl, ORDER_STATUS_LABELS, PAYMENT_STATUS_LABELS } from '../lib/format';
import { ChevronLeft, ChevronRight, LeafIcon } from './Icons';

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="spinner-wrap" role="status">
      <span className="spinner" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function PageLoader() {
  return (
    <div className="page-loader">
      <Spinner />
    </div>
  );
}

export function Price({ price, compareAt, size = 'md' }: { price: number; compareAt?: number | null; size?: 'sm' | 'md' | 'lg' }) {
  const onSale = compareAt != null && compareAt > price;
  return (
    <span className={`price price-${size}`}>
      <span className={onSale ? 'price-now sale' : 'price-now'}>{formatKES(price)}</span>
      {onSale && <s className="price-was">{formatKES(compareAt!)}</s>}
    </span>
  );
}

export function ProductImage({ src, alt, className = '' }: { src: string | null; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const url = mediaUrl(src);
  if (!url || failed) {
    return (
      <div className={`img-placeholder ${className}`} aria-label={alt} role="img">
        <LeafIcon size={40} />
      </div>
    );
  }
  return <img src={url} alt={alt} className={className} loading="lazy" onError={() => setFailed(true)} />;
}

export function EmptyState({ title, text, action, icon }: { title: string; text?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="empty-state">
      {icon && <div className="empty-icon">{icon}</div>}
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="empty-state error-state">
      <h3>We couldn’t load this</h3>
      <p>{message}</p>
      {onRetry && (
        <button className="btn btn-outline" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Pagination({ page, pages, onChange }: { page: number; pages: number; onChange: (p: number) => void }) {
  if (pages <= 1) return null;
  const nums: (number | '…')[] = [];
  for (let i = 1; i <= pages; i++) {
    if (i === 1 || i === pages || Math.abs(i - page) <= 1) nums.push(i);
    else if (nums[nums.length - 1] !== '…') nums.push('…');
  }
  return (
    <nav className="pagination" aria-label="Pagination">
      <button className="page-btn" disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label="Previous page">
        <ChevronLeft size={18} />
      </button>
      {nums.map((n, i) =>
        n === '…' ? (
          <span key={`e${i}`} className="page-ellipsis">…</span>
        ) : (
          <button key={n} className={`page-btn ${n === page ? 'active' : ''}`} onClick={() => onChange(n)} aria-current={n === page ? 'page' : undefined}>
            {n}
          </button>
        )
      )}
      <button className="page-btn" disabled={page >= pages} onClick={() => onChange(page + 1)} aria-label="Next page">
        <ChevronRight size={18} />
      </button>
    </nav>
  );
}

export function StatusBadge({ status, kind = 'order' }: { status: string; kind?: 'order' | 'payment' }) {
  const label = (kind === 'order' ? ORDER_STATUS_LABELS : PAYMENT_STATUS_LABELS)[status] || status;
  return <span className={`badge badge-${kind}-${status}`}>{label}</span>;
}

interface FieldProps {
  label: string;
  error?: string;
  hint?: string;
  children?: ReactNode;
}

/**
 * Label + control + hint/error. The <label> contains only the label text so the
 * control's accessible name stays short; hint/error are linked via aria-describedby.
 */
function useFieldIds(id?: string) {
  const auto = useId();
  const controlId = id || `f${auto}`;
  return { controlId, msgId: `${controlId}-msg` };
}

function FieldShell({ label, error, hint, controlId, msgId, children }: FieldProps & { controlId: string; msgId: string }) {
  return (
    <div className={`field ${error ? 'has-error' : ''}`}>
      <label className="field-label" htmlFor={controlId}>
        {label}
      </label>
      {children}
      {error ? (
        <span id={msgId} className="field-error" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span id={msgId} className="field-hint">
          {hint}
        </span>
      ) : null}
    </div>
  );
}

export function Field({ label, error, hint, children }: FieldProps) {
  return (
    <label className={`field ${error ? 'has-error' : ''}`}>
      <span className="field-label">{label}</span>
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function TextInput({ label, error, hint, id, ...rest }: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
  const { controlId, msgId } = useFieldIds(id);
  return (
    <FieldShell label={label} error={error} hint={hint} controlId={controlId} msgId={msgId}>
      <input id={controlId} className="input" aria-invalid={!!error} aria-describedby={error || hint ? msgId : undefined} {...rest} />
    </FieldShell>
  );
}

export function TextArea({ label, error, hint, id, ...rest }: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const { controlId, msgId } = useFieldIds(id);
  return (
    <FieldShell label={label} error={error} hint={hint} controlId={controlId} msgId={msgId}>
      <textarea id={controlId} className="input" aria-invalid={!!error} aria-describedby={error || hint ? msgId : undefined} {...rest} />
    </FieldShell>
  );
}

export function Select({ label, error, hint, id, children, ...rest }: FieldProps & SelectHTMLAttributes<HTMLSelectElement>) {
  const { controlId, msgId } = useFieldIds(id);
  return (
    <FieldShell label={label} error={error} hint={hint} controlId={controlId} msgId={msgId}>
      <select id={controlId} className="input" aria-invalid={!!error} aria-describedby={error || hint ? msgId : undefined} {...rest}>
        {children}
      </select>
    </FieldShell>
  );
}

export function QuantityInput({ value, max, onChange, size = 'md' }: { value: number; max: number; onChange: (n: number) => void; size?: 'sm' | 'md' }) {
  return (
    <div className={`qty qty-${size}`}>
      <button type="button" onClick={() => onChange(value - 1)} disabled={value <= 1} aria-label="Decrease quantity">
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={max}
        value={value}
        aria-label="Quantity"
        onChange={(e) => {
          const n = parseInt(e.target.value, 10);
          if (!Number.isNaN(n)) onChange(Math.max(1, Math.min(max, n)));
        }}
      />
      <button type="button" onClick={() => onChange(value + 1)} disabled={value >= max} aria-label="Increase quantity">
        +
      </button>
    </div>
  );
}

export function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}
