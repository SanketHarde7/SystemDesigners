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
 * Dragging from any handle starts a wire; dropping on any handle completes it along A -> B.
 */
export function NodePortHandles({
  nodeId,
  isSpacePanning = false,
  canAcceptWire = false,
  accentColor = '#2DD4BF',
  onStartWire,
  onCompleteWire
}) {
  return PORT_SIDES.map(port => {
    const isPrimaryOut = port === 'right';
    return (
      <button
        key={port}
        type="button"
        data-port={port}
        data-node-port={`${nodeId}:${port}`}
        title="Port — Drag to connect or drop wire here"
        onMouseDown={(e) => {
          if (isSpacePanning || e.button === 1) return;
          e.stopPropagation();
          if (onStartWire) onStartWire(nodeId, e, port);
        }}
        onMouseUp={(e) => {
          if (canAcceptWire) {
            e.stopPropagation();
            if (onCompleteWire) onCompleteWire(nodeId, port);
          }
        }}
        style={
          !canAcceptWire && isPrimaryOut
            ? { backgroundColor: accentColor }
            : undefined
        }
        className={`absolute ${POSITION_CLASSES[port]} w-4 h-4 rounded-full border-2 border-[#0D1117] flex items-center justify-center transition-transform z-20 ${
          canAcceptWire
            ? 'bg-emerald-500 scale-125 cursor-pointer'
            : isPrimaryOut
            ? 'hover:scale-125 cursor-crosshair'
            : 'bg-[#1A212D] border-[#94A3B8] hover:border-white hover:scale-125 cursor-crosshair'
        }`}
      >
        <span
          className={`w-1.5 h-1.5 rounded-full pointer-events-none ${
            !canAcceptWire && isPrimaryOut ? 'bg-[#0D1117]' : 'bg-slate-200'
          }`}
        />
      </button>
    );
  });
}
