import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { today } from '../../lib/billing.js';
import { closeFromBackdrop } from '../../lib/dialog.js';

export default function LeaseRenewalDialog({ tenant, lease, onClose, onSaved }) {
  const dialog = useRef(null);
  const [id] = useState(() => crypto.randomUUID());
  const [end, setEnd] = useState(''), [reason, setReason] = useState(''), [saving, setSaving] = useState(false), [error, setError] = useState('');
  useEffect(() => { dialog.current.showModal(); }, []);
  const submit = async event => {
    event.preventDefault(); if (saving) return;
    setSaving(true); setError('');
    try { await api.post(`/tenants/${tenant.id}/renew`, { id, leaseId: lease.id, expectedEnd: lease.lease_end_date, end, reason }); onSaved(); }
    catch (error) { setError(error.message); } finally { setSaving(false); }
  };
  return <dialog ref={dialog} aria-labelledby="renew-lease-heading" onCancel={event => { if (saving) event.preventDefault(); else onClose(); }} onMouseDown={event => closeFromBackdrop(event, onClose, saving)} className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl bg-white p-6 backdrop:bg-slate-950/40">
    <form onSubmit={submit}><fieldset disabled={saving}><h2 id="renew-lease-heading" className="text-xl font-bold">Renew lease</h2>
      <p className="mt-2 text-sm text-slate-600">{tenant.name}. Current end: {lease.lease_end_date || 'Not set'}. This extends the end date and keeps the agreed rent and existing bills.</p>
      <label className="mt-4 block text-sm font-medium">New lease end<input required type="date" min={today()} value={end} onChange={event => setEnd(event.target.value)} className="mt-1 w-full rounded-lg border p-3" /></label>
      <label className="mt-4 block text-sm font-medium">Renewal reason<textarea required maxLength={500} value={reason} onChange={event => setReason(event.target.value)} className="mt-1 w-full rounded-lg border p-3" /></label>
      {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}
      <div className="mt-5 flex gap-3"><button className="rounded-lg bg-blue-600 px-4 py-3 font-semibold text-white">{saving ? 'Saving...' : 'Save renewal'}</button><button type="button" onClick={onClose} className="rounded-lg border px-4 py-3">Cancel</button></div>
    </fieldset></form>
  </dialog>;
}
