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
      className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4 z-50 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[#F5F4F0] border-2 border-slate-800 rounded-2xl shadow-[0_8px_0_#7DD3FC] flex flex-col max-h-[82vh] overflow-hidden"
      >
        <div className="p-4 border-b border-slate-300 flex items-center justify-between bg-[#ECEAE3]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-100 border border-sky-300 flex items-center justify-center">
              <Code2 className="w-4 h-4 text-sky-700" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Export Infrastructure Code</h2>
              <div className="text-[11px] text-slate-600">
                Generated directly from your current whiteboard diagram
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500 hover:text-slate-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-2.5 bg-[#ECEAE3] border-b border-slate-300 flex items-center justify-between">
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setFormat('docker')}
              className={`h-8 px-3 rounded-lg text-xs font-semibold transition-colors border ${
                format === 'docker'
                  ? 'bg-blue-600 text-white border-blue-800'
                  : 'bg-[#FAF8F4] text-slate-700 border-slate-300 hover:bg-blue-50'
              }`}
            >
              docker-compose.yml
            </button>
            <button
              type="button"
              onClick={() => setFormat('terraform')}
              className={`h-8 px-3 rounded-lg text-xs font-semibold transition-colors border ${
                format === 'terraform'
                  ? 'bg-blue-600 text-white border-blue-800'
                  : 'bg-[#FAF8F4] text-slate-700 border-slate-300 hover:bg-blue-50'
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

        <div className="flex-1 overflow-y-auto p-4 bg-slate-900 font-mono text-xs text-slate-100 leading-relaxed select-text">
          <pre>{codeOutput}</pre>
        </div>
      </div>
    </div>
  );
}
