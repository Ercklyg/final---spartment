import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { money } from '../../lib/billing.js';
import { closeFromBackdrop } from '../../lib/dialog.js';

export default function BillAdjustmentDialog({ bill, onClose, onSaved }) {
  const dialog = useRef(null);
  const [id] = useState(() => crypto.randomUUID());
  const [values, setValues] = useState(() => ({ rent_amount: bill.rent_amount || 0, electricity_amount: bill.electricity_amount || 0, water_amount: bill.water_amount || 0 }));
  const [reason, setReason] = useState(''), [saving, setSaving] = useState(false), [error, setError] = useState('');
  const [history, setHistory] = useState([]), [historyError, setHistoryError] = useState('');
  useEffect(() => { dialog.current.showModal(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    api.withSignal(controller.signal).get(`/billing/bills/${bill.id}/adjustments`).then(setHistory)
      .catch(error => { if (error.name !== 'AbortError') setHistoryError('Unable to load adjustment history.'); });
    return () => controller.abort();
  }, [bill.id]);
  const submit = async event => {
    event.preventDefault(); if (saving) return;
    setSaving(true); setError('');
    try {
      await api.post(`/billing/bills/${bill.id}/adjustments`, { id, ...values, reason,
        expected: Object.fromEntries(Object.keys(values).map(key => [key, Number(bill[key] || 0)])) });
      onSaved();
    } catch (error) { setError(error.message); } finally { setSaving(false); }
  };
  const fields = bill.bill_type === 'rent' ? [['rent_amount', 'Rent amount']] : [['electricity_amount', 'Electricity amount'], ['water_amount', 'Water amount']];
  return <dialog ref={dialog} aria-labelledby="adjust-bill-heading" onCancel={event => { if (saving) event.preventDefault(); else onClose(); }} onMouseDown={event => closeFromBackdrop(event, onClose, saving)} className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl bg-white p-6 backdrop:bg-slate-950/40">
    <form onSubmit={submit}><fieldset disabled={saving}>
      <h2 id="adjust-bill-heading" className="text-xl font-bold">Adjust bill</h2>
      <p className="mt-2 text-sm text-slate-600">{bill.leases?.profiles?.full_name} / {bill.billing_period.slice(0, 7)}. Original total: {money(bill.total)}. Payments recorded: {money(bill.paid)}.</p>
      {fields.map(([key, label]) => <label key={key} className="mt-4 block text-sm font-medium">{label}<input required type="number" min="0" step="0.01" value={values[key]} onChange={event => setValues({ ...values, [key]: event.target.value })} className="mt-1 w-full rounded-lg border p-3" /></label>)}
      <label className="mt-4 block text-sm font-medium">Adjustment reason<textarea required maxLength={500} value={reason} onChange={event => setReason(event.target.value)} className="mt-1 w-full rounded-lg border p-3" /></label>
      {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}
      <div className="mt-5 flex gap-3"><button className="rounded-lg bg-blue-600 px-4 py-3 font-semibold text-white">{saving ? 'Saving...' : 'Save adjustment'}</button><button type="button" onClick={onClose} className="rounded-lg border px-4 py-3">Cancel</button></div>
    </fieldset></form>
    <h3 className="mt-6 font-semibold">Adjustment history</h3>
    {historyError && <p role="alert" className="text-sm text-rose-700">{historyError}</p>}
    <ul className="mt-2 space-y-3 text-sm">{history.map(item => <li key={item.id} className="rounded-lg border p-3"><p>{item.reason}</p><p>Original: {money(Object.values(item.previous_values).reduce((s, n) => s + Number(n), 0))}; revised: {money(Object.values(item.revised_values).reduce((s, n) => s + Number(n), 0))}</p><p className="break-all text-xs text-slate-500">User: {item.performed_by}. {new Date(item.created_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila' })}</p></li>)}</ul>
  </dialog>;
}
