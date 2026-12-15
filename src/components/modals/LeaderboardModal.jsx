import React, { useEffect, useState } from 'react';
import { X, Trophy, RefreshCw, User, WifiOff } from 'lucide-react';
import { API_BASE_URL } from '../../constants/api';

export function LeaderboardModal({ username = 'Guest_Architect', onChangeUsername, onClose }) {
  const [leaders, setLeaders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [nameInput, setNameInput] = useState(username);

  useEffect(() => {
    setNameInput(username);
  }, [username]);

  const fetchLeaderboard = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/leaderboard`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setOffline(false);
      setLeaders(Array.isArray(data) ? data : []);
    } catch (err) {
      setOffline(true);
      setLeaders([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLeaderboard();
  }, []);

  const handleSaveName = (e) => {
    e.preventDefault();
    if (onChangeUsername) onChangeUsername(nameInput);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 bg-[var(--overlay-backdrop)] anim-modal-backdrop flex items-center justify-center p-4 z-50 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-[#141922] border-2 border-[#39465A] rounded-2xl shadow-[var(--shadow-panel)] overflow-hidden flex flex-col anim-modal-panel"
      >
        <div className="p-4 border-b border-[#283140] flex items-center justify-between bg-[#1A212D]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-950/60 border border-amber-500/40 flex items-center justify-center">
              <Trophy className="w-4 h-4 text-amber-400" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-100">Architect Leaderboard</h2>
              <div className="text-[11px] text-slate-400">Top designs by score & speed</div>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={fetchLeaderboard}
              className="p-1.5 rounded-lg hover:bg-[#242D3B] text-slate-400 hover:text-slate-100"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-[#242D3B] text-slate-400 hover:text-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <form
          onSubmit={handleSaveName}
          className="px-4 py-2.5 border-b border-[#283140] bg-[#141922] flex items-center gap-2 text-xs"
        >
          <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <label className="font-semibold text-slate-300 shrink-0" htmlFor="architect-name-input">
            Name:
          </label>
          <input
            id="architect-name-input"
            type="text"
            maxLength={32}
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            className="flex-1 bg-[#10141B] border border-[#283140] rounded-lg px-2.5 py-1 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#60A5FA]"
            placeholder="Enter your Architect name"
          />
          <button
            type="submit"
            className="tactile-btn-blue px-2.5 py-1 rounded-lg font-bold text-[11px]"
          >
            Save
          </button>
        </form>

        <div className="p-4 space-y-2 max-h-[60vh] overflow-y-auto text-xs bg-[#0D1117]">
          {offline ? (
            <div className="p-5 rounded-xl bg-[#1A212D] border border-amber-500/50 text-center space-y-2.5">
              <div className="w-10 h-10 mx-auto rounded-xl bg-amber-950/60 border border-amber-500/40 flex items-center justify-center">
                <WifiOff className="w-5 h-5 text-amber-400" />
              </div>
              <div className="font-bold text-slate-100">Leaderboard Server Offline</div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Could not connect to <span className="font-mono">{API_BASE_URL}</span>. Your mission stars,
                unlocks, and custom scenarios remain saved locally in this browser.
              </p>
              <button
                type="button"
                onClick={fetchLeaderboard}
                className="tactile-btn-blue px-3.5 py-1.5 rounded-lg text-[11px] font-bold"
              >
                Retry Connection
              </button>
            </div>
          ) : loading ? (
            <div className="p-5 rounded-xl bg-[#1A212D] border border-[#283140] text-center text-slate-400">
              Loading leaderboard scores...
            </div>
          ) : leaders.length === 0 ? (
            <div className="p-6 rounded-xl bg-[#1A212D] border border-dashed border-[#39465A] text-center space-y-2">
              <div className="w-10 h-10 mx-auto rounded-xl bg-amber-950/50 border border-amber-500/30 flex items-center justify-center">
                <Trophy className="w-5 h-5 text-amber-400" />
              </div>
              <div className="font-bold text-slate-100">No Scores Yet</div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                No real player scores have been recorded yet. Pass a mission to claim the #1 spot!
              </p>
            </div>
          ) : (
            leaders.map((player, idx) => (
            <div
              key={idx}
              className={`p-3 rounded-xl bg-[#1A212D] border-2 ${
                player.username === username ? 'border-[#60A5FA]' : 'border-[#283140]'
              } flex items-center justify-between`}
            >
              <div className="flex items-center gap-3">
                <span className="w-6 text-center font-mono text-[#2DD4BF] font-bold">
                  #{idx + 1}
                </span>
                <div>
                  <div className="font-bold text-slate-100">{player.username}</div>
                  <div className="text-[11px] text-slate-400">{player.rank}</div>
                </div>
              </div>

              <div className="flex items-center gap-5 font-mono text-xs">
                <div className="text-right">
                  <span className="text-[10px] text-slate-400 block">STARS</span>
                  <span className="text-amber-400 font-bold">★ {player.stars}</span>
                </div>
                <div className="text-right" title="Average peak response latency across completed scenarios.">
                  <span className="text-[10px] text-slate-400 block">AVERAGE PEAK SPEED</span>
                  <span className="text-emerald-400 font-bold">{player.avgLatency} ms</span>
                </div>
              </div>
            </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
