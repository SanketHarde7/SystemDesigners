import React, { useState } from 'react';
import { X, Code2, Copy, Check } from 'lucide-react';
import { generateDockerCompose, generateTerraform } from '../../engine/iacExporter';

export function IaCExportModal({ nodes, onClose }) {
  const [format, setFormat] = useState('docker');
  const [copied, setCopied] = useState(false);

  const codeOutput =
    format === 'docker' ? generateDockerCompose(nodes) : generateTerraform(nodes);

  const handleCopy = () => {
    navigator.clipboard.writeText(codeOutput);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 bg-[var(--overlay-backdrop)] anim-modal-backdrop flex items-center justify-center p-4 z-50 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[#141922] border-2 border-[#39465A] rounded-2xl shadow-[var(--shadow-panel)] flex flex-col max-h-[82vh] overflow-hidden anim-modal-panel"
      >
        <div className="p-4 border-b border-[#283140] flex items-center justify-between bg-[#1A212D]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#10141B] border border-[#283140] flex items-center justify-center">
              <Code2 className="w-4 h-4 text-[#2DD4BF]" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-100">Export Infrastructure Code</h2>
              <div className="text-[11px] text-slate-400">
                Generated directly from your current whiteboard diagram
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-[#242D3B] text-slate-400 hover:text-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-2.5 bg-[#1A212D] border-b border-[#283140] flex items-center justify-between">
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setFormat('docker')}
              className={`h-8 px-3 rounded-lg text-xs font-semibold transition-colors border ${
                format === 'docker'
                  ? 'bg-[#242D3B] text-slate-100 border-[#60A5FA]'
                  : 'bg-[#10141B] text-slate-300 border-[#283140] hover:border-[#39465A]'
              }`}
            >
              docker-compose.yml
            </button>
            <button
              type="button"
              onClick={() => setFormat('terraform')}
              className={`h-8 px-3 rounded-lg text-xs font-semibold transition-colors border ${
                format === 'terraform'
                  ? 'bg-[#242D3B] text-slate-100 border-[#60A5FA]'
                  : 'bg-[#10141B] text-slate-300 border-[#283140] hover:border-[#39465A]'
              }`}
            >
              main.tf (Terraform)
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="tactile-btn-blue h-8 px-3 rounded-lg text-xs font-bold flex items-center gap-1.5"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy Code'}</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 bg-[#0B0E14] font-mono text-xs text-slate-100 leading-relaxed select-text">
          <pre>{codeOutput}</pre>
        </div>
      </div>
    </div>
  );
}
