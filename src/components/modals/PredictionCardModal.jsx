import React from 'react';
import { Play, Sparkles, X } from 'lucide-react';
import { shufflePredictionOrder } from '../../constants/levels';

export default function PredictionCardModal({
  isOpen = false,
  mission,
  selectedPredictionIdx = null,
  predictionOrder = null,
  onSelectPrediction,
  onConfirmRun,
  onClose,
}) {
  if (!isOpen || !mission || !mission.predictionQuestion) return null;

  const prediction = mission.predictionQuestion;
  const options = prediction.shortOptions || prediction.options || [];
  const order =
    Array.isArray(predictionOrder) && predictionOrder.length === options.length
      ? predictionOrder
      : shufflePredictionOrder(options.length);
  const hasSelection = selectedPredictionIdx !== null && selectedPredictionIdx !== undefined;

  return (
    <div
      data-prediction-card="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--overlay-backdrop)] anim-modal-backdrop p-4"
    >
      <div className="w-full max-w-md rounded-2xl border-2 border-[#39465A] bg-[#141922] shadow-[var(--shadow-panel)] overflow-hidden anim-modal-panel">
        <div className="px-4 py-3 bg-[#1A212D] border-b border-[#283140] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-black text-slate-100 uppercase tracking-wide">
            <Sparkles className="w-4 h-4 text-[#2DD4BF]" />
            <span>Quick Prediction</span>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Prediction Card"
              className="p-1 rounded-lg hover:bg-[#242D3B] text-slate-400 hover:text-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-4 space-y-3">
          <p className="text-sm font-bold text-slate-100 leading-snug">
            Why did traffic stay broken after the 3s slowdown ended?
          </p>

          <div className="space-y-2">
            {order.map((origIdx) => {
              const label = options[origIdx];
              if (!label) return null;
              const selected = selectedPredictionIdx === origIdx;
              return (
                <button
                  key={origIdx}
                  type="button"
                  onClick={() => onSelectPrediction && onSelectPrediction(origIdx)}
                  className={`w-full text-left px-3 py-2.5 rounded-xl border-2 text-xs font-semibold transition-all flex items-center gap-2.5 ${
                    selected
                      ? 'border-[#60A5FA] bg-[#242D3B] text-slate-100'
                      : 'border-[#283140] bg-[#1A212D] hover:border-[#39465A] text-slate-300'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
                      selected ? 'border-[#60A5FA] bg-[#2563EB]' : 'border-[#39465A] bg-[#10141B]'
                    }`}
                  >
                    {selected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                  </span>
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={!hasSelection}
            data-run-after-predict="true"
            onClick={onConfirmRun}
            className={`w-full h-9 rounded-xl border-2 text-xs font-black flex items-center justify-center gap-1.5 transition-all ${
              hasSelection
                ? 'tactile-btn-blue'
                : 'border-[#283140] bg-[#10141B] text-slate-500 cursor-not-allowed'
            }`}
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{hasSelection ? 'Confirm & Run Test' : 'Pick 1 Choice to Run'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
