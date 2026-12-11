import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { closeFromBackdrop } from '../../lib/dialog.js';

export default function ForecastCoverageDialog({ onClose, onSaved }) {
  const dialog = useRef(null);
  const [month, setMonth] = useState(''), [reason, setReason] = useState(''), [saving, setSaving] = useState(false), [error, setError] = useState('');
  useEffect(() => { dialog.current.showModal(); }, []);
  const submit = async event => {
    event.preventDefault(); if (saving) return;
    setSaving(true); setError('');
    try { await api.post('/analytics/zero-months', { month: month + '-01', reason }); onSaved(); }
    catch (error) { setError(error.message); } finally { setSaving(false); }
  };
  return <dialog ref={dialog} aria-labelledby="coverage-heading" onCancel={event => { if (saving) event.preventDefault(); else onClose(); }} onMouseDown={event => closeFromBackdrop(event, onClose, saving)} className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl bg-white p-6 backdrop:bg-slate-950/40">
    <form onSubmit={submit}><fieldset disabled={saving}><h2 id="coverage-heading" className="text-xl font-bold">Confirm a zero-collection month</h2>
      <p className="mt-2 text-sm text-slate-600">Use only after checking that a completed calendar receipt month had no collections. Missing records alone do not mean zero. Confirmation is dated today and cannot change earlier forecast inputs.</p>
      <label className="mt-4 block text-sm font-medium">Completed receipt month<input required type="month" value={month} onChange={event => setMonth(event.target.value)} className="mt-1 w-full rounded-lg border p-3" /></label>
      <label className="mt-4 block text-sm font-medium">Verification source and reason<textarea required maxLength={500} value={reason} onChange={event => setReason(event.target.value)} className="mt-1 w-full rounded-lg border p-3" /></label>
      {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}
      <div className="mt-5 flex gap-3"><button className="rounded-lg bg-blue-600 px-4 py-3 font-semibold text-white">{saving ? 'Saving...' : 'Confirm zero collections'}</button><button type="button" onClick={onClose} className="rounded-lg border px-4 py-3">Cancel</button></div>
    </fieldset></form>
  </dialog>;
}
