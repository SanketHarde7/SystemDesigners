import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { applySiegeRecord } from './leaderboard.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;
const DB_FILE = path.join(__dirname, 'db.json');

app.use(cors());
app.use(express.json());

if (!fs.existsSync(DB_FILE)) {
  fs.writeFileSync(
    DB_FILE,
    JSON.stringify(
      {
        leaderboard: [
          {
            username: 'Principal_Neo',
            stars: 24,
            avgLatency: 14,
            rank: 'Principal Architect',
            updatedAt: new Date().toISOString()
          },
          {
            username: 'Cloud_Samurai',
            stars: 21,
            avgLatency: 22,
            rank: 'Principal Architect',
            updatedAt: new Date().toISOString()
          }
        ],
        savedBlueprints: [],
        customMissions: []
      },
      null,
      2
    )
  );
}

const readDB = () => JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
const writeDB = (data) => fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));

app.get('/api/leaderboard', (req, res) => {
  const db = readDB();
  const sorted = [...(db.leaderboard || [])]
    .sort((a, b) => b.stars - a.stars || a.avgLatency - b.avgLatency)
    .slice(0, 20)
    .map(({ username, stars, avgLatency, rank, updatedAt }) => ({
      username,
      stars,
      avgLatency,
      rank,
      updatedAt
    }));
  res.json(sorted);
});

app.post('/api/siege-record', (req, res) => {
  const db = readDB();
  const { blueprint, user } = applySiegeRecord(db, req.body);
  writeDB(db);
  res.status(201).json({
    status: 'success',
    blueprintId: blueprint.id,
    stars: user.stars,
    rank: user.rank
  });
});

app.get('/api/custom-missions', (req, res) => {
  const db = readDB();
  res.json(db.customMissions || []);
});

app.post('/api/custom-missions', (req, res) => {
  const db = readDB();
  const newMission = {
    ...req.body,
    id: req.body?.id || `custom-${Date.now()}`
  };
  if (!Array.isArray(db.customMissions)) db.customMissions = [];
  db.customMissions.push(newMission);
  writeDB(db);
  res.status(201).json(newMission);
});

app.listen(PORT, () => {
  console.log(`ARCH-ARSENAL Backend running on http://localhost:${PORT}`);
});
