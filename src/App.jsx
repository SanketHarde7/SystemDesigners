import React, { useState, useEffect, useMemo, useRef } from 'react';
import { MISSIONS as INITIAL_MISSIONS, shufflePredictionOrder } from './constants/levels';
import { SCENARIOS } from './constants/scenarios';
import { getScenarioStageView } from './engine/scenarios';
import { WEAPON_REGISTRY } from './constants/weapons';
import {
  LEARN_BASE_COMPONENTS,
  getLearnChapter,
  getUnlockedComponentsForTrack,
  mergeLearnUnlocksAfterPass
} from './constants/curriculum';
import { API_BASE_URL } from './constants/api';
import { ARCHITECTURE_STAGES, getComponentMeta } from './constants/architectureSymbols';
import { solveNetworkTopology } from './engine/simulation';
import { inheritServiceRetryConfig } from './engine/retries';
import { USER_NODE_ID } from './engine/graph';
import { findNonOverlappingPosition, computeTidyPositions } from './engine/layout';
import {
  expandNodesToCards,
  addGroupSibling,
  removeGroupSibling,
  getGroupSiblings
} from './engine/groups';
import {
  createLiveSession,
  stepLiveSession,
  triggerLiveSpike,
  triggerLiveSlowdown,
  simulateObservabilityWindow
} from './engine/liveSession';
import { createEngineLogSource } from './engine/observability';
import { runSiegeEvaluation, simulateIncidentTimeline } from './engine/judge';
import {
  getReplaySnapshotAt,
  getReplayLogsAt,
  getReplayNodeHistoryAt
} from './engine/replayRecorder';
import { sfx } from './engine/audioManager';
import { emitUiEvent, setSoundEnabled } from './engine/uiEvents';
import { getDefaultAnimationMode, normalizeAnimationMode } from './constants/motionTokens';
import { Header } from './components/layout/Header';
import { CanvasGrid } from './components/battlefield/CanvasGrid';
import { ComponentPaletteRail } from './components/arsenal/ComponentPaletteRail';
import { SelectionSidePanel } from './components/inspector/SelectionSidePanel';
import { AnalyticsPanel } from './components/analytics/AnalyticsPanel';
import { BottomDock } from './components/analytics/BottomDock';
import { Presence } from './components/shared/Presence';
import { SiegeReportModal } from './components/modals/SiegeReportModal';
import { UnlockCelebrationModal } from './components/modals/UnlockCelebrationModal';
import { ConceptCodexModal } from './components/modals/ConceptCodexModal';
import { IaCExportModal } from './components/modals/IaCExportModal';
import { CustomMissionModal } from './components/modals/CustomMissionModal';
import { LeaderboardModal } from './components/modals/LeaderboardModal';
import { ProblemBriefModal } from './components/modals/ProblemBriefModal';
import IncidentConsoleModal from './components/modals/IncidentConsoleModal';
import PredictionCardModal from './components/modals/PredictionCardModal';
import { ComponentTutorialModal } from './components/modals/ComponentTutorialModal';
import { Calculator, X } from 'lucide-react';

const STORAGE_KEYS = {
  bestStars: 'arch_arsenal_best_stars_v1',
  unlockedWeapons: 'arch_arsenal_unlocked_weapons_v1',
  learnedUnlocks: 'arch_arsenal_learn_unlocks_v1',
  seenTutorials: 'arch_arsenal_seen_tutorials_v1',
  skipAllTutorials: 'arch_arsenal_skip_all_tutorials_v1',
  username: 'arch_arsenal_username_v1',
  customMissions: 'arch_arsenal_custom_missions_v1',
  animationMode: 'arch_arsenal_animation_mode_v1',
  soundMuted: 'arch_arsenal_sound_muted_v1'
};

function readStorageJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeStorageJson(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function migrateMissionTopology(m) {
  return expandNodesToCards(m?.initialNodes || [], m?.initialConnections || [], {
    x: 16,
    y: 185
  });
}

export default function App() {
  const [missions, setMissions] = useState(() => {
    const baseMissions = [...INITIAL_MISSIONS, ...SCENARIOS];
    const savedCustom = readStorageJson(STORAGE_KEYS.customMissions, []);
    if (!Array.isArray(savedCustom) || savedCustom.length === 0) return baseMissions;
    const baseIds = new Set(baseMissions.map(m => String(m.id)));
    const uniqueCustom = savedCustom.filter(m => m && !baseIds.has(String(m.id)));
    return [...baseMissions, ...uniqueCustom];
  });
  const [currentMissionIdx, setCurrentMissionIdx] = useState(0);
  const [activeStageIdx, setActiveStageIdx] = useState(0);
  const mission = missions[currentMissionIdx];

  const [nodes, setNodes] = useState(() => migrateMissionTopology(mission).nodes);
  const [connections, setConnections] = useState(() => migrateMissionTopology(mission).connections);
  const [ingressPos, setIngressPos] = useState({ x: 16, y: 185 });
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [selectedEdge, setSelectedEdge] = useState(null);
  const [sidePanelTab, setSidePanelTab] = useState('overview');
  const [isInspectorOpen, setIsInspectorOpen] = useState(false);
  const [isAnalyticsOpen, setIsAnalyticsOpen] = useState(false);
  const [isDockExpanded, setIsDockExpanded] = useState(false);
  const [dockTab, setDockTab] = useState('charts');
  const [fitTrigger, setFitTrigger] = useState(0);
  const [newlyAddedNodeIds, setNewlyAddedNodeIds] = useState(() => new Set());
  const [creatingEdgeKey, setCreatingEdgeKey] = useState(null);
  const [undoToast, setUndoToast] = useState(null);
  const undoStackRef = useRef([]);
  const undoToastTimerRef = useRef(null);
  const addNodeTimerRef = useRef(null);
  const addEdgeTimerRef = useRef(null);
  const viewportCenterRef = useRef(null);

  const [unlockedWeapons, setUnlockedWeapons] = useState(() => {
    const saved = readStorageJson(STORAGE_KEYS.unlockedWeapons, null);
    if (Array.isArray(saved) && saved.length > 0) {
      return Array.from(new Set([...INITIAL_MISSIONS[0].unlockedAtStart, ...saved]));
    }
    return INITIAL_MISSIONS[0].unlockedAtStart;
  });
  const [bestStarsByMission, setBestStarsByMission] = useState(() => {
    const saved = readStorageJson(STORAGE_KEYS.bestStars, {});
    return saved && typeof saved === 'object' ? saved : {};
  });
  const [username, setUsername] = useState(() => {
    const saved = readStorageJson(STORAGE_KEYS.username, '');
    return typeof saved === 'string' && saved.trim() ? saved.trim() : 'Guest_Architect';
  });
  const [isMuted, setIsMuted] = useState(() => {
    const saved = readStorageJson(STORAGE_KEYS.soundMuted, null);
    const muted = typeof saved === 'boolean' ? saved : true; // Muted by default
    sfx.setMuted(muted);
    setSoundEnabled(!muted);
    return muted;
  });
  const [animationMode, setAnimationMode] = useState(() => {
    const saved = readStorageJson(STORAGE_KEYS.animationMode, null);
    if (typeof saved === 'string') return normalizeAnimationMode(saved);
    const prefersReduced =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    return getDefaultAnimationMode(prefersReduced);
  });
  const [spikePulseTrigger, setSpikePulseTrigger] = useState(0);

  const [isSiegeRunning, setIsSiegeRunning] = useState(false);
  const [siegeProgress, setSiegeProgress] = useState(null);
  const [siegeReport, setSiegeReport] = useState(null);
  const [testReplay, setTestReplay] = useState(null);
  const [isScrubReplayActive, setIsScrubReplayActive] = useState(false);
  const [replayIdx, setReplayIdx] = useState(0);
  const [isScrubPlaying, setIsScrubPlaying] = useState(false);
  const [unlockedPopupWeapon, setUnlockedPopupWeapon] = useState(null);
  const [learnedUnlocks, setLearnedUnlocks] = useState(() => {
    const saved = readStorageJson(STORAGE_KEYS.learnedUnlocks, null);
    if (Array.isArray(saved) && saved.length > 0) {
      return Array.from(new Set([...LEARN_BASE_COMPONENTS, 'LOAD_BALANCER', ...saved]));
    }
    return [...LEARN_BASE_COMPONENTS, 'LOAD_BALANCER'];
  });
  const [seenTutorials, setSeenTutorials] = useState(() => {
    const saved = readStorageJson(STORAGE_KEYS.seenTutorials, []);
    return Array.isArray(saved) ? saved : [];
  });
  const [skipAllTutorials, setSkipAllTutorials] = useState(() => {
    return Boolean(readStorageJson(STORAGE_KEYS.skipAllTutorials, false));
  });
  const [activeTutorial, setActiveTutorial] = useState(null);

  const [isCodexOpen, setIsCodexOpen] = useState(false);
  const [isIaCOpen, setIsIaCOpen] = useState(false);
  const [isCustomMissionOpen, setIsCustomMissionOpen] = useState(false);
  const [isLeaderboardOpen, setIsLeaderboardOpen] = useState(false);
  const [isBriefOpen, setIsBriefOpen] = useState(false);
  const [isIncidentConsoleOpen, setIsIncidentConsoleOpen] = useState(false);
  const [isPredictPromptOpen, setIsPredictPromptOpen] = useState(false);
  const [selectedPredictionIdx, setSelectedPredictionIdx] = useState(null);
  const [predictionOrder, setPredictionOrder] = useState(() =>
    shufflePredictionOrder(mission?.predictionQuestion?.options?.length || 0)
  );
  const lastServiceRetryConfigRef = useRef(migrateMissionTopology(mission).nodes || []);
  const [revealedHintsCount, setRevealedHintsCount] = useState(0);
  const [incidentActions, setIncidentActions] = useState([]);
  const [incidentNotice, setIncidentNotice] = useState('');
  const [incidentReplayIdx, setIncidentReplayIdx] = useState(0);
  const [isReplayPlaying, setIsReplayPlaying] = useState(false);
  const [lastChangeDelta, setLastChangeDelta] = useState(null);
  const pendingActionLabelRef = useRef(null);
  const prevSnapshotRef = useRef(null);
  const [isCalculatorOpen, setIsCalculatorOpen] = useState(false);
  const [liveSession, setLiveSession] = useState(() => createLiveSession(mission, 42));
  const logSourceRef = useRef(null);
  if (!logSourceRef.current) {
    logSourceRef.current = createEngineLogSource({ seed: 42 });
  }
  const liveInputsRef = useRef({ mission, nodes, connections });
  liveInputsRef.current = { mission, nodes, connections };

  const [calcDauMillions, setCalcDauMillions] = useState(10);
  const [calcReqPerUser, setCalcReqPerUser] = useState(20);
  const [calcPayloadKb, setCalcPayloadKb] = useState(15);

  useEffect(() => {
    writeStorageJson(STORAGE_KEYS.bestStars, bestStarsByMission);
  }, [bestStarsByMission]);

  useEffect(() => {
    writeStorageJson(STORAGE_KEYS.unlockedWeapons, unlockedWeapons);
  }, [unlockedWeapons]);

  useEffect(() => {
    writeStorageJson(STORAGE_KEYS.learnedUnlocks, learnedUnlocks);
  }, [learnedUnlocks]);

  useEffect(() => {
    writeStorageJson(STORAGE_KEYS.seenTutorials, seenTutorials);
  }, [seenTutorials]);

  useEffect(() => {
    writeStorageJson(STORAGE_KEYS.skipAllTutorials, skipAllTutorials);
  }, [skipAllTutorials]);

  useEffect(() => {
    writeStorageJson(STORAGE_KEYS.username, username);
  }, [username]);

  useEffect(() => {
    writeStorageJson(STORAGE_KEYS.animationMode, animationMode);
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.animation = animationMode;
    }
  }, [animationMode]);

  useEffect(() => {
    writeStorageJson(STORAGE_KEYS.soundMuted, isMuted);
    sfx.setMuted(isMuted);
    setSoundEnabled(!isMuted);
  }, [isMuted]);

  useEffect(() => {
    const baseIds = new Set([...INITIAL_MISSIONS, ...SCENARIOS].map(m => String(m.id)));
    const customOnly = missions.filter(m => !baseIds.has(String(m.id)));
    writeStorageJson(STORAGE_KEYS.customMissions, customOnly);
  }, [missions]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/custom-missions`);
        if (!res.ok) return;
        const remote = await res.json();
        if (!active || !Array.isArray(remote) || remote.length === 0) return;
        setMissions(prev => {
          const seen = new Set(prev.map(m => String(m.id)));
          const added = remote.filter(m => m && !seen.has(String(m.id)));
          return added.length > 0 ? [...prev, ...added] : prev;
        });
      } catch {}
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const expanded = migrateMissionTopology(mission);
    setNodes(expanded.nodes);
    setConnections(expanded.connections);
    setIngressPos({ x: 16, y: 185 });
    setSelectedNodeId(null);
    setSelectedEdge(null);
    setSidePanelTab('overview');
    setIsInspectorOpen(false);
    undoStackRef.current = [];
    setUndoToast(null);
    setNewlyAddedNodeIds(new Set());
    setCreatingEdgeKey(null);
    setSiegeReport(null);
    setTestReplay(null);
    setIsScrubReplayActive(false);
    setReplayIdx(0);
    setIsScrubPlaying(false);
    setLiveSession(createLiveSession(mission));
    setSelectedPredictionIdx(null);
    setPredictionOrder(shufflePredictionOrder(mission?.predictionQuestion?.options?.length || 0));
    lastServiceRetryConfigRef.current = expanded.nodes || [];
    setRevealedHintsCount(0);
    setIncidentActions([]);
    setIncidentNotice('');
    setIsIncidentConsoleOpen(false);
    setIsPredictPromptOpen(false);
    setIncidentReplayIdx(0);
    setActiveStageIdx(0);
    setIsReplayPlaying(mission?.mode === 'INCIDENT');
    const missionUnlocks =
      mission?.unlockedAtStart ||
      (mission?.mode === 'INCIDENT'
        ? ['LOAD_BALANCER', 'API_GATEWAY', 'SERVER', 'CACHE', 'QUEUE', 'WORKER', 'DATABASE']
        : []);
    if (mission?.mode !== 'SANDBOX_SCENARIO' && missionUnlocks.length > 0) {
      setUnlockedWeapons(prev => Array.from(new Set([...prev, ...missionUnlocks])));
    }
    if (mission?.track === 'LEARN' && !skipAllTutorials) {
      const ch = getLearnChapter(mission.chapter);
      const compId = ch?.componentId;
      if (compId && !seenTutorials.includes(compId)) {
        setSeenTutorials(prev => (prev.includes(compId) ? prev : [...prev, compId]));
        setActiveTutorial({ componentId: compId, unlockedBanner: true });
      }
    }
  }, [currentMissionIdx, mission?.id]);

  useEffect(() => {
    if (!liveSession.isRunning) return;
    const intervalMs = liveSession.speed === 5 ? 200 : 1000;
    const timer = setInterval(() => {
      setLiveSession(prev => {
        if (!prev.isRunning) return prev;
        return stepLiveSession(prev, liveInputsRef.current, 1).session;
      });
    }, intervalMs);
    return () => clearInterval(timer);
  }, [liveSession.isRunning, liveSession.speed]);

  const starsTotal = useMemo(() => {
    return Object.values(bestStarsByMission).reduce((sum, s) => sum + s, 0);
  }, [bestStarsByMission]);

  const isIncidentMode = mission?.mode === 'INCIDENT';
  const isScenarioMode = mission?.mode === 'SANDBOX_SCENARIO';
  const isLearnTrack = mission?.track === 'LEARN';
  const isActionTrack = mission?.track === 'ACTION' || mission?.track === 'BUILD_FROM_SCRATCH';
  const noAutoConnect = Boolean(mission?.noAutoConnect || isLearnTrack);
  const maxIncidentActions = mission?.maxActions ?? 4;

  const canvasMission = useMemo(
    () => (isScenarioMode ? getScenarioStageView(mission, activeStageIdx) : mission),
    [isScenarioMode, mission, activeStageIdx]
  );

  const effectiveUnlockedWeapons = useMemo(() => {
    if (isLearnTrack) {
      return getUnlockedComponentsForTrack({
        track: 'LEARN',
        activeScenario: mission,
        learnedUnlocks
      });
    }
    if (isActionTrack) {
      return getUnlockedComponentsForTrack({ track: 'ACTION' });
    }
    return unlockedWeapons;
  }, [isLearnTrack, isActionTrack, mission, learnedUnlocks, unlockedWeapons]);

  const metrics = useMemo(() => {
    return solveNetworkTopology({
      nodes,
      connections,
      targetRps: canvasMission.targetRps,
      trafficProfile: canvasMission.trafficProfile,
      requiresStrongConsistency: Boolean(canvasMission.requiresStrongConsistency),
      workingSetGb: canvasMission.workingSetGb ?? canvasMission.activeStage?.workingSetGb ?? 0,
      faults: canvasMission.previewFaults
    });
  }, [nodes, connections, canvasMission]);

  const incidentTimeline = useMemo(
    () => (isIncidentMode ? simulateIncidentTimeline({ mission, nodes, connections }) : null),
    [isIncidentMode, mission, nodes, connections]
  );

  useEffect(() => {
    if (!isScrubPlaying || !testReplay?.snapshots?.length) return undefined;
    const total = testReplay.snapshots.length;
    const timer = setInterval(() => {
      setReplayIdx(prev => {
        if (prev >= total - 1) {
          setIsScrubPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 550);
    return () => clearInterval(timer);
  }, [isScrubPlaying, testReplay]);

  const scrubSnapshot =
    isScrubReplayActive && testReplay ? getReplaySnapshotAt(testReplay, replayIdx) : null;

  const activeMetrics = useMemo(() => {
    if (scrubSnapshot?.metrics) {
      return scrubSnapshot.metrics;
    }
    if ((liveSession.isRunning || liveSession.simTimeSec > 0) && liveSession.lastMetrics) {
      return {
        ...liveSession.lastMetrics,
        totalCost: metrics.totalCost,
        totalPower: metrics.totalPower
      };
    }
    if (isIncidentMode && incidentTimeline?.keyframes?.[incidentReplayIdx]?.frame?.metrics) {
      return {
        ...incidentTimeline.keyframes[incidentReplayIdx].frame.metrics,
        totalCost: metrics.totalCost,
        totalPower: metrics.totalPower
      };
    }
    return metrics;
  }, [
    scrubSnapshot,
    liveSession.isRunning,
    liveSession.simTimeSec,
    liveSession.lastMetrics,
    isIncidentMode,
    incidentTimeline,
    incidentReplayIdx,
    metrics
  ]);

  useEffect(() => {
    if (!liveSession.isRunning && liveSession.lastMetrics) {
      setLiveSession(prev => ({ ...prev, lastMetrics: null }));
    }
    if (isScrubReplayActive) {
      setIsScrubReplayActive(false);
      setIsScrubPlaying(false);
    }
  }, [nodes, connections, activeStageIdx]);

  const observabilityWindow = useMemo(
    () =>
      simulateObservabilityWindow({
        mission: canvasMission,
        nodes,
        connections,
        ticks: isIncidentMode ? 10 : 8,
        seed: 42
      }),
    [canvasMission, nodes, connections, isIncidentMode]
  );

  const activeNodeHistory = scrubSnapshot
    ? getReplayNodeHistoryAt(testReplay, replayIdx)
    : (liveSession.isRunning || liveSession.simTimeSec > 0) && liveSession.nodeHistory
      ? liveSession.nodeHistory
      : observabilityWindow.nodeHistory;

  const activeLogState = scrubSnapshot
    ? getReplayLogsAt(testReplay, replayIdx)
    : (liveSession.isRunning || liveSession.simTimeSec > 0) && liveSession.logState
      ? liveSession.logState
      : observabilityWindow.logState;

  if (logSourceRef.current && activeLogState) {
    logSourceRef.current.syncLogState(activeLogState);
  }

  useEffect(() => {
    if (logSourceRef.current && activeLogState) {
      logSourceRef.current.setLogState(activeLogState);
    }
  }, [activeLogState]);

  const completedMissionsCount = useMemo(
    () => Object.values(bestStarsByMission).filter(s => s > 0).length,
    [bestStarsByMission]
  );
  const userXp = starsTotal * 120 + completedMissionsCount * 80;
  const userRank = useMemo(() => {
    const levels = [
      { level: 1, title: 'Associate Architect', minXp: 0, nextXp: 360 },
      { level: 2, title: 'Systems Engineer', minXp: 360, nextXp: 1000 },
      { level: 3, title: 'Senior Cloud Engineer', minXp: 1000, nextXp: 1800 },
      { level: 4, title: 'Staff Systems Engineer', minXp: 1800, nextXp: 2800 },
      { level: 5, title: 'Principal Architect', minXp: 2800, nextXp: 4000 }
    ];
    let current = levels[0];
    for (const lvl of levels) {
      if (userXp >= lvl.minXp) current = lvl;
    }
    const span = Math.max(1, current.nextXp - current.minXp);
    const xpPct =
      current.level === 5
        ? 100
        : Math.min(100, Math.round(((userXp - current.minXp) / span) * 100));
    return { ...current, xp: userXp, xpPct };
  }, [userXp]);

  useEffect(() => {
    if (!isIncidentMode || !isReplayPlaying || liveSession.isRunning || isSiegeRunning) return;
    const timer = setInterval(() => {
      setIncidentReplayIdx(prev => (prev + 1) % 4);
    }, 1800);
    return () => clearInterval(timer);
  }, [isIncidentMode, isReplayPlaying, liveSession.isRunning, isSiegeRunning]);

  useEffect(() => {
    if (pendingActionLabelRef.current && prevSnapshotRef.current) {
      const prev = prevSnapshotRef.current;
      const label = pendingActionLabelRef.current;
      pendingActionLabelRef.current = null;
      const latDelta = (metrics.latencyMs || 0) - (prev.latencyMs || 0);
      const dbDeltaPct = Math.round(((metrics.dbLoad || 0) - (prev.dbLoad || 0)) * 100);
      const srvDeltaPct = Math.round(((metrics.serverLoad || 0) - (prev.serverLoad || 0)) * 100);
      const errDeltaPct = Math.round(((metrics.errorRate || 0) - (prev.errorRate || 0)) * 100);

      let summary = `Cost $${metrics.totalCost}`;
      let improved = true;
      if (Math.abs(errDeltaPct) >= 2) {
        summary = `Err ${Math.round((prev.errorRate || 0) * 100)}% -> ${Math.round((metrics.errorRate || 0) * 100)}%`;
        improved = errDeltaPct < 0;
      } else if (Math.abs(latDelta) >= 3) {
        summary = `Lat ${prev.latencyMs}ms -> ${metrics.latencyMs}ms`;
        improved = latDelta < 0;
      } else if (Math.abs(dbDeltaPct) >= 5) {
        summary = `DB ${Math.round((prev.dbLoad || 0) * 100)}% -> ${Math.round((metrics.dbLoad || 0) * 100)}%`;
        improved = dbDeltaPct < 0;
      } else if (Math.abs(srvDeltaPct) >= 5) {
        summary = `CPU ${Math.round((prev.serverLoad || 0) * 100)}% -> ${Math.round((metrics.serverLoad || 0) * 100)}%`;
        improved = srvDeltaPct < 0;
      }
      setLastChangeDelta({ label, summary, improved, ts: Date.now() });
    }
    prevSnapshotRef.current = {
      latencyMs: metrics.latencyMs,
      dbLoad: metrics.dbLoad,
      serverLoad: metrics.serverLoad,
      errorRate: metrics.errorRate,
      totalCost: metrics.totalCost
    };
  }, [metrics]);

  const recordChangeLabel = (label) => {
    pendingActionLabelRef.current = label;
  };

  const tryRecordIncidentAction = (label) => {
    recordChangeLabel(label);
    if (!isIncidentMode) return true;
    if (incidentActions.length >= maxIncidentActions) {
      setIncidentNotice(
        `Action limit reached (${maxIncidentActions}/${maxIncidentActions}). Run Test Design or Reset Canvas.`
      );
      return false;
    }
    setIncidentNotice('');
    setIncidentActions(prev => [...prev, { label, ts: Date.now() }]);
    return true;
  };

  const handleMoveNode = (id, x, y) => {
    setNodes(prev => prev.map(n => (n.id === id ? { ...n, x, y } : n)));
  };

  const handleUpgradeTier = (id) => {
    const target = nodes.find(n => n.id === id);
    if (!target) return;
    const reg = WEAPON_REGISTRY[target.type];
    const currentTier = target.tier || 1;
    if (!reg || currentTier >= reg.tiers.length) return;

    const nextTierData = reg.tiers[currentTier];
    const currentTierData = reg.tiers[currentTier - 1];
    const count = target.count || 1;
    const extraCost = Math.round(reg.cost * (nextTierData.costMult - currentTierData.costMult) * count);
    const extraPower = Math.round(reg.power * (nextTierData.powerMult - currentTierData.powerMult) * count);

    if (metrics.totalCost + extraCost > mission.budget) {
      return;
    }
    if (!tryRecordIncidentAction(`Upgraded ${reg.name || target.type} to T${currentTier + 1}`)) return;

    sfx.playTurretUpgrade();
    emitUiEvent('tier_up', { nodeId: id, tier: currentTier + 1, type: target.type });
    setNodes(prev => prev.map(n => (n.id === id ? { ...n, tier: currentTier + 1 } : n)));
  };

  const handleDowngradeTier = (id) => {
    const target = nodes.find(n => n.id === id);
    if (!target) return;
    const currentTier = target.tier || 1;
    if (currentTier <= 1) return;
    const reg = WEAPON_REGISTRY[target.type];
    if (!tryRecordIncidentAction(`Downgraded ${reg?.name || target.type} to T${currentTier - 1}`)) return;

    sfx.playTurretUpgrade();
    setNodes(prev => prev.map(n => (n.id === id ? { ...n, tier: currentTier - 1 } : n)));
  };

  const handleSetTier = (id, targetTier) => {
    const target = nodes.find(n => n.id === id);
    if (!target) return;
    const reg = WEAPON_REGISTRY[target.type];
    if (!reg || targetTier < 1 || targetTier > reg.tiers.length || (target.tier || 1) === targetTier) return;
    if (!tryRecordIncidentAction(`Changed ${reg.name || target.type} to T${targetTier}`)) return;

    if (targetTier > (target.tier || 1)) {
      emitUiEvent('tier_up', { nodeId: id, tier: targetTier, type: target.type });
    }
    setNodes(prev => prev.map(n => (n.id === id ? { ...n, tier: targetTier } : n)));
  };

  const handleUpdateCount = (id, newCount) => {
    if (newCount < 1) return;
    const { target, siblings } = getGroupSiblings(nodes, id);
    if (!target) return;
    const currentCount = siblings.length || 1;
    if (newCount === currentCount) return;
    const reg = WEAPON_REGISTRY[target.type];

    if (newCount > currentCount) {
      const tierData = reg?.tiers[(target.tier || 1) - 1] || reg?.tiers[0];
      const singleCost = Math.round((reg?.cost || 100) * (tierData?.costMult || 1));
      const singlePower = Math.round((reg?.power || 10) * (tierData?.powerMult || 1));
      if (metrics.totalCost + singleCost > mission.budget) {
        return;
      }
      const added = addGroupSibling({
        nodes,
        connections,
        targetNodeId: id,
        ingressPos
      });
      if (!added.ok) return;
      if (!tryRecordIncidentAction(`Added ${reg?.name || target.type} copy (${newCount})`)) {
        return;
      }
      sfx.playTurretUpgrade();
      const prevIds = new Set(nodes.map(n => n.id));
      const newIds = added.nodes.filter(n => !prevIds.has(n.id)).map(n => n.id);
      if (newIds.length > 0) {
        markNodesAsNewlyAdded(newIds);
      }
      setNodes(added.nodes);
      setConnections(added.connections);
      return;
    }

    const removed = removeGroupSibling({
      nodes,
      connections,
      targetNodeId: id
    });
    if (!removed.ok) return;
    if (!tryRecordIncidentAction(`Removed ${reg?.name || target.type} copy (${newCount})`)) {
      return;
    }
    pushUndoSnapshot('Card removed.');
    sfx.playLaserShot();
    setNodes(removed.nodes);
    setConnections(removed.connections);
    if (selectedNodeId === removed.removedId) {
      setSelectedNodeId(id);
    }
  };

  const markNodesAsNewlyAdded = (ids = []) => {
    if (addNodeTimerRef.current) clearTimeout(addNodeTimerRef.current);
    setNewlyAddedNodeIds(new Set(ids));
    addNodeTimerRef.current = setTimeout(() => {
      setNewlyAddedNodeIds(new Set());
    }, 340);
  };

  const showUndoBanner = (message) => {
    if (undoToastTimerRef.current) clearTimeout(undoToastTimerRef.current);
    setUndoToast({ id: Date.now(), message });
    undoToastTimerRef.current = setTimeout(() => {
      setUndoToast(null);
    }, 6000);
  };

  const pushUndoSnapshot = (message = 'Change saved') => {
    const nextEntry = {
      nodes: nodes.map(n => ({ ...n })),
      connections: connections.map(c => ({ ...c })),
      selectedNodeId,
      message
    };
    undoStackRef.current = [...undoStackRef.current.slice(-24), nextEntry];
  };

  const handleUndo = () => {
    const stack = undoStackRef.current;
    if (!stack || stack.length === 0) return;
    const prev = stack[stack.length - 1];
    undoStackRef.current = stack.slice(0, -1);
    if (undoToastTimerRef.current) clearTimeout(undoToastTimerRef.current);
    setUndoToast(null);
    setNodes(prev.nodes);
    setConnections(prev.connections);
    if (prev.selectedNodeId) {
      setSelectedEdge(null);
      setSelectedNodeId(prev.selectedNodeId);
    }
    sfx.playTurretUpgrade();
  };

  const handleToggleStateful = (id) => {
    const target = nodes.find(n => n.id === id);
    if (!target) return;
    const reg = WEAPON_REGISTRY[target.type];
    if (!tryRecordIncidentAction(`Toggled ${reg?.name || target.type} stateful mode`)) return;

    setNodes(prev =>
      prev.map(n => {
        if (n.id !== id) return n;
        const currentStateful =
          n.stateful !== undefined ? n.stateful : reg?.stateType === 'STATEFUL';
        return { ...n, stateful: !currentStateful };
      })
    );
  };

  const handleUpdateNodeConfig = (id, key, value) => {
    const target = nodes.find(n => n.id === id);
    if (!target || target[key] === value) return;
    const reg = WEAPON_REGISTRY[target.type];
    if (!tryRecordIncidentAction(`Set ${reg?.name || target.type} ${key}=${String(value)}`)) return;

    setNodes(prev => prev.map(n => (n.id === id ? { ...n, [key]: value } : n)));
  };

  const handleDeleteNode = (id) => {
    if (!id) return;
    const target = nodes.find(n => n.id === id);
    if (!target) return;
    const reg = WEAPON_REGISTRY[target.type];
    if (!tryRecordIncidentAction(`Removed ${reg?.name || target.type}`)) return;

    if (target.type === 'SERVER' || target.type === 'LAMBDA') {
      lastServiceRetryConfigRef.current = [target];
    }
    pushUndoSnapshot('Card removed.');
    sfx.playLaserShot();
    setNodes(prev => prev.filter(n => n.id !== id));
    setConnections(prev => prev.filter(c => c.from !== id && c.to !== id));
    showUndoBanner('Card removed.');
    if (selectedNodeId === id) {
      setSelectedNodeId(null);
      setIsInspectorOpen(false);
    }
    if (selectedEdge && (selectedEdge.from === id || selectedEdge.to === id)) {
      setSelectedEdge(null);
      setIsInspectorOpen(false);
    }
  };

  useEffect(() => {
    const handleKeyDown = (e) => {
      const tag = document.activeElement?.tagName?.toLowerCase();
      const isEditing = tag === 'input' || tag === 'textarea';

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && !isEditing) {
        e.preventDefault();
        handleUndo();
        return;
      }

      if (e.key === 'Escape') {
        setSelectedNodeId(null);
        setSelectedEdge(null);
        setIsInspectorOpen(false);
        setIsAnalyticsOpen(false);
        setIsBriefOpen(false);
        setIsIncidentConsoleOpen(false);
        setIsCodexOpen(false);
        setIsIaCOpen(false);
        setIsCustomMissionOpen(false);
        setIsLeaderboardOpen(false);
        setIsCalculatorOpen(false);
        setUnlockedPopupWeapon(null);
        setActiveTutorial(null);
        return;
      }

      if (!selectedNodeId && !selectedEdge) return;
      if (isEditing) return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        if (selectedNodeId) {
          handleDeleteNode(selectedNodeId);
        } else if (selectedEdge && !selectedEdge.implicit) {
          handleRemoveConnection(selectedEdge.from, selectedEdge.to);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedNodeId, selectedEdge, nodes, connections]);

  const handleResetMission = () => {
    sfx.playTurretUpgrade();
    const expanded = migrateMissionTopology(mission);
    setNodes(expanded.nodes);
    setConnections(expanded.connections);
    setIngressPos({ x: 16, y: 185 });
    setSelectedNodeId(null);
    setSelectedEdge(null);
    setSidePanelTab('overview');
    setIsInspectorOpen(false);
    undoStackRef.current = [];
    setUndoToast(null);
    setNewlyAddedNodeIds(new Set());
    setCreatingEdgeKey(null);
    setIncidentActions([]);
    setIncidentNotice('');
    setRevealedHintsCount(0);
    setActiveStageIdx(0);
    lastServiceRetryConfigRef.current = expanded.nodes || [];
    setLiveSession(createLiveSession(mission));
    setFitTrigger(t => t + 1);
  };

  const handleToggleLiveRun = () => {
    setLiveSession(prev => {
      const nextRunning = !prev.isRunning;
      if (nextRunning && prev.simTimeSec === 0 && prev.history.length === 0) {
        const first = stepLiveSession(prev, liveInputsRef.current, 1).session;
        return { ...first, isRunning: true };
      }
      return { ...prev, isRunning: nextRunning };
    });
  };

  const handleStepLiveOnce = () => {
    setLiveSession(prev => {
      if (prev.isRunning) return prev;
      return stepLiveSession(prev, liveInputsRef.current, 1).session;
    });
  };

  const handleToggleLiveSpeed = () => {
    setLiveSession(prev => ({ ...prev, speed: prev.speed === 5 ? 1 : 5 }));
  };

  const handleTriggerLiveSpike = () => {
    setSpikePulseTrigger(c => c + 1);
    setLiveSession(prev => triggerLiveSpike(prev, mission));
  };

  const handleTriggerLiveSlowdown = () => {
    setLiveSession(prev => triggerLiveSlowdown(prev, 3, 350));
  };

  const handleResetLive = () => {
    setLiveSession(createLiveSession(mission));
  };

  const handleAddConnection = (fromId, toId, fromPort = 'right', toPort = 'left') => {
    if (!fromId || !toId || fromId === toId) return;
    const existingIdx = connections.findIndex(c => c.from === fromId && c.to === toId);
    if (existingIdx >= 0) {
      const existing = connections[existingIdx];
      if ((existing.fromPort || 'right') === fromPort && (existing.toPort || 'left') === toPort) {
        return;
      }
      setConnections(prev =>
        prev.map((c, i) => (i === existingIdx ? { ...c, fromPort, toPort } : c))
      );
      return;
    }
    if (!tryRecordIncidentAction(`Wired ${fromId} -> ${toId}`)) return;

    sfx.playTurretUpgrade();
    emitUiEvent('wire_connected', { fromId, toId, fromPort, toPort });
    if (addEdgeTimerRef.current) clearTimeout(addEdgeTimerRef.current);
    setCreatingEdgeKey(`${fromId}->${toId}`);
    addEdgeTimerRef.current = setTimeout(() => setCreatingEdgeKey(null), 300);
    setConnections(prev => [...prev, { from: fromId, to: toId, fromPort, toPort }]);
  };

  const handleRemoveConnection = (fromId, toId) => {
    const exists = connections.some(c => c.from === fromId && c.to === toId);
    if (!exists) return;
    if (!tryRecordIncidentAction(`Removed wire ${fromId} -> ${toId}`)) return;

    pushUndoSnapshot('Wire removed.');
    setConnections(prev => prev.filter(c => !(c.from === fromId && c.to === toId)));
    if (selectedEdge && selectedEdge.from === fromId && selectedEdge.to === toId) {
      setSelectedEdge(null);
      setIsInspectorOpen(false);
    }
  };

  // Spawns new component near drop target or visible viewport center without overlap
  const handleDeployWeapon = (weaponType, explicitPos = null) => {
    const reg = WEAPON_REGISTRY[weaponType];
    if (!tryRecordIncidentAction(`Deployed ${reg?.name || weaponType}`)) return;

    const inheritedRetry = inheritServiceRetryConfig(
      nodes,
      lastServiceRetryConfigRef.current,
      weaponType
    );

    const center =
      explicitPos || (viewportCenterRef.current ? viewportCenterRef.current() : { x: 485, y: 240 });
    const { x: targetX, y: targetY } = findNonOverlappingPosition({
      weaponType,
      existingNodes: nodes,
      ingressPos,
      preferredCenter: center
    });

    const newId = `${weaponType.toLowerCase()}-${Date.now().toString().slice(-4)}`;
    const newNode = {
      id: newId,
      groupId: newId,
      type: weaponType,
      tier: 1,
      count: 1,
      stateful: reg ? reg.stateType === 'STATEFUL' : false,
      routingAlgo: 'LEAST_CONN',
      evictionPolicy: 'LRU',
      cacheStrategy: 'CACHE_ASIDE',
      stampedeProtection: 'NONE',
      consistencyMode: 'STRONG',
      deliveryGuarantee: 'AT_LEAST_ONCE',
      ...inheritedRetry,
      x: targetX,
      y: targetY
    };
    markNodesAsNewlyAdded([newId]);
    setNodes(prev => [...prev, newNode]);
    setSelectedEdge(null);
    setSelectedNodeId(newId);
    setSidePanelTab('overview');
    setIsInspectorOpen(true);
    setIsAnalyticsOpen(false);
  };

  // Auto-arranges nodes cleanly Left-to-Right across active stages on the open whiteboard
  const handleTidyLayout = () => {
    sfx.playTurretUpgrade();
    recordChangeLabel('Tidied layout');
    const cleanIngress = { x: 16, y: 185 };
    setIngressPos(cleanIngress);
    const updatedPositions = computeTidyPositions(nodes, cleanIngress);

    setNodes(prev =>
      prev.map(n => (updatedPositions[n.id] ? { ...n, ...updatedPositions[n.id] } : n))
    );
    setTimeout(() => setFitTrigger(t => t + 1), 30);
  };

  const handleUpdateUsername = (nextName) => {
    const clean = String(nextName || '').trim().slice(0, 32);
    if (clean) setUsername(clean);
  };

  const handleAddCustomMission = async (customMission) => {
    const updated = [...missions, customMission];
    setMissions(updated);
    setCurrentMissionIdx(updated.length - 1);
    try {
      await fetch(`${API_BASE_URL}/api/custom-missions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(customMission)
      });
    } catch (e) {}
  };

  const handleInitiateSiege = async (skipPredictGate = false) => {
    const hasPrediction = selectedPredictionIdx !== null && selectedPredictionIdx !== undefined;
    if (isIncidentMode && !skipPredictGate && !hasPrediction) {
      setIsPredictPromptOpen(true);
      return;
    }
    setIsPredictPromptOpen(false);
    setIsIncidentConsoleOpen(false);
    setIsReplayPlaying(false);
    setLiveSession(prev => (prev.isRunning ? { ...prev, isRunning: false } : prev));
    setIsSiegeRunning(true);
    sfx.playLaserShot();
    emitUiEvent('test_started', { missionId: mission?.id });

    const report = await runSiegeEvaluation({
      mission,
      nodes,
      connections,
      onProgress: (prog) => setSiegeProgress(prog),
      hintsUsed: (isIncidentMode || isScenarioMode) ? revealedHintsCount : 0,
    });

    setIsSiegeRunning(false);
    setSiegeProgress(null);
    setSiegeReport(report);
    if (report?.replay?.snapshots?.length > 0) {
      setTestReplay(report.replay);
      setReplayIdx(report.replay.snapshots.length - 1);
      setIsScrubReplayActive(false);
      setIsScrubPlaying(false);
    }

    if (report.success) {
      sfx.playVictory();
      emitUiEvent('level_passed', { missionId: mission?.id, stars: report.stars });
      setBestStarsByMission(prev => ({
        ...prev,
        [mission.id]: Math.max(prev[mission.id] || 0, report.stars)
      }));

      if (
        mission.newWeaponReward &&
        WEAPON_REGISTRY[mission.newWeaponReward]
      ) {
        if (isLearnTrack) {
          const alreadyHad = learnedUnlocks.includes(mission.newWeaponReward);
          setLearnedUnlocks(prev => mergeLearnUnlocksAfterPass(prev, mission));
          if (!alreadyHad) {
            emitUiEvent('unlock', { componentId: mission.newWeaponReward });
            setUnlockedPopupWeapon(mission.newWeaponReward);
          }
        } else if (!unlockedWeapons.includes(mission.newWeaponReward)) {
          setUnlockedWeapons(prev => [...prev, mission.newWeaponReward]);
          emitUiEvent('unlock', { componentId: mission.newWeaponReward });
          setUnlockedPopupWeapon(mission.newWeaponReward);
        }
      }

      try {
        await fetch(`${API_BASE_URL}/api/siege-record`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username,
            missionId: mission.id,
            grade: report.grade,
            stars: report.stars,
            avgLatency: report.avgLatency,
            totalCost: metrics.totalCost,
            nodes,
            connections
          })
        });
      } catch (e) {}
    } else {
      sfx.playDefeat();
    }
  };

  const avgQps = Math.round((calcDauMillions * 1_000_000 * calcReqPerUser) / 86400);
  const peakQps = Math.round(avgQps * 2.5);
  const bandwidthMbps = Math.round((peakQps * calcPayloadKb * 8) / 1000);
  const storageTbPerYear = (
    ((calcDauMillions * 1_000_000 * (calcReqPerUser * 0.2) * calcPayloadKb) / 1_000_000_000) *
    365
  ).toFixed(1);

  const queueAlertMessages = (activeMetrics.queueAlerts || [])
    .filter(q => q.status === 'ACCUMULATING' && !activeMetrics.configErrors?.some(e => e.includes('Queue')))
    .map(
      q =>
        `Queue Backlog Growing (+${q.growthRate.toLocaleString()}/s): ${q.backlog.toLocaleString()} / ${q.bufferCapacity.toLocaleString()} buffered`
    );

  const activeAlerts = [
    ...(activeMetrics.configErrors || []),
    ...queueAlertMessages,
    ...(activeMetrics.spofWarnings || [])
  ];

  const prevAlertCountRef = useRef(0);
  useEffect(() => {
    if (activeAlerts.length > prevAlertCountRef.current && activeAlerts.length > 0) {
      emitUiEvent('alert', { count: activeAlerts.length, alert: activeAlerts[0] });
    }
    prevAlertCountRef.current = activeAlerts.length;
  }, [activeAlerts.length]);

  const selectedNode = selectedNodeId ? nodes.find(n => n.id === selectedNodeId) || null : null;
  const showSelectionPanel = Boolean(isInspectorOpen && (selectedNode || selectedEdge));
  const showAnalyticsDrawer = Boolean(!showSelectionPanel && isAnalyticsOpen);
  const selectedEdgeKey = selectedEdge ? `${selectedEdge.from}->${selectedEdge.to}` : null;

  const handleOpenObservabilityTab = (tabId) => {
    setDockTab(tabId === 'metrics' ? 'charts' : tabId);
    setIsDockExpanded(true);
  };

  return (
    <div
      aria-label="ArchArsenal Workspace"
      className="flex flex-col h-screen w-screen bg-[#0D1117] text-slate-100 overflow-hidden select-none"
    >
      <Header
        missions={missions}
        currentMission={currentMissionIdx}
        onSelectMission={(idx) => setCurrentMissionIdx(idx)}
        bestStarsByMission={bestStarsByMission}
        metrics={activeMetrics}
        userLevel={userRank}
        username={username}
        onChangeUsername={handleUpdateUsername}
        starsTotal={starsTotal}
        isSiegeRunning={isSiegeRunning}
        onToggleAnalytics={() => {
          setIsInspectorOpen(false);
          setSelectedNodeId(null);
          setSelectedEdge(null);
          setIsAnalyticsOpen(v => !v);
        }}
        onTidyLayout={handleTidyLayout}
        onRunTest={() => handleInitiateSiege()}
        onResetMission={handleResetMission}
        onOpenBrief={() =>
          isIncidentMode ? setIsIncidentConsoleOpen(true) : setIsBriefOpen(true)
        }
        onOpenCodex={() => setIsCodexOpen(true)}
        onOpenIaC={() => setIsIaCOpen(true)}
        onOpenCustomMission={() => setIsCustomMissionOpen(true)}
        onOpenLeaderboard={() => setIsLeaderboardOpen(true)}
        onOpenCalculator={() => setIsCalculatorOpen(true)}
        isMuted={isMuted}
        onToggleMute={() => setIsMuted(v => !v)}
        animationMode={animationMode}
        onChangeAnimationMode={(m) => setAnimationMode(normalizeAnimationMode(m))}
        onUnlockAll={() => setUnlockedWeapons(Object.keys(WEAPON_REGISTRY))}
      />

      <div className="flex-1 flex overflow-hidden relative">
        <ComponentPaletteRail
          unlockedWeapons={effectiveUnlockedWeapons}
          allowedWeapons={isLearnTrack ? effectiveUnlockedWeapons : null}
          onDeployWeapon={handleDeployWeapon}
          onOpenTutorial={(componentId) =>
            setActiveTutorial({ componentId, unlockedBanner: false })
          }
          currentCredits={metrics.totalCost}
          currentPower={metrics.totalPower}
          budget={mission.budget}
          maxPower={mission.maxPower}
          animationMode={animationMode}
        />

        <CanvasGrid
          mission={canvasMission}
          nodes={nodes}
          connections={connections}
          ingressPos={ingressPos}
          onMoveIngress={(x, y) => setIngressPos({ x, y })}
          selectedNodeId={selectedNodeId}
          selectedEdgeKey={selectedEdgeKey}
          onSelectNode={(id) => {
            setSelectedNodeId(id);
            setSelectedEdge(null);
            setSidePanelTab('overview');
            setIsInspectorOpen(Boolean(id));
            if (id) setIsAnalyticsOpen(false);
          }}
          onSelectEdge={(edge) => {
            setSelectedEdge(edge);
            setSelectedNodeId(null);
            setSidePanelTab('overview');
            setIsInspectorOpen(Boolean(edge));
            if (edge) setIsAnalyticsOpen(false);
          }}
          onDoubleClickNode={(id) => {
            setSelectedNodeId(id);
            setSelectedEdge(null);
            setSidePanelTab('overview');
            setIsInspectorOpen(true);
            setIsAnalyticsOpen(false);
          }}
          onOpenBehaviorTab={(id) => {
            setSelectedNodeId(id);
            setSelectedEdge(null);
            setSidePanelTab('behavior');
            setIsInspectorOpen(true);
            setIsAnalyticsOpen(false);
          }}
          onDropWeapon={handleDeployWeapon}
          metrics={activeMetrics}
          trafficProfile={canvasMission.trafficProfile}
          isSiegeRunning={isSiegeRunning || liveSession.isRunning}
          onMoveNode={handleMoveNode}
          onAddConnection={handleAddConnection}
          onRemoveConnection={handleRemoveConnection}
          onUpgradeTier={handleUpgradeTier}
          onDowngradeTier={handleDowngradeTier}
          onUpdateCount={handleUpdateCount}
          onDeleteNode={handleDeleteNode}
          activeAlerts={activeAlerts}
          onOpenObservability={(tab = 'logs') => {
            handleOpenObservabilityTab(tab);
          }}
          fitTrigger={fitTrigger}
          viewportCenterRef={viewportCenterRef}
          lastChangeDelta={lastChangeDelta}
          onOpenIncidentConsole={() => setIsIncidentConsoleOpen(true)}
          incidentActionsUsed={incidentActions.length}
          incidentMaxActions={maxIncidentActions}
          incidentPredictionSelected={selectedPredictionIdx !== null && selectedPredictionIdx !== undefined}
          incidentRevealedHintsCount={revealedHintsCount}
          onRevealIncidentHint={() => {
            const total = mission?.progressiveHints?.length || 0;
            setRevealedHintsCount(c => Math.min(total, c + 1));
          }}
          incidentReplayKeyframes={incidentTimeline?.keyframes || []}
          incidentReplayIdx={incidentReplayIdx}
          isReplayPlaying={isReplayPlaying}
          onSelectReplayStep={(idx) => {
            setIsReplayPlaying(false);
            setIncidentReplayIdx(idx);
          }}
          onToggleReplayPlay={() => setIsReplayPlaying(v => !v)}
          scenarioStageIdx={activeStageIdx}
          onSelectScenarioStage={(idx) => setActiveStageIdx(idx)}
          scenarioRevealedHintsCount={revealedHintsCount}
          onRevealScenarioHint={() => {
            const total = mission?.hints?.length || mission?.progressiveHints?.length || 0;
            setRevealedHintsCount(c => Math.min(total, c + 1));
          }}
          animationMode={animationMode}
          spikePulseTrigger={spikePulseTrigger}
          newlyAddedNodeIds={newlyAddedNodeIds}
          creatingEdgeKey={creatingEdgeKey}
        />

        <SelectionSidePanel
          selectedNode={selectedNode}
          selectedEdge={selectedEdge}
          isOpen={showSelectionPanel}
          animationMode={animationMode}
          nodes={nodes}
          metrics={activeMetrics}
          nodeHistory={activeNodeHistory}
          logSource={logSourceRef.current}
          budget={mission.budget}
          currentCost={metrics.totalCost}
          maxPower={mission.maxPower}
          currentPower={metrics.totalPower}
          activeTab={sidePanelTab}
          onSelectTab={setSidePanelTab}
          onClose={() => {
            setSelectedNodeId(null);
            setSelectedEdge(null);
            setIsInspectorOpen(false);
          }}
          onSelectNode={(id, targetTab = 'overview') => {
            setSelectedEdge(null);
            setSelectedNodeId(id);
            setSidePanelTab(targetTab);
            setIsInspectorOpen(true);
          }}
          onSetTier={handleSetTier}
          onUpdateCount={handleUpdateCount}
          onToggleStateful={handleToggleStateful}
          onUpdateNodeConfig={handleUpdateNodeConfig}
          onDeleteNode={handleDeleteNode}
          onRemoveConnection={handleRemoveConnection}
          onOpenTutorial={(componentId) =>
            setActiveTutorial({ componentId, unlockedBanner: false })
          }
        />

        <Presence show={showAnalyticsDrawer} preset="panelRight" animationMode={animationMode}>
          {({ style: anaStyle, phase: anaPhase, isExiting }) => (
            <aside
              data-presence-state={anaPhase}
              style={{ ...anaStyle, pointerEvents: isExiting ? 'none' : undefined }}
              className="w-[360px] bg-[#141922] border-l border-[#283140] flex flex-col h-full z-20 shrink-0"
            >
              <AnalyticsPanel
                mission={canvasMission}
                nodes={nodes}
                connections={connections}
                metrics={activeMetrics}
                selectedNodeId={selectedNodeId}
                onOpenInspector={() => {
                  setIsAnalyticsOpen(false);
                  if (selectedNodeId) setIsInspectorOpen(true);
                }}
                onClose={() => setIsAnalyticsOpen(false)}
                onChangeDrawerTab={(tab) => handleOpenObservabilityTab(tab)}
              />
            </aside>
          )}
        </Presence>

        {/* Card Removal Undo Toast */}
        <div className="pointer-events-none fixed bottom-14 left-1/2 -translate-x-1/2 z-50">
          <Presence show={Boolean(undoToast)} preset="popover" animationMode={animationMode}>
            {({ style: toastStyle, phase: toastPhase, isExiting }) => (
              <div
                data-testid="undo-toast"
                data-presence-state={toastPhase}
                style={{ ...toastStyle, pointerEvents: isExiting ? 'none' : 'auto' }}
                className="px-3.5 py-2 rounded-lg bg-[#1A212D] border border-[#39465A] shadow-[var(--shadow-panel)] flex items-center gap-3 text-xs text-slate-100 font-medium"
              >
                <span>{undoToast?.message || 'Card removed.'}</span>
                <button
                  type="button"
                  data-testid="undo-toast-btn"
                  onClick={handleUndo}
                  className="px-2 py-0.5 rounded bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold text-[11px]"
                >
                  Undo
                </button>
              </div>
            )}
          </Presence>
        </div>
      </div>

      <BottomDock
        liveSession={liveSession}
        mission={liveSession.isRunning ? mission : canvasMission}
        metrics={activeMetrics}
        nodes={nodes}
        logSource={logSourceRef.current}
        testReplay={testReplay}
        replayIdx={replayIdx}
        isReplayPlaying={isScrubPlaying}
        isReplayActive={isScrubReplayActive}
        expanded={isDockExpanded}
        activeTab={dockTab}
        animationMode={animationMode}
        onToggleExpanded={setIsDockExpanded}
        onSelectTab={(tab) => {
          setDockTab(tab);
          setIsDockExpanded(true);
        }}
        onToggleRun={handleToggleLiveRun}
        onStepOnce={handleStepLiveOnce}
        onToggleSpeed={handleToggleLiveSpeed}
        onTriggerSpike={handleTriggerLiveSpike}
        onTriggerSlowdown={handleTriggerLiveSlowdown}
        onResetLive={handleResetLive}
        onSelectReplaySecond={(idx) => {
          setIsScrubPlaying(false);
          setIsScrubReplayActive(true);
          setReplayIdx(idx);
        }}
        onToggleReplayPlay={() => {
          if (!isScrubReplayActive) {
            setIsScrubReplayActive(true);
            setReplayIdx(0);
            setIsScrubPlaying(true);
            return;
          }
          if (!isScrubPlaying && replayIdx >= ((testReplay?.snapshots?.length || 1) - 1)) {
            setReplayIdx(0);
          }
          setIsScrubPlaying(v => !v);
        }}
        onExitReplay={() => {
          setIsScrubPlaying(false);
          setIsScrubReplayActive(false);
        }}
      />

      {/* Traffic & Scale Estimator Modal */}
      {isCalculatorOpen && (
        <div
          onClick={() => setIsCalculatorOpen(false)}
          className="fixed inset-0 bg-[var(--overlay-backdrop)] anim-modal-backdrop flex items-center justify-center p-4 z-50"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-[#141922] border border-[#39465A] rounded-2xl shadow-[var(--shadow-panel)] overflow-hidden anim-modal-panel"
          >
            <div className="p-4 border-b border-[#283140] flex items-center justify-between bg-[#1A212D]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-amber-950/60 border border-amber-500/40 flex items-center justify-center">
                  <Calculator className="w-4 h-4 text-amber-400" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-100">Traffic & Scale Estimator</h2>
                  <div className="text-[11px] text-slate-400">
                    Translate daily users into live requests/sec
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCalculatorOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[#242D3B] text-slate-400 hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-[#10141B] border border-[#283140]">
                  <label className="text-[10px] text-slate-400 font-semibold block mb-1">
                    Daily Users (M)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={calcDauMillions}
                    onChange={(e) => setCalcDauMillions(Math.max(1, Number(e.target.value)))}
                    className="w-full bg-[#1A212D] border border-[#39465A] rounded-lg px-2.5 py-1.5 text-slate-100 font-mono text-sm"
                  />
                </div>
                <div className="p-3 rounded-xl bg-[#10141B] border border-[#283140]">
                  <label className="text-[10px] text-slate-400 font-semibold block mb-1">
                    Actions / Day
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={calcReqPerUser}
                    onChange={(e) => setCalcReqPerUser(Math.max(1, Number(e.target.value)))}
                    className="w-full bg-[#1A212D] border border-[#39465A] rounded-lg px-2.5 py-1.5 text-slate-100 font-mono text-sm"
                  />
                </div>
                <div className="p-3 rounded-xl bg-[#10141B] border border-[#283140]">
                  <label className="text-[10px] text-slate-400 font-semibold block mb-1">
                    Payload (KB)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={calcPayloadKb}
                    onChange={(e) => setCalcPayloadKb(Math.max(1, Number(e.target.value)))}
                    className="w-full bg-[#1A212D] border border-[#39465A] rounded-lg px-2.5 py-1.5 text-slate-100 font-mono text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 font-mono">
                <div className="p-3 rounded-xl bg-[#1A212D] border border-[#39465A]">
                  <span className="text-[10px] text-[#2DD4BF] font-bold block">AVERAGE TRAFFIC</span>
                  <span className="text-lg font-bold text-slate-100">{avgQps.toLocaleString()} req/s</span>
                </div>
                <div className="p-3 rounded-xl bg-[#1A212D] border border-[#39465A]">
                  <span className="text-[10px] text-[#FB923C] font-bold block">PEAK SURGE (2.5×)</span>
                  <span className="text-lg font-bold text-amber-300">{peakQps.toLocaleString()} req/s</span>
                </div>
                <div className="p-3 rounded-xl bg-[#1A212D] border border-[#39465A]">
                  <span className="text-[10px] text-[#60A5FA] font-bold block">BANDWIDTH</span>
                  <span className="text-base font-bold text-sky-300">{bandwidthMbps.toLocaleString()} Mbps</span>
                </div>
                <div className="p-3 rounded-xl bg-[#1A212D] border border-[#39465A]">
                  <span className="text-[10px] text-emerald-400 font-bold block">1-YEAR STORAGE</span>
                  <span className="text-base font-bold font-mono tabular-nums text-emerald-300">{storageTbPerYear} TB / yr</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {incidentNotice && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-xl bg-rose-950 text-rose-100 border border-rose-500 shadow-[var(--shadow-panel)] flex items-center gap-3 text-xs font-bold">
          <span>{incidentNotice}</span>
          <button
            type="button"
            onClick={() => setIncidentNotice('')}
            className="p-0.5 rounded hover:bg-rose-800"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <SiegeReportModal
        report={siegeReport}
        mission={mission}
        selectedPredictionIdx={selectedPredictionIdx}
        actionsTaken={incidentActions}
        lastChangeDelta={lastChangeDelta}
        onNextMission={() => {
          setSiegeReport(null);
          setCurrentMissionIdx(prev => Math.min(missions.length - 1, prev + 1));
        }}
        onRetry={() => setSiegeReport(null)}
        onScrubReplay={() => {
          setSiegeReport(null);
          setIsScrubReplayActive(true);
          const firstMarker = testReplay?.markers?.[0]?.index ?? 0;
          setReplayIdx(firstMarker);
          setIsScrubPlaying(false);
        }}
        isLastMission={currentMissionIdx === missions.length - 1}
      />

      {isPredictPromptOpen && isIncidentMode && (
        <PredictionCardModal
          isOpen={isPredictPromptOpen}
          mission={mission}
          selectedPredictionIdx={selectedPredictionIdx}
          predictionOrder={predictionOrder}
          onSelectPrediction={setSelectedPredictionIdx}
          onConfirmRun={() => handleInitiateSiege(true)}
          onClose={() => setIsPredictPromptOpen(false)}
        />
      )}

      {isIncidentConsoleOpen && isIncidentMode && (
        <IncidentConsoleModal
          isOpen={isIncidentConsoleOpen}
          onClose={() => setIsIncidentConsoleOpen(false)}
          mission={mission}
          metrics={
            (liveSession.isRunning || liveSession.simTimeSec > 0)
              ? activeMetrics
              : (observabilityWindow?.lastMetrics || activeMetrics)
          }
          nodes={nodes}
          connections={connections}
          logSource={logSourceRef.current}
          nodeHistory={activeNodeHistory}
          selectedPredictionIdx={selectedPredictionIdx}
          predictionOrder={predictionOrder}
          onSelectPrediction={setSelectedPredictionIdx}
          revealedHintsCount={revealedHintsCount}
          onRevealHint={() => {
            const total = mission?.progressiveHints?.length || 0;
            setRevealedHintsCount(c => Math.min(total, c + 1));
          }}
          actionsTaken={incidentActions}
          maxActions={maxIncidentActions}
          onStartTest={() => handleInitiateSiege()}
        />
      )}

      {unlockedPopupWeapon && (
        <UnlockCelebrationModal
          weaponId={unlockedPopupWeapon}
          onWatchTutorial={() => {
            const compId = unlockedPopupWeapon;
            setUnlockedPopupWeapon(null);
            setSeenTutorials(prev => (prev.includes(compId) ? prev : [...prev, compId]));
            setActiveTutorial({ componentId: compId, unlockedBanner: true });
          }}
          onClose={() => setUnlockedPopupWeapon(null)}
        />
      )}

      {activeTutorial && (
        <ComponentTutorialModal
          componentId={activeTutorial.componentId}
          unlockedBanner={Boolean(activeTutorial.unlockedBanner)}
          onClose={() => setActiveTutorial(null)}
          onSkipAll={() => {
            setSkipAllTutorials(true);
            setActiveTutorial(null);
          }}
        />
      )}

      {isBriefOpen && (
        <ProblemBriefModal
          mission={mission}
          nodes={nodes}
          metrics={metrics}
          onClose={() => setIsBriefOpen(false)}
        />
      )}
      {isCodexOpen && <ConceptCodexModal onClose={() => setIsCodexOpen(false)} />}
      {isIaCOpen && <IaCExportModal nodes={nodes} onClose={() => setIsIaCOpen(false)} />}
      {isCustomMissionOpen && (
        <CustomMissionModal
          onCreateMission={handleAddCustomMission}
          onClose={() => setIsCustomMissionOpen(false)}
        />
      )}
      {isLeaderboardOpen && (
        <LeaderboardModal
          username={username}
          onChangeUsername={handleUpdateUsername}
          onClose={() => setIsLeaderboardOpen(false)}
        />
      )}
    </div>
  );
}
