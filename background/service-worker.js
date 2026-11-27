const MAPS_BASE = "https://www.google.com/maps/search/";

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "START_SCRAPE") {
    handleStartScrape(message.keyword)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === "STOP_SCRAPE") {
    broadcastToMapsTabs({ type: "STOP_SCRAPE" });
    sendResponse({ ok: true });
    return true;
  }

  if (message.type === "SCRAPE_UPDATE") {
    chrome.storage.local.set({
      businesses: message.businesses,
      scrapeStatus: {
        running: message.running,
        detail: message.detail,
      },
    });
    sendResponse({ ok: true });
    return true;
  }
});

async function handleStartScrape(keyword) {
  const url = MAPS_BASE + encodeURIComponent(keyword);

  await chrome.storage.local.set({
    businesses: [],
    scrapeStatus: { running: true, detail: "Loading search results..." },
    lastKeyword: keyword,
  });

  const tabs = await chrome.tabs.query({ url: "https://www.google.com/maps/*" });

  let tab;
  if (tabs.length > 0) {
    tab = tabs[0];
    await chrome.tabs.update(tab.id, { url, active: true });
  } else {
    tab = await chrome.tabs.create({ url, active: true });
  }

  await waitForTabLoad(tab.id);

  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: ["content/scraper.js"],
  });

  await sleep(1500);

  await chrome.tabs.sendMessage(tab.id, { type: "START_SCRAPE", keyword });
}

function waitForTabLoad(tabId) {
  return new Promise((resolve) => {
    const listener = (updatedTabId, info) => {
      if (updatedTabId === tabId && info.status === "complete") {
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
}

function broadcastToMapsTabs(message) {
  chrome.tabs.query({ url: "https://www.google.com/maps/*" }, (tabs) => {
    for (const tab of tabs) {
      chrome.tabs.sendMessage(tab.id, message).catch(() => {});
    }
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
