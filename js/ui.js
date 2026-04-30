import { STORAGE_KEYS, getCongestionBand } from "./data.js";

const statusText = {
  GREEN: "🟢 GREEN",
  RED: "🔴 RED",
  YELLOW: "🟡 YELLOW",
  PREEMPTED: "🚑 PREEMPTED",
};

function formatNumber(value) {
  return Number(value || 0).toLocaleString("en-IN");
}

function animateCount(element, toValue, duration = 420) {
  if (!element) return;
  const target = Number(toValue) || 0;
  const current = Number(element.dataset.value || 0);
  const start = Number.isFinite(current) ? current : 0;
  const delta = target - start;
  const started = performance.now();

  function tick(now) {
    const elapsed = now - started;
    const progress = Math.min(1, elapsed / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    const value = Math.round(start + delta * eased);
    element.textContent = formatNumber(value);
    element.dataset.value = String(value);
    if (progress < 1) requestAnimationFrame(tick);
  }

  requestAnimationFrame(tick);
}

function roadCardTemplate(road) {
  return `
    <article class="road-card ${getCongestionBand(road.currentVehicles).color}" id="road-${road.id}" data-road="${road.id}">
      <div class="road-top">
        <div>
          <h3>${road.name}</h3>
          <div class="road-type">${road.type}</div>
        </div>
        <div class="priority">#${road.priority || "-"}</div>
      </div>

      <div class="signal-shell">
        <div class="signal-light red ${road.status === "RED" ? "active" : ""}"></div>
        <div class="signal-light yellow ${road.status === "YELLOW" ? "active" : ""}"></div>
        <div class="signal-light green ${road.status === "GREEN" || road.status === "PREEMPTED" ? "active" : ""}"></div>
      </div>

      <div class="queue">
        <div class="queue-header">
          <span>Queue Load</span>
          <span>${road.currentVehicles} vehicles</span>
        </div>
        <div class="queue-track">
          <div class="queue-fill"></div>
        </div>
      </div>

      <div class="road-stats">
        <div><span>Assigned</span><strong>${road.greenTime || 10}s green</strong></div>
        <div><span>Status</span><strong class="status-badge">${statusText[road.status] || "🔴 RED"}</strong></div>
        <div><span>Priority</span><strong>${road.priority || 12} / 12</strong></div>
      </div>

      <div class="timer" data-role="timer"></div>

      <div class="mix">
        <span><i class="fa-solid fa-car"></i> ${road.mix.cars}</span>
        <span><i class="fa-solid fa-motorcycle"></i> ${road.mix.bikes}</span>
        <span><i class="fa-solid fa-bus"></i> ${road.mix.buses}</span>
        <span><i class="fa-solid fa-truck"></i> ${road.mix.trucks}</span>
      </div>

      <div class="congestion-pill ${getCongestionBand(road.currentVehicles).color}">${getCongestionBand(road.currentVehicles).label}</div>
    </article>
  `;
}

function updateRoadCard(card, road) {
  if (!card) return;

  const band = getCongestionBand(road.currentVehicles);
  card.classList.remove("free", "moderate", "congested", "critical", "active-road", "emergency-road");
  card.classList.add(band.color);
  if (road.status === "GREEN") card.classList.add("active-road");
  if (road.status === "PREEMPTED") card.classList.add("emergency-road");

  const priority = card.querySelector(".priority");
  if (priority) priority.textContent = `#${road.priority || 12}`;

  const queueLabel = card.querySelector(".queue-header span:last-child");
  if (queueLabel) queueLabel.textContent = `${road.currentVehicles} vehicles`;

  const fill = card.querySelector(".queue-fill");
  if (fill) {
    const pct = Math.max(0, Math.min(100, (road.currentVehicles / 110) * 100));
    fill.style.width = `${pct}%`;
    fill.className = `queue-fill ${pct > 70 ? "danger" : pct > 30 ? "warning" : "safe"}`;
  }

  ["red", "yellow", "green"].forEach((color) => {
    const dot = card.querySelector(`.signal-light.${color}`);
    if (!dot) return;
    dot.classList.remove("active");
    if ((road.status === "RED" && color === "red")
      || (road.status === "YELLOW" && color === "yellow")
      || ((road.status === "GREEN" || road.status === "PREEMPTED") && color === "green")) {
      dot.classList.add("active");
    }
  });

  const stats = card.querySelectorAll(".road-stats strong");
  if (stats[0]) stats[0].textContent = `${road.greenTime || 10}s green`;
  if (stats[1]) stats[1].textContent = statusText[road.status] || "🔴 RED";
  if (stats[2]) stats[2].textContent = `${road.priority || 12} / 12`;

  const timer = card.querySelector('[data-role="timer"]');
  if (timer) {
    if (road.status === "GREEN" || road.status === "PREEMPTED") {
      timer.innerHTML = `<i class="fa-regular fa-clock"></i> ${Math.max(0, Math.round(road.countdown))}s remaining`;
    } else {
      timer.innerHTML = `<i class="fa-regular fa-hourglass-half"></i> ~${Math.max(0, road.estimatedWait || 0)}s to green`;
    }
  }

  const mix = card.querySelectorAll(".mix span");
  if (mix[0]) mix[0].innerHTML = `<i class="fa-solid fa-car"></i> ${road.mix.cars}`;
  if (mix[1]) mix[1].innerHTML = `<i class="fa-solid fa-motorcycle"></i> ${road.mix.bikes}`;
  if (mix[2]) mix[2].innerHTML = `<i class="fa-solid fa-bus"></i> ${road.mix.buses}`;
  if (mix[3]) mix[3].innerHTML = `<i class="fa-solid fa-truck"></i> ${road.mix.trucks}`;

  const congestion = card.querySelector(".congestion-pill");
  if (congestion) {
    congestion.className = `congestion-pill ${band.color}`;
    congestion.textContent = band.label;
  }
}

export function initTheme() {
  const savedTheme = localStorage.getItem(STORAGE_KEYS.THEME) || "dark";
  if (savedTheme === "light") document.body.classList.add("light-mode");

  const themeToggle = document.getElementById("theme-toggle");
  if (themeToggle) {
    themeToggle.setAttribute("aria-label", "Toggle theme");
    themeToggle.innerHTML = document.body.classList.contains("light-mode")
      ? '<i class="fa-solid fa-moon"></i>'
      : '<i class="fa-solid fa-sun"></i>';

    themeToggle.addEventListener("click", () => {
      document.body.classList.toggle("light-mode");
      const isLight = document.body.classList.contains("light-mode");
      localStorage.setItem(STORAGE_KEYS.THEME, isLight ? "light" : "dark");
      themeToggle.innerHTML = isLight
        ? '<i class="fa-solid fa-moon"></i>'
        : '<i class="fa-solid fa-sun"></i>';
    });
  }
}

export function initClock() {
  const clockNode = document.getElementById("live-clock");
  if (!clockNode) return;
  const render = () => {
    clockNode.textContent = new Date().toLocaleTimeString("en-IN", { hour12: false });
  };
  render();
  setInterval(render, 1000);
}

export function renderRoadGrid(roads = []) {
  const grid = document.getElementById("roads-grid");
  if (!grid) return;
  grid.innerHTML = roads.map(roadCardTemplate).join("");
  roads.forEach((road) => {
    const card = document.getElementById(`road-${road.id}`);
    updateRoadCard(card, road);
  });
}

export function appendLog(logEntry) {
  const list = document.getElementById("algorithm-log");
  if (!list) return;

  const row = document.createElement("li");
  row.className = `log-entry ${logEntry.tone}`;
  row.innerHTML = `<span class="stamp">[Cycle ${logEntry.cycle} | ${logEntry.time}]</span> ${logEntry.message}`;
  list.prepend(row);

  const max = 180;
  while (list.children.length > max) {
    list.removeChild(list.lastChild);
  }
}

export function updateDashboard(state) {
  const roads = state.roads || [];

  const waiting = roads.reduce((sum, road) => sum + road.currentVehicles, 0);
  animateCount(document.getElementById("kpi-waiting"), waiting);
  animateCount(document.getElementById("kpi-cycle"), state.metrics.cycleNumber || 0);
  animateCount(document.getElementById("kpi-cleared"), state.metrics.totalCleared || 0);
  animateCount(document.getElementById("kpi-saved"), state.metrics.averageWaitSavedSeconds || 0);

  const badge = document.getElementById("traffic-badge");
  if (badge) badge.textContent = state.badge || "OFF-PEAK";

  const modeLabel = document.getElementById("active-mode");
  if (modeLabel) modeLabel.textContent = state.mode || "Afternoon";

  roads.forEach((road) => {
    const card = document.getElementById(`road-${road.id}`);
    if (card) updateRoadCard(card, road);
  });

  const comparison = document.getElementById("comparison-body");
  if (comparison && state.metrics.comparison) {
    const row = state.metrics.comparison;
    comparison.innerHTML = `
      <tr>
        <td>Fixed Timer (30s each)</td>
        <td>${formatNumber(row.fixedWait)}</td>
      </tr>
      <tr>
        <td>Greedy Optimizer</td>
        <td>${formatNumber(row.greedyWait)}</td>
      </tr>
      <tr class="improved">
        <td>Improvement</td>
        <td>${row.improvement}%</td>
      </tr>
    `;
  }

  const statusLabel = document.getElementById("sim-status");
  if (statusLabel) {
    if (state.emergencyActive) statusLabel.textContent = "Emergency override active";
    else if (state.isPaused) statusLabel.textContent = "Paused";
    else if (state.isRunning) statusLabel.textContent = "Running";
    else statusLabel.textContent = "Idle";
  }
}

export function bindDashboardControls(handlers) {
  const startBtn = document.getElementById("start-btn");
  const pauseBtn = document.getElementById("pause-btn");
  const resetBtn = document.getElementById("reset-btn");
  const randomBtn = document.getElementById("randomize-btn");
  const emergencyBtn = document.getElementById("emergency-btn");
  const speed = document.getElementById("speed-slider");
  const mode = document.getElementById("mode-selector");

  if (startBtn) startBtn.addEventListener("click", handlers.onStart);
  if (pauseBtn) pauseBtn.addEventListener("click", handlers.onPause);
  if (resetBtn) resetBtn.addEventListener("click", handlers.onReset);
  if (randomBtn) randomBtn.addEventListener("click", handlers.onRandomize);
  if (emergencyBtn) emergencyBtn.addEventListener("click", handlers.onEmergency);

  if (speed) {
    const speedLabel = document.getElementById("speed-value");
    const sync = () => {
      if (speedLabel) speedLabel.textContent = `${speed.value}x`;
      handlers.onSpeed?.(Number(speed.value));
    };
    speed.addEventListener("input", sync);
    sync();
  }

  if (mode) {
    mode.addEventListener("change", (event) => {
      handlers.onMode?.(event.target.value);
    });
  }
}

export function hydrateModeSelect(modeName) {
  const mode = document.getElementById("mode-selector");
  if (mode) mode.value = modeName;
}

export function updateRunButtons(state) {
  const startBtn = document.getElementById("start-btn");
  const pauseBtn = document.getElementById("pause-btn");

  if (startBtn) {
    startBtn.innerHTML = state.isPaused
      ? '<i class="fa-solid fa-play"></i> Resume'
      : '<i class="fa-solid fa-play"></i> Start Simulation';
  }

  if (pauseBtn) {
    pauseBtn.disabled = !state.isRunning;
  }
}

// ============================================================
// TOAST NOTIFICATION SYSTEM
// ============================================================
export function showToast(message, type = "info", durationMs = 3000) {
  let container = document.getElementById("toast-container");
  if (!container) {
    container = document.createElement("div");
    container.id = "toast-container";
    document.body.appendChild(container);
  }

  const icons = {
    success: "fa-circle-check",
    warning: "fa-triangle-exclamation",
    danger: "fa-circle-xmark",
    info: "fa-circle-info",
  };

  const colors = {
    success: "#00c896",
    warning: "#ffb830",
    danger: "#ff4b5c",
    info: "#3a86ff",
  };

  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.innerHTML = `
    <i class="fa-solid ${icons[type] || icons.info}" style="color:${colors[type] || colors.info};font-size:1rem;flex-shrink:0;"></i>
    <span>${message}</span>
  `;

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.animation = "toast-out 0.35s ease forwards";
    setTimeout(() => toast.remove(), 350);
  }, durationMs);
}

