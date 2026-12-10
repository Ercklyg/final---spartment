import { encodePdf } from './analyticsPdf.js';

const safe = value => String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '?');
const escape = value => safe(value).replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
const amount = value => Number(value).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function generateCollectionRangePdf(data) {
  const lines = [
    'SPARTMENT - COLLECTIONS BY PAYMENT DATE', `${data.from} to ${data.to} (inclusive, Asia/Manila)`,
    `Receipts: ${data.count}. Total collected: PHP ${amount(data.collected)}`,
    `Snapshot: ${data.loadedAt}`, 'Payments may settle bills from other months. Confidential.', '',
  ];
  for (const payment of data.payments) {
    const bill = payment.bills;
    const name = safe(bill?.leases?.profiles?.full_name || 'Unknown tenant');
    lines.push(`${payment.payment_date}  PHP ${amount(payment.amount)}  Bill: ${bill?.billing_period?.slice(0, 7) || '-'}`);
    for (let i = 0; i < name.length; i += 85) lines.push(name.slice(i, i + 85));
    lines.push(`Payment ID: ${payment.id}`, '');
  }
  if (!data.payments.length) lines.push('No payments in this range.');
  const pages = [];
  for (let offset = 0; offset < lines.length; offset += 52) {
    const content = lines.slice(offset, offset + 52).map((line, i) => `BT /F1 9 Tf 1 0 0 1 42 ${790 - i * 14} Tm (${escape(line)}) Tj ET`);
    content.push(`BT /F1 8 Tf 1 0 0 1 42 25 Tm (Page ${pages.length + 1}) Tj ET`);
    pages.push(content.join('\n'));
  }
  return encodePdf(pages);
}
