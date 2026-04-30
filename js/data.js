export const ROADS = [
  { id: 1, name: "MG Road Junction", type: "ARTERIAL", baseVehicles: 58, isEmergencyRoute: false },
  { id: 2, name: "NH-44 Bypass", type: "HIGHWAY", baseVehicles: 72, isEmergencyRoute: false },
  { id: 3, name: "Bus Stand Circle", type: "ARTERIAL", baseVehicles: 64, isEmergencyRoute: false },
  { id: 4, name: "Hospital Road", type: "EMERGENCY ROUTE", baseVehicles: 31, isEmergencyRoute: true },
  { id: 5, name: "Old Town Cross", type: "LOCAL", baseVehicles: 45, isEmergencyRoute: false },
  { id: 6, name: "IT Park Gate", type: "ARTERIAL", baseVehicles: 53, isEmergencyRoute: false },
  { id: 7, name: "Airport Flyover", type: "HIGHWAY", baseVehicles: 38, isEmergencyRoute: false },
  { id: 8, name: "Market Square", type: "LOCAL", baseVehicles: 67, isEmergencyRoute: false },
  { id: 9, name: "College Road Signal", type: "LOCAL", baseVehicles: 49, isEmergencyRoute: false },
  { id: 10, name: "Ring Road East", type: "HIGHWAY", baseVehicles: 41, isEmergencyRoute: false },
  { id: 11, name: "Station Road", type: "ARTERIAL", baseVehicles: 55, isEmergencyRoute: false },
  { id: 12, name: "Bypass Highway", type: "HIGHWAY", baseVehicles: 29, isEmergencyRoute: false },
];

export const VEHICLE_WEIGHTS = {
  cars: 1,
  bikes: 0.5,
  buses: 2.5,
  trucks: 2,
};

export const MODE_PROFILES = {
  "Morning Peak": {
    multiplierByType: {
      HIGHWAY: 1.32,
      ARTERIAL: 1.25,
      LOCAL: 0.95,
      "EMERGENCY ROUTE": 1.1,
    },
    arrivalRange: [6, 18],
    mix: { cars: 0.46, bikes: 0.34, buses: 0.12, trucks: 0.08 },
  },
  Afternoon: {
    multiplierByType: {
      HIGHWAY: 1,
      ARTERIAL: 1,
      LOCAL: 1,
      "EMERGENCY ROUTE": 1,
    },
    arrivalRange: [3, 12],
    mix: { cars: 0.5, bikes: 0.3, buses: 0.1, trucks: 0.1 },
  },
  "Evening Peak": {
    multiplierByType: {
      HIGHWAY: 1.22,
      ARTERIAL: 1.2,
      LOCAL: 1.28,
      "EMERGENCY ROUTE": 1.12,
    },
    arrivalRange: [7, 20],
    mix: { cars: 0.44, bikes: 0.35, buses: 0.11, trucks: 0.1 },
  },
  Night: {
    multiplierByType: {
      HIGHWAY: 0.55,
      ARTERIAL: 0.5,
      LOCAL: 0.45,
      "EMERGENCY ROUTE": 0.5,
    },
    arrivalRange: [2, 8],
    mix: { cars: 0.45, bikes: 0.37, buses: 0.07, trucks: 0.11 },
  },
  Custom: {
    multiplierByType: {
      HIGHWAY: 1,
      ARTERIAL: 1,
      LOCAL: 1,
      "EMERGENCY ROUTE": 1,
    },
    arrivalRange: [2, 15],
    mix: { cars: 0.5, bikes: 0.3, buses: 0.1, trucks: 0.1 },
  },
};

export const TRAFFIC_BADGE = {
  PEAK: "PEAK HOUR",
  OFF: "OFF-PEAK",
  NIGHT: "NIGHT MODE",
};

export const STORAGE_KEYS = {
  THEME: "signaliq.theme",
  LIVE_STATE: "signaliq.liveState",
  HISTORY: "signaliq.history",
};

