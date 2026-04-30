import {
  STORAGE_KEYS,
  clamp,
  getArrivalForMode,
  getAutoModeFromHour,
  getTrafficBadgeByHour,
  randInt,
  roadSnapshot,
  updateRoadDerivedMetrics,
} from "./data.js";
import {
  assignGreenTime,
  estimateFixedTimerWait,
  estimateVehiclesCleared,
  greedySchedule,
} from "./greedy.js";
import { planOptimalCycle } from "./dp.js";
import {
  createEmergencyLogLine,
  emergencyConfig,
  pickEmergencyRoad,
} from "./emergency.js";

const WAIT_POLL_MS = 120;
const HISTORY_LIMIT = 10;

function nowIso() {
  return new Date().toISOString();
}

function sessionId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `session-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function ts() {
  return new Date().toLocaleTimeString("en-IN", { hour12: false });
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function loadHistory() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.HISTORY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveHistory(entries) {
  localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(entries.slice(0, HISTORY_LIMIT)));
}

function createHeatmap(roads) {
  return roads.map((road) => {
    const hourly = new Array(24).fill(0).map((_, hour) => {
      let band = 0.7;
      if ((hour >= 7 && hour <= 10) || (hour >= 17 && hour <= 20)) band = 1.3;
      else if (hour >= 21 || hour <= 5) band = 0.45;
      if (road.type === "HIGHWAY") band += 0.1;
      if (road.type === "LOCAL" && hour >= 17 && hour <= 20) band += 0.16;
      return clamp(Math.round(road.baseVehicles * band + randInt(-5, 8)), 5, 100);
    });
    return { roadId: road.id, roadName: road.name, hourly };
  });
}

export class SimulationEngine {
  constructor({ onStateChange, onLog } = {}) {
    this.onStateChange = onStateChange || (() => {});
    this.onLog = onLog || (() => {});

    this.speed = 1;
    this.isRunning = false;
    this.isPaused = false;
    this.manualMode = false;
    this.mode = getAutoModeFromHour();
    this.badge = getTrafficBadgeByHour();
    this.token = 0;

    this.pendingEmergencyRoadId = null;
    this.resumeAfterEmergency = null;
    this.emergencyActive = false;

    this.session = {
      id: sessionId(),
      startedAt: nowIso(),
    };

    this.metrics = {
      cycleNumber: 0,
      totalCleared: 0,
      totalWaitSaved: 0,
      roundsCompleted: 0,
      comparison: null,
      cumulativeGreedyWait: 0,
      cumulativeFixedWait: 0,
      cycleSeries: [],
      comparisonSeries: [],
    };

    this.roads = roadSnapshot(this.mode);
    this.fullRoundRemaining = new Set(this.roads.map((r) => r.id));
    this.roundServiceOrder = [];
    this.roundBaseline = this.roads.map((r) => ({ id: r.id, weightedVehicles: r.weightedVehicles }));
    this.dpPlan = planOptimalCycle(this.roads);
    this.heatmap = createHeatmap(this.roads);

    this.emitState();
  }

  get averageWaitSavedSeconds() {
    if (!this.metrics.roundsCompleted) return 0;
    return Math.max(0, Math.round(this.metrics.totalWaitSaved / this.metrics.roundsCompleted));
  }

  log(message, tone = "decision") {
    this.onLog({
      tone,
      message,
      cycle: this.metrics.cycleNumber,
      time: ts(),
    });
  }

  emitState() {
    const sorted = greedySchedule(this.roads);
    sorted.forEach((road, index) => {
      road.priority = index + 1;
    });

    const payload = {
      timestamp: nowIso(),
      isRunning: this.isRunning,
      isPaused: this.isPaused,
      mode: this.mode,
      badge: this.badge,
      speed: this.speed,
      roads: this.roads,
      metrics: {
        cycleNumber: this.metrics.cycleNumber,
        totalCleared: this.metrics.totalCleared,
        averageWaitSavedSeconds: this.averageWaitSavedSeconds,
        comparison: this.metrics.comparison,
      },
      analytics: {
        dpPlan: this.dpPlan,
        cycleSeries: this.metrics.cycleSeries,
        comparisonSeries: this.metrics.comparisonSeries,
        heatmap: this.heatmap,
      },
      emergencyActive: this.emergencyActive,
    };

    localStorage.setItem(STORAGE_KEYS.LIVE_STATE, JSON.stringify(payload));
    this.onStateChange(deepClone(payload));
  }

  setSpeed(multiplier) {
    this.speed = clamp(Number(multiplier) || 1, 1, 10);
    this.emitState();
  }

  setMode(modeName, manual = true) {
    if (!modeName) return;
    this.mode = modeName;
    this.manualMode = manual;
    this.badge = getTrafficBadgeByHour();
    const snapshot = roadSnapshot(modeName);
    this.roads.forEach((road) => {
      const snapshotRoad = snapshot.find((r) => r.id === road.id);
      road.currentVehicles = snapshotRoad.currentVehicles;
      updateRoadDerivedMetrics(road, modeName);
      road.status = "RED";
      road.countdown = 0;
      road.estimatedWait = 0;
    });
    this.metrics.comparison = null;
    this.log(`Mode switched to ${modeName}. Road loads recalibrated.`, "warning");
    this.emitState();
  }

  tickAutoMode() {
    if (this.manualMode) return;
    const autoMode = getAutoModeFromHour();
    this.badge = getTrafficBadgeByHour();
    if (autoMode !== this.mode && !this.isRunning) {
      this.setMode(autoMode, false);
      return;
    }
    this.emitState();
  }

  randomizeTraffic() {
    this.roads.forEach((road) => {
      road.currentVehicles = randInt(8, 105);
      updateRoadDerivedMetrics(road, this.mode);
    });
    this.log("Traffic randomized with realistic stochastic distribution.", "warning");
    this.emitState();
  }

  queueEmergency() {
    const emergencyRoad = pickEmergencyRoad(this.roads);
    this.pendingEmergencyRoadId = emergencyRoad.id;
    this.log(createEmergencyLogLine(emergencyRoad.name), "emergency");
    this.emitState();
  }

  pause() {
    this.isPaused = true;
    this.log("Simulation paused.", "warning");
    this.emitState();
  }

  resume() {
    if (!this.isRunning) {
      this.start();
      return;
    }
    this.isPaused = false;
    this.log("Simulation resumed.", "decision");
    this.emitState();
  }

  async start() {
    if (this.isRunning) {
      this.resume();
      return;
    }
    this.isRunning = true;
    this.isPaused = false;
    this.token += 1;
    const localToken = this.token;
    this.log("Simulation started. Evaluating 12 roads...", "decision");
    this.emitState();

    while (this.isRunning && this.token === localToken) {
      await this.waitIfPaused(localToken);
      if (!this.isRunning || this.token !== localToken) break;

      if (this.pendingEmergencyRoadId && !this.emergencyActive) {
        await this.runEmergencyPhase(localToken);
        continue;
      }

      await this.runGreedyCycle(localToken);
    }
  }

  stop(archive = true) {
    this.isRunning = false;
    this.isPaused = false;
    this.token += 1;
    if (archive) this.archiveRun();
    this.emitState();
  }

  reset() {
    this.stop(true);

    this.mode = this.manualMode ? this.mode : getAutoModeFromHour();
    this.badge = getTrafficBadgeByHour();
    this.pendingEmergencyRoadId = null;
    this.resumeAfterEmergency = null;
    this.emergencyActive = false;

    this.metrics = {
      cycleNumber: 0,
      totalCleared: 0,
      totalWaitSaved: 0,
      roundsCompleted: 0,
      comparison: null,
      cumulativeGreedyWait: 0,
      cumulativeFixedWait: 0,
      cycleSeries: [],
      comparisonSeries: [],
    };

    this.session = {
      id: sessionId(),
      startedAt: nowIso(),
    };

    this.roads = roadSnapshot(this.mode);
    this.fullRoundRemaining = new Set(this.roads.map((r) => r.id));
    this.roundServiceOrder = [];
    this.roundBaseline = this.roads.map((r) => ({ id: r.id, weightedVehicles: r.weightedVehicles }));
    this.dpPlan = planOptimalCycle(this.roads);
    this.heatmap = createHeatmap(this.roads);

    this.log("Simulation reset to baseline state.", "warning");
    this.emitState();
  }

  archiveRun() {
    if (!this.metrics.cycleNumber) return;

    const history = loadHistory();
    const busiest = [...this.roads].sort((a, b) => b.totalCleared - a.totalCleared)[0];
    const entry = {
      sessionId: this.session.id,
      startedAt: this.session.startedAt,
      endedAt: nowIso(),
      mode: this.mode,
      cycles: this.metrics.cycleNumber,
      totalCleared: this.metrics.totalCleared,
      avgWaitSaved: this.averageWaitSavedSeconds,
      busiestRoad: busiest?.name || "-",
      peakQueue: Math.max(...this.roads.map((r) => r.currentVehicles)),
      comparison: this.metrics.comparison,
    };

    const next = [entry, ...history].slice(0, HISTORY_LIMIT);
    saveHistory(next);
  }

  async waitIfPaused(token) {
    while (this.isPaused && this.isRunning && token === this.token) {
      await this.sleep(WAIT_POLL_MS);
    }
  }

  async scaledDelay(simulatedMs, token) {
    let remaining = simulatedMs;
    while (remaining > 0 && this.isRunning && token === this.token) {
      await this.waitIfPaused(token);
      if (!this.isRunning || token !== this.token) return false;

      const slice = Math.min(remaining, 100);
      await this.sleep(slice / this.speed);
      remaining -= slice;
    }
    return this.isRunning && token === this.token;
  }

  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  updateWaitEstimates(activeRoadId = null) {
    const sorted = greedySchedule(this.roads);
    const rankIndex = new Map(sorted.map((road, i) => [road.id, i]));

    this.roads.forEach((road) => {
      if (road.id === activeRoadId || road.status === "GREEN" || road.status === "PREEMPTED") {
        road.estimatedWait = 0;
        return;
      }
      const rank = rankIndex.get(road.id) ?? sorted.length;
      const ahead = sorted.slice(0, rank);
      const eta = ahead.reduce((sum, r) => sum + assignGreenTime(r.weightedVehicles) + 1.5, 0);
      road.estimatedWait = Math.round(eta);
    });
  }

  applyArrivals() {
    this.roads.forEach((road) => {
      const arrivals = getArrivalForMode(this.mode);
      road.currentVehicles = clamp(road.currentVehicles + arrivals, 0, 130);
      updateRoadDerivedMetrics(road, this.mode);
    });
  }

  computeRoundComparison() {
    if (!this.roundServiceOrder.length) return null;

    let greedyWait = 0;
    let elapsed = 0;
    this.roundServiceOrder.forEach((item) => {
      greedyWait += item.weighted * elapsed;
      elapsed += item.green;
    });

    const fixedRoads = this.roundBaseline.map((item) => ({ weightedVehicles: item.weightedVehicles }));
    const fixedWait = estimateFixedTimerWait(fixedRoads, 30);

    const improvement = fixedWait > 0 ? ((fixedWait - greedyWait) / fixedWait) * 100 : 0;
    const savedSeconds = fixedWait > 0
      ? Math.max(0, Math.round((fixedWait - greedyWait) / this.roundServiceOrder.length))
      : 0;

    this.metrics.roundsCompleted += 1;
    this.metrics.totalWaitSaved += savedSeconds;
    this.metrics.comparison = {
      fixedWait: Math.round(fixedWait),
      greedyWait: Math.round(greedyWait),
      improvement: Number(improvement.toFixed(2)),
    };

    this.metrics.cumulativeFixedWait += fixedWait;
    this.metrics.cumulativeGreedyWait += greedyWait;
    this.metrics.comparisonSeries.push({
      cycle: this.metrics.cycleNumber,
      fixed: Math.round(this.metrics.cumulativeFixedWait),
      greedy: Math.round(this.metrics.cumulativeGreedyWait),
    });

    this.roundServiceOrder = [];
    this.roundBaseline = this.roads.map((road) => ({ id: road.id, weightedVehicles: road.weightedVehicles }));
  }

  async runEmergencyPhase(token) {
    const roadId = this.pendingEmergencyRoadId;
    this.pendingEmergencyRoadId = null;
    const targetRoad = this.roads.find((r) => r.id === roadId);
    if (!targetRoad) return;

    this.emergencyActive = true;
    const config = emergencyConfig();

    this.log(`All-red safety corridor engaged (${config.safetySeconds}s).`, "emergency");
    this.roads.forEach((road) => {
      road.status = "RED";
      road.countdown = config.safetySeconds;
      road.emergencyActive = false;
    });
    this.emitState();

    for (let sec = config.safetySeconds; sec > 0; sec -= 1) {
      if (!await this.scaledDelay(1000, token)) return;
      this.roads.forEach((road) => {
        road.countdown = sec - 1;
      });
      this.emitState();
    }

    this.log(`Emergency lane opened: GREEN → ${targetRoad.name} (${config.greenSeconds}s)`, "emergency");
    targetRoad.status = "PREEMPTED";
    targetRoad.emergencyActive = true;

    for (let remaining = config.greenSeconds; remaining > 0; remaining -= 1) {
      targetRoad.countdown = remaining;
      const cleared = Math.min(targetRoad.currentVehicles, randInt(2, 5));
      targetRoad.currentVehicles -= cleared;
      targetRoad.totalCleared += cleared;
      targetRoad.lastCleared += cleared;
      this.metrics.totalCleared += cleared;

      updateRoadDerivedMetrics(targetRoad, this.mode);
      this.updateWaitEstimates(targetRoad.id);
      this.emitState();

      if (!await this.scaledDelay(1000, token)) return;
    }

    targetRoad.status = "RED";
    targetRoad.emergencyActive = false;
    targetRoad.countdown = 0;

    this.log(`Emergency preemption complete. Returning to greedy control.`, "completion");
    this.emergencyActive = false;
    this.emitState();
  }

  async runGreedyCycle(token) {
    this.metrics.cycleNumber += 1;
    const cycle = this.metrics.cycleNumber;
    const sorted = greedySchedule(this.roads);
    const selected = sorted[0];
    if (!selected) return;

    const greenTime = assignGreenTime(selected.weightedVehicles);
    const weightedAtStart = selected.weightedVehicles;
    selected.greenTime = greenTime;
    const expected = estimateVehiclesCleared(greenTime, selected.weightedVehicles);

    this.dpPlan = planOptimalCycle(this.roads);
    const dpPreview = this.dpPlan.order
      .slice(0, 4)
      .map((id) => this.roads.find((road) => road.id === id)?.name)
      .filter(Boolean)
      .join(" → ");

    this.log(`[Cycle ${cycle} | ${ts()}] Evaluating 12 roads...`, "decision");
    this.log(`Most congested: ${selected.name} (${selected.currentVehicles} vehicles).`, "decision");
    this.log(`DP optimized round sequence preview: ${dpPreview}...`, "decision");
    this.log(`Assigned green: ${greenTime}s (formula vehicles × 0.65). Expected clearance ~${expected}.`, "decision");

    this.roads.forEach((road) => {
      road.status = road.id === selected.id ? "YELLOW" : "RED";
      road.countdown = road.id === selected.id ? 1.5 : 0;
      road.lastCleared = 0;
    });
    this.updateWaitEstimates(selected.id);
    this.emitState();

    if (!await this.scaledDelay(1500, token)) return;

    selected.status = "GREEN";
    this.log(`GREEN → ${selected.name}. All other roads set to RED.`, "decision");

    const perTick = Math.max(1, Math.round(expected / Math.max(1, greenTime)));
    let remaining = greenTime;

    while (remaining > 0 && this.isRunning && token === this.token) {
      if (this.pendingEmergencyRoadId && !this.emergencyActive) {
        this.log(`Cycle interrupted for emergency response. ${remaining}s preserved for ${selected.name}.`, "warning");
        this.resumeAfterEmergency = {
          roadId: selected.id,
          remaining,
          perTick,
          cycle,
          greenTime,
          weightedAtStart,
        };
        selected.status = "RED";
        selected.countdown = 0;
        this.emitState();
        await this.runEmergencyPhase(token);
        return this.resumeCycle(token);
      }

      selected.countdown = remaining;
      const variation = randInt(-1, 2);
      const cleared = Math.min(selected.currentVehicles, Math.max(1, perTick + variation));
      selected.currentVehicles -= cleared;
      selected.totalCleared += cleared;
      selected.lastCleared += cleared;
      selected.totalGreenTime += 1;
      this.metrics.totalCleared += cleared;

      this.roads.forEach((road) => {
        if (road.id !== selected.id) {
          road.cumulativeWait += 1;
        }
      });

      updateRoadDerivedMetrics(selected, this.mode);
      this.updateWaitEstimates(selected.id);
      this.emitState();

      if (!await this.scaledDelay(1000, token)) return;
      remaining -= 1;
    }

    selected.status = "RED";
    selected.countdown = 0;
    this.finalizeCycle(selected, cycle, greenTime, weightedAtStart);
  }

  async resumeCycle(token) {
    if (!this.resumeAfterEmergency) return;

    const resume = this.resumeAfterEmergency;
    const road = this.roads.find((r) => r.id === resume.roadId);
    this.resumeAfterEmergency = null;
    if (!road) return;

    this.log(`Resuming interrupted cycle: ${road.name} with ${resume.remaining}s remaining.`, "decision");
    road.status = "GREEN";

    for (let remaining = resume.remaining; remaining > 0; remaining -= 1) {
      if (!this.isRunning || token !== this.token) return;
      road.countdown = remaining;

      const cleared = Math.min(road.currentVehicles, Math.max(1, resume.perTick + randInt(-1, 1)));
      road.currentVehicles -= cleared;
      road.totalCleared += cleared;
      road.lastCleared += cleared;
      road.totalGreenTime += 1;
      this.metrics.totalCleared += cleared;

      this.roads.forEach((r) => {
        if (r.id !== road.id) r.cumulativeWait += 1;
      });

      updateRoadDerivedMetrics(road, this.mode);
      this.updateWaitEstimates(road.id);
      this.emitState();

      if (!await this.scaledDelay(1000, token)) return;
    }

    road.status = "RED";
    road.countdown = 0;
    this.finalizeCycle(road, resume.cycle, resume.greenTime, resume.weightedAtStart);
  }

  finalizeCycle(road, cycle, greenTime, weightedAtStart) {
    this.roundServiceOrder.push({ id: road.id, weighted: weightedAtStart, green: greenTime });
    this.fullRoundRemaining.delete(road.id);

    this.applyArrivals();

    this.metrics.cycleSeries.push({
      cycle,
      cleared: road.lastCleared,
      totalCleared: this.metrics.totalCleared,
    });

    if (this.fullRoundRemaining.size === 0) {
      this.computeRoundComparison();
      this.fullRoundRemaining = new Set(this.roads.map((item) => item.id));
    }

    this.log(`Cycle complete. Vehicles cleared: ${road.lastCleared}. Next evaluation in progress...`, "completion");
    this.emitState();
  }
}
