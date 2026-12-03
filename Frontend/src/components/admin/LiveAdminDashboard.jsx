import useCompactDashboard from './useCompactDashboard.js';
import PageSkeleton from "../PageSkeleton.jsx";
import { useCallback, useEffect, useRef, useState } from 'react';
import { loadAdminDashboard } from '../../lib/adminAnalytics.js';
import { today } from '../../lib/billing.js';
import { useRemoteData } from '../../lib/useRemoteData.js';
import { api } from '../../lib/api.js';
import { getRecommendationPreview, saveRecommendationPreview } from '../../lib/aiRecommendations.js';
import AdminHero from './AdminHero.jsx';
import AdminAttention from './AdminAttention.jsx';
import AdminNotifications from './AdminNotifications.jsx';
import AdminMetrics from './AdminMetrics.jsx';
import SmartRecommendations from './SmartRecommendations.jsx';

export default function LiveAdminDashboard({ onNavigate }) {
  const compact = useCompactDashboard();
  const [requestedMonth, setMonth] = useState(today().slice(0, 7));
  const loader = useCallback(client => loadAdminDashboard(client, requestedMonth), [requestedMonth]);
  const { data, error, loading, reload } = useRemoteData(loader);
  const month = data?.reportMonth || requestedMonth;
  const [ai, setAi] = useState(() => ({ ...getRecommendationPreview(month), month, loading: true, error: '' }));
  const aiRequest = useRef(null);
  const handleMonthChange = useCallback(value => {
    setMonth(value);
    setAi({ ...getRecommendationPreview(value), month: value, loading: true, error: '' });
  }, []);
  const fetchAi = useCallback(async (force = false) => {
    aiRequest.current?.abort();
    const controller = new AbortController();
    aiRequest.current = controller;
    setAi(prev => ({ ...(prev.month === month ? prev : getRecommendationPreview(month)), month, loading: true, error: '' }));
    try {
      // Two bounded 15-second model attempts, plus report and storage work.
      const load = fresh => api.post('/analytics/recommendations', { month, period: 'Monthly', force: fresh }, { signal: controller.signal, silent: true, timeoutMs: 40000 });
      const show = (result, loading) => {
        if (controller.signal.aborted) return;
        saveRecommendationPreview(month, result);
        setAi({ ...result, month, loading, error: '' });
      };
      const result = await load(force);
      show(result, !force && !result.fallback && Boolean(result.refreshRecommended));
      if (!force && !result.fallback && result.refreshRecommended && !controller.signal.aborted) {
        show(await load(true), false);
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setAi(prev => {
        const saved = prev.month === month ? prev : getRecommendationPreview(month) || {};
        return { ...saved, month, loading: false, stale: true, fallback: true, reason: 'unavailable',
          source: saved.items?.length ? 'cache' : 'none', refreshRecommended: false, failureCode: error.code || 'ai_unavailable', error: '' };
      });
    }
  }, [month]);
  useEffect(() => {
    // Start alongside analytics, rather than waiting for it and then fetching
    // the same report a second time before even checking saved insights.
    let disposed = false;
    queueMicrotask(() => { if (!disposed) void fetchAi(); });
    return () => { disposed = true; aiRequest.current?.abort(); };
  }, [fetchAi]);
  const shownAi = ai.month === month ? ai : { items: [], loading: true };
  return <>
    <AdminHero compact={compact} updatedAt={data?.loadedAt} loading={loading} onRefresh={reload} selectedMonth={month} availableMonths={data?.availableMonths || []} onMonthChange={handleMonthChange} />
    {data && !data.availableMonths?.length && <p role="status" className="dashboard-empty-note mb-4 text-sm text-slate-500">No recorded bills or payments yet. Reporting months become available when financial records are saved.</p>}
    {loading && !data ? <PageSkeleton variant={compact ? "table" : "dashboard"} label="Loading dashboard..."/>
      : error && !data ? <p role="alert" title={error} className="py-5 text-rose-700">{compact ? "Unable to load the dashboard." : error} <button onClick={reload} className="underline">Retry</button></p>
        : <div className={compact ? "dashboard-overview" : "space-y-4 sm:space-y-5"} aria-busy={loading}>
          {error && <p role="alert" title={error} className="text-sm text-rose-700">{compact ? "Refresh failed. Showing saved dashboard figures." : error + " Showing the last loaded dashboard."}</p>}
          <AdminMetrics compact={compact} snapshot={data.snapshot} onNavigate={onNavigate} />
          <AdminAttention compact={compact} snapshot={data.snapshot} onNavigate={onNavigate} />
          <AdminNotifications compact={compact} key={data.loadedAt} />
          <SmartRecommendations compact={compact} onNavigate={onNavigate} reportMonth={month} aiItems={shownAi.items} aiLoading={shownAi.loading} aiError={shownAi.error} aiUpdatedAt={shownAi.updatedAt} aiFiguresCheckedAt={shownAi.figuresCheckedAt} aiFiguresAsOf={shownAi.figuresAsOf} aiCached={shownAi.cached} aiSource={shownAi.source} aiFallback={shownAi.fallback} aiReason={shownAi.reason} aiFailureCode={shownAi.failureCode} onRefreshAi={() => fetchAi(true)} />
          <div className={(compact ? "hidden " : "") + "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-[11px] text-slate-500 shadow-sm sm:text-xs"}>
            <p>Dashboard updated {new Date(data.loadedAt).toLocaleString('en-PH')}</p>
            <button disabled={loading} onClick={reload} className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-blue-600 hover:bg-blue-50 disabled:opacity-50">{loading ? "Refreshing..." : "Refresh dashboard"}</button>
          </div>
        </div>}
  </>;
}
