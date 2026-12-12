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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-4"
    >
      <div className="w-full max-w-md rounded-2xl border-2 border-slate-900 bg-[#FAF8F4] shadow-[6px_6px_0px_#0f172a] overflow-hidden">
        <div className="px-4 py-3 bg-[#ECEAE3] border-b border-slate-300 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-black text-slate-900 uppercase tracking-wide">
            <Sparkles className="w-4 h-4 text-blue-600" />
            <span>Quick Prediction</span>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Prediction Card"
              className="p-1 rounded-lg hover:bg-slate-200 text-slate-500 hover:text-slate-900"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-4 space-y-3">
          <p className="text-sm font-bold text-slate-900 leading-snug">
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
                      ? 'border-blue-600 bg-blue-100 text-slate-950 shadow-[2px_2px_0px_#1d4ed8]'
                      : 'border-slate-300 bg-white hover:border-slate-500 text-slate-800'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
                      selected ? 'border-blue-600 bg-blue-600' : 'border-slate-400 bg-white'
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
                ? 'border-slate-900 bg-blue-600 hover:bg-blue-700 text-white shadow-[3px_3px_0px_#0f172a]'
                : 'border-slate-300 bg-slate-200 text-slate-500 cursor-not-allowed'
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
