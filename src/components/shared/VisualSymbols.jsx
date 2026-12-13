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
import { COMPONENT_CATEGORIES } from '../../constants/themeTokens';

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

export function ComponentIcon({ iconName, color = 'var(--cat-storage)', className = 'w-4 h-4' }) {
  const IconComp = COMPONENT_ICONS[iconName] || Cpu;
  return <IconComp className={className} style={color ? { color } : undefined} />;
}

/** Visual 3-bar capacity gauge with token category color. */
export function TierStrengthBars({ tier = 1, maxTier = 3, activeColor = 'var(--cat-storage)' }) {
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
              backgroundColor: active ? activeColor : 'var(--border-strong)'
            }}
          />
        );
      })}
    </div>
  );
}

/** Token-driven proportional traffic bar showing Reads / Writes / Media / Bots. */
export function TrafficMixBar({ trafficProfile, compact = false }) {
  const profile = trafficProfile || { read: 0.7, write: 0.3, static: 0, bot: 0 };
  const segments = [
    {
      key: 'read',
      label: 'Reads',
      pct: Math.round((profile.read || 0) * 100),
      color: COMPONENT_CATEGORIES.storage.color,
      text: COMPONENT_CATEGORIES.storage.color
    },
    {
      key: 'write',
      label: 'Writes',
      pct: Math.round((profile.write || 0) * 100),
      color: COMPONENT_CATEGORIES.compute.color,
      text: COMPONENT_CATEGORIES.compute.color
    },
    {
      key: 'static',
      label: 'Media',
      pct: Math.round((profile.static || 0) * 100),
      color: COMPONENT_CATEGORIES.network.color,
      text: COMPONENT_CATEGORIES.network.color
    },
    {
      key: 'bot',
      label: 'Bots',
      pct: Math.round((profile.bot || 0) * 100),
      color: 'var(--status-danger)',
      text: 'var(--status-danger)'
    }
  ].filter(s => s.pct > 0);

  return (
    <div className={compact ? 'space-y-1' : 'space-y-1.5'}>
      <div className={`w-full ${compact ? 'h-1.5' : 'h-2.5'} rounded-full overflow-hidden bg-[#10141B] border border-[#283140] flex gap-0.5`}>
        {segments.map(seg => (
          <div
            key={seg.key}
            style={{ width: `${seg.pct}%`, backgroundColor: seg.color }}
            className="h-full transition-all"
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
          <span key={seg.key} className={`flex items-center ${compact ? 'gap-0.5 whitespace-nowrap' : 'gap-1'} text-slate-300`}>
            <span
              style={{ backgroundColor: seg.color }}
              className={`${compact ? 'w-1.5 h-1.5' : 'w-2 h-2'} rounded-full shrink-0`}
            />
            <span>{seg.label}</span>
            <span style={{ color: seg.text }} className="font-bold font-mono">{seg.pct}%</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * 5-stage visual pipeline diagram with category accents on matte dark backdrop.
 */
export function ArchitectureMiniFlow({ nodes = [], metrics = null, targetRps = 0 }) {
  return (
    <div className="p-3 rounded-xl bg-[#10141B] border border-[#283140] overflow-x-auto">
      <div className="flex items-center justify-between gap-1.5 min-w-[520px]">
        <div className="flex flex-col items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1A212D] border border-[#39465A] shadow-[0_2px_0_#080B10] min-w-[70px]">
          <Users className="w-4 h-4 text-[#60A5FA]" />
          <span className="text-[10px] font-bold text-slate-100">Users</span>
          {targetRps > 0 && (
            <span className="text-[9px] font-mono text-[#60A5FA] font-bold">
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

          let cardClass = 'border-[#283140] bg-[#141922] opacity-65';
          let statusIcon = null;
          if (hasNodes) {
            if (hasOverload) {
              cardClass = 'border-rose-500/70 bg-rose-950/35 opacity-100';
              statusIcon = <AlertTriangle className="w-3 h-3 text-rose-400" />;
            } else if (hasUnwired) {
              cardClass = 'border-amber-500/70 bg-amber-950/35 opacity-100';
              statusIcon = <Unplug className="w-3 h-3 text-amber-400" />;
            } else {
              cardClass = 'border-[#39465A] bg-[#1A212D] opacity-100';
              statusIcon = <CheckCircle2 className="w-3 h-3 text-emerald-400" />;
            }
          }

          const firstNode = stageNodes[0];
          const reg = firstNode ? WEAPON_REGISTRY[firstNode.type] : null;
          const meta = firstNode ? getComponentMeta(firstNode.type) : null;

          return (
            <React.Fragment key={stage.id}>
              <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <div
                className={`flex flex-col items-center gap-1 px-2 py-1.5 rounded-lg border min-w-[78px] shadow-[0_2px_0_#080B10] transition-all ${cardClass}`}
              >
                <div className="flex items-center gap-1">
                  {reg ? (
                    <ComponentIcon
                      iconName={reg.icon}
                      color={meta?.accent || stage.color}
                      className="w-3.5 h-3.5"
                    />
                  ) : (
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: stage.color }}
                    />
                  )}
                  {statusIcon}
                </div>
                <span className="text-[10px] font-bold text-slate-100 whitespace-nowrap">
                  {stage.shortTitle}
                </span>
                <span className="text-[9px] font-mono text-slate-400">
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
