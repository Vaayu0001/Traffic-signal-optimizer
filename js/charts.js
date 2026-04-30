import { STORAGE_KEYS } from "./data.js";

let charts = {};
let lastStamp = null;

function getLiveState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.LIVE_STATE);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function getHistory() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.HISTORY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function ctx(id) {
  return document.getElementById(id)?.getContext("2d") || null;
}

function colorForVehicles(count) {
  if (count > 60) return "rgba(255, 75, 92, 0.85)";
  if (count > 40) return "rgba(255, 184, 48, 0.85)";
  return "rgba(0, 200, 150, 0.85)";
}

function createOrUpdateBar(state) {
  const context = ctx("vehicles-per-road-chart");
  if (!context) return;

  const labels = state.roads.map((road) => road.name);
  const values = state.roads.map((road) => road.currentVehicles);
  const colors = values.map(colorForVehicles);

  if (!charts.bar) {
    charts.bar = new Chart(context, {
      type: "bar",
      data: {
        labels,
        datasets: [{ label: "Vehicles", data: values, backgroundColor: colors, borderRadius: 8 }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
      },
    });
    return;
  }

  charts.bar.data.labels = labels;
  charts.bar.data.datasets[0].data = values;
  charts.bar.data.datasets[0].backgroundColor = colors;
  charts.bar.update();
}

function createOrUpdateClearedLine(state) {
  const context = ctx("cleared-over-time-chart");
  if (!context) return;

  const cycles = state.analytics.cycleSeries.map((c) => c.cycle);
  const cleared = state.analytics.cycleSeries.map((c) => c.cleared);

  if (!charts.cleared) {
    charts.cleared = new Chart(context, {
      type: "line",
      data: {
        labels: cycles,
        datasets: [{
          label: "Vehicles Cleared / Cycle",
          data: cleared,
          borderColor: "#00C896",
          backgroundColor: "rgba(0, 200, 150, 0.2)",
          fill: true,
          tension: 0.28,
        }],
      },
      options: { responsive: true, maintainAspectRatio: false },
    });
    return;
  }

  charts.cleared.data.labels = cycles;
  charts.cleared.data.datasets[0].data = cleared;
  charts.cleared.update();
}

function createOrUpdateGreenDistribution(state) {
  const context = ctx("green-distribution-chart");
  if (!context) return;

  const labels = state.roads.map((r) => r.name);
  const values = state.roads.map((r) => r.totalGreenTime || 0);

  if (!charts.greenSplit) {
    charts.greenSplit = new Chart(context, {
      type: "doughnut",
      data: {
        labels,
        datasets: [{
          data: values,
          backgroundColor: [
            "#00C896", "#3A86FF", "#FFB830", "#FF4B5C", "#22D3EE", "#84CC16",
            "#F97316", "#EF4444", "#14B8A6", "#8B5CF6", "#0EA5E9", "#10B981",
          ],
        }],
      },
      options: { responsive: true, maintainAspectRatio: false },
    });
    return;
  }

  charts.greenSplit.data.labels = labels;
  charts.greenSplit.data.datasets[0].data = values;
  charts.greenSplit.update();
}

function createOrUpdateComparison(state) {
  const context = ctx("comparison-chart");
  if (!context) return;

  const labels = state.analytics.comparisonSeries.map((point) => point.cycle);
  const greedy = state.analytics.comparisonSeries.map((point) => point.greedy);
  const fixed = state.analytics.comparisonSeries.map((point) => point.fixed);

  if (!charts.compare) {
    charts.compare = new Chart(context, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: "Greedy (Cumulative Wait)",
            data: greedy,
            borderColor: "#00C896",
            fill: false,
            tension: 0.28,
          },
          {
            label: "Fixed Timer (Cumulative Wait)",
            data: fixed,
            borderColor: "#FF4B5C",
            fill: false,
            tension: 0.28,
          },
        ],
      },
      options: { responsive: true, maintainAspectRatio: false },
    });
    return;
  }

  charts.compare.data.labels = labels;
  charts.compare.data.datasets[0].data = greedy;
  charts.compare.data.datasets[1].data = fixed;
  charts.compare.update();
}

