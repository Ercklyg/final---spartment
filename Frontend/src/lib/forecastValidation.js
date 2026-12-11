import { money } from './billing.js';

export const validationMethod = 'Payments count in their calendar receipt month, including payments for older or later bills. Each historical estimate uses only receipts entered before the target month started, with later corrections reversed for its inputs. SMA averages the preceding three receipt-month totals; the benchmark uses the previous receipt month under the same cutoff. Actuals contain receipts dated within the completed target month, as recorded through the stated evaluation snapshot. Both methods use identical targets; lower MAE is better.';
export const validationLimits = 'Actuals are grouped by payment date within the target month and reconstructed through the evaluation snapshot. Late-entered receipts can restate actuals, but cannot change earlier forecast inputs. These are reconstructed estimates, not saved predictions issued in the past. Missing months are excluded unless a zero-receipt month was explicitly confirmed before issue. Imported records entered after issue cannot establish historical knowledge. These records have not been independently verified by this report.';

export function validationSummary(validation) {
  if (!validation) return 'Past comparisons are unavailable. Refresh the report to load the latest results.';
  const count = validation.testedMonths;
  if (!count) return 'Not enough history to compare yet. We need three completed source months with verified history and one completed target month to check actual collections.';
  if (count === 1) return 'Only one month has been checked. More history is needed to judge performance.';
  return `Across ${count} months checked, estimates differed from actual collections by an average of ${money(validation.smaMae)}. These results describe only the months checked, not future accuracy.`;
}

export function estimateDifference(row) {
  if (row.forecast === row.actual) return 'The estimate matched actual collections.';
  return `The estimate was ${money(row.absoluteError)} ${row.forecast < row.actual ? 'below' : 'above'} actual collections.`;
}

export function methodComparison(validation) {
  if (!validation?.testedMonths) return 'Both methods need the same completed months before they can be compared.';
  if (validation.smaMae === validation.benchmarkMae) return 'Both methods had the same average difference in the months checked.';
  return `${validation.smaMae < validation.benchmarkMae ? 'The three-month average' : 'Using the previous month'} was closer to actual collections on average in the months checked.`;
}
