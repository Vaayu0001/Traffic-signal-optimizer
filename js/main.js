import { getAutoModeFromHour } from "./data.js";
import { initAnalyticsPage } from "./charts.js";
import { SimulationEngine } from "./simulation.js";
import {
  appendLog,
  bindDashboardControls,
  hydrateModeSelect,
  initClock,
  initKeyboardShortcuts,
  initScrollTop,
  initTheme,
  renderRoadGrid,
  setLivePulse,
  showToast,
  updateDashboard,
  updateRunButtons,
} from "./ui.js";

function initDashboardPage() {
  const engine = new SimulationEngine({
    onStateChange: (state) => {
      updateDashboard(state);
      updateRunButtons(state);
    },
    onLog: appendLog,
  });

  renderRoadGrid(engine.roads);
  updateDashboard({
    roads: engine.roads,
    metrics: { cycleNumber: 0, totalCleared: 0, averageWaitSavedSeconds: 0, comparison: null },
    badge: engine.badge,
    mode: engine.mode,
    isPaused: false,
    isRunning: false,
    emergencyActive: false,
  });
  hydrateModeSelect(engine.mode || getAutoModeFromHour());

  bindDashboardControls({
    onStart: () => {
      if (engine.isPaused) {
        engine.resume();
        showToast("Simulation resumed", "success");
        setLivePulse(true, "Simulation Running");
      } else {
        engine.start();
        showToast("Greedy optimizer started across 12 roads", "success");
        setLivePulse(true, "Simulation Running");
      }
    },
    onPause: () => {
      if (engine.isPaused) {
        engine.resume();
        showToast("Simulation resumed", "info");
        setLivePulse(true, "Simulation Running");
      } else {
        engine.pause();
        showToast("Simulation paused", "warning");
        setLivePulse(false, "Paused");
      }
    },
    onReset: () => {
      engine.reset();
      showToast("Simulation reset to initial state", "info");
      setLivePulse(false, "System Idle");
    },
    onRandomize: () => {
      engine.randomizeTraffic();
      showToast("Traffic randomized across all 12 roads", "info");
    },
    onEmergency: () => {
      engine.queueEmergency();
      showToast("🚑 Emergency vehicle preemption triggered!", "danger", 5000);
      setLivePulse(true, "Emergency Override Active");
    },
    onSpeed: (value) => engine.setSpeed(value),
    onMode: (modeName) => {
      engine.setMode(modeName, true);
      showToast(`Mode switched to ${modeName}`, "info");
    },
  });

  initScrollTop();
  initKeyboardShortcuts({
    onStart: () => { if (engine.isPaused) engine.resume(); else engine.start(); },
    onPause: () => { if (engine.isPaused) engine.resume(); else engine.pause(); },
    onReset: () => engine.reset(),
    onRandomize: () => engine.randomizeTraffic(),
    onEmergency: () => engine.queueEmergency(),
  });

  window.addEventListener("beforeunload", () => {
    engine.stop(true);
  });

  setInterval(() => engine.tickAutoMode(), 1000);
}

function initAboutPage() {
  const blocks = document.querySelectorAll(".code-card pre");
  blocks.forEach((block) => {
    block.setAttribute("tabindex", "0");
  });
}

function init() {
  initTheme();
  initClock();

  const page = document.body.dataset.page;

  if (page === "dashboard") {
    initDashboardPage();
  } else if (page === "analytics") {
    initAnalyticsPage();
  } else if (page === "about") {
    initAboutPage();
  }
}

document.addEventListener("DOMContentLoaded", init);