function renderHeatmap(state) {
  const root = document.getElementById("traffic-heatmap");
  if (!root) return;

  const heat = state.analytics.heatmap || [];
  const html = [];

  html.push('<div class="heat-row head"><div class="road-label">Road</div>');
  for (let hour = 0; hour < 24; hour += 1) {
    html.push(`<div class="heat-hour">${hour}</div>`);
  }
  html.push("</div>");

  heat.forEach((road) => {
    html.push(`<div class="heat-row"><div class="road-label">${road.roadName}</div>`);
    road.hourly.forEach((value) => {
      const alpha = Math.max(0.1, Math.min(1, value / 100));
      html.push(`<div class="heat-cell" style="background: rgba(255,75,92,${alpha});" title="${road.roadName} - ${value}"></div>`);
    });
    html.push("</div>");
  });

  root.innerHTML = html.join("");
}

function renderStatsCards(state) {
  const cards = {
    busiest: document.getElementById("stat-busiest"),
    improved: document.getElementById("stat-improved"),
    duration: document.getElementById("stat-duration"),
    processed: document.getElementById("stat-processed"),
    peak: document.getElementById("stat-peak"),
  };

  const busiestRoad = [...state.roads].sort((a, b) => b.currentVehicles - a.currentVehicles)[0];
  const improvedRoad = [...state.roads].sort((a, b) => b.totalCleared - a.totalCleared)[0];
  const maxQueue = state.roads.length ? Math.max(...state.roads.map((r) => r.currentVehicles)) : 0;

  if (cards.busiest) cards.busiest.textContent = busiestRoad?.name || "-";
  if (cards.improved) cards.improved.textContent = improvedRoad?.name || "-";
  if (cards.duration) cards.duration.textContent = `${state.metrics.cycleNumber || 0} cycles`;
  if (cards.processed) cards.processed.textContent = `${state.metrics.totalCleared || 0} vehicles`;
  if (cards.peak) cards.peak.textContent = `${maxQueue} vehicles`;
}

function renderHistoryTable() {
  const body = document.getElementById("history-body");
  if (!body) return;

  const history = getHistory();
  body.innerHTML = history.map((entry) => `
    <tr>
      <td>${new Date(entry.startedAt).toLocaleString("en-IN")}</td>
      <td>${entry.mode}</td>
      <td>${entry.cycles}</td>
      <td>${entry.totalCleared}</td>
      <td>${entry.avgWaitSaved}s</td>
      <td>${entry.busiestRoad}</td>
    </tr>
  `).join("");
}

function setupExportButton() {
  const button = document.getElementById("export-csv-btn");
  if (!button) return;

  button.addEventListener("click", () => {
    const history = getHistory();
    if (!history.length) return;

    const header = ["sessionId", "startedAt", "endedAt", "mode", "cycles", "totalCleared", "avgWaitSaved", "busiestRoad", "peakQueue"];
    const rows = history.map((item) => header.map((key) => item[key] ?? ""));
    const csv = [header.join(","), ...rows.map((row) => row.map((cell) => `"${String(cell).replaceAll("\"", "\"\"")}"`).join(","))].join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `signaliq-history-${Date.now()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  });
}

function updateAll(state) {
  if (!state) return;
  createOrUpdateBar(state);
  createOrUpdateClearedLine(state);
  createOrUpdateGreenDistribution(state);
  createOrUpdateComparison(state);
  renderHeatmap(state);
  renderStatsCards(state);
  renderHistoryTable();
}

export function initAnalyticsPage() {
  const state = getLiveState();
  updateAll(state || {
    roads: [],
    analytics: { cycleSeries: [], comparisonSeries: [], heatmap: [] },
    metrics: { cycleNumber: 0, totalCleared: 0 },
  });
  setupExportButton();

  setInterval(() => {
    const next = getLiveState();
    if (!next) {
      renderHistoryTable();
      return;
    }
    if (next.timestamp !== lastStamp) {
      lastStamp = next.timestamp;
      updateAll(next);
    }
  }, 2000);
}
