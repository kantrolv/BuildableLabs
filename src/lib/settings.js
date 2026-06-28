import { config } from '../config/env.js';

/**
 * Runtime-adjustable quality thresholds. Seeded from env; admins can override
 * them at runtime via PUT /admin/thresholds (Phase 6). Kept in-memory (the
 * spec permits env-backed config) — only the API process reads them, in the
 * query path. Note: resets on restart; a settings table would persist them.
 */
const settings = {
  retrievalThreshold: config.retrievalThreshold,
  groundednessThreshold: config.groundednessThreshold,
};

export function getThresholds() {
  return { ...settings };
}

export function setThresholds(patch = {}) {
  if (patch.retrievalThreshold != null) settings.retrievalThreshold = Number(patch.retrievalThreshold);
  if (patch.groundednessThreshold != null) settings.groundednessThreshold = Number(patch.groundednessThreshold);
  return getThresholds();
}
