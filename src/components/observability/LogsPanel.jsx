import React, { useState, useEffect } from 'react';
import { Search, Terminal, X, Filter } from 'lucide-react';

const LEVEL_STYLES = {
  CRITICAL: 'bg-rose-600 text-white border-rose-500',
  ERROR: 'bg-rose-950/70 text-rose-300 border-rose-500/50',
  WARN: 'bg-amber-950/70 text-amber-300 border-amber-500/50',
  INFO: 'bg-[#1A212D] text-slate-300 border-[#283140]'
};

export function LogsPanel({
  logSource,
  selectedNodeId = null,
  selectedNodeService = null,
  onClearNodeFilter,
  hideDisclaimer = false
}) {
  const [serviceFilter, setServiceFilter] = useState('ALL');
  const [levelFilter, setLevelFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!logSource || typeof logSource.subscribe !== 'function') return;
    return logSource.subscribe(() => setVersion(v => v + 1));
  }, [logSource]);

  const services = logSource?.getServices ? logSource.getServices() : [];
  const rawEntries = logSource?.getEntries
    ? logSource.getEntries({
        nodeId: selectedNodeId || null,
        service: selectedNodeId ? 'ALL' : serviceFilter,
        level: levelFilter,
        search: searchQuery
      })
    : [];

  // Show newest aggregated entries at the top for fast triage
  const entries = [...rawEntries].reverse();
  void version;

  return (
    <div className="flex flex-col h-full gap-2.5 text-xs" data-logs-panel="true">
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1.5 font-bold text-slate-100">
          <Terminal className="w-3.5 h-3.5 text-[#C084FC]" />
          <span>Service Logs</span>
          <span className="font-mono text-[10px] text-slate-400">({entries.length})</span>
        </div>
        {!hideDisclaimer && (
          <span className="text-[10px] font-mono text-slate-400">
            Teaching model (not a benchmark)
          </span>
        )}
      </div>

      {selectedNodeId && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#1A212D] border border-[#60A5FA]/50 text-[11px]">
          <span className="font-mono font-bold text-[#60A5FA] truncate">
            Node filter: {selectedNodeService || selectedNodeId}
          </span>
          {onClearNodeFilter && (
            <button
              type="button"
              onClick={onClearNodeFilter}
              className="inline-flex items-center gap-0.5 text-slate-300 hover:text-white font-bold shrink-0"
            >
              <X className="w-3 h-3" />
              <span>All</span>
            </button>
          )}
        </div>
      )}

      {/* Search & Service Filter */}
      <div className="grid grid-cols-2 gap-1.5">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            id="logs-search-input"
            name="logsSearch"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search logs..."
            aria-label="Search logs"
            className="w-full pl-7 pr-2 py-1.5 rounded-lg bg-[#10141B] border border-[#283140] text-[11px] font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#60A5FA]"
          />
        </div>

        <div className="relative flex items-center">
          <Filter className="w-3 h-3 text-slate-400 absolute left-2.5 pointer-events-none" />
          <select
            id="logs-service-select"
            name="logsService"
            aria-label="Filter by service"
            value={selectedNodeId ? 'ALL' : serviceFilter}
            disabled={Boolean(selectedNodeId)}
            onChange={(e) => setServiceFilter(e.target.value)}
            className="w-full pl-7 pr-2 py-1.5 rounded-lg bg-[#10141B] border border-[#283140] text-[11px] font-mono text-slate-100 focus:outline-none focus:border-[#60A5FA] disabled:opacity-60"
          >
            <option value="ALL">All services</option>
            {services.map(svc => (
              <option key={svc} value={svc}>
                {svc}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Level Pills */}
      <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
        {['ALL', 'CRITICAL', 'ERROR', 'WARN', 'INFO'].map(lvl => {
          const active = levelFilter === lvl;
          return (
            <button
              key={lvl}
              type="button"
              onClick={() => setLevelFilter(lvl)}
              className={`px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold transition-colors ${
                active
                  ? 'bg-[#242D3B] text-slate-100 border-[#60A5FA]'
                  : 'bg-[#1A212D] text-slate-400 border-[#283140] hover:text-slate-200'
              }`}
            >
              {lvl}
            </button>
          );
        })}
      </div>

      {/* Stream */}
      <div className="flex-1 min-h-0 overflow-y-auto rounded-xl border border-[#283140] bg-[#0B0E14] p-2 space-y-1.5 font-mono text-[11px]">
        {entries.length === 0 ? (
          <div className="text-slate-400 text-center py-8 text-[11px]">
            No matching log events.
          </div>
        ) : (
          entries.map(entry => (
            <div
              key={entry.id}
              data-log-line="true"
              className="px-2 py-1.5 rounded-lg bg-slate-900/80 border border-slate-800/80 space-y-1"
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-slate-400 text-[10px] shrink-0">{entry.ts}</span>
                  <span
                    className={`px-1.5 py-0 rounded text-[9px] font-bold border shrink-0 ${
                      LEVEL_STYLES[entry.level] || LEVEL_STYLES.INFO
                    }`}
                  >
                    {entry.level}
                  </span>
                  <span className="text-sky-300 font-semibold text-[10px] truncate">
                    {entry.service}
                  </span>
                </div>
                {entry.count > 1 && (
                  <span
                    data-repeat-badge="true"
                    className="px-1.5 py-0 rounded bg-amber-400/20 border border-amber-400/50 text-amber-300 text-[9px] font-bold shrink-0"
                  >
                    x{entry.count} in last {entry.windowSec || 10}s
                  </span>
                )}
              </div>

              <div className="text-slate-100 break-words leading-snug">
                {entry.message}
              </div>

              {entry.fields && Object.keys(entry.fields).length > 0 && (
                <div className="text-[10px] text-slate-400 flex flex-wrap gap-x-2 gap-y-0.5">
                  {Object.entries(entry.fields).map(([k, v]) => (
                    <span key={k} className="whitespace-nowrap">
                      {k}={v}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
