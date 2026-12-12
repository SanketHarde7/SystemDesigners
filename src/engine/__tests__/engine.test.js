import { describe, it, expect } from 'vitest';
import { solveNetworkTopology, getNodeCapacity, step } from '../simulation';
import { buildAutoConnections } from '../graph';
import { runSiegeEvaluation } from '../judge';
import { MISSIONS } from '../../constants/levels';
import { applySiegeRecord } from '../../../server/leaderboard';

describe('Architecture Simulation Engine & Judge', () => {
  describe('Issue 1: Shared Database Capacity (Single Primary vs Shards)', () => {
    it('caps SQL DATABASE writes at 1x Primary while scaling reads with replicas', () => {
      const cap1 = getNodeCapacity('DATABASE', 1, 1);
      const cap3 = getNodeCapacity('DATABASE', 1, 3);
      expect(cap1).toEqual({ rps: 2300, readRps: 1600, writeRps: 700, bufferCapacity: 0 });
      expect(cap3).toEqual({ rps: 5500, readRps: 4800, writeRps: 700, bufferCapacity: 0 });

      const shard3 = getNodeCapacity('SHARD_DB', 1, 3);
      expect(shard3).toEqual({ rps: 67500, readRps: 48000, writeRps: 19500, bufferCapacity: 0 });
    });

    it('keeps SQL writeLoad unchanged when adding 4 replicas or 4 SQL nodes under write-only traffic', () => {
      const srv = { id: 'srv-1', type: 'SERVER', tier: 3, count: 3, stateful: false };
      const writeOnly = { read: 0, write: 1, static: 0, bot: 0 };

      const res1 = solveNetworkTopology({
        nodes: [srv, { id: 'db-1', type: 'DATABASE', tier: 1, count: 1, consistencyMode: 'STRONG' }],
        connections: [{ from: 'srv-1', to: 'db-1' }],
        targetRps: 2800,
        trafficProfile: writeOnly
      });
      const res4Replicas = solveNetworkTopology({
        nodes: [srv, { id: 'db-1', type: 'DATABASE', tier: 1, count: 4, consistencyMode: 'STRONG' }],
        connections: [{ from: 'srv-1', to: 'db-1' }],
        targetRps: 2800,
        trafficProfile: writeOnly
      });
      const res4Nodes = solveNetworkTopology({
        nodes: [
          srv,
          { id: 'db-1', type: 'DATABASE', tier: 1, count: 1, consistencyMode: 'STRONG' },
          { id: 'db-2', type: 'DATABASE', tier: 1, count: 1, consistencyMode: 'STRONG' },
          { id: 'db-3', type: 'DATABASE', tier: 1, count: 1, consistencyMode: 'STRONG' },
          { id: 'db-4', type: 'DATABASE', tier: 1, count: 1, consistencyMode: 'STRONG' }
        ],
        connections: [1, 2, 3, 4].map(i => ({ from: 'srv-1', to: `db-${i}` })),
        targetRps: 2800,
        trafficProfile: writeOnly
      });

      expect(res1.dbLoad).toBeCloseTo(4.0, 2);
      expect(res4Replicas.dbLoad).toBeCloseTo(4.0, 2);
      expect(res4Nodes.dbLoad).toBeCloseTo(4.0, 2);

      // Read-only traffic DOES scale 4x across replicas
      const readRes1 = solveNetworkTopology({
        nodes: [srv, { id: 'db-1', type: 'DATABASE', tier: 1, count: 1, consistencyMode: 'STRONG' }],
        connections: [{ from: 'srv-1', to: 'db-1' }],
        targetRps: 3200,
        trafficProfile: { read: 1, write: 0, static: 0, bot: 0 }
      });
      const readRes4 = solveNetworkTopology({
        nodes: [srv, { id: 'db-1', type: 'DATABASE', tier: 1, count: 4, consistencyMode: 'STRONG' }],
        connections: [{ from: 'srv-1', to: 'db-1' }],
        targetRps: 3200,
        trafficProfile: { read: 1, write: 0, static: 0, bot: 0 }
      });
      expect(readRes1.dbLoad).toBeCloseTo(2.0, 2);
      expect(readRes4.dbLoad).toBeCloseTo(0.5, 2);

      // SHARD_DB scales BOTH reads and writes
      const shard1 = solveNetworkTopology({
        nodes: [srv, { id: 'sh-1', type: 'SHARD_DB', tier: 1, count: 1, consistencyMode: 'STRONG' }],
        connections: [{ from: 'srv-1', to: 'sh-1' }],
        targetRps: 13000,
        trafficProfile: writeOnly
      });
      const shard4 = solveNetworkTopology({
        nodes: [srv, { id: 'sh-1', type: 'SHARD_DB', tier: 1, count: 4, consistencyMode: 'STRONG' }],
        connections: [{ from: 'srv-1', to: 'sh-1' }],
        targetRps: 13000,
        trafficProfile: writeOnly
      });
      expect(shard1.dbLoad).toBeCloseTo(2.0, 2);
      expect(shard4.dbLoad).toBeCloseTo(0.5, 2);
    });
  });

  describe('Issue 2 & Phase A: Free Directed Queue Routing vs Synchronous Paths', () => {
    it('allows Server -> Queue -> Database under read traffic and degrades via synchronous queue wait latency', () => {
      const res = solveNetworkTopology({
        nodes: [
          { id: 'srv-1', type: 'SERVER', tier: 3, count: 2, stateful: false },
          { id: 'q-1', type: 'MESSAGE_QUEUE', tier: 2, count: 1, deliveryGuarantee: 'AT_LEAST_ONCE' },
          { id: 'db-1', type: 'DATABASE', tier: 3, count: 1, consistencyMode: 'STRONG' }
        ],
        connections: [
          { from: 'srv-1', to: 'q-1' },
          { from: 'q-1', to: 'db-1' }
        ],
        targetRps: 3000,
        trafficProfile: { read: 1.0, write: 0.0, static: 0, bot: 0 }
      });

      expect(res.hasSPOF).toBe(true);
      expect(res.latencyMs).toBeGreaterThanOrEqual(450);
      expect(res.edgeTraffic['srv-1->q-1'].rps).toBe(3000);
      expect(res.edgeTraffic['q-1->db-1'].rps).toBe(3000);
      expect(res.configErrors).toEqual([]);
    });

    it('supports Server -> Cache -> Database synchronous read-through path', () => {
      const res = solveNetworkTopology({
        nodes: [
          { id: 'srv-1', type: 'SERVER', tier: 3, count: 2, stateful: false },
          { id: 'cache-1', type: 'CACHE', tier: 2, count: 1, evictionPolicy: 'LRU', cacheStrategy: 'CACHE_ASIDE' },
          { id: 'q-1', type: 'MESSAGE_QUEUE', tier: 2, count: 1, deliveryGuarantee: 'AT_LEAST_ONCE' },
          { id: 'db-1', type: 'DATABASE', tier: 3, count: 1, consistencyMode: 'STRONG' }
        ],
        connections: [
          { from: 'srv-1', to: 'cache-1' },
          { from: 'cache-1', to: 'db-1' },
          { from: 'srv-1', to: 'q-1' },
          { from: 'q-1', to: 'db-1' }
        ],
        targetRps: 4000,
        trafficProfile: { read: 0.5, write: 0.5, static: 0, bot: 0 }
      });

      expect(res.hasSPOF).toBe(false);
      expect(res.edgeTraffic['srv-1->q-1'].kind).toBe('ASYNC');
      expect(res.edgeTraffic['cache-1->db-1'].kind).toBe('CACHE_MISS');
    });

    it('wires compute to both database and queue in buildAutoConnections', () => {
      const conns = buildAutoConnections([
        { id: 'lb-1', type: 'LOAD_BALANCER' },
        { id: 'srv-1', type: 'SERVER' },
        { id: 'cache-1', type: 'CACHE' },
        { id: 'q-1', type: 'MESSAGE_QUEUE' },
        { id: 'db-1', type: 'DATABASE' }
      ]);

      expect(conns).toContainEqual({ from: 'srv-1', to: 'db-1' });
      expect(conns).toContainEqual({ from: 'srv-1', to: 'q-1' });
      expect(conns).toContainEqual({ from: 'q-1', to: 'db-1' });
      expect(conns).toContainEqual({ from: 'srv-1', to: 'cache-1' });
    });
  });

  describe('Issue 3: Multi-Queue & Direct Sync Shared DB Capacity', () => {
    it('shares one 3,800 writes/s DB across two queues sending 7,000 writes/s total and builds backlog', () => {
      const nodes = [
        { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 2, routingAlgo: 'ROUND_ROBIN' },
        { id: 'srv-1', type: 'SERVER', tier: 3, count: 2, stateful: false },
        { id: 'srv-2', type: 'SERVER', tier: 3, count: 2, stateful: false },
        { id: 'q-1', type: 'MESSAGE_QUEUE', tier: 2, count: 1, deliveryGuarantee: 'AT_LEAST_ONCE' },
        { id: 'q-2', type: 'MESSAGE_QUEUE', tier: 2, count: 1, deliveryGuarantee: 'AT_LEAST_ONCE' },
        { id: 'db-1', type: 'DATABASE', tier: 3, count: 1, consistencyMode: 'STRONG' }
      ];
      const connections = [
        { from: 'lb-1', to: 'srv-1' },
        { from: 'lb-1', to: 'srv-2' },
        { from: 'srv-1', to: 'q-1' },
        { from: 'srv-2', to: 'q-2' },
        { from: 'q-1', to: 'db-1' },
        { from: 'q-2', to: 'db-1' },
        { from: 'srv-1', to: 'db-1' }
      ];

      const res = solveNetworkTopology({
        nodes,
        connections,
        targetRps: 7000,
        trafficProfile: { read: 0, write: 1, static: 0, bot: 0 }
      });

      // Combined writes reaching DB cannot exceed DB capacity (3,800 -> dbLoad = 1.0), NOT 184%
      expect(res.dbLoad).toBeCloseTo(1.0, 2);
      expect(res.hasSPOF).toBe(true);
      expect(res.queueAlerts.length).toBe(2);
      res.queueAlerts.forEach(alert => {
        expect(alert.drainRate).toBe(1900);
        expect(alert.growthRate).toBe(1600);
      });
      expect(res.queueBacklogPeak).toBeGreaterThan(0);
    });

    it('deducts direct synchronous writes from DB capacity before allocating queue drain', () => {
      const nodes = [
        { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 2, routingAlgo: 'ROUND_ROBIN' },
        { id: 'srv-sync', type: 'SERVER', tier: 3, count: 2, stateful: false },
        { id: 'srv-async', type: 'SERVER', tier: 3, count: 2, stateful: false },
        { id: 'q-1', type: 'MESSAGE_QUEUE', tier: 2, count: 1, deliveryGuarantee: 'AT_LEAST_ONCE' },
        { id: 'db-1', type: 'DATABASE', tier: 3, count: 1, consistencyMode: 'STRONG' }
      ];
      const connections = [
        { from: 'lb-1', to: 'srv-sync' },
        { from: 'lb-1', to: 'srv-async' },
        { from: 'srv-sync', to: 'db-1' },
        { from: 'srv-async', to: 'q-1' },
        { from: 'q-1', to: 'db-1' },
        { from: 'srv-async', to: 'db-1' }
      ];

      // 5,000 total writes -> 2,500 direct sync + 2,500 async -> remaining DB = 3,800 - 2,500 = 1,300
      const res = solveNetworkTopology({
        nodes,
        connections,
        targetRps: 5000,
        trafficProfile: { read: 0, write: 1, static: 0, bot: 0 }
      });

      expect(res.queueAlerts.length).toBe(1);
      expect(res.queueAlerts[0].drainRate).toBe(1300);
      expect(res.queueAlerts[0].growthRate).toBe(1200);
      expect(res.dbLoad).toBeCloseTo(1.0, 2);
      expect(res.hasSPOF).toBe(true);
    });
  });

  describe('Issues 2b, 3, 4 & 5: Queue Overload, Burst Drain, Reporting & Worker Consumer', () => {
    it('grows queue backlog tick-by-tick until overflow on sustained overload', () => {
      const nodes = [
        { id: 'srv-1', type: 'SERVER', tier: 3, count: 3, stateful: false },
        { id: 'q-1', type: 'MESSAGE_QUEUE', tier: 2, count: 1, deliveryGuarantee: 'AT_LEAST_ONCE' },
        { id: 'db-1', type: 'DATABASE', tier: 1, count: 1, consistencyMode: 'STRONG' }
      ];
      const connections = [
        { from: 'srv-1', to: 'q-1' },
        { from: 'q-1', to: 'db-1' }
      ];

      let state = { queueDepths: {}, droppedWrites: 0, replicationLagMs: 0, elapsedSec: 0 };
      const depths = [];
      const drops = [];
      for (let t = 0; t < 6; t++) {
        const tick = solveNetworkTopology({
          nodes,
          connections,
          targetRps: 8000,
          trafficProfile: { read: 0, write: 1, static: 0, bot: 0 },
          simState: state,
          dt: 1
        });
        depths.push(tick.nodeStatus['q-1'].queueBacklog);
        drops.push(tick.droppedWrites);
        state = tick.nextSimState;
      }

      expect(depths).toEqual([7300, 14600, 21900, 29200, 30000, 30000]);
      expect(drops[3]).toBe(0);
      expect(drops[4]).toBe(6500);
      expect(drops[5]).toBe(7300);
    });

    it('emits non-repeating wave queue diagnostics distinguishing ingest limit vs buffer overflow', async () => {
      const m5 = MISSIONS.find(m => m.id === 5);
      const t1Nodes = [
        ...m5.initialNodes,
        { id: 'q-1', type: 'MESSAGE_QUEUE', tier: 1, count: 1, deliveryGuarantee: 'AT_LEAST_ONCE' }
      ];
      const t1Conns = [
        { from: 'lb-1', to: 'srv-1' },
        { from: 'srv-1', to: 'cache-1' },
        { from: 'srv-1', to: 'db-1' },
        { from: 'srv-1', to: 'q-1' },
        { from: 'q-1', to: 'db-1' }
      ];

      const report = await runSiegeEvaluation({
        mission: m5,
        nodes: t1Nodes,
        connections: t1Conns,
        stepDelayMs: 0
      });

      expect(report.success).toBe(false);
      const queueDiags = report.diagnostics.filter(d => d.includes('q-1'));
      expect(queueDiags.length).toBe(1);
      expect(queueDiags[0]).toContain('ingest limit');
      expect(queueDiags[0]).toContain('buffer');
      expect(report.waveResults[1].bufferCapacity).toBe(6000);
      expect(report.waveResults[1].queueBacklogPeak).toBeLessThanOrEqual(
        report.waveResults[1].bufferCapacity
      );
      expect(report.waveResults[1].droppedWrites).toBeGreaterThan(0);

      // Verify step() purity & bounded peak under overflow directly
      const inputs = {
        nodes: t1Nodes,
        connections: t1Conns,
        targetRps: m5.targetRps * 1.85,
        trafficProfile: m5.trafficProfile,
        requiresStrongConsistency: true
      };
      const initial = { queueDepths: {}, droppedWrites: 0, replicationLagMs: 0, elapsedSec: 0 };
      const snap = JSON.stringify(initial);
      const s1 = step(initial, inputs, 1);
      expect(JSON.stringify(initial)).toBe(snap);
      expect(s1.metrics.queueBacklogPeak).toBeLessThanOrEqual(6000);
      const s1Repeat = step(initial, inputs, 1);
      expect(s1Repeat).toEqual(s1);
    });

    it('reports burst absorption and Wave 3 drain cleanly on Mission 5 with Tier 2 Kafka', async () => {
      const m5 = MISSIONS.find(m => m.id === 5);
      const report = await runSiegeEvaluation({
        mission: m5,
        nodes: [
          ...m5.initialNodes,
          { id: 'q-1', type: 'MESSAGE_QUEUE', tier: 2, count: 1, deliveryGuarantee: 'AT_LEAST_ONCE' }
        ],
        connections: [
          { from: 'lb-1', to: 'srv-1' },
          { from: 'srv-1', to: 'cache-1' },
          { from: 'srv-1', to: 'db-1' },
          { from: 'srv-1', to: 'q-1' },
          { from: 'q-1', to: 'db-1' }
        ],
        stepDelayMs: 0
      });

      expect(report.success).toBe(true);
      expect(report.waveResults[1].hasQueue).toBe(true);
      expect(report.waveResults[1].queueBacklogPeak).toBeGreaterThan(10000);
      expect(report.waveResults[1].bufferCapacity).toBe(30000);
      expect(report.waveResults[1].endBacklog).toBeGreaterThan(0);
      expect(report.waveResults[2].endBacklog).toBe(0);
      expect(report.waveResults[2].drained).toBe(true);
    });

    it('accepts Queue -> Worker -> Database consumer pattern without Reverse Data Flow error', async () => {
      const m5 = MISSIONS.find(m => m.id === 5);
      const nodes = [
        { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 2, routingAlgo: 'LEAST_CONN' },
        { id: 'srv-prod', type: 'SERVER', tier: 3, count: 3, stateful: false },
        { id: 'cache-1', type: 'CACHE', tier: 2, count: 1, evictionPolicy: 'LRU', cacheStrategy: 'CACHE_ASIDE' },
        { id: 'q-1', type: 'MESSAGE_QUEUE', tier: 2, count: 1, deliveryGuarantee: 'AT_LEAST_ONCE' },
        { id: 'srv-worker', type: 'SERVER', tier: 3, count: 1, stateful: false },
        { id: 'db-1', type: 'DATABASE', tier: 3, count: 1, consistencyMode: 'STRONG' }
      ];
      const connections = [
        { from: 'lb-1', to: 'srv-prod' },
        { from: 'srv-prod', to: 'cache-1' },
        { from: 'srv-prod', to: 'db-1' },
        { from: 'srv-prod', to: 'q-1' },
        { from: 'q-1', to: 'srv-worker' },
        { from: 'srv-worker', to: 'db-1' }
      ];

      const single = solveNetworkTopology({
        nodes,
        connections,
        targetRps: m5.targetRps,
        trafficProfile: m5.trafficProfile,
        requiresStrongConsistency: true
      });
      expect(single.configErrors.some(e => e.includes('Reverse Data Flow'))).toBe(false);
      expect(single.edgeTraffic['q-1->srv-worker'].rps).toBeCloseTo(3060, 0);
      expect(single.edgeTraffic['srv-worker->db-1'].rps).toBeCloseTo(3060, 0);

      const siege = await runSiegeEvaluation({ mission: m5, nodes, connections, stepDelayMs: 0 });
      expect(siege.success).toBe(true);
    });
  });

  describe('Issue 4 / 6 / 7 / 9: Connectivity, Chaos Flag, Mission Copy & Determinism', () => {
    it('flags disconnected component islands as SPOF and isolates capacity', () => {
      const res = solveNetworkTopology({
        nodes: [
          { id: 'cdn-1', type: 'CDN', tier: 2, count: 1 },
          { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 1 },
          { id: 'srv-1', type: 'SERVER', tier: 2, count: 2 },
          { id: 'db-1', type: 'DATABASE', tier: 2, count: 1 }
        ],
        connections: [
          { from: 'cdn-1', to: 'lb-1' },
          { from: 'srv-1', to: 'db-1' }
        ],
        targetRps: 1000,
        trafficProfile: { read: 0.8, write: 0.2, static: 0, bot: 0 }
      });

      expect(res.hasSPOF).toBe(true);
      expect(res.latencyMs).toBe(999);
      expect(res.nodeStatus['srv-1'].isUnconnected).toBe(true);
      expect(res.nodeStatus['db-1'].isUnconnected).toBe(true);
    });

    it('runs chaos based on mission.chaos field (covering custom scenarios) and stays deterministic', async () => {
      const customChaosMission = {
        id: 1799999999999,
        title: 'Custom Chaos Scenario',
        targetRps: 5000,
        budget: 5000,
        maxPower: 500,
        chaos: true,
        trafficProfile: { read: 0.8, write: 0.2, static: 0, bot: 0 }
      };

      const singleLbNodes = [
        { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 1, routingAlgo: 'LEAST_CONN' },
        { id: 'srv-1', type: 'SERVER', tier: 3, count: 2, stateful: false },
        { id: 'db-1', type: 'DATABASE', tier: 3, count: 1, consistencyMode: 'STRONG' }
      ];
      const conns = [
        { from: 'lb-1', to: 'srv-1' },
        { from: 'srv-1', to: 'db-1' }
      ];

      const run1 = await runSiegeEvaluation({
        mission: customChaosMission,
        nodes: singleLbNodes,
        connections: conns,
        stepDelayMs: 0
      });
      const run2 = await runSiegeEvaluation({
        mission: customChaosMission,
        nodes: singleLbNodes,
        connections: conns,
        stepDelayMs: 0
      });

      expect(run1.success).toBe(false);
      expect(run1.waveResults[2].chaosVictimId).toBe('lb-1');
      expect(run1.waveResults[2].chaosVictimId).toBe(run2.waveResults[2].chaosVictimId);
      expect(run1.grade).toBe(run2.grade);
    });

    it('has clean guidance arrays without holes and accurate queueing/latency text', () => {
      MISSIONS.forEach(m => {
        expect(m.guidance.every(item => typeof item === 'string' && item.length > 0)).toBe(true);
      });
      const m1 = MISSIONS.find(m => m.id === 1);
      expect(m1.quiz.options.join(' ')).not.toContain("Little's Law");
      expect(MISSIONS.find(m => m.id === 4).chaos).toBe(true);
      expect(MISSIONS.find(m => m.id === 8).chaos).toBe(true);
      expect(MISSIONS.find(m => m.id === 8).initialConnections).toContainEqual({
        from: 'srv-1',
        to: 'shard-1'
      });
    });
  });

  describe('Missions 1-8 End-to-End Verification', () => {
    const solutions = {
      1: {
        nodes: [
          { id: 'srv-1', type: 'SERVER', tier: 2, count: 1, stateful: false },
          { id: 'db-1', type: 'DATABASE', tier: 1, count: 1, consistencyMode: 'STRONG' }
        ],
        conns: [{ from: 'srv-1', to: 'db-1' }]
      },
      2: {
        nodes: [
          { id: 'lb-1', type: 'LOAD_BALANCER', tier: 1, count: 1, routingAlgo: 'LEAST_CONN' },
          { id: 'srv-1', type: 'SERVER', tier: 2, count: 2, stateful: false },
          { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, consistencyMode: 'STRONG' }
        ],
        conns: [{ from: 'lb-1', to: 'srv-1' }, { from: 'srv-1', to: 'db-1' }]
      },
      3: {
        nodes: [
          { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 1, routingAlgo: 'LEAST_CONN' },
          { id: 'srv-1', type: 'SERVER', tier: 2, count: 4, stateful: false },
          { id: 'cache-1', type: 'CACHE', tier: 1, count: 1, evictionPolicy: 'LRU', cacheStrategy: 'CACHE_ASIDE' },
          { id: 'db-1', type: 'DATABASE', tier: 2, count: 1, consistencyMode: 'STRONG' }
        ],
        conns: [{ from: 'lb-1', to: 'srv-1' }, { from: 'srv-1', to: 'cache-1' }, { from: 'srv-1', to: 'db-1' }]
      },
      4: {
        nodes: [
          { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 2, routingAlgo: 'LEAST_CONN' },
          { id: 'srv-1', type: 'SERVER', tier: 3, count: 2, stateful: false },
          { id: 'cache-1', type: 'CACHE', tier: 2, count: 1, evictionPolicy: 'LRU', cacheStrategy: 'CACHE_ASIDE' },
          { id: 'db-1', type: 'DATABASE', tier: 3, count: 1, consistencyMode: 'STRONG' }
        ],
        conns: [{ from: 'lb-1', to: 'srv-1' }, { from: 'srv-1', to: 'cache-1' }, { from: 'srv-1', to: 'db-1' }]
      },
      5: {
        nodes: [
          { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 2, routingAlgo: 'LEAST_CONN' },
          { id: 'srv-1', type: 'SERVER', tier: 3, count: 4, stateful: false },
          { id: 'cache-1', type: 'CACHE', tier: 2, count: 1, evictionPolicy: 'LRU', cacheStrategy: 'CACHE_ASIDE' },
          { id: 'q-1', type: 'MESSAGE_QUEUE', tier: 2, count: 1, deliveryGuarantee: 'AT_LEAST_ONCE' },
          { id: 'db-1', type: 'DATABASE', tier: 3, count: 1, consistencyMode: 'STRONG' }
        ],
        conns: [
          { from: 'lb-1', to: 'srv-1' },
          { from: 'srv-1', to: 'cache-1' },
          { from: 'srv-1', to: 'db-1' },
          { from: 'srv-1', to: 'q-1' },
          { from: 'q-1', to: 'db-1' }
        ]
      },
      6: {
        nodes: [
          { id: 'fw-1', type: 'FIREWALL', tier: 2, count: 1 },
          { id: 'lb-1', type: 'LOAD_BALANCER', tier: 2, count: 2, routingAlgo: 'LEAST_CONN' },
          { id: 'srv-1', type: 'SERVER', tier: 3, count: 3, stateful: false },
          { id: 'cache-1', type: 'CACHE', tier: 2, count: 1, evictionPolicy: 'LRU', cacheStrategy: 'CACHE_ASIDE' },
          { id: 'db-1', type: 'DATABASE', tier: 3, count: 1, consistencyMode: 'STRONG' }
        ],
        conns: [
          { from: 'fw-1', to: 'lb-1' },
          { from: 'lb-1', to: 'srv-1' },
          { from: 'srv-1', to: 'cache-1' },
          { from: 'srv-1', to: 'db-1' }
        ]
      },
      7: {
        nodes: [
          { id: 'lb-1', type: 'LOAD_BALANCER', tier: 3, count: 2, routingAlgo: 'LEAST_CONN' },
          { id: 'srv-1', type: 'SERVER', tier: 3, count: 5, stateful: false },
          { id: 'cache-1', type: 'CACHE', tier: 3, count: 1, evictionPolicy: 'LRU', cacheStrategy: 'CACHE_ASIDE' },
          { id: 'shard-1', type: 'SHARD_DB', tier: 2, count: 1, consistencyMode: 'STRONG' }
        ],
        conns: [
          { from: 'lb-1', to: 'srv-1' },
          { from: 'srv-1', to: 'cache-1' },
          { from: 'srv-1', to: 'shard-1' }
        ]
      },
      8: {
        nodes: [
          { id: 'cdn-1', type: 'CDN', tier: 2, count: 1 },
          { id: 'fw-1', type: 'FIREWALL', tier: 2, count: 1 },
          { id: 'lb-1', type: 'LOAD_BALANCER', tier: 3, count: 2, routingAlgo: 'LEAST_CONN' },
          { id: 'srv-1', type: 'SERVER', tier: 3, count: 4, stateful: false },
          { id: 'cache-1', type: 'CACHE', tier: 3, count: 1, evictionPolicy: 'LRU', cacheStrategy: 'CACHE_ASIDE' },
          { id: 'queue-1', type: 'MESSAGE_QUEUE', tier: 2, count: 1, deliveryGuarantee: 'AT_LEAST_ONCE' },
          { id: 'shard-1', type: 'SHARD_DB', tier: 2, count: 1, consistencyMode: 'STRONG' }
        ],
        conns: [
          { from: 'cdn-1', to: 'lb-1' },
          { from: 'fw-1', to: 'lb-1' },
          { from: 'lb-1', to: 'srv-1' },
          { from: 'srv-1', to: 'cache-1' },
          { from: 'srv-1', to: 'shard-1' },
          { from: 'srv-1', to: 'queue-1' },
          { from: 'queue-1', to: 'shard-1' }
        ]
      }
    };

    MISSIONS.filter(m => m.id <= 8).forEach(mission => {
      it(`Mission ${mission.id}: initial topology fails and reference solution passes`, async () => {
        const broken = await runSiegeEvaluation({
          mission,
          nodes: mission.initialNodes,
          connections: mission.initialConnections,
          stepDelayMs: 0
        });
        expect(broken.success).toBe(false);

        const sol = solutions[mission.id];
        const passed = await runSiegeEvaluation({
          mission,
          nodes: sol.nodes,
          connections: sol.conns,
          stepDelayMs: 0
        });
        expect(passed.success).toBe(true);
        expect(passed.diagnostics.join(' ')).not.toContain('P99');
        expect(passed.diagnostics.join(' ')).toContain('Average peak latency');
      });
    });
  });

  describe('Issue 8: Server Leaderboard Best Stars Per Mission', () => {
    it('tracks only best stars per user per mission instead of adding on replays', () => {
      const db = { leaderboard: [], savedBlueprints: [], customMissions: [] };

      const r1 = applySiegeRecord(db, {
        username: 'Maya',
        missionId: 1,
        grade: 'A',
        stars: 2,
        avgLatency: 50
      });
      expect(r1.user.stars).toBe(2);

      // Replay same mission with same or lower stars -> no star inflation!
      const r2 = applySiegeRecord(db, {
        username: 'Maya',
        missionId: 1,
        grade: 'B',
        stars: 1,
        avgLatency: 80
      });
      expect(r2.user.stars).toBe(2);
      expect(r2.user.avgLatency).toBe(50);

      // Improve mission 1 to 3 stars -> total becomes 3 (not 5!)
      const r3 = applySiegeRecord(db, {
        username: 'Maya',
        missionId: 1,
        grade: 'S',
        stars: 3,
        avgLatency: 20
      });
      expect(r3.user.stars).toBe(3);

      // Complete mission 2 with 3 stars -> total becomes 6
      const r4 = applySiegeRecord(db, {
        username: 'Maya',
        missionId: 2,
        grade: 'S',
        stars: 3,
        avgLatency: 30
      });
      expect(r4.user.stars).toBe(6);
      expect(r4.user.avgLatency).toBe(25);
    });
  });
});
