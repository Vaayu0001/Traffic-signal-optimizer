export const MIN_GREEN = 10;
export const MAX_GREEN = 45;
export const FACTOR = 0.65;

export function greedySchedule(roads) {
  return [...roads].sort((a, b) => b.weightedVehicles - a.weightedVehicles);
}

export function assignGreenTime(vehicles) {
  return Math.max(MIN_GREEN, Math.min(MAX_GREEN, Math.round(vehicles * FACTOR)));
}

export function estimateVehiclesCleared(greenTime, weightedVehicles) {
  const clearanceRate = 1.35;
  return Math.min(weightedVehicles, Math.round(greenTime * clearanceRate));
}

export function estimateFixedTimerWait(roads, fixedGreen = 30) {
  let cumulativeWait = 0;
  roads.forEach((road, index) => {
    const waitBefore = index * fixedGreen;
    cumulativeWait += road.weightedVehicles * waitBefore;
  });
  return Math.round(cumulativeWait);
}
