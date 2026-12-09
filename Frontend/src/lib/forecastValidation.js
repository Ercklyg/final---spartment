import { money } from './billing.js';

export const validationMethod = 'Payments count toward the month of the bill being paid. Each historical estimate uses only receipts entered before the target month started, with later corrections reversed for its inputs. SMA averages the preceding three bill-month totals; the benchmark uses the previous bill month under the same cutoff. Actual totals include later receipts through the stated evaluation date. Both methods use identical targets; lower MAE is better.';
export const validationLimits = 'Retrospective actual totals use currently recorded payments grouped by bill month, reconstructed through the evaluation cutoff. Inputs use their earlier issue-date cutoff. These are reconstructed estimates, not saved predictions issued in the past. Missing-payment months are excluded unless a zero month was explicitly confirmed before issue. Imported records entered after issue cannot establish historical knowledge. These records have not been independently verified by this report.';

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
