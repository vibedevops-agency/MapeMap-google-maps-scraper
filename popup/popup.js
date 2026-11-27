const keywordInput = document.getElementById("keyword");
const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const downloadBtn = document.getElementById("downloadBtn");
const clearBtn = document.getElementById("clearBtn");
const statusText = document.getElementById("statusText");
const statusBadge = document.getElementById("statusBadge");
const countText = document.getElementById("countText");
const statusDetail = document.getElementById("statusDetail");
const progressFill = document.getElementById("progressFill");

let pollInterval = null;

const BADGE_CLASS = {
  Idle: "status-idle",
  Running: "status-running",
  Complete: "status-complete",
  Stopped: "status-stopped",
  Error: "status-error",
};

function setBadge(status) {
  const key = status || "Idle";
  statusBadge.textContent = key;
  statusBadge.className = "status-badge " + (BADGE_CLASS[key] || "status-idle");
}

function setUI(state) {
  const { status, count, detail, isRunning } = state;
  const label = status || "Idle";

  statusText.textContent = label;
  setBadge(label);
  countText.textContent = String(count ?? 0);
  statusDetail.textContent = detail || "";
  downloadBtn.disabled = !count || count === 0;
  startBtn.disabled = !!isRunning;
  stopBtn.disabled = !isRunning;

  progressFill.classList.toggle("is-active", !!isRunning);
  if (!isRunning) {
    progressFill.style.width = count > 0 ? "100%" : "0%";
  } else {
    progressFill.style.width = "100%";
  }
}

async function loadState() {
  const data = await chrome.storage.local.get([
    "scrapeStatus",
    "businesses",
    "lastKeyword",
  ]);

  const businesses = data.businesses || [];
  const scrapeStatus = data.scrapeStatus || { running: false };

  if (data.lastKeyword) {
    keywordInput.value = data.lastKeyword;
  }

  setUI({
    status: scrapeStatus.running ? "Running" : businesses.length ? "Complete" : "Idle",
    count: businesses.length,
    detail: scrapeStatus.detail || "",
    isRunning: scrapeStatus.running,
  });
}

function startPolling() {
  if (pollInterval) return;
  pollInterval = setInterval(loadState, 1000);
}

function stopPolling() {
  if (pollInterval) {
    clearInterval(pollInterval);
    pollInterval = null;
  }
}

startBtn.addEventListener("click", async () => {
  const keyword = keywordInput.value.trim();
  if (!keyword) {
    statusDetail.textContent = "Please enter a search keyword.";
    return;
  }

  await chrome.storage.local.set({
    businesses: [],
    scrapeStatus: { running: true, detail: "Opening Google Maps..." },
    lastKeyword: keyword,
  });

  setUI({
    status: "Running",
    count: 0,
    detail: "Opening Google Maps...",
    isRunning: true,
  });

  startPolling();

  chrome.runtime.sendMessage({ type: "START_SCRAPE", keyword }, (response) => {
    if (chrome.runtime.lastError || !response?.ok) {
      const err = response?.error || chrome.runtime.lastError?.message || "Failed to start";
      statusDetail.textContent = err;
      chrome.storage.local.set({
        scrapeStatus: { running: false, detail: err },
      });
      setUI({ status: "Error", count: 0, detail: err, isRunning: false });
      stopPolling();
    }
  });
});

stopBtn.addEventListener("click", async () => {
  chrome.runtime.sendMessage({ type: "STOP_SCRAPE" });
  await chrome.storage.local.set({
    scrapeStatus: { running: false, detail: "Stopped by user." },
  });
  setUI({
    status: "Stopped",
    count: parseInt(countText.textContent, 10),
    detail: "Stopped by user.",
    isRunning: false,
  });
  stopPolling();
});

downloadBtn.addEventListener("click", async () => {
  const { businesses = [], lastKeyword = "maps_export" } =
    await chrome.storage.local.get(["businesses", "lastKeyword"]);

  if (!businesses.length) {
    statusDetail.textContent = "No data to download.";
    return;
  }

  const headers = [
    "name",
    "phone",
    "address",
    "website",
    "rating",
    "reviewCount",
    "category",
    "hours",
    "placeUrl",
    "plusCode",
  ];

  const escapeCSV = (value) => {
    const str = String(value ?? "").replace(/"/g, '""');
    return /[",\n\r]/.test(str) ? `"${str}"` : str;
  };

  const rows = businesses.map((b) =>
    headers.map((h) => escapeCSV(b[h])).join(",")
  );
  const csv = [headers.join(","), ...rows].join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);

  const safeName =
    lastKeyword
      .replace(/[^a-z0-9]+/gi, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 40) || "maps_export";

  const a = document.createElement("a");
  a.href = url;
  a.download = `${safeName}_${Date.now()}.csv`;
  a.click();
  URL.revokeObjectURL(url);

  statusDetail.textContent = `Downloaded ${businesses.length} records.`;
});

clearBtn.addEventListener("click", async () => {
  await chrome.storage.local.set({
    businesses: [],
    scrapeStatus: { running: false, detail: "" },
  });
  setUI({ status: "Idle", count: 0, detail: "Data cleared.", isRunning: false });
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.businesses || changes.scrapeStatus) {
    loadState();
  }
});

loadState().then(() => {
  chrome.storage.local.get("scrapeStatus").then(({ scrapeStatus }) => {
    if (scrapeStatus?.running) startPolling();
  });
});
