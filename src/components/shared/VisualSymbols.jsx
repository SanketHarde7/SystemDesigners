import React from 'react';
import {
  Cpu,
  Database,
  Shuffle,
  Zap,
  Globe,
  Layers,
  ShieldAlert,
  Boxes,
  Search,
  HardDrive,
  GitMerge,
  Users,
  ArrowRight,
  AlertTriangle,
  CheckCircle2,
  Unplug
} from 'lucide-react';
import { WEAPON_REGISTRY } from '../../constants/weapons';
import { ARCHITECTURE_STAGES, COMPONENT_SYMBOLS, getComponentMeta } from '../../constants/architectureSymbols';

export const COMPONENT_ICONS = {
  Cpu,
  Database,
  Shuffle,
  Zap,
  Globe,
  Layers,
  ShieldAlert,
  Boxes,
  Search,
  HardDrive,
  GitMerge
};

export function ComponentIcon({ iconName, color = '#2563EB', className = 'w-4 h-4' }) {
  const IconComp = COMPONENT_ICONS[iconName] || Cpu;
  return <IconComp className={className} style={color ? { color } : undefined} />;
}

/** Visual 3-bar capacity gauge with vibrant component color. */
export function TierStrengthBars({ tier = 1, maxTier = 3, activeColor = '#2563EB' }) {
  return (
    <div className="flex items-end gap-0.5" title={`Size Tier ${tier} of ${maxTier}`}>
      {Array.from({ length: maxTier }, (_, idx) => {
        const active = idx < tier;
        const heightClass = idx === 0 ? 'h-1.5' : idx === 1 ? 'h-2.5' : 'h-3.5';
        return (
          <span
            key={idx}
            className={`w-1 rounded-[1px] transition-colors ${heightClass}`}
            style={{
              backgroundColor: active ? activeColor : '#CBD5E1'
            }}
          />
        );
      })}
    </div>
  );
}

/** Vibrant proportional traffic bar showing Reads / Writes / Static / Bots. */
export function TrafficMixBar({ trafficProfile, compact = false }) {
  const profile = trafficProfile || { read: 0.7, write: 0.3, static: 0, bot: 0 };
  const segments = [
    { key: 'read', label: 'Reads', pct: Math.round((profile.read || 0) * 100), color: 'bg-indigo-500', text: 'text-indigo-700' },
    { key: 'write', label: 'Writes', pct: Math.round((profile.write || 0) * 100), color: 'bg-purple-500', text: 'text-purple-700' },
    { key: 'static', label: 'Media', pct: Math.round((profile.static || 0) * 100), color: 'bg-sky-500', text: 'text-sky-700' },
    { key: 'bot', label: 'Bots', pct: Math.round((profile.bot || 0) * 100), color: 'bg-rose-500', text: 'text-rose-700' }
  ].filter(s => s.pct > 0);

  return (
    <div className={compact ? 'space-y-1' : 'space-y-1.5'}>
      <div className={`w-full ${compact ? 'h-1.5' : 'h-2.5'} rounded-full overflow-hidden bg-slate-200 flex gap-0.5`}>
        {segments.map(seg => (
          <div
            key={seg.key}
            style={{ width: `${seg.pct}%` }}
            className={`${seg.color} h-full transition-all`}
            title={`${seg.label}: ${seg.pct}%`}
          />
        ))}
      </div>
      <div
        className={
          compact
            ? 'grid grid-cols-2 gap-x-1 gap-y-0.5 text-[9px] leading-tight'
            : 'flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] font-mono'
        }
      >
        {segments.map(seg => (
          <span key={seg.key} className={`flex items-center ${compact ? 'gap-0.5 whitespace-nowrap' : 'gap-1'} text-slate-600`}>
            <span className={`${compact ? 'w-1.5 h-1.5' : 'w-2 h-2'} rounded-full shrink-0 ${seg.color}`} />
            <span>{seg.label}</span>
            <span className={`font-bold font-mono ${seg.text}`}>{seg.pct}%</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * 5-stage visual pipeline diagram with vibrant stage accents on soft mist backdrop.
 */
export function ArchitectureMiniFlow({ nodes = [], metrics = null, targetRps = 0 }) {
  return (
    <div className="p-3 rounded-xl bg-[#EDF1F7] border border-slate-300 overflow-x-auto">
      <div className="flex items-center justify-between gap-1.5 min-w-[520px]">
        <div className="flex flex-col items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FAF8F4] border-2 border-slate-800 shadow-[0_2px_0_#93C5FD] min-w-[70px]">
          <Users className="w-4 h-4 text-blue-600" />
          <span className="text-[10px] font-bold text-slate-900">Users</span>
          {targetRps > 0 && (
            <span className="text-[9px] font-mono text-blue-700 font-bold">
              {targetRps >= 1000 ? `${(targetRps / 1000).toFixed(1).replace('.0', '')}k/s` : `${targetRps}/s`}
            </span>
          )}
        </div>

        {ARCHITECTURE_STAGES.map(stage => {
          const stageNodes = nodes.filter(n => COMPONENT_SYMBOLS[n.type]?.stage === stage.id);
          const hasNodes = stageNodes.length > 0;
          const hasUnwired = stageNodes.some(n => metrics?.nodeStatus?.[n.id]?.isUnconnected);
          const hasOverload = stageNodes.some(n => metrics?.nodeStatus?.[n.id]?.isOverloaded);
          const totalReplicas = stageNodes.reduce((sum, n) => sum + (n.count || 1), 0);

          let cardClass = 'border-slate-300 bg-[#F5F3EE]/70 opacity-65';
          let statusIcon = null;
          if (hasNodes) {
            if (hasOverload) {
              cardClass = 'border-rose-500 bg-rose-50 shadow-[0_2px_0_#FDA4AF] opacity-100';
              statusIcon = <AlertTriangle className="w-3 h-3 text-rose-600" />;
            } else if (hasUnwired) {
              cardClass = 'border-amber-500 bg-amber-50 shadow-[0_2px_0_#FCD34D] opacity-100';
              statusIcon = <Unplug className="w-3 h-3 text-amber-600" />;
            } else {
              cardClass = 'border-slate-800 bg-[#FAF8F4] shadow-[0_2px_0_#93C5FD] opacity-100';
              statusIcon = <CheckCircle2 className="w-3 h-3 text-emerald-600" />;
            }
          }

          const firstNode = stageNodes[0];
          const reg = firstNode ? WEAPON_REGISTRY[firstNode.type] : null;
          const meta = firstNode ? getComponentMeta(firstNode.type) : null;

          return (
            <React.Fragment key={stage.id}>
              <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <div
                className={`flex flex-col items-center gap-1 px-2 py-1.5 rounded-lg border-2 min-w-[78px] transition-all ${cardClass}`}
              >
                <div className="flex items-center gap-1">
                  {reg ? (
                    <ComponentIcon
                      iconName={reg.icon}
                      color={meta?.accent || stage.color}
                      className="w-3.5 h-3.5"
                    />
                  ) : (
                    <span className={`w-2 h-2 rounded-full ${stage.dotClass}`} />
                  )}
                  {statusIcon}
                </div>
                <span className="text-[10px] font-bold text-slate-900 whitespace-nowrap">
                  {stage.shortTitle}
                </span>
                <span className="text-[9px] font-mono text-slate-500">
                  {hasNodes ? `${totalReplicas}× active` : 'Empty'}
                </span>
              </div>
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
}
