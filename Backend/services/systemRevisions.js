import * as validate from './validation.js';
import { HttpError } from '../middleware/errors.js';
import { readAll } from '../models/readAll.js';
import { today } from '../models/billing.js';

export async function revisionRpc(db, name, args) {
  const { data, error } = await db.rpc(name, args);
  if (error) {
    const messages = ['Bill changed. Refresh before adjusting', 'Lease changed. Refresh before renewing',
      'Room status changed. Refresh before retrying', 'Adjusted bill cannot be less than payments already recorded',
      'Change at least one amount', 'Room has an active lease', 'Renewal must extend the lease to today or a later date',
      'Month has payment records; it cannot be confirmed as zero'];
    const message = messages.find(value => error.message === value);
    throw new HttpError(error.code === '23505' || message?.includes('changed.') ? 409 : 400,
      message || 'Unable to save this change. Refresh the record and check the values.');
  }
  return data;
}

export const adjustBill = req => {
  const body = validate.object(req.body), expected = validate.object(body.expected, 'Original bill');
  const amounts = source => Object.fromEntries(['rent_amount', 'electricity_amount', 'water_amount']
    .map(key => [key, validate.amount(source[key], key.replaceAll('_', ' '), 0)]));
  const revised = amounts(body), original = amounts(expected);
  return revisionRpc(req.db, 'adjust_bill', {
    p_id: validate.uuid(body.id), p_bill: validate.uuid(req.params.id, 'bill ID'),
    p_rent: revised.rent_amount, p_electricity: revised.electricity_amount, p_water: revised.water_amount,
    p_reason: validate.text(body.reason, 'adjustment reason', 500), p_expected: original,
  });
};

export const adjustmentHistory = req => readAll(() => req.db.from('bill_adjustments')
  .select('id,bill_id,performed_by,reason,previous_values,revised_values,created_at')
  .eq('bill_id', validate.uuid(req.params.id, 'bill ID')).order('created_at', { ascending: false }).order('id'));

export const renewLease = req => {
  const body = validate.object(req.body);
  return revisionRpc(req.db, 'renew_lease', {
    p_id: validate.uuid(body.id), p_tenant: validate.uuid(req.params.id, 'tenant ID'),
    p_lease: validate.uuid(body.leaseId, 'lease ID'), p_end: validate.date(body.end, 'new lease end'),
    p_expected_end: validate.date(body.expectedEnd, 'previous lease end', true),
    p_reason: validate.text(body.reason, 'renewal reason', 500),
  });
};

export const setRoomStatus = req => {
  const body = validate.object(req.body);
  return revisionRpc(req.db, 'set_room_status', {
    p_room: validate.uuid(req.params.id, 'room ID'),
    p_status: validate.choice(body.status, ['available', 'reserved', 'maintenance'], 'room status'),
    p_expected: validate.choice(body.expected, ['available', 'reserved', 'maintenance', 'occupied'], 'previous room status'),
  });
};

export const confirmZeroMonth = req => {
  const body = validate.object(req.body);
  return revisionRpc(req.db, 'confirm_zero_collection_month', {
    p_month: validate.date(body.month, 'month start'), p_reason: validate.text(body.reason, 'verification reason', 500),
  });
};

// Receipt totals use payment dates. Charges use bill periods. This report
// deliberately has no forecast or historical occupancy estimate.
export async function collectionRange(req) {
  const from = validate.date(req.query.from, 'start date'), to = validate.date(req.query.to, 'end date');
  if (from > to || to > today()) throw new HttpError(400, 'Select an ordered date range ending today or earlier.');
  const payments = await readAll(() => req.db.from('payments')
    .select('id,bill_id,amount,payment_date,reference_note,bills(billing_period,bill_type,leases(tenant_id,profiles(full_name),rooms(room_number,buildings(name))))')
    .gte('payment_date', from).lte('payment_date', to).order('payment_date').order('id'));
  return { from, to, payments, count: payments.length,
    collected: payments.reduce((sum, payment) => sum + Math.round(Number(payment.amount) * 100), 0) / 100,
    loadedAt: new Date().toISOString() };
}
