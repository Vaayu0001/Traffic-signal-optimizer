import { assignGreenTime } from "./greedy.js";

export function planOptimalCycle(roads) {
  const n = roads.length;
  if (!n || n > 20) {
    return { order: roads.map((r) => r.id), cost: 0 };
  }

  const size = 1 << n;
  const times = new Array(n);
  const weights = new Array(n);

  for (let i = 0; i < n; i += 1) {
    times[i] = assignGreenTime(roads[i].weightedVehicles);
    weights[i] = roads[i].weightedVehicles;
  }

  const sumTimes = new Float64Array(size);
  for (let mask = 1; mask < size; mask += 1) {
    const lsb = mask & -mask;
    const bit = Math.log2(lsb) | 0;
    sumTimes[mask] = sumTimes[mask ^ lsb] + times[bit];
  }

  const dp = new Float64Array(size);
  dp.fill(Number.POSITIVE_INFINITY);
  dp[0] = 0;

  const parentMask = new Int32Array(size);
  const parentChoice = new Int16Array(size);
  parentMask.fill(-1);
  parentChoice.fill(-1);

  for (let mask = 0; mask < size; mask += 1) {
    if (!Number.isFinite(dp[mask])) continue;

    const waitBefore = sumTimes[mask];
    for (let i = 0; i < n; i += 1) {
      const bit = 1 << i;
      if (mask & bit) continue;
      const nextMask = mask | bit;
      const candidate = dp[mask] + weights[i] * waitBefore;
      if (candidate < dp[nextMask]) {
        dp[nextMask] = candidate;
        parentMask[nextMask] = mask;
        parentChoice[nextMask] = i;
      }
    }
  }

  const fullMask = size - 1;
  const orderIndexes = [];
  let cursor = fullMask;

  while (cursor !== 0) {
    const chosen = parentChoice[cursor];
    if (chosen < 0) break;
    orderIndexes.push(chosen);
    cursor = parentMask[cursor];
  }

  orderIndexes.reverse();

  return {
    order: orderIndexes.map((idx) => roads[idx].id),
    cost: Math.round(dp[fullMask]),
  };
}