export function getAutoModeFromHour(hour = new Date().getHours()) {
  if ((hour >= 7 && hour <= 10) || (hour >= 17 && hour <= 20)) {
    return hour <= 10 ? "Morning Peak" : "Evening Peak";
  }
  if (hour >= 21 || hour <= 6) {
    return "Night";
  }
  return "Afternoon";
}

export function getTrafficBadgeByHour(hour = new Date().getHours()) {
  if (hour >= 21 || hour <= 6) {
    return TRAFFIC_BADGE.NIGHT;
  }
  if ((hour >= 7 && hour <= 10) || (hour >= 17 && hour <= 20)) {
    return TRAFFIC_BADGE.PEAK;
  }
  return TRAFFIC_BADGE.OFF;
}

export function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function distributeCount(total, proportions) {
  const keys = Object.keys(proportions);
  const out = {};
  let used = 0;
  keys.forEach((key, idx) => {
    if (idx === keys.length - 1) {
      out[key] = Math.max(0, total - used);
      return;
    }
    const value = Math.max(0, Math.round(total * proportions[key]));
    out[key] = value;
    used += value;
  });
  return out;
}

export function computeWeightedVehicles(mix) {
  return (
    mix.cars * VEHICLE_WEIGHTS.cars +
    mix.bikes * VEHICLE_WEIGHTS.bikes +
    mix.buses * VEHICLE_WEIGHTS.buses +
    mix.trucks * VEHICLE_WEIGHTS.trucks
  );
}

export function buildVehicleMix(totalVehicles, modeName, roadType) {
  const base = MODE_PROFILES[modeName] || MODE_PROFILES.Afternoon;
  const ratio = { ...base.mix };

  if (roadType === "HIGHWAY") {
    ratio.trucks += 0.03;
    ratio.bikes -= 0.03;
  } else if (roadType === "LOCAL") {
    ratio.bikes += 0.04;
    ratio.trucks -= 0.02;
    ratio.buses -= 0.02;
  } else if (roadType === "EMERGENCY ROUTE") {
    ratio.buses += 0.02;
    ratio.cars -= 0.02;
  }

  const normalized = Object.values(ratio).reduce((sum, val) => sum + val, 0);
  Object.keys(ratio).forEach((k) => {
    ratio[k] = ratio[k] / normalized;
  });

  return distributeCount(totalVehicles, ratio);
}

export function roadSnapshot(modeName = getAutoModeFromHour()) {
  return ROADS.map((road) => {
    const profile = MODE_PROFILES[modeName] || MODE_PROFILES.Afternoon;
    const multiplier = profile.multiplierByType[road.type] || 1;
    const baseVehicles = Math.max(5, Math.round(road.baseVehicles * multiplier));
    const jitter = randInt(-6, 8);
    const currentVehicles = clamp(baseVehicles + jitter, 2, 110);
    const mix = buildVehicleMix(currentVehicles, modeName, road.type);

    return {
      ...road,
      currentVehicles,
      mix,
      weightedVehicles: Math.round(computeWeightedVehicles(mix)),
      greenTime: 10,
      status: "RED",
      priority: 0,
      countdown: 0,
      estimatedWait: 0,
      totalCleared: 0,
      totalGreenTime: 0,
      cumulativeWait: 0,
      lastCleared: 0,
      emergencyActive: false,
    };
  });
}

export function updateRoadDerivedMetrics(road, modeName) {
  const safeVehicles = clamp(Math.round(road.currentVehicles), 0, 130);
  road.currentVehicles = safeVehicles;
  road.mix = buildVehicleMix(safeVehicles, modeName, road.type);
  road.weightedVehicles = Math.round(computeWeightedVehicles(road.mix));
  return road;
}

export function getArrivalForMode(modeName) {
  const profile = MODE_PROFILES[modeName] || MODE_PROFILES.Custom;
  const [min, max] = profile.arrivalRange;
  return randInt(min, max);
}

export function getCongestionBand(vehicles) {
  if (vehicles < 20) return { label: "FREE FLOW", color: "free" };
  if (vehicles < 40) return { label: "MODERATE", color: "moderate" };
  if (vehicles <= 60) return { label: "CONGESTED", color: "congested" };
  return { label: "CRITICAL", color: "critical" };
}
