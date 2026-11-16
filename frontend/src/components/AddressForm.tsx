import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, errorMessage } from '../api/client';
import type { Address, County } from '../api/types';
import { formatKES, formatPhone } from '../lib/format';
import { Select, TextInput } from './ui';

let countyCache: County[] | null = null;

export function useCounties() {
  const [counties, setCounties] = useState<County[]>(countyCache ?? []);
  useEffect(() => {
    if (countyCache) return;
    api.get<{ counties: County[] }>('/delivery/counties').then((r) => {
      countyCache = r.counties;
      setCounties(r.counties);
    });
  }, []);
  return counties;
}

interface Props {
  initial?: Address | null;
  defaultName?: string;
  defaultPhone?: string | null;
  onSaved: (addresses: Address[]) => void;
  onCancel?: () => void;
  submitLabel?: string;
}

export default function AddressForm({ initial, defaultName = '', defaultPhone, onSaved, onCancel, submitLabel = 'Save address' }: Props) {
  const counties = useCounties();
  const [form, setForm] = useState({
    label: initial?.label ?? '',
    recipientName: initial?.recipientName ?? defaultName,
    phone: formatPhone(initial?.phone ?? defaultPhone ?? ''),
    countyId: initial?.countyId ? String(initial.countyId) : '',
    town: initial?.town ?? '',
    street: initial?.street ?? '',
    landmark: initial?.landmark ?? '',
    isDefault: initial?.isDefault ?? false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });
  const county = counties.find((c) => String(c.id) === form.countyId);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError('');
    try {
      const body = { ...form, countyId: Number(form.countyId) || 0 };
      const r = initial
        ? await api.put<{ addresses: Address[] }>(`/account/addresses/${initial.id}`, body)
        : await api.post<{ addresses: Address[] }>('/account/addresses', body);
      onSaved(r.addresses);
    } catch (err) {
      if (err instanceof ApiError && err.fields.length) setErrors(err.fieldMap());
      else setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="form" onSubmit={submit} noValidate>
      {formError && <div className="alert alert-error">{formError}</div>}
      <div className="form-row">
        <TextInput label="Recipient name" autoComplete="name" value={form.recipientName} error={errors.recipientName} onChange={set('recipientName')} />
        <TextInput label="Phone number" type="tel" autoComplete="tel" placeholder="0712 345 678" value={form.phone} error={errors.phone} onChange={set('phone')} />
      </div>
      <div className="form-row">
        <Select label="County" value={form.countyId} error={errors.countyId} onChange={set('countyId')} hint={county ? `Delivery ${formatKES(county.deliveryFee)} · ${county.estDaysMin}–${county.estDaysMax} days` : undefined}>
          <option value="">Select county</option>
          {counties.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <TextInput label="Town / area" value={form.town} error={errors.town} onChange={set('town')} placeholder="e.g. Westlands" />
      </div>
      <TextInput label="Street, building & house no." autoComplete="street-address" value={form.street} error={errors.street} onChange={set('street')} />
      <div className="form-row">
        <TextInput label="Landmark (optional)" value={form.landmark} error={errors.landmark} onChange={set('landmark')} placeholder="Near…" />
        <TextInput label="Label (optional)" value={form.label} error={errors.label} onChange={set('label')} placeholder="Home, Office…" />
      </div>
      <label className="check">
        <input type="checkbox" checked={form.isDefault} onChange={(e) => setForm({ ...form, isDefault: e.target.checked })} /> Make this my default address
      </label>
      <div className="form-actions">
        {onCancel && (
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  );
}
