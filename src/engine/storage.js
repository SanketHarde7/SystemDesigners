import { getNodeCapacity, getChaosSurvivalFactor } from './components';

export function computeStorageCapacities({
  reachableSql,
  reachableShard,
  chaosVictimId,
  requiresStrongConsistency,
  configErrors
}) {
  let sqlReadCapacity = 0;
  let sqlPrimaryWriteCapacity = 0;
  let shardReadCapacity = 0;
  let shardWriteCapacity = 0;
  const shardNodeCaps = {};

  reachableSql.forEach(db => {
    const consistency = db.consistencyMode || 'STRONG';
    if (consistency === 'EVENTUAL' && requiresStrongConsistency) {
      configErrors.push(
        'CAP Theorem SLA Violation: Database is set to Eventual Consistency during a financial/inventory transaction flow! Switch Database to Strong ACID Consistency.'
      );
    }
    const base = getNodeCapacity('DATABASE', db.tier || 1, db.count || 1, {
      consistencyMode: consistency
    });
    const count = db.count || 1;
    const chaosRead = getChaosSurvivalFactor(
      db,
      reachableSql.length + reachableShard.length,
      chaosVictimId
    );
    sqlReadCapacity += base.readRps * chaosRead;

    const hasSqlStandby = count >= 2 || (db.tier || 1) >= 3 || reachableSql.length >= 2;
    const chaosWrite = chaosVictimId === db.id ? (hasSqlStandby ? 0.95 : 0.4) : 1.0;
    sqlPrimaryWriteCapacity = Math.max(sqlPrimaryWriteCapacity, base.writeRps * chaosWrite);
  });

  reachableShard.forEach(sdb => {
    const consistency = sdb.consistencyMode || 'STRONG';
    if (consistency === 'EVENTUAL' && requiresStrongConsistency) {
      configErrors.push(
        'CAP Theorem SLA Violation: Sharded DB is set to Eventual Consistency on a strict transactional mission! Switch to Strong Quorum Consistency.'
      );
    }
    const base = getNodeCapacity('SHARD_DB', sdb.tier || 1, sdb.count || 1, {
      consistencyMode: consistency
    });
    const chaos = getChaosSurvivalFactor(
      sdb,
      reachableSql.length + reachableShard.length,
      chaosVictimId
    );
    const rCap = base.readRps * chaos;
    const wCap = base.writeRps * chaos;
    shardReadCapacity += rCap;
    shardWriteCapacity += wCap;
    shardNodeCaps[sdb.id] = { readCap: rCap, writeCap: wCap };
  });

  return {
    sqlReadCapacity,
    sqlPrimaryWriteCapacity,
    shardReadCapacity,
    shardWriteCapacity,
    shardNodeCaps
  };
}

export function finalizeStorageMetrics({
  reachableSql,
  reachableShard,
  shardNodeCaps,
  dbArrivals,
  sqlReadCapacity,
  sqlPrimaryWriteCapacity,
  shardReadCapacity,
  shardWriteCapacity,
  perNodeLoadRatio
}) {
  let sqlWritesReceived = 0;
  let sqlReadsReceived = 0;

  reachableSql.forEach(db => {
    const arr = dbArrivals[db.id] || { read: 0, write: 0 };
    sqlReadsReceived += arr.read;
    sqlWritesReceived += arr.write;
  });

  reachableSql.forEach(db => {
    const arr = dbArrivals[db.id] || { read: 0, write: 0 };
    const rLoad = sqlReadCapacity > 0 ? sqlReadsReceived / sqlReadCapacity : 999;
    const wLoad = sqlPrimaryWriteCapacity > 0 ? arr.write / sqlPrimaryWriteCapacity : 999;
    perNodeLoadRatio[db.id] = Math.max(rLoad, wLoad);
  });

  reachableShard.forEach(sdb => {
    const caps = shardNodeCaps[sdb.id] || { readCap: 16000, writeCap: 6500 };
    const arr = dbArrivals[sdb.id] || { read: 0, write: 0 };
    perNodeLoadRatio[sdb.id] = Math.max(
      caps.readCap > 0 ? arr.read / caps.readCap : 999,
      caps.writeCap > 0 ? arr.write / caps.writeCap : 999
    );
  });

  const dbReadCapacity = sqlReadCapacity + shardReadCapacity;
  const dbWriteCapacity = sqlPrimaryWriteCapacity + shardWriteCapacity;
  const hasMultiSqlReplicas = reachableSql.some(db => (db.count || 1) > 1);
  const sqlWriteRatio =
    sqlPrimaryWriteCapacity > 0 ? sqlWritesReceived / sqlPrimaryWriteCapacity : 0;

  const replicationLagMs = hasMultiSqlReplicas
    ? sqlWriteRatio < 0.7
      ? Math.round(sqlWriteRatio * 18)
      : Math.round(15 + Math.pow(Math.max(0, sqlWriteRatio - 0.7), 1.4) * 200)
    : 0;

  return {
    dbReadCapacity,
    dbWriteCapacity,
    replicationLagMs
  };
}
