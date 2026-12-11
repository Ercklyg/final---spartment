import { today } from './billing.js';
import { readAll } from './readAll.js';

const receiptMonth = payment => String(payment.payment_date ?? '').slice(0, 7);
const basis = 'receipt_month';
// PostgREST's record-returning RPC must project the column used for ordering.
const paymentColumns = 'id,amount,payment_date,billing_period,recorded_at,revisions,is_coverage';

// Date-only boundaries are midnight in the property's timezone, not UTC.
const midnight = date => Date.parse(date + 'T00:00:00+08:00');
function knownBefore(payment, boundary) {
  const stamp = midnight(boundary);
  if (payment.recorded_at && Date.parse(payment.recorded_at) >= stamp) return null;
  let value = payment;
  const revisions = [...(payment.revisions || [])].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  const next = revisions.find(revision => Date.parse(revision.created_at) >= stamp);
  if (next) value = { ...payment, ...next.previous_values };
  if (value.payment_date && value.payment_date >= boundary) return null;
  return value;
}

// The selected month is the forecast target. Never use an incomplete month
// as source history, even if an API caller requests a future report month.
export function forecastWindow(month, asOf = today()) {
  const forecastMonth = month < asOf.slice(0, 7) ? month : asOf.slice(0, 7);
  const [year, targetMonth] = forecastMonth.split('-').map(Number);
  const labels = Array.from({ length: 3 }, (_, index) =>
    new Date(Date.UTC(year, targetMonth - 4 + index, 1)).toISOString().slice(0, 7));
  return { forecastMonth, labels, sourceStart: labels[0] + '-01', sourceEnd: forecastMonth + '-01' };
}

export function collectionForecast(payments, month, asOf = today()) {
  const { forecastMonth, labels } = forecastWindow(month, asOf);
  const forecastMonths = labels.map(label => {
    // Rewind first: a later correction may have moved a receipt between months.
    const rows = payments.map(payment => knownBefore(payment, forecastMonth + '-01'))
      .filter(payment => payment && receiptMonth(payment) === label);
    const cents = rows.reduce((sum, payment) => sum + Math.round(Number(payment.amount) * 100), 0);
    return { label, value: cents / 100, paymentCount: rows.length };
  });
  const forecastStatus = forecastMonths.some(point => !point.paymentCount) ? 'missing_history' : 'ready';
  const forecast = forecastStatus === 'ready'
    ? Math.round(forecastMonths.reduce((sum, point) => sum + Math.round(point.value * 100), 0) / 3) / 100
    : null;
  return { forecastMonth, forecastMonths, forecastStatus, forecast, basis };
}

export async function loadCollectionForecast(client, month, asOf = today()) {
  // A receipt can settle an older bill or prepay a later one. Billing-period or
  // current receipt-date filters would also lose point-in-time corrections.
  const payments = await readAll(() => client.rpc('forecast_payment_history').select(paymentColumns)
    .order('id'));
  return collectionForecast(payments, month, asOf);
}

const shiftMonth = (month, offset) => {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + offset, 1)).toISOString().slice(0, 7);
};

// Retrospective one-month-ahead evaluation. Never use the target month's
// collections to construct its forecast, or evaluate an incomplete target.
export function forecastValidation(payments, month, asOf = today()) {
  const currentMonth = asOf.slice(0, 7);
  const throughMonth = month < currentMonth ? month : shiftMonth(currentMonth, -1);
  const totals = new Map();
  const actualBoundary = new Date(Date.parse(asOf + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  for (const original of payments) {
    const payment = knownBefore(original, actualBoundary);
    if (!payment) continue;
    const label = receiptMonth(payment);
    if (!/^\d{4}-\d{2}$/.test(label) || label > throughMonth) continue;
    const value = totals.get(label) || { cents: 0, count: 0 };
    value.cents += Math.round(Number(payment.amount) * 100);
    value.count++;
    totals.set(label, value);
  }
  const historyStart = [...totals.keys()].sort()[0] || null;
  const rows = [], skippedMonths = [], inputSnapshots = {};
  let smaErrorCents = 0, benchmarkErrorCents = 0;
  for (let target = historyStart && shiftMonth(historyStart, 3); target && target <= throughMonth; target = shiftMonth(target, 1)) {
    const sourceMonths = [-3, -2, -1].map(offset => shiftMonth(target, offset));
    const source = collectionForecast(payments, target, asOf);
    const missingSources = source.forecastMonths.filter(point => !point.paymentCount).map(point => point.label);
    if (missingSources.length || !totals.has(target)) {
      skippedMonths.push({ month: target, reason: missingSources.length ? 'missing_history' : 'missing_actual', missingSources });
      continue;
    }
    const forecastCents = Math.round(source.forecast * 100);
    const actualCents = totals.get(target).cents;
    const benchmarkCents = Math.round(source.forecastMonths[2].value * 100);
    inputSnapshots[target] = { issuedBefore: target + '-01', actualThrough: asOf,
      receiptStart: target + '-01', receiptEndExclusive: shiftMonth(target, 1) + '-01',
      basis, sources: source.forecastMonths };
    const absoluteError = Math.abs(forecastCents - actualCents);
    const benchmarkAbsoluteError = Math.abs(benchmarkCents - actualCents);
    smaErrorCents += absoluteError;
    benchmarkErrorCents += benchmarkAbsoluteError;
    rows.push({ month: target, sourceMonths, forecast: forecastCents / 100, actual: actualCents / 100,
      absoluteError: absoluteError / 100, benchmark: benchmarkCents / 100, benchmarkAbsoluteError: benchmarkAbsoluteError / 100 });
  }
  return { historyStart, throughMonth, basis, snapshotAsOf: asOf, testedMonths: rows.length, skippedMonths, rows, inputSnapshots,
    smaWape: rows.reduce((sum, row) => sum + row.actual, 0) > 0
      ? Math.round(rows.reduce((sum, row) => sum + row.absoluteError, 0) / rows.reduce((sum, row) => sum + row.actual, 0) * 10000) / 100 : null,
    smaMae: rows.length ? Math.round(smaErrorCents / rows.length) / 100 : null,
    benchmarkMae: rows.length ? Math.round(benchmarkErrorCents / rows.length) / 100 : null };
}

export async function loadForecastReport(client, month, asOf = today()) {
  // One paginated history read serves both the current SMA and all eligible
  // backtests. The selected historical month is the latest permitted target.
  // Do not filter on the current payment_date: a later correction may have
  // changed it, while its previous value still belongs in an earlier snapshot.
  const payments = await readAll(() => client.rpc('forecast_payment_history').select(paymentColumns).order('id'));
  return { ...collectionForecast(payments, month, asOf), forecastValidation: forecastValidation(payments, month, asOf) };
}
