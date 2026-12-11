import { createPortal } from 'react-dom';
import DashboardDialog from '../components/admin/DashboardDialog.jsx';
import CollectionRangeDialog from '../components/admin/CollectionRangeDialog.jsx';
import ForecastCoverageDialog from '../components/admin/ForecastCoverageDialog.jsx';
import useCompactDashboard from '../components/admin/useCompactDashboard.js';
import PageSkeleton from "../components/PageSkeleton.jsx";
import ReportMonthPicker from "../components/ReportMonthPicker.jsx";
import { showFeedback } from "../lib/actionFeedback.js";
import { api } from '../lib/api.js';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSessionState } from "../lib/useSessionState.js";
import { Activity, Building2, Download, TrendingUp, TriangleAlert, Wallet, X } from "lucide-react";
import AdminHeader from "../components/admin/AdminHeader.jsx";
import AdminSidebar from "../components/admin/AdminSidebar.jsx";
import { loadAdminAnalytics } from "../lib/adminAnalytics.js";
import { closeFromBackdrop } from "../lib/dialog.js";
import { money, today } from "../lib/billing.js";
import { useRemoteData } from "../lib/useRemoteData.js";
import { estimateDifference, methodComparison, validationLimits, validationMethod, validationSummary } from '../lib/forecastValidation.js';
import "./AdminAnalyticsPage.css";

const emptyList = [];
const compactMoneyFormatter = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", notation: "compact", maximumFractionDigits: 1 });
const shortPeriodFormatter = new Intl.DateTimeFormat("en-PH", { month: "short", year: "2-digit" });
const longPeriodFormatter = new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric" });
const compactMoney = value => compactMoneyFormatter.format(Number(value || 0));
const periodLabel = value => /^\d{4}-\d{2}$/.test(value)
  ? shortPeriodFormatter.format(new Date(value + "-01T12:00:00")) : value;
const buildingNames = room => (room || "Unassigned").split(", ").map(value => value === "Unassigned" ? value : value.split(" / ")[0]);


const TABLE_PAGE_SIZE = 5;
function TablePagination({ count, page, pageCount, onPageChange, label }) {
  if (count <= TABLE_PAGE_SIZE) return null;
  const first = (page - 1) * TABLE_PAGE_SIZE + 1;
  const last = Math.min(page * TABLE_PAGE_SIZE, count);
  return <nav className="analytics-table-pagination" aria-label={label}>
    <span>Showing {first}–{last} of {count}</span>
    <div>
      <button type="button" onClick={() => onPageChange(page - 1)} disabled={page <= 1}>Previous</button>
      <span aria-live="polite">Page {page} of {pageCount}</span>
      <button type="button" onClick={() => onPageChange(page + 1)} disabled={page >= pageCount}>Next</button>
    </div>
  </nav>;
}

function SectionHeading({ id, icon: Icon, title, subtitle, action }) {
  return <div className="analytics-panel-heading">
    <div className="analytics-heading-left">
      <span className="analytics-section-icon" aria-hidden="true"><Icon size={18} /></span>
      <div><h2 id={id}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
    </div>
    {action}
  </div>;
}

function ComparisonBar({ label, amount, maximum, tone = 'estimated' }) {
  return <div className="forecast-amount-row" role="img" aria-label={label + ': ' + money(amount)}>
    <div><span>{label}</span><strong>{money(amount)}</strong></div>
    <div className="forecast-bar-track" aria-hidden="true"><span className={'forecast-bar-fill ' + tone} style={{ width: (Math.max(0, amount) / maximum * 100) + '%' }}/></div>
  </div>;
}

