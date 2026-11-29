import React from 'react';
import { ShieldCheck } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ThreeErrorBoundary extends React.Component<
  { children: React.ReactNode; fallback: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode; fallback: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

export function Hero2DFallback() {
  return (
    <div className="relative w-full h-[380px] sm:h-[440px] rounded-3xl glass-card flex flex-col items-center justify-center overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-br from-purple-600/20 via-transparent to-blue-600/20" />
      <div className="relative z-10 w-56 h-72 rounded-2xl bg-[#0b102d] border border-purple-500/40 p-5 shadow-2xl flex flex-col justify-between overflow-hidden">
        <div className="absolute left-0 right-0 h-1 bg-gradient-to-r from-transparent via-cyan-400 to-transparent scan-beam-2d" />
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono uppercase tracking-wider text-blue-300">IEEE Paper</span>
          <ShieldCheck className="w-5 h-5 text-emerald-400" />
        </div>
        <div className="space-y-2.5 my-4">
          <div className="h-2.5 w-3/4 rounded bg-purple-400/30" />
          <div className="h-2 w-full rounded bg-slate-700" />
          <div className="h-2 w-5/6 rounded bg-slate-700" />
          <div className="h-2 w-full rounded bg-blue-500/35" />
          <div className="h-2 w-4/5 rounded bg-slate-700" />
          <div className="h-2 w-2/3 rounded bg-slate-700" />
        </div>
        <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-300 pt-2 border-t border-slate-800">
          <span>Originality Verified</span>
          <span>94% Quality</span>
        </div>
      </div>
    </div>
  );
}

export function Scanning2DFallback({ progress, stage }: { progress: number; stage: string }) {
  return (
    <div className="relative w-full h-64 rounded-2xl bg-[#080d26] border border-purple-500/30 flex flex-col items-center justify-center overflow-hidden p-6">
      <div className="relative w-28 h-36 rounded-xl bg-[#111842] border border-blue-400/40 p-3 overflow-hidden mb-4">
        <div className="absolute left-0 right-0 h-1 bg-cyan-400 shadow-[0_0_12px_#22d3ee] scan-beam-2d" />
        <div className="space-y-2">
          <div className="h-2 w-3/4 bg-purple-400/40 rounded" />
          <div className="h-1.5 w-full bg-slate-700 rounded" />
          <div className="h-1.5 w-5/6 bg-slate-700 rounded" />
          <div className="h-1.5 w-4/5 bg-blue-400/40 rounded" />
          <div className="h-1.5 w-full bg-slate-700 rounded" />
        </div>
      </div>
      <p className="text-sm font-semibold text-blue-200 capitalize">{stage.replace(/_/g, ' ')}</p>
      <p className="text-xs text-slate-400 mt-1">{progress}% completed</p>
    </div>
  );
}

export function Orb2DFallback({ score, color }: { score: number; color: string }) {
  return (
    <div className="w-full h-48 rounded-2xl bg-[#090f2b] border border-purple-500/25 flex flex-col items-center justify-center">
      <div
        className="w-28 h-28 rounded-full border-8 flex items-center justify-center shadow-lg"
        style={{ borderColor: color, boxShadow: `0 0 25px ${color}40` }}
      >
        <div className="text-center">
          <div className="text-2xl font-bold text-white">{score.toFixed(1)}%</div>
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Avg Similarity</div>
        </div>
      </div>
    </div>
  );
}
