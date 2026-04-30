import { randInt } from "./data.js";

const SAFETY_ALL_RED_SECONDS = 2;
const EMERGENCY_GREEN_SECONDS = 20;

export function pickEmergencyRoad(roads) {
  const preferred = roads.filter((r) => r.isEmergencyRoute);
  if (preferred.length) {
    return preferred[randInt(0, preferred.length - 1)];
  }
  return roads[randInt(0, roads.length - 1)];
}

export function emergencyConfig() {
  return {
    safetySeconds: SAFETY_ALL_RED_SECONDS,
    greenSeconds: EMERGENCY_GREEN_SECONDS,
  };
}

export function createEmergencyLogLine(roadName) {
  return `EMERGENCY PREEMPTION → ${roadName} granted priority corridor`;
}