function DetailedForecastValidation({ validation }) {
  const [page, setPage] = useState(1);
  const rows = [...(validation?.rows || emptyList)].sort((a, b) => b.month.localeCompare(a.month));
  const pageCount = Math.max(1, Math.ceil(rows.length / TABLE_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visible = rows.slice((currentPage - 1) * TABLE_PAGE_SIZE, currentPage * TABLE_PAGE_SIZE);
  const maximum = Math.max(1, ...rows.flatMap(row => [row.forecast, row.actual]));
  const methodMaximum = Math.max(1, validation?.smaMae || 0, validation?.benchmarkMae || 0);
  return <section className="analytics-panel analytics-forecast-validation analytics-grid-narrow" aria-labelledby="forecast-validation-heading">
    <SectionHeading id="forecast-validation-heading" icon={Activity} title="Forecast vs Actual" subtitle="Historical backtesting"/>
    <p className="analytics-muted">{validation?.testedMonths === 1 ? '1 month checked. More history is needed to assess accuracy.' : validationSummary(validation)}</p>
    {validation && <>
      {validation.testedMonths > 1 && <div className="analytics-validation-metrics">
        <div><span>Average difference</span><strong>{validation.smaMae == null ? 'Not available' : money(validation.smaMae)}</strong><small>How far estimates were from actual collections.</small></div>
        <div><span>Months checked</span><strong>{validation.testedMonths}</strong><small>Completed months only.</small></div>
      </div>}
      {rows.length > 0 && <>
        <ol className="forecast-comparisons" aria-label="Monthly forecast comparisons">{visible.map(row => <li key={row.month}><article aria-label={longPeriodFormatter.format(new Date(row.month + '-01T12:00:00'))}>
          <h3>{longPeriodFormatter.format(new Date(row.month + '-01T12:00:00'))}</h3>
          <ComparisonBar label="Estimated" amount={row.forecast} maximum={maximum}/>
          <ComparisonBar label="Actually collected" amount={row.actual} maximum={maximum} tone="actual"/>
          <p className="forecast-difference">{estimateDifference(row)}</p>
          <details className="forecast-sources"><summary>Source months</summary><p>{row.sourceMonths.map(periodLabel).join(', ')}</p>{validation.inputSnapshots?.[row.month] && <><p>{validation.inputSnapshots[row.month].sources.map(point => `${periodLabel(point.label)}: ${money(point.value)}`).join('; ')}</p><p>Inputs before {validation.inputSnapshots[row.month].issuedBefore}; target-month receipts recorded through {validation.inputSnapshots[row.month].actualThrough}.</p></>}</details>
        </article></li>)}</ol>
        <TablePagination count={rows.length} page={currentPage} pageCount={pageCount} onPageChange={setPage} label="Forecast comparison pages"/>
      </>}
      <details className="analytics-disclosure"><summary>Compare forecasting methods</summary>
        <p className="analytics-footnote">Average difference from actual collections. Lower is better. Both methods use the same {validation.testedMonths} checked month{validation.testedMonths === 1 ? '' : 's'}.</p>
        {rows.length > 0 && <div className="forecast-method-bars"><ComparisonBar label="Three-month average" amount={validation.smaMae} maximum={methodMaximum}/><ComparisonBar label="Use previous month" amount={validation.benchmarkMae} maximum={methodMaximum} tone="benchmark"/></div>}
        <p className="analytics-footnote">{methodComparison(validation)}</p>
        {visible.map(row => <p key={row.month} className="analytics-footnote">{periodLabel(row.month)}: previous-month estimate {money(row.benchmark)}; difference {money(row.benchmarkAbsoluteError)}.</p>)}
      </details>
      {validation.skippedMonths.length > 0 && <details className="analytics-disclosure"><summary>{validation.skippedMonths.length} target month{validation.skippedMonths.length === 1 ? '' : 's'} excluded due to missing records</summary><ul className="analytics-validation-skipped">{validation.skippedMonths.map(row => <li key={row.month}>{periodLabel(row.month)}: {row.reason === 'missing_actual' ? 'no actual payment records for the target month' : 'no payment records for ' + row.missingSources.map(periodLabel).join(', ')}</li>)}</ul></details>}
    </>}
    <details className="analytics-disclosure"><summary>Method and limitations</summary><p className="analytics-footnote">{validationMethod}</p><p className="analytics-footnote">{validationLimits}</p>{validation && <p className="analytics-footnote">Completed targets through {longPeriodFormatter.format(new Date(validation.throughMonth + '-01T12:00:00'))}. Average difference is the mean absolute error (MAE), measured in pesos.</p>}</details>
  </section>;
}

function BacktestingDialog({ validation, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    const overflow = document.documentElement.style.overflow;
    dialog.showModal();
    document.documentElement.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.documentElement.style.overflow = overflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(<dialog ref={ref} aria-label="Backtesting report" className="forecast-report-dialog"
    onCancel={event => { event.preventDefault(); onClose(); }}
    onMouseDown={event => closeFromBackdrop(event, onClose)}
    onKeyDown={event => {
      if (event.key !== 'Tab') return;
      const items = [...ref.current.querySelectorAll('button:not(:disabled),summary,[tabindex="0"]')].filter(item => item.getClientRects().length);
      if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items.at(-1).focus(); }
      else if (!event.shiftKey && document.activeElement === items.at(-1)) { event.preventDefault(); items[0].focus(); }
    }}>
    <div className="forecast-report-toolbar"><h2>Backtesting report</h2><button type="button" onClick={onClose} aria-label="Close backtesting report"><X size={20} aria-hidden="true"/></button></div>
    <div className="forecast-report-body"><DetailedForecastValidation validation={validation}/></div>
  </dialog>, document.body);
}

function ForecastValidation({ validation, compact = false }) {
  const [open, setOpen] = useState(false);
  const latest = [...(validation?.rows || emptyList)].sort((a, b) => b.month.localeCompare(a.month))[0];
  const maximum = Math.max(1, latest?.forecast || 0, latest?.actual || 0);
  const count = validation?.testedMonths || 0;
  return <>
    <section className="analytics-panel analytics-forecast-validation analytics-grid-narrow" aria-labelledby="forecast-summary-heading">
      <SectionHeading id="forecast-summary-heading" icon={Activity} title="Forecast vs Actual"/>
      {latest ? <div className="forecast-summary">
        <h3>{longPeriodFormatter.format(new Date(latest.month + '-01T12:00:00'))}</h3>
        <ComparisonBar label="Estimated" amount={latest.forecast} maximum={maximum}/>
        <ComparisonBar label="Actually collected" amount={latest.actual} maximum={maximum} tone="actual"/>
        <p className="forecast-difference" title={estimateDifference(latest)}>{compact ? latest.forecast === latest.actual ? "Estimate matched actual collections." : money(Math.abs(latest.forecast-latest.actual)) + (latest.forecast > latest.actual ? " above" : " below") + " actual collections." : estimateDifference(latest)}</p>
      </div> : <p className="analytics-muted">{validation ? 'Not enough history to compare yet.' : 'Past comparisons are unavailable. Refresh the report to try again.'}</p>}
      {latest && <p className="analytics-footnote">Based on {count} completed month{count === 1 ? '' : 's'}.</p>}
      <button type="button" className="forecast-report-trigger" disabled={!validation} aria-haspopup="dialog" onClick={() => setOpen(true)}>View backtesting report</button>
    </section>
    {open && <BacktestingDialog validation={validation} onClose={() => setOpen(false)}/>}
  </>;
}

function TenantRiskAnalysis({ snapshot }) {
  const [riskPage, setRiskPage] = useState(1);
  const [riskBuilding, setRiskBuilding] = useState("All");
  const repeatLatePayers = snapshot.collectionHealth?.repeatLatePayers || emptyList;
  const buildingOptions = useMemo(() => [...new Set(repeatLatePayers.flatMap(item => buildingNames(item.room)))].sort((a, b) => a.localeCompare(b)), [repeatLatePayers]);
  const filteredRiskTenants = useMemo(() => repeatLatePayers.filter(tenant => riskBuilding === "All" || buildingNames(tenant.room).includes(riskBuilding)), [repeatLatePayers, riskBuilding]);
  const riskPageCount = Math.max(1, Math.ceil(filteredRiskTenants.length / TABLE_PAGE_SIZE));
  const currentRiskPage = Math.min(riskPage, riskPageCount);
  const visibleRiskTenants = filteredRiskTenants.slice((currentRiskPage - 1) * TABLE_PAGE_SIZE, currentRiskPage * TABLE_PAGE_SIZE);
  return (<section className="analytics-panel analytics-tenant-analysis analytics-risk-analysis analytics-grid-wide" aria-labelledby="tenant-risk-heading">
        <SectionHeading
          id="tenant-risk-heading"
          icon={TriangleAlert}
          title="Tenant payment risk"
          subtitle={`Top 10 · 2+ late bills in the last 6 months · ${filteredRiskTenants.length} shown`}
          action={<div className="analytics-table-actions"><label>Building<select aria-label="Filter tenant payment risk by building" value={riskBuilding} onChange={event => setRiskBuilding(event.target.value)}><option value="All">All buildings</option>{buildingOptions.map(building => <option key={building} value={building}>{building}</option>)}</select></label></div>}
        />
        <div className="analytics-table-scroll analytics-table-compact analytics-desktop-table" role="region" aria-label="Tenant payment risk table" tabIndex={0}><table><caption className="sr-only">Tenants with at least two late bills in the last six months</caption><thead><tr><th>Tenant / Room</th><th className="analytics-numeric">Late bills (6 months)</th><th className="analytics-numeric">Current overdue balance</th><th>Risk status</th><th>Suggested follow-up</th></tr></thead>
          <tbody>{visibleRiskTenants.map(tenant => <tr key={tenant.tenantId}><td>{tenant.name}<p className="analytics-muted">{tenant.room}</p></td><td className="analytics-numeric">{tenant.lateBillCount}</td><td className={Number(tenant.overdueBalance) ? "analytics-balance analytics-numeric" : "analytics-numeric"}>{money(tenant.overdueBalance)}</td><td><span className="analytics-risk-badge">At risk</span></td><td>{Number(tenant.overdueBalance) ? "Discuss overdue balance" : "Monitor next due date"}</td></tr>)}
            {!filteredRiskTenants.length && <tr><td colSpan={5}>{riskBuilding === "All" ? "No tenants meet the repeated late-payment rule for this period." : "No matching tenant appears in the top 10 for this building."}</td></tr>}
          </tbody>
        </table></div>
        <ul className="analytics-mobile-list" aria-label="Tenant payment risk">
          {visibleRiskTenants.map(tenant => <li key={tenant.tenantId} className="analytics-mobile-card">
            <div className="analytics-mobile-card-head">
              <div className="min-w-0"><p className="analytics-mobile-card-title">{tenant.name}</p><p className="analytics-mobile-card-subtitle">{tenant.room}</p></div>
              <span className="analytics-risk-badge">At risk</span>
            </div>
            <dl className="analytics-mobile-card-fields">
              <div><dt>Late bills (6 months)</dt><dd>{tenant.lateBillCount}</dd></div>
              <div><dt>Current overdue balance</dt><dd className={Number(tenant.overdueBalance) ? "analytics-balance" : ""}>{money(tenant.overdueBalance)}</dd></div>
              <div className="analytics-mobile-card-wide"><dt>Suggested follow-up</dt><dd>{Number(tenant.overdueBalance) ? "Discuss overdue balance" : "Monitor next due date"}</dd></div>
            </dl>
          </li>)}
          {!filteredRiskTenants.length && <li className="analytics-mobile-empty">{riskBuilding === "All" ? "No tenants meet the repeated late-payment rule for this period." : "No matching tenant appears in the top 10 for this building."}</li>}
        </ul>
        <TablePagination count={filteredRiskTenants.length} page={currentRiskPage} pageCount={riskPageCount} onPageChange={setRiskPage} label="Tenant payment risk pages" />
        <p className="analytics-footnote">At risk means at least two bills were paid after their due date or remain overdue in the six-month window.</p>
      </section>);
}

function CollectionsForecast({ data, month, compact = false }) {
  const { forecast, forecastMonths } = data;
  const [detailsOpen, setDetailsOpen] = useState(false);
  const forecastMax = Math.max(1, ...forecastMonths.map(point => Number(point.value || 0)));
  const forecastLabel = longPeriodFormatter.format(new Date(`${data.forecastMonth || month}-01T12:00:00`));

  return <>
      <section className="analytics-panel analytics-forecast analytics-grid-narrow" aria-labelledby="forecast-heading">
        <SectionHeading id="forecast-heading" icon={TrendingUp} title="Estimated Collections" subtitle={forecastLabel} />
        <div className="analytics-forecast-value">
          <p className="analytics-eyebrow">EXPECTED COLLECTIONS</p>
          <p className={"analytics-forecast-number" + (forecast === null ? " analytics-forecast-number--muted" : "")} aria-live="polite">{forecast === null ? "Not enough history" : money(forecast)}</p>
          <p className="analytics-muted">{forecastLabel}</p>
        </div>
        {!compact && <p className="analytics-footnote">Based on cash receipts dated in the previous three completed calendar months, regardless of the bill month. Only receipts recorded before the target month began are included. Later corrections are reversed for those inputs.</p>}
        <div className="analytics-forecast-months forecast-exact-months" aria-label="Monthly collections used in the forecast">
          {forecastMonths.map(point => <div className="analytics-forecast-month" key={point.label}>
            <span>{periodLabel(point.label)}</span>
            <div className="analytics-forecast-track"><i style={{ width: (Number(point.value || 0) ? Number(point.value) / forecastMax * 100 : 0) + "%" }} /></div>
            <strong>{money(point.value)}</strong>
          </div>)}
        </div>
        {compact ? <button type="button" className="analytics-detail-button" onClick={() => setDetailsOpen(true)}>How this is calculated</button> : <> <details className="analytics-disclosure forecast-calculation"><summary>How this is calculated</summary><p className="analytics-footnote">{forecast === null ? 'Each source month needs recorded payments or a confirmed zero known before the target month began. Missing records are not treated as zero.' : '(' + forecastMonths.map(point => money(point.value)).join(' + ') + ') ÷ 3 = ' + money(forecast)}</p></details>
        <p className="analytics-footnote">This estimate may differ from actual collections.</p> </>}
      </section>
    {detailsOpen && <DashboardDialog title="Collection forecast details" onClose={() => setDetailsOpen(false)}><div className="space-y-4 text-sm leading-6 text-slate-600"><p>Based on cash receipts dated in the previous three completed calendar months, regardless of the bill month. Only receipts recorded before the target month began are included. Later corrections are reversed for those inputs.</p><p>{forecast === null ? "Each source month needs recorded payments or a confirmed zero known before the target month began. Missing records are not treated as zero." : "(" + forecastMonths.map(point => money(point.value)).join(" + ") + ") \u00f7 3 = " + money(forecast)}</p><ul>{forecastMonths.map(point => <li key={point.label}>{periodLabel(point.label)}: {money(point.value)}</li>)}</ul><p>This estimate may differ from actual collections.</p></div></DashboardDialog>}
  </>;
}

const AnalyticsReport = memo(function AnalyticsReport({ data, month, period, compact = false }) {
  const { snapshot, series } = data;
  const comparisonCeiling = Math.max(1, ...series.flatMap(point => [point.billed, point.value]));


  return <>
    <div className="analytics-report-grid">
      <div className="analytics-report-column">
      <section className="analytics-panel analytics-revenue analytics-grid-wide" aria-labelledby="revenue-heading">
        <SectionHeading
          id="revenue-heading"
          icon={Wallet}
          title="Revenue trend"
          subtitle={`${period} billed vs. collected · through ${snapshot.cutoff}`}
          action={<div className="analytics-chart-legend" aria-label="Chart legend"><span><i className="analytics-key analytics-key-billed" />Billed</span><span><i className="analytics-key analytics-key-collected" />Collected</span></div>}
        />
        <div className="analytics-chart-scroll"><div className="analytics-chart">
          <div className="analytics-axis" aria-hidden="true">{[1, .75, .5, .25, 0].map(tick => <span key={tick} title={money(comparisonCeiling * tick)}>{compact ? compactMoney(comparisonCeiling * tick) : money(comparisonCeiling * tick)}</span>)}</div>
          <div className="analytics-plot">
            <div className="analytics-gridlines" aria-hidden="true">{[0, 1, 2, 3, 4].map(line => <span key={line} />)}</div>
            {series.map(point => <div className="analytics-column" key={point.label}>
              <div className="analytics-bar-space analytics-bar-group" role="img" aria-label={`${point.label}: billed ${money(point.billed)}, collected ${money(point.value)}`}>
                <div className="analytics-bar analytics-bar-billed" style={{ height: point.billed / comparisonCeiling * 100 + "%" }} title={"Billed: " + money(point.billed)} />
                <div className="analytics-bar analytics-bar-collected" style={{ height: point.value / comparisonCeiling * 100 + "%" }} title={"Collected: " + money(point.value)} />
              </div>
              <span className="analytics-bar-value"><span className="analytics-chart-amount-full">{money(point.value)}</span><span className="analytics-chart-amount-compact">{compactMoney(point.value)}</span></span>
              <span className="analytics-bar-label">{periodLabel(point.label)}</span>
            </div>)}
          </div>
        </div></div>
        <p className="analytics-footnote" title="Bills use billing periods; collections use payment dates and may settle older bills. Zero means no saved payments for that period.">{compact ? "Billed by bill month; collected by payment date." : "Bills use billing periods; collections use payment dates and may settle older bills. Zero means no saved payments for that period."}</p>
      </section>
      {compact ? <CompactTenantRisk snapshot={snapshot}/> : <TenantRiskAnalysis snapshot={snapshot}/>}
      <section className="analytics-panel analytics-room analytics-grid-wide" aria-labelledby="room-availability-heading">
        <SectionHeading id="room-availability-heading" icon={Building2} title="Vacancy and potential revenue" subtitle="Current availability · independent of the selected report period" />
        <div className="analytics-vacancy-analysis">
          <div className="analytics-vacancy-chart">
            <div className="analytics-donut" style={{ background: `conic-gradient(#2563eb ${Math.max(0, Math.min(100, Number(snapshot.occupancy || 0)))}%, #e2e8f0 0)` }} role="img" aria-label={`${Number(snapshot.occupancy || 0).toFixed(1)} percent of rooms occupied`}>
              <div><strong>{Number(snapshot.occupancy || 0).toFixed(1)}%</strong><span>occupied</span></div>
            </div>
            <div className="analytics-vacancy-legend"><span><i />Occupied</span><span><i />Not occupied</span></div>
          </div>
          <div><p className="analytics-eyebrow">POTENTIAL MONTHLY RENT</p><strong className="analytics-vacancy-amount">{money(snapshot.vacancyGap)}</strong><p className="analytics-muted">Rental opportunity from {snapshot.available} available {snapshot.available === 1 ? "room" : "rooms"}</p></div>
        </div>
        <p className="analytics-footnote analytics-vacancy-explanation" title="Potential rent assumes available rooms are occupied for a full month. Reserved and maintenance rooms are excluded from this estimate.">{compact ? "Full-month rent from available rooms only." : "Potential rent assumes available rooms are occupied for a full month. Reserved and maintenance rooms are excluded from this estimate."}</p>
      </section>
      </div>
      <div className="analytics-report-column">
      <CollectionsForecast data={data} month={month} compact={compact}/>
      <ForecastValidation compact={compact} validation={data.forecastValidation}/>

      </div>
    </div>
  </>;
});

export default function AdminAnalyticsPage({ onNavigate, onLogout }) {
  const compact = useCompactDashboard();
  const [requestedMonth, setMonth] = useSessionState("admin-analytics-month",today().slice(0, 7));
  const [period, setPeriod] = useSessionState("admin-analytics-period","Monthly");
  const [exporting,setExporting]=useState(false);
  const [confirmExport,setConfirmExport]=useState(false);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [coverageOpen, setCoverageOpen] = useState(false);
  const loader = useCallback(client => loadAdminAnalytics(client, requestedMonth, period), [requestedMonth, period]);
  const { data, error, loading, reload } = useRemoteData(loader,{keepPrevious:true});
  const month = data?.reportMonth || requestedMonth;
  const exportReport = async () => {
    if (!data||exporting) return;
    setConfirmExport(false);
    setExporting(true);
    try {
      const report = await api.get("/analytics?" + new URLSearchParams({ month, period, export: "pdf" }));
      const { generateAnalyticsPdf } = await import("../lib/analyticsPdf.js");
      const exportMonth = report.reportMonth || month;
      const pdf = generateAnalyticsPdf(report, exportMonth, period);
      const url = URL.createObjectURL(new Blob([pdf], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `collections-${period.toLowerCase()}-${exportMonth}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showFeedback("PDF report downloaded.", "success");
    } catch (error) {
      showFeedback(error.message, "error");
    } finally {
      setExporting(false);
    }
  };

  return <main className={"admin-analytics " + (compact ? "analytics-compact " : "") + "flex min-h-screen bg-[#f6f9fd]"}>
    <AdminSidebar activePage="Analytics & Reports" onNavigate={onNavigate} />
    <div className="analytics-main min-w-0 flex-1"><AdminHeader onLogout={onLogout} />
      <div className="analytics-page">
        <header className="analytics-heading"><div><p className="analytics-eyebrow">PROPERTY PERFORMANCE</p><h1>Analytics &amp; Reports</h1><p className="analytics-muted" role={compact && error ? "alert" : undefined} aria-live={compact ? "polite" : undefined} title={compact && error ? error : undefined}>{compact && loading ? "Updating analytics..." : compact && error ? "Unable to refresh. Showing saved report figures." : compact && exporting ? "Preparing your PDF download..." : "Revenue trends, forecasts, payment risk, and vacancy analysis."}{compact && error && <button type="button" onClick={reload} className="ml-2 underline">Retry</button>}</p></div></header>
        <div className="analytics-toolbar">
          <div className="analytics-segments" aria-label="Revenue grouping">{["Monthly", "Quarterly", "Yearly"].map(item => <button key={item} type="button" aria-pressed={period === item} onClick={() => setPeriod(item)}>{item}</button>)}</div>
          <div className="analytics-toolbar-right">
            <div className="analytics-controls">
              <ReportMonthPicker label="Report ending month" months={data?.availableMonths || []} value={month} onChange={setMonth}/>
              <details className="relative"><summary className="cursor-pointer rounded-lg border bg-white px-3 py-2 text-sm">More report options</summary><div className="absolute right-0 z-30 mt-2 w-56 rounded-xl border bg-white p-2 shadow-lg"><button type="button" onClick={() => setRangeOpen(true)} className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-blue-50">Date-range collections</button><button type="button" onClick={() => setCoverageOpen(true)} className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-blue-50">Confirm zero month</button></div></details>
              <button type="button" className="analytics-refresh" disabled={loading} onClick={reload}>Refresh</button>
              <button type="button" disabled={!data?.availableMonths?.length||loading||exporting} className="analytics-export disabled:opacity-50" onClick={() => setConfirmExport(true)}><Download size={16} />{exporting?'Preparing PDF...':'Export PDF'}</button>
            </div>
            {data && <p className="analytics-updated">Updated {new Date(data.loadedAt).toLocaleString("en-PH")}</p>}
          </div>
        </div>
        {loading&&!data ? <PageSkeleton variant={compact ? "table" : "analytics"} label="Loading analytics..."/> : error&&!data ? <p role="alert" title={error} className="text-rose-700">{compact ? "Unable to load analytics." : error} <button onClick={reload} className="underline">Retry</button></p> : <>{!compact && <div className="analytics-live-status" aria-live="polite">{loading&&<p role="status" className="mb-3 text-sm text-blue-700">Updating analytics while keeping the current report visible…</p>}{error&&<p role="alert" className="mb-3 text-sm text-rose-700">{error} <button onClick={reload} className="underline">Retry</button></p>}{exporting&&<p role="status" className="mb-3 text-sm text-blue-700">Preparing your PDF download…</p>}</div>}<AnalyticsReport compact={compact} data={data} month={month} period={period} onNavigate={onNavigate} /></>}
      </div>
    </div>
    {rangeOpen && <CollectionRangeDialog onClose={() => setRangeOpen(false)} />}
    {coverageOpen && <ForecastCoverageDialog onClose={() => setCoverageOpen(false)} onSaved={() => { setCoverageOpen(false); reload(); }} />}
    {confirmExport && <div onMouseDown={event=>closeFromBackdrop(event,()=>setConfirmExport(false),exporting)} className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/45 p-4">
      <section role="alertdialog" aria-modal="true" aria-labelledby="confirm-pdf-title" aria-describedby="confirm-pdf-description" className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
        <h2 id="confirm-pdf-title" className="text-lg font-bold text-slate-900">Download analytics PDF?</h2>
        <p id="confirm-pdf-description" className="mt-2 text-sm leading-6 text-slate-600">A formatted A4 report for the {period.toLowerCase()} period ending {month} will be generated and downloaded to your device.</p>
        <div className="analytics-confirm-actions mt-6 flex justify-end gap-3"><button type="button" onClick={() => setConfirmExport(false)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700">Cancel</button><button type="button" onClick={exportReport} className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white">Download PDF</button></div>
      </section>
    </div>}
  </main>;
}

function CompactTenantRisk({ snapshot }) {
  const [open, setOpen] = useState(false);
  const tenants = snapshot.collectionHealth?.repeatLatePayers || emptyList;
  return <>
    <section className="analytics-panel analytics-risk-summary" aria-label="Tenant payment risk">
      <SectionHeading id="compact-risk-heading" icon={TriangleAlert} title="Tenant payment risk" action={<button type="button" className="analytics-detail-link" onClick={() => setOpen(true)}>View all</button>}/>
      <table className="analytics-risk-preview"><caption className="sr-only">Top three tenants with repeated late bills</caption><thead><tr><th>Tenant / Room</th><th>Late bills</th><th>Overdue</th></tr></thead><tbody>{tenants.slice(0,3).map(tenant => <tr key={tenant.tenantId}><th scope="row"><span title={tenant.name}>{tenant.name}</span><small title={tenant.room}>{tenant.room}</small></th><td>{tenant.lateBillCount}</td><td>{money(tenant.overdueBalance)}</td></tr>)}{!tenants.length && <tr><td colSpan={3}>No tenants meet the repeated late-payment rule.</td></tr>}</tbody></table>
      <p className="analytics-footnote">At least two late bills in the last six months.</p>
    </section>
    {open && <DashboardDialog title="Tenant payment risk details" wide onClose={() => setOpen(false)}><div className="analytics-risk-dialog"><TenantRiskAnalysis snapshot={snapshot}/></div></DashboardDialog>}
  </>;
}
