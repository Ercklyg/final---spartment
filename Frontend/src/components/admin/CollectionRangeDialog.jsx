import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { money, today } from '../../lib/billing.js';
import { closeFromBackdrop } from '../../lib/dialog.js';

export default function CollectionRangeDialog({ onClose }) {
  const dialog = useRef(null);
  const [from, setFrom] = useState(today().slice(0, 7) + '-01'), [to, setTo] = useState(today());
  const [data, setData] = useState(null), [loading, setLoading] = useState(false), [error, setError] = useState('');
  useEffect(() => { dialog.current.showModal(); }, []);
  const submit = async event => {
    event.preventDefault(); if (loading) return;
    setLoading(true); setData(null); setError('');
    try { setData(await api.get('/analytics/collections?' + new URLSearchParams({ from, to }))); }
    catch (error) { setError(error.message); } finally { setLoading(false); }
  };
  const download = async () => {
    try {
      const { generateCollectionRangePdf } = await import('../../lib/collectionRangePdf.js');
      const url = URL.createObjectURL(new Blob([generateCollectionRangePdf(data)], { type: 'application/pdf' }));
      const link = document.createElement('a'); link.href = url; link.download = `collections-${data.from}-to-${data.to}.pdf`; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { setError(error.message); }
  };
  return <dialog ref={dialog} aria-labelledby="range-heading" onCancel={event => { if (loading) event.preventDefault(); else onClose(); }} onMouseDown={event => closeFromBackdrop(event, onClose, loading)} className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto rounded-2xl bg-white p-6 backdrop:bg-slate-950/40">
    <h2 id="range-heading" className="text-xl font-bold">Date-range collections</h2><p className="mt-2 text-sm text-slate-600">Payments received within the selected dates, including payments for older bills.</p>
    <form onSubmit={submit}><fieldset disabled={loading} className="mt-4 flex flex-wrap items-end gap-3">
      <label className="text-sm">From<input required type="date" max={to} value={from} onChange={event => { setFrom(event.target.value); setData(null); }} className="mt-1 block rounded-lg border p-2" /></label>
      <label className="text-sm">To<input required type="date" min={from} max={today()} value={to} onChange={event => { setTo(event.target.value); setData(null); }} className="mt-1 block rounded-lg border p-2" /></label>
      <button className="rounded-lg bg-blue-600 px-4 py-2.5 font-medium text-white">{loading ? 'Loading...' : 'View collections'}</button><button type="button" onClick={onClose} className="rounded-lg border px-4 py-2.5">Close</button>
    </fieldset></form>
    {error && <p role="alert" className="mt-3 text-rose-700">{error}</p>}
    {data && <><div className="my-4 flex flex-wrap items-center justify-between gap-3"><p>{data.count} receipts. Total collected: <strong>{money(data.collected)}</strong></p><button type="button" onClick={download} className="rounded-lg border px-4 py-2">Download range PDF</button></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[480px] text-left text-sm"><caption className="sr-only">Receipts from {data.from} to {data.to}</caption><thead><tr>{['Date', 'Tenant', 'Bill month', 'Amount'].map(label => <th key={label} className="border-b p-2">{label}</th>)}</tr></thead><tbody>{data.payments.map(payment => <tr key={payment.id}><td className="p-2">{payment.payment_date}</td><td className="max-w-64 break-words p-2">{payment.bills?.leases?.profiles?.full_name || 'Unknown tenant'}</td><td className="p-2">{payment.bills?.billing_period?.slice(0, 7)}</td><td className="p-2">{money(payment.amount)}</td></tr>)}</tbody></table></div>
      {!data.payments.length && <p className="mt-3 text-sm text-slate-500">No payments in this range.</p>}</>}
  </dialog>;
}
