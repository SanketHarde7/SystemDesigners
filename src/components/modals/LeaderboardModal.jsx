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
      className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4 z-50 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-[#F5F4F0] border-2 border-slate-800 rounded-2xl shadow-[0_8px_0_#FCD34D] overflow-hidden flex flex-col"
      >
        <div className="p-4 border-b border-slate-300 flex items-center justify-between bg-[#ECEAE3]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center">
              <Trophy className="w-4 h-4 text-amber-600" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Architect Leaderboard</h2>
              <div className="text-[11px] text-slate-600">Top designs by score & speed</div>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={fetchLeaderboard}
              className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500 hover:text-slate-900"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500 hover:text-slate-900"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <form
          onSubmit={handleSaveName}
          className="px-4 py-2.5 border-b border-slate-300 bg-[#F5F4F0] flex items-center gap-2 text-xs"
        >
          <User className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <label className="font-semibold text-slate-700 shrink-0" htmlFor="architect-name-input">
            Name:
          </label>
          <input
            id="architect-name-input"
            type="text"
            maxLength={32}
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            className="flex-1 bg-[#FAF8F4] border border-slate-300 rounded-lg px-2.5 py-1 text-slate-900 font-mono text-xs focus:outline-none focus:border-blue-600"
            placeholder="Enter your Architect name"
          />
          <button
            type="submit"
            className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-[11px]"
          >
            Save
          </button>
        </form>

        <div className="p-4 space-y-2 max-h-[60vh] overflow-y-auto text-xs bg-[#EDF1F7]">
          {offline ? (
            <div className="p-5 rounded-xl bg-[#FAF8F4] border-2 border-amber-400 text-center space-y-2.5">
              <div className="w-10 h-10 mx-auto rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center">
                <WifiOff className="w-5 h-5 text-amber-700" />
              </div>
              <div className="font-bold text-slate-900">Leaderboard Server Offline</div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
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
            <div className="p-5 rounded-xl bg-[#FAF8F4] border border-slate-300 text-center text-slate-600">
              Loading leaderboard scores...
            </div>
          ) : leaders.length === 0 ? (
            <div className="p-6 rounded-xl bg-[#FAF8F4] border-2 border-dashed border-slate-300 text-center space-y-2">
              <div className="w-10 h-10 mx-auto rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center">
                <Trophy className="w-5 h-5 text-amber-500" />
              </div>
              <div className="font-bold text-slate-900">No Scores Yet</div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                No real player scores have been recorded yet. Pass a mission to claim the #1 spot!
              </p>
            </div>
          ) : (
            leaders.map((player, idx) => (
            <div
              key={idx}
              className={`p-3 rounded-xl bg-[#FAF8F4] border-2 ${
                player.username === username ? 'border-blue-600' : 'border-slate-800'
              } shadow-[0_2px_0_#93C5FD] flex items-center justify-between`}
            >
              <div className="flex items-center gap-3">
                <span className="w-6 text-center font-mono text-blue-700 font-bold">
                  #{idx + 1}
                </span>
                <div>
                  <div className="font-bold text-slate-900">{player.username}</div>
                  <div className="text-[11px] text-slate-500">{player.rank}</div>
                </div>
              </div>

              <div className="flex items-center gap-5 font-mono text-xs">
                <div className="text-right">
                  <span className="text-[10px] text-slate-500 block">STARS</span>
                  <span className="text-amber-600 font-bold">★ {player.stars}</span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-500 block">AVG PEAK</span>
                  <span className="text-emerald-700 font-bold">{player.avgLatency}ms</span>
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
