import { normalizeScenarioDefinition } from '../../engine/scenarios';

const rawModules = import.meta.glob('./*.json', { eager: true });

export const SCENARIOS = Object.entries(rawModules)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, mod]) => normalizeScenarioDefinition(mod?.default ?? mod))
  .filter(Boolean);
