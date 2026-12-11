import test from 'node:test';
import assert from 'node:assert/strict';
import { collectionForecast, forecastValidation, loadForecastReport } from './collectionForecast.js';

const row = (date, amount, bill = date, extra = {}) => ({ amount, payment_date: date,
  billing_period: bill, recorded_at: date + 'T02:00:00Z', revisions: [], ...extra });
const history = [row('2026-08-10', 100), row('2026-09-10', 200), row('2026-10-10', 300)];

test('cash sources count older-bill receipts and prepayments by their receipt dates', () => {
  const result = collectionForecast([...history,
    row('2026-09-20', 60, '2026-01-01'), row('2026-10-20', 90, '2027-01-01'),
  ], '2026-11', '2026-12-10');
  assert.equal(result.basis, 'receipt_month');
  assert.deepEqual(result.forecastMonths.map(p => p.value), [100, 260, 390]);
  assert.equal(result.forecast, 250);
});

test('cash actuals and benchmark use the same calendar basis, with a separately dated snapshot', () => {
  const result = forecastValidation([...history,
    row('2026-11-15', 400, '2026-08-01'), row('2026-12-02', 500, '2026-11-01'),
    row('2026-11-30', 50, '2026-09-01', { recorded_at: '2026-12-10T02:00:00Z' }),
  ], '2026-11', '2026-12-10');
  assert.deepEqual(result.rows[0], { month: '2026-11', sourceMonths: ['2026-08','2026-09','2026-10'],
    forecast: 200, actual: 450, absoluteError: 250, benchmark: 300, benchmarkAbsoluteError: 150 });
  assert.equal(result.inputSnapshots['2026-11'].receiptEndExclusive, '2026-12-01');
  assert.equal(result.snapshotAsOf, '2026-12-10');
  assert.equal(result.smaWape, 55.56);
});

test('rewind the receipt date before choosing a source month; later entries cannot rewrite inputs', () => {
  const corrected = row('2026-11-15', 900, '2026-10-01', {
    recorded_at: '2026-10-15T02:00:00Z', revisions: [{ created_at: '2026-11-20T02:00:00Z',
      previous_values: { amount: 30, payment_date: '2026-09-15' } }],
  });
  const result = collectionForecast([...history, corrected,
    row('2026-09-12', 9000, '2026-09-01', { recorded_at: '2026-12-10T00:00:00Z' }),
  ], '2026-11', '2026-12-10');
  assert.deepEqual(result.forecastMonths.map(p => p.value), [100, 230, 300]);
  assert.equal(result.forecast, 210);
});

test('billing periods cannot substitute for missing receipt dates', () => {
  assert.equal(collectionForecast(history.map(({payment_date, ...rest}) => rest), '2026-11', '2026-12-10').forecast, null);
});

test('history loaders retain all bill periods so older receipts and corrected dates are not lost', async () => {
  const query = { select() { return this; }, order() { return this; },
    async range(offset) { return { data: offset ? [] : [...history, row('2026-11-15', 450, '2026-01-01')] }; } };
  const result = await loadForecastReport({rpc: () => query}, '2026-11', '2026-12-10');
  assert.equal(result.forecast, 200);assert.equal(result.forecastValidation.rows[0].actual, 450);
});