// ============================================================
// LIVE PULSE INDICATOR
// ============================================================
export function setLivePulse(active, label = "") {
  const pulse = document.getElementById("live-pulse");
  const pulseLabel = document.getElementById("pulse-label");
  if (!pulse) return;

  if (active) {
    pulse.classList.remove("inactive");
    if (pulseLabel) pulseLabel.textContent = label || "Simulation Running";
  } else {
    pulse.classList.add("inactive");
    if (pulseLabel) pulseLabel.textContent = label || "System Idle";
  }
}

// ============================================================
// SCROLL TO TOP
// ============================================================
export function initScrollTop() {
  const btn = document.getElementById("scroll-top");
  if (!btn) return;

  window.addEventListener("scroll", () => {
    if (window.scrollY > 300) btn.classList.add("visible");
    else btn.classList.remove("visible");
  });

  btn.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
}

// ============================================================
// KEYBOARD SHORTCUTS
// ============================================================
export function initKeyboardShortcuts(handlers) {
  document.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;

    const map = {
      s: handlers.onStart,
      p: handlers.onPause,
      r: handlers.onReset,
      t: handlers.onRandomize,
      e: handlers.onEmergency,
    };

    if (map[e.key.toLowerCase()]) {
      e.preventDefault();
      map[e.key.toLowerCase()]();
    }
  });
}
