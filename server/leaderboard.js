export function createEmptyDatabase() {
  return {
    leaderboard: [],
    savedBlueprints: [],
    customMissions: []
  };
}

export function computeRankFromStars(stars) {
  if (stars >= 22) return 'Principal Architect';
  if (stars >= 15) return 'Staff Systems Engineer';
  if (stars >= 9) return 'Senior Cloud Engineer';
  if (stars >= 3) return 'Systems Engineer';
  return 'Associate Architect';
}

export function applySiegeRecord(db, payload) {
  const rawUser = String(payload?.username || '').trim();
  const username = (rawUser || 'Guest_Architect').slice(0, 32);
  const missionId = payload?.missionId;
  const grade = payload?.grade || 'B';
  const stars = Math.max(0, Math.min(3, Number(payload?.stars) || 0));
  const avgLatency = Math.max(0, Number(payload?.avgLatency) || 0);
  const totalCost = Number(payload?.totalCost) || 0;
  const nodes = Array.isArray(payload?.nodes) ? payload.nodes : [];
  const connections = Array.isArray(payload?.connections) ? payload.connections : [];

  if (!Array.isArray(db.savedBlueprints)) db.savedBlueprints = [];
  if (!Array.isArray(db.leaderboard)) db.leaderboard = [];
  if (!Array.isArray(db.customMissions)) db.customMissions = [];

  const blueprint = {
    id: `bp-${Date.now()}`,
    username,
    missionId,
    grade,
    stars,
    avgLatency,
    totalCost,
    nodes,
    connections,
    createdAt: new Date().toISOString()
  };
  db.savedBlueprints.push(blueprint);

  const mKey = String(missionId);
  let existingUser = db.leaderboard.find(u => u.username === username);
  if (!existingUser) {
    existingUser = {
      username,
      stars: 0,
      avgLatency: 0,
      rank: 'Associate Architect',
      bestByMission: {},
      updatedAt: new Date().toISOString()
    };
    db.leaderboard.push(existingUser);
  }

  if (!existingUser.bestByMission || typeof existingUser.bestByMission !== 'object') {
    existingUser.bestByMission = {};
  }

  const prevBest = existingUser.bestByMission[mKey];
  const nextBestStars = Math.max(prevBest?.stars || 0, stars);
  const nextBestLatency =
    prevBest && prevBest.stars > stars
      ? prevBest.avgLatency
      : prevBest && prevBest.stars === stars
        ? Math.min(prevBest.avgLatency, avgLatency)
        : avgLatency;

  existingUser.bestByMission[mKey] = {
    stars: nextBestStars,
    avgLatency: nextBestLatency,
    grade: prevBest && prevBest.stars > stars ? prevBest.grade : grade
  };

  const missionEntries = Object.values(existingUser.bestByMission);
  const totalStars = missionEntries.reduce((sum, entry) => sum + (entry.stars || 0), 0);
  const avgBestLatency =
    missionEntries.length > 0
      ? Math.round(
          missionEntries.reduce((sum, entry) => sum + (entry.avgLatency || 0), 0) /
            missionEntries.length
        )
      : avgLatency;

  existingUser.stars = totalStars;
  existingUser.avgLatency = avgBestLatency;
  existingUser.rank = computeRankFromStars(totalStars);
  existingUser.updatedAt = new Date().toISOString();

  return { blueprint, user: existingUser };
}
