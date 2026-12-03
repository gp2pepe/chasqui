import React, { useMemo } from "react";
import {
  Zap,
  Play,
  AlertTriangle,
  Gauge,
  Activity,
  Download,
  BarChart3,
} from "lucide-react";
import type { ApiRequest, LoadTestMode, LoadTestSessionState } from "../types";
import { useI18n } from "../i18n";

interface LoadTestPanelProps {
  readonly request: ApiRequest;
  readonly sessionState: LoadTestSessionState;
  readonly onChangeConfig: (patch: {
    mode?: LoadTestMode;
    totalRequests?: number;
    durationSecs?: number;
    concurrency?: number;
  }) => void;
  readonly onRunLoadTest: () => void;
}

function getStatusBarClass(status: number): string {
  if (status >= 200 && status < 300) return "bg-emerald-500";
  if (status >= 300 && status < 400) return "bg-sky-500";
  if (status >= 400 && status < 500) return "bg-amber-500";
  return "bg-rose-500";
}

function getStatusTextClass(status: number): string {
  if (status >= 200 && status < 300) {
    return "text-emerald-600 dark:text-emerald-400";
  }
  if (status >= 300 && status < 400) {
    return "text-sky-600 dark:text-sky-400";
  }
  if (status >= 400 && status < 500) {
    return "text-amber-600 dark:text-amber-400";
  }
  return "text-rose-600 dark:text-rose-400";
}

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const LoadTestPanel: React.FC<LoadTestPanelProps> = ({
  request,
  sessionState,
  onChangeConfig,
  onRunLoadTest,
}) => {
  const { t } = useI18n();
  const { mode, totalRequests, durationSecs, concurrency, running, error, result } =
    sessionState;

  const handleRunLoadTest = (e: React.FormEvent) => {
    e.preventDefault();
    onRunLoadTest();
  };

  const maxChartMs = result ? Math.max(result.max_ms, 1) : 100;

  const statusDistribution = useMemo(() => {
    if (!result) return [];
    const counts = new Map<number, number>();
    let total = 0;

    if (result.status_counts && Object.keys(result.status_counts).length > 0) {
      for (const [k, v] of Object.entries(result.status_counts)) {
        const statusNum = Number.parseInt(k, 10);
        if (!Number.isNaN(statusNum) && v > 0) {
          counts.set(statusNum, v);
          total += v;
        }
      }
    } else {
      for (const s of result.samples) {
        counts.set(s.status, (counts.get(s.status) || 0) + 1);
      }
      total = result.samples.length;
    }

    if (total === 0) return [];
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .map(([status, count]) => ({
        status,
        count,
        pct: Math.round((count / total) * 1000) / 10,
      }));
  }, [result]);

  const handleExportCsv = () => {
    if (!result) return;
    const header = "index,status,duration_ms,size_bytes,ok,error\n";
    const rows = result.samples
      .map(
        (s) =>
          `${s.index},${s.status},${s.duration_ms},${s.size_bytes},${s.ok},"${(
            s.error || ""
          ).replace(/"/g, '""')}"`
      )
      .join("\n");
    triggerDownload(
      `chasqui_loadtest_${request.id}.csv`,
      header + rows,
      "text/csv;charset=utf-8"
    );
  };

  const handleExportJson = () => {
    if (!result) return;
    triggerDownload(
      `chasqui_loadtest_${request.id}.json`,
      JSON.stringify(result, null, 2),
      "application/json;charset=utf-8"
    );
  };

  return (
    <div className="space-y-4 text-xs select-text">
      {/* Configuration Form */}
      <form
        onSubmit={handleRunLoadTest}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-500" />
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {t("load_tester.title")}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => onChangeConfig({ mode: "count" })}
                className={`px-2 py-0.5 rounded transition ${
                  mode === "count"
                    ? "bg-amber-500 text-slate-950 font-semibold"
                    : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                }`}
              >
                {t("load_tester.mode_count")}
              </button>
              <button
                type="button"
                onClick={() => onChangeConfig({ mode: "duration" })}
                className={`px-2 py-0.5 rounded transition ${
                  mode === "duration"
                    ? "bg-amber-500 text-slate-950 font-semibold"
                    : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                }`}
              >
                {t("load_tester.mode_duration")}
              </button>
            </div>
            <span className="text-[11px] text-slate-500 font-mono hidden sm:inline">
              {request.method} {request.name}
            </span>
          </div>
        </div>

        <p className="text-slate-600 dark:text-slate-400">
          {t("load_tester.subtitle")}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          {mode === "count" ? (
            <div>
              <label
                htmlFor="load-test-total-reqs"
                className="block text-[11px] text-slate-500 mb-1"
              >
                {t("load_tester.total_reqs")}
              </label>
              <input
                id="load-test-total-reqs"
                type="number"
                min={1}
                max={500}
                value={totalRequests}
                onChange={(e) =>
                  onChangeConfig({
                    totalRequests: Math.max(1, parseInt(e.target.value) || 1),
                  })
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
          ) : (
            <div>
              <label
                htmlFor="load-test-duration-secs"
                className="block text-[11px] text-slate-500 mb-1"
              >
                {t("load_tester.duration_secs")}
              </label>
              <input
                id="load-test-duration-secs"
                type="number"
                min={1}
                max={300}
                value={durationSecs}
                onChange={(e) =>
                  onChangeConfig({
                    durationSecs: Math.max(1, parseInt(e.target.value) || 1),
                  })
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="load-test-concurrency"
              className="block text-[11px] text-slate-500 mb-1"
            >
              {t("load_tester.concurrency")}
            </label>
            <input
              id="load-test-concurrency"
              type="number"
              min={1}
              max={50}
              value={concurrency}
              onChange={(e) =>
                onChangeConfig({
                  concurrency: Math.max(1, parseInt(e.target.value) || 1),
                })
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 font-mono text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={running}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold py-2 text-xs transition"
            >
              {running ? (
                <>
                  <Activity className="w-3.5 h-3.5 animate-spin" />
                  <span>{t("load_tester.running")}</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>{t("load_tester.start")}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Results & Metrics */}
      {result && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <Gauge className="w-4 h-4 text-amber-500" />
                <span>{t("load_tester.metrics_title")}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 px-2 py-1 text-[11px] text-slate-700 dark:text-slate-300 transition"
                >
                  <Download className="w-3 h-3" />
                  <span>{t("load_tester.export_csv")}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 px-2 py-1 text-[11px] text-slate-700 dark:text-slate-300 transition"
                >
                  <Download className="w-3 h-3" />
                  <span>{t("load_tester.export_json")}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 font-mono">
              <div className="p-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <span className="text-[10px] text-slate-500 block truncate">
                  {t("load_tester.stat_total")}
                </span>
                <div className="flex items-baseline gap-1 mt-0.5">
                  <span className="text-emerald-500 font-bold">
                    {result.success_count}
                  </span>
                  <span className="text-slate-400">/</span>
                  <span className="text-slate-900 dark:text-slate-100 font-bold">
                    {result.total_requests}
                  </span>
                  {result.error_count > 0 && (
                    <span className="text-rose-500 text-[10px]">
                      ({result.error_count} err)
                    </span>
                  )}
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <span className="text-[10px] text-slate-500 block truncate">
                  {t("load_tester.stat_rps")}
                </span>
                <span className="text-amber-600 dark:text-amber-400 font-bold text-sm">
                  {result.rps}
                </span>
              </div>

              <div className="p-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <span className="text-[10px] text-slate-500 block truncate">
                  {t("load_tester.stat_avg")}
                </span>
                <span className="text-sky-600 dark:text-sky-300 font-bold text-sm">
                  {result.avg_ms} ms
                </span>
              </div>

              <div className="p-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <span className="text-[10px] text-slate-500 block truncate">
                  {t("load_tester.stat_min_max")}
                </span>
                <div className="text-slate-700 dark:text-slate-200">
                  <span className="text-emerald-500 font-semibold">
                    {result.min_ms}
                  </span>{" "}
                  /{" "}
                  <span className="text-rose-500 font-semibold">
                    {result.max_ms} ms
                  </span>
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <span className="text-[10px] text-slate-500 block truncate">
                  {t("load_tester.stat_p50_p95")}
                </span>
                <div className="text-slate-700 dark:text-slate-200">
                  <span>{result.p50_ms}</span> / <span>{result.p95_ms}</span> /{" "}
                  <span className="text-amber-600 dark:text-amber-400 font-semibold">
                    {result.p99_ms} ms
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Latency Bar Chart */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 space-y-3">
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span className="font-semibold uppercase tracking-wider">
                {t("load_tester.distribution_title")}
              </span>
              <span className="font-mono">
                Escala: 0 a {result.max_ms} ms
              </span>
            </div>

            <div className="h-32 flex items-end gap-1 pt-2 pb-1 px-1 bg-white dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800/80 overflow-x-auto">
              {result.samples.slice(0, 200).map((s) => {
                const heightPct = Math.max(
                  4,
                  Math.round((s.duration_ms / maxChartMs) * 100)
                );
                return (
                  <div
                    key={s.index}
                    className="flex-1 min-w-[6px] max-w-[18px] group relative flex flex-col items-center justify-end h-full"
                  >
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full rounded-t transition-all ${
                        s.ok
                          ? "bg-amber-500 hover:bg-amber-400"
                          : "bg-rose-500 hover:bg-rose-400"
                      }`}
                    />
                    <div className="absolute bottom-full mb-1 hidden group-hover:flex flex-col items-center z-10 pointer-events-none">
                      <div className="rounded bg-slate-900 text-slate-100 text-[10px] font-mono px-2 py-1 shadow-lg whitespace-nowrap">
                        #{s.index}: {s.duration_ms} ms (
                        {s.status > 0 ? s.status : t("load_tester.network_error")}
                        )
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Status Code Distribution Chart */}
          {statusDistribution.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 space-y-3">
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span className="flex items-center gap-1.5 font-semibold uppercase tracking-wider">
                  <BarChart3 className="w-3.5 h-3.5 text-sky-500" />
                  {t("load_tester.status_distribution_title")}
                </span>
                <span className="font-mono">
                  {result.total_requests} reqs
                </span>
              </div>

              <div className="space-y-2 rounded-lg border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-slate-950 p-3">
                {statusDistribution.map((item) => (
                  <div
                    key={item.status}
                    className="flex items-center gap-3 font-mono text-xs"
                  >
                    <span
                      className={`w-28 shrink-0 font-semibold ${getStatusTextClass(
                        item.status
                      )}`}
                    >
                      {item.status > 0
                        ? `HTTP ${item.status}`
                        : t("load_tester.network_error")}
                    </span>
                    <div className="flex-1 h-4 rounded bg-slate-100 dark:bg-slate-900 overflow-hidden">
                      <div
                        style={{ width: `${Math.max(2, item.pct)}%` }}
                        className={`h-full rounded transition-all ${getStatusBarClass(
                          item.status
                        )}`}
                      />
                    </div>
                    <span className="w-24 text-right text-slate-600 dark:text-slate-300 shrink-0">
                      {item.count} ({item.pct}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Sample Requests Table */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              {t("load_tester.latest_samples")}
            </div>
            <div className="max-h-48 overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs font-mono">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 text-[11px]">
                  <tr>
                    <th className="py-1.5 px-3">#</th>
                    <th className="py-1.5 px-3">Status</th>
                    <th className="py-1.5 px-3">Duración</th>
                    <th className="py-1.5 px-3">Tamaño</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
                  {result.samples.slice(-20).map((s) => (
                    <tr
                      key={s.index}
                      className="hover:bg-slate-100 dark:hover:bg-slate-900/80"
                    >
                      <td className="py-1 px-3 text-slate-500">#{s.index}</td>
                      <td className="py-1 px-3">
                        <span
                          className={`font-semibold ${getStatusTextClass(
                            s.status
                          )}`}
                        >
                          {s.status > 0 ? s.status : "ERR"}
                        </span>
                      </td>
                      <td className="py-1 px-3 text-amber-600 dark:text-amber-300">
                        {s.duration_ms} ms
                      </td>
                      <td className="py-1 px-3 text-slate-500">
                        {s.size_bytes} B
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
