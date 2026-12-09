import test from 'node:test';
import assert from 'node:assert/strict';
import { collectionForecast, forecastValidation } from './collectionForecast.js';

const history = [7, 8, 9, 10].map((month, i) => ({
  billing_period: `2026-${String(month).padStart(2, '0')}-01`,
  payment_date: `2026-${String(month).padStart(2, '0')}-15`,
  recorded_at: `2026-${String(month).padStart(2, '0')}-15T02:00:00Z`,
  amount: [300, 600, 900, 1200][i], revisions: [],
}));

test('R48: a late receipt cannot change an estimate issued before that receipt', () => {
  const late = { ...history[2], amount: 9000, payment_date: '2026-10-02', recorded_at: '2026-10-02T02:00:00Z' };
  assert.equal(collectionForecast([...history, late], '2026-10', '2026-12-09').forecast, 600);
});

test('R48: backdated entries recorded after issue date cannot leak into a historical forecast', () => {
  const imported = { ...history[2], amount: 9000, recorded_at: '2026-11-01T02:00:00Z' };
  assert.equal(collectionForecast([...history, imported], '2026-10', '2026-12-09').forecast, 600);
});

test('R49: historical source amounts use the value before a later correction', () => {
  const corrected = { ...history[2], amount: 9999, revisions: [{
    created_at: '2026-10-10T02:00:00Z',
    previous_values: { amount: 900, payment_date: '2026-09-15', reference_note: '' },
  }] };
  assert.equal(collectionForecast([...history.slice(0, 2), corrected], '2026-10', '2026-12-09').forecast, 600);
});

test('R42: explicit confirmed zero history is usable; an absent month is unknown', () => {
  const zero = { ...history[1], amount: 0, is_coverage: true };
  assert.equal(collectionForecast([history[0], zero, history[2]], '2026-10', '2026-12-09').forecast, 400);
  assert.equal(collectionForecast([history[0], history[2]], '2026-10', '2026-12-09').forecast, null);
});

test('R44 R45 R48: each backtest freezes its own inputs, not just its target month', () => {
  const late = { ...history[2], amount: 9000, payment_date: '2026-10-02', recorded_at: '2026-10-02T02:00:00Z' };
  const result = forecastValidation([...history, late], '2026-11', '2026-12-09');
  assert.equal(result.rows[0].forecast, 600);
  assert.equal(result.rows[0].benchmark, 900);
});
