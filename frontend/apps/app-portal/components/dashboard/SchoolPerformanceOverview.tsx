'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import ReactECharts from 'echarts-for-react';
import { analyticsApi } from '@/lib/api';

type Props = { termId?: string; accent?: string };

export default function SchoolPerformanceOverview({ termId, accent = '#ea6645' }: Props) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['school-performance-overview', termId],
    queryFn: () => analyticsApi.getSchoolPerformanceOverview(termId).then((response) => response.data?.data || response.data),
    enabled: !!termId,
  });

  const classes = Array.isArray(data?.classes) ? data.classes : [];
  const history = useMemo(
    () => Array.isArray(data?.history)
      ? data.history.filter((item: any) => item.midTermAverage != null || item.endTermAverage != null)
      : [],
    [data?.history],
  );
  const rankedClasses = [...classes].sort((a: any, b: any) => (b.classAverage || 0) - (a.classAverage || 0));
  const maxAverage = Math.max(...rankedClasses.map((item: any) => Number(item.classAverage || 0)), 100);
  const midTermColor = '#3b82f6';
  const endTermColor = '#f59e0b';
  const termMovementOption = useMemo(() => ({
    animationDuration: 300,
    grid: { left: 42, right: 12, top: 28, bottom: 28 },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      valueFormatter: (value: any) => value == null ? 'No data' : `${value}%`,
    },
    legend: {
      top: 0,
      right: 0,
      itemWidth: 10,
      itemHeight: 10,
      textStyle: { fontSize: 10, color: '#64748b' },
      data: ['Mid-Term', 'End of Term'],
    },
    xAxis: {
      type: 'category',
      data: history.map((item: any) => item.termName),
      axisTick: { show: false },
      axisLine: { lineStyle: { color: '#cbd5e1' } },
      axisLabel: { fontSize: 10, color: '#64748b', interval: 0 },
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: 100,
      axisLabel: { fontSize: 10, color: '#94a3b8', formatter: '{value}%' },
      splitLine: { lineStyle: { color: '#f1f5f9' } },
    },
    series: [
      {
        name: 'Mid-Term',
        type: 'bar',
        data: history.map((item: any) => item.midTermAverage ?? null),
        barGap: '8%',
        barCategoryGap: '35%',
        barMaxWidth: 18,
        itemStyle: { color: midTermColor, borderRadius: [4, 4, 0, 0] },
        label: { show: true, position: 'top', fontSize: 9, color: midTermColor, formatter: (params: any) => params.value == null ? '' : `${Math.round(params.value)}%` },
      },
      {
        name: 'End of Term',
        type: 'bar',
        data: history.map((item: any) => item.endTermAverage ?? null),
        barGap: '8%',
        barCategoryGap: '35%',
        barMaxWidth: 18,
        itemStyle: { color: endTermColor, borderRadius: [4, 4, 0, 0] },
        label: { show: true, position: 'top', fontSize: 9, color: endTermColor, formatter: (params: any) => params.value == null ? '' : `${Math.round(params.value)}%` },
      },
    ],
  }), [history, midTermColor, endTermColor]);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:p-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">Evidence-led overview</p>
          <h2 className="mt-1 text-xl font-bold text-slate-900">School performance</h2>
          <p className="mt-1 text-sm text-slate-500">Current class comparison and previous-term movement from published results.</p>
        </div>
        <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600">
          {data?.term?.name || 'Select a term'}
        </span>
      </div>

      {isLoading && <div className="grid gap-3 md:grid-cols-2"><div className="h-36 animate-pulse rounded-xl bg-slate-100" /><div className="h-36 animate-pulse rounded-xl bg-slate-100" /></div>}
      {isError && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">Performance data is temporarily unavailable. No estimates are shown.</div>}
      {!isLoading && !isError && !classes.length && !history.length && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500">Published results will appear here once a term has been finalized.</div>
      )}

      {!isLoading && !isError && (classes.length > 0 || history.length > 0) && (
        <div className="grid gap-6 lg:grid-cols-[1.25fr_0.75fr]">
          <div>
            <div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-semibold text-slate-800">Class averages</h3><span className="text-xs text-slate-400">{classes.length} classes with results</span></div>
            {classes.length ? <div className="space-y-3">{rankedClasses.slice(0, 8).map((item: any) => {
              const average = Number(item.classAverage || 0);
              return <div key={item.classId}><div className="mb-1 flex items-center justify-between gap-3 text-xs"><span className="truncate font-medium text-slate-700">{item.className}</span><span className="font-bold text-slate-900">{average.toFixed(1)}% <span className="font-normal text-slate-400">· {Number(item.passRate || 0).toFixed(1)}% pass</span></span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${Math.min((average / maxAverage) * 100, 100)}%`, background: accent }} /></div></div>;
            })}</div> : <p className="text-sm text-slate-500">No class-level results are available for this term.</p>}
          </div>
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-800">Term movement</h3>
              <span className="text-[10px] font-medium text-slate-400">Average score by exam</span>
            </div>
            {history.length ? <ReactECharts option={termMovementOption} style={{ height: 220 }} notMerge lazyUpdate /> : <p className="text-sm text-slate-500">Previous-term comparisons will appear after results are published.</p>}
          </div>
        </div>
      )}
    </section>
  );
}
