import React, { useState } from 'react';
import { X, Sliders, Plus } from 'lucide-react';
import { WEAPON_REGISTRY } from '../../constants/weapons';
import { TrafficMixBar } from '../shared/VisualSymbols';

export function CustomMissionModal({ onCreateMission, onClose }) {
  const [title, setTitle] = useState('Custom: Global Payment Gateway');
  const [concept, setConcept] = useState('High-Throughput Write Consensus');
  const [targetRps, setTargetRps] = useState(45000);
  const [budget, setBudget] = useState(8000);
  const [maxPower, setMaxPower] = useState(700);
  const [readPct, setReadPct] = useState(50);
  const [writePct, setWritePct] = useState(35);
  const [staticPct, setStaticPct] = useState(10);
  const [botPct, setBotPct] = useState(5);

  const total = readPct + writePct + staticPct + botPct || 100;
  const previewProfile = {
    read: readPct / total,
    write: writePct / total,
    static: staticPct / total,
    bot: botPct / total
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const newMission = {
      id: Date.now(),
      title,
      concept,
      objective: `Sustain ${Number(targetRps).toLocaleString()} RPS within a $${budget} budget.`,
      eli5Summary: 'Custom simulation scenario.',
      story: 'User-defined workload parameters.',
      targetRps: Number(targetRps),
      budget: Number(budget),
      maxPower: Number(maxPower),
      chaos: true,
      trafficProfile: previewProfile,
      allowedWeapons: Object.keys(WEAPON_REGISTRY),
      unlockedAtStart: Object.keys(WEAPON_REGISTRY),
      initialNodes: [
        { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 2, x: 260, y: 185 },
        { id: 'srv-1', type: 'SERVER', tier: 2, count: 2, x: 520, y: 185 },
        { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, x: 780, y: 185 }
      ],
      initialConnections: [
        { from: 'lb-1', to: 'srv-1' },
        { from: 'srv-1', to: 'db-1' }
      ],
      guidance: [
        'Add Edge, Caching, or Queue parts to match your custom traffic mix.',
        'Use 2+ replicas on critical layers to pass Wave 3 fault testing.'
      ]
    };

    onCreateMission(newMission);
    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 bg-[var(--overlay-backdrop)] anim-modal-backdrop flex items-center justify-center p-4 z-50 select-none"
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="w-full max-w-lg bg-[#141922] border-2 border-[#39465A] rounded-2xl shadow-[var(--shadow-panel)] overflow-hidden flex flex-col anim-modal-panel"
      >
        <div className="p-4 border-b border-[#283140] flex items-center justify-between bg-[#1A212D]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#10141B] border border-[#283140] flex items-center justify-center">
              <Sliders className="w-4 h-4 text-[#FB923C]" />
            </div>
            <h2 className="text-sm font-bold text-slate-100">New Custom Scenario</h2>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 text-xs">
          <div>
            <label className="block text-slate-300 mb-1 font-semibold">Scenario Name</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full bg-[#10141B] border border-[#283140] rounded-lg px-3 py-2 text-slate-100 focus:outline-none focus:border-[#60A5FA]"
              required
            />
          </div>

          <div>
            <label className="block text-slate-300 mb-1 font-semibold">Design Focus</label>
            <input
              type="text"
              value={concept}
              onChange={(e) => setConcept(e.target.value)}
              className="w-full bg-[#10141B] border border-[#283140] rounded-lg px-3 py-2 text-slate-100 focus:outline-none focus:border-[#60A5FA]"
              required
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div title="Expected incoming user requests per second for your custom design test.">
              <label className="block text-slate-400 mb-1 font-semibold">Target Requests per second (RPS)</label>
              <input
                type="number"
                value={targetRps}
                onChange={(e) => setTargetRps(e.target.value)}
                className="w-full bg-[#10141B] border border-[#283140] rounded-lg px-3 py-2 text-slate-100 font-mono"
              />
            </div>
            <div title="Maximum allowed monthly hardware spending in dollars.">
              <label className="block text-slate-400 mb-1 font-semibold">Budget ($)</label>
              <input
                type="number"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                className="w-full bg-[#10141B] border border-[#283140] rounded-lg px-3 py-2 text-slate-100 font-mono"
              />
            </div>
            <div title="Maximum allowed power consumption in megawatts (MW).">
              <label className="block text-slate-400 mb-1 font-semibold">Power Limit (megawatts (MW))</label>
              <input
                type="number"
                value={maxPower}
                onChange={(e) => setMaxPower(e.target.value)}
                className="w-full bg-[#10141B] border border-[#283140] rounded-lg px-3 py-2 text-slate-100 font-mono"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-[#283140] space-y-2.5">
            <div className="font-semibold text-slate-300">Traffic Mix</div>
            <TrafficMixBar trafficProfile={previewProfile} />
            <div className="grid grid-cols-4 gap-2">
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Read</label>
                <input
                  type="number"
                  value={readPct}
                  onChange={(e) => setReadPct(Math.max(0, Number(e.target.value)))}
                  className="w-full bg-[#10141B] border border-[#283140] rounded-lg px-2.5 py-1.5 text-slate-100 font-mono"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Write</label>
                <input
                  type="number"
                  value={writePct}
                  onChange={(e) => setWritePct(Math.max(0, Number(e.target.value)))}
                  className="w-full bg-[#10141B] border border-[#283140] rounded-lg px-2.5 py-1.5 text-slate-100 font-mono"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Media</label>
                <input
                  type="number"
                  value={staticPct}
                  onChange={(e) => setStaticPct(Math.max(0, Number(e.target.value)))}
                  className="w-full bg-[#10141B] border border-[#283140] rounded-lg px-2.5 py-1.5 text-slate-100 font-mono"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Bots</label>
                <input
                  type="number"
                  value={botPct}
                  onChange={(e) => setBotPct(Math.max(0, Number(e.target.value)))}
                  className="w-full bg-[#10141B] border border-[#283140] rounded-lg px-2.5 py-1.5 text-slate-100 font-mono"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="p-3.5 border-t border-[#283140] bg-[#1A212D] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="tactile-btn h-9 px-3.5 rounded-xl text-xs font-bold"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="tactile-btn-blue h-9 px-4 rounded-xl text-xs font-bold flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Scenario</span>
          </button>
        </div>
      </form>
    </div>
  );
}
