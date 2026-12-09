import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { FileText, X } from 'lucide-react';
import { money } from '../../lib/billing.js';
import { formatTenantDate } from '../../lib/tenantAccount.js';
import { closeFromBackdrop } from '../../lib/dialog.js';

const PaymentReceiptDialog = lazy(() => import('../tenant/PaymentReceiptDialog.jsx'));

export default function BillPaymentsDialog({ bill, onClose, onCorrection, onAdjustment }) {
  const dialog = useRef(null);
  const [receiptId, setReceiptId] = useState(null);
  useEffect(() => {
    const previous = document.activeElement;
    dialog.current.showModal();
    return () => previous?.focus();
  }, []);
  return <>
    <dialog ref={dialog} onMouseDown={event=>closeFromBackdrop(event,onClose)} onCancel={onClose} aria-labelledby="bill-payments-heading" className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl backdrop:bg-slate-950/40 sm:p-6">
      <div className="flex items-center justify-between gap-3"><h2 id="bill-payments-heading" className="text-xl font-bold">Payments and receipts</h2><button type="button" onClick={onClose} aria-label="Close payments" className="rounded-lg p-2 hover:bg-slate-100"><X size={20} /></button></div>
      <p className="mt-2 text-sm capitalize text-slate-500">{bill.bill_type} · {bill.billing_period.slice(0, 7)} · Due {formatTenantDate(bill.due_date)}</p>
      {onAdjustment && <button type="button" onClick={() => { onClose(); onAdjustment(bill); }} className="mt-3 min-h-11 rounded-xl border border-blue-200 px-4 py-2 text-sm font-medium text-blue-700">Adjust bill / history</button>}
      <p className="mt-3 text-sm font-medium text-slate-700">{bill.leases?.profiles?.full_name || "Unknown tenant"}<span className="mt-1 block font-normal text-slate-500">{bill.leases?.rooms?.buildings?.name || "Building"} / Room {bill.leases?.rooms?.room_number || "Unassigned"}</span></p>
      <dl className="mt-5 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm min-[420px]:grid-cols-3"><div><dt className="text-xs text-slate-500">Total billed</dt><dd className="mt-1 break-words font-bold tabular-nums">{money(bill.total)}</dd></div><div><dt className="text-xs text-slate-500">Paid</dt><dd className="mt-1 break-words font-bold text-emerald-700 tabular-nums">{money(bill.paid)}</dd></div><div><dt className="text-xs text-slate-500">Remaining balance</dt><dd className="mt-1 break-words font-bold tabular-nums">{money(bill.balance)}</dd></div></dl>
      {bill.bill_type === "utility" && <dl aria-label="Utility breakdown" className="mt-4 grid grid-cols-2 gap-4 rounded-xl border border-slate-200 p-4 text-sm"><div><dt className="text-xs text-slate-500">Electricity</dt><dd className="mt-1 font-semibold tabular-nums">{money(bill.electricity_amount)}</dd></div><div><dt className="text-xs text-slate-500">Water</dt><dd className="mt-1 font-semibold tabular-nums">{money(bill.water_amount)}</dd></div></dl>}
      {!bill.payments.length ? <p className="mt-5 text-sm text-slate-500">No payments recorded yet. A receipt will be available once a payment is recorded.</p> : <div className="mt-5 divide-y divide-slate-100">{bill.payments.map(payment => <article key={payment.id} className="py-4 first:pt-0 last:pb-0">
        <div className="flex justify-between gap-3"><strong className="text-lg text-slate-900 tabular-nums">{money(payment.amount)}</strong><span className="text-sm text-slate-500">{formatTenantDate(payment.payment_date)}</span></div>
        <p className="mt-1 break-words text-sm text-slate-500">{payment.reference_note || 'No reference note'}</p>
        <div className="mt-3 flex flex-wrap gap-4"><button type="button" onClick={() => setReceiptId(payment.id)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700 transition-colors hover:bg-blue-100"><FileText size={16} />Open receipt</button>{onCorrection && <button type="button" onClick={() => { onClose(); onCorrection(payment); }} className="min-h-11 rounded-xl border border-amber-200 px-3 py-2 text-sm font-medium text-amber-800 hover:bg-amber-50">Correct payment / history</button>}</div>
      </article>)}</div>}
    </dialog>
    {receiptId && <Suspense fallback={<div role="status" className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/40 p-4"><p className="rounded-xl bg-white px-5 py-4 text-sm font-medium text-slate-700">Opening receipt…</p></div>}><PaymentReceiptDialog key={receiptId} paymentId={receiptId} onClose={() => setReceiptId(null)} /></Suspense>}
  </>;
}
