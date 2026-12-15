import React from 'react';

export const PORT_SIDES = ['top', 'right', 'bottom', 'left'];

const POSITION_CLASSES = {
  left: '-left-[9px] top-1/2 -translate-y-1/2',
  right: '-right-[9px] top-1/2 -translate-y-1/2',
  top: 'left-1/2 -top-[9px] -translate-x-1/2',
  bottom: 'left-1/2 -bottom-[9px] -translate-x-1/2'
};

/**
 * Shared 4-sided bidirectional port handles reused by TurretNode and the Users card.
 * Highlights the nearest target handle when a wire is dragged nearby (no ripple effects).
 */
export function NodePortHandles({
  nodeId,
  isSpacePanning = false,
  canAcceptWire = false,
  nearPort = null,
  accentColor = '#2DD4BF',
  visible = true,
  onStartWire,
  onCompleteWire
}) {
  return PORT_SIDES.map(port => {
    const isPrimaryOut = port === 'right';
    const isNear = canAcceptWire && nearPort === port;
    return (
      <button
        key={port}
        type="button"
        data-port={port}
        data-node-port={`${nodeId}:${port}`}
        data-port-near={isNear ? 'true' : 'false'}
        data-port-visible={visible ? 'true' : 'false'}
        tabIndex={visible ? 0 : -1}
        title="Port — Drag to connect or drop wire here"
        onMouseDown={(e) => {
          if (!visible || isSpacePanning || e.button === 1) return;
          e.stopPropagation();
          if (onStartWire) onStartWire(nodeId, e, port);
        }}
        onMouseUp={(e) => {
          if (visible && canAcceptWire) {
            e.stopPropagation();
            if (onCompleteWire) onCompleteWire(nodeId, port);
          }
        }}
        style={{
          opacity: visible ? 1 : 0,
          pointerEvents: visible ? 'auto' : 'none',
          transition:
            'transform var(--motion-fast) var(--ease-productive), opacity var(--motion-short) var(--ease-productive)',
          ...(!canAcceptWire && isPrimaryOut ? { backgroundColor: accentColor } : undefined)
        }}
        className={`absolute ${POSITION_CLASSES[port]} w-4 h-4 rounded-full border-2 flex items-center justify-center z-20 ${
          isNear
            ? 'bg-emerald-400 border-white scale-[1.4] cursor-pointer'
            : canAcceptWire
            ? 'bg-emerald-700/80 border-emerald-400 scale-110 cursor-pointer hover:scale-[1.3] focus-visible:scale-[1.3]'
            : isPrimaryOut
            ? 'border-[#0D1117] hover:scale-[1.3] focus-visible:scale-[1.3] cursor-crosshair'
            : 'bg-[#1A212D] border-[#94A3B8] hover:border-white hover:scale-[1.3] focus-visible:scale-[1.3] cursor-crosshair'
        }`}
      >
        <span
          className={`w-1.5 h-1.5 rounded-full pointer-events-none ${
            isNear
              ? 'bg-white'
              : !canAcceptWire && isPrimaryOut
              ? 'bg-[#0D1117]'
              : 'bg-slate-200'
          }`}
        />
        {isNear && (
          <span
            data-port-snap-hint="true"
            className="pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-[#0D1117] border border-emerald-400 text-[9px] font-mono font-bold text-emerald-300 whitespace-nowrap"
          >
            Snap
          </span>
        )}
      </button>
    );
  });
}
