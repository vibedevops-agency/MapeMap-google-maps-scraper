(() => {
  if (window.__mapsScraperLoaded) return;
  window.__mapsScraperLoaded = true;

  const INVALID_NAMES = new Set([
    "results",
    "search results",
    "directions",
    "save",
    "share",
    "nearby",
    "overview",
    "send to phone",
    "copy phone number",
  ]);

  const PHONE_LABEL_SKIP = /send to phone|copy phone number|learn more/i;

  let isRunning = false;
  let shouldStop = false;
  let searchResultsUrl = "";
  const businesses = new Map();

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === "START_SCRAPE") {
      if (!isRunning) runScraper();
      sendResponse({ ok: true });
      return true;
    }
    if (message.type === "STOP_SCRAPE") {
      shouldStop = true;
      sendResponse({ ok: true });
      return true;
    }
  });

  async function runScraper() {
    isRunning = true;
    shouldStop = false;
    businesses.clear();

    try {
      await updateStatus(true, "Waiting for results panel...");
      await waitForFeed(30000);
      if (shouldStop) return finish("Stopped by user.");

      searchResultsUrl = location.href;

      await updateStatus(true, "Scrolling to load all listings...");
      await scrollFeedUntilDone();
      if (shouldStop) return finish("Stopped by user.");

      const allLinks = await collectAllPlaceLinks();
      await updateStatus(true, `Found ${allLinks.length} listings. Capturing details...`);

      for (let i = 0; i < allLinks.length; i++) {
        if (shouldStop) return finish("Stopped by user.");

        const meta = allLinks[i];
        await updateStatus(true, `Capturing ${i + 1} of ${allLinks.length}: ${meta.name}...`);

        const fresh = await findLinkInFeedWithScroll(meta.placeId);
        if (!fresh) {
          await updateStatus(true, `Could not find listing ${i + 1}, skipping...`);
          continue;
        }

        const record = await capturePlace(fresh);
        businesses.set(meta.placeId, record);
        await persist();

        await goBackToList();
        await waitForFeed(12000);
        await sleep(600);
      }

      finish(`Done! Captured ${businesses.size} businesses.`);
    } catch (err) {
      finish(`Error: ${err.message}`);
    } finally {
      isRunning = false;
    }
  }

  async function collectAllPlaceLinks() {
    const map = new Map();
    let staleRounds = 0;

    while (staleRounds < 6) {
      for (const link of collectPlaceLinksFromFeed()) {
        map.set(link.placeId, link);
      }

      const grew = await scrollFeedStep();
      if (grew) {
        staleRounds = 0;
      } else {
        staleRounds++;
      }

      const endMarker = getFeed()?.querySelector("span.HlvSq");
      if (endMarker?.textContent?.toLowerCase().includes("end of list")) break;
    }

    return Array.from(map.values());
  }

  async function capturePlace(linkInfo) {
    const cleanName = cleanBusinessName(linkInfo.name);
    const basic = extractCardData(linkInfo.element, linkInfo.href, cleanName);
    const placeUrl = normalizePlaceUrl(linkInfo.href);

    const card = linkInfo.element.closest('[role="article"]') || linkInfo.element;
    const placeLink = card.querySelector('a[href*="/maps/place/"]') || linkInfo.element;

    placeLink.scrollIntoView({ block: "center" });
    await sleep(400);
    placeLink.click();
    await sleep(3500);

    await waitForDetailPanel(cleanName, 15000);
    await scrollDetailPanel();
    await sleep(600);

    const phone = await waitAndExtractPhone(20000);
    const detail = extractPlaceDetails(linkInfo.href, cleanName);
    detail.phone = phone || detail.phone;

    return {
      name: cleanBusinessName(detail.name || basic.name || nameFromUrl(linkInfo.href)),
      phone: detail.phone,
      address: detail.address || basic.address,
      website: detail.website,
      rating: detail.rating || basic.rating,
      reviewCount: detail.reviewCount || basic.reviewCount,
      category: detail.category || basic.category,
      hours: detail.hours,
      placeUrl,
      plusCode: detail.plusCode,
    };
  }

  async function waitAndExtractPhone(timeoutMs) {
    const start = Date.now();

    let expanded = false;

    while (Date.now() - start < timeoutMs) {
      const phone = extractPhoneFromDetail();
      if (phone) return phone;

      if (!expanded) {
        document.querySelector("h1.DUwDvf, h1.fontHeadlineLarge")?.click();
        document.querySelector('button[aria-label="Overview"]')?.click();
        expanded = true;
        await sleep(1200);
      }

      await scrollDetailPanel();
      await sleep(600);
    }

    return extractPhoneFromHtml() || extractPhoneFromScripts() || "";
  }

  function extractPhoneFromDetail() {
    const selectors = [
      'button[data-item-id^="phone:tel:"]',
      '[data-item-id^="phone:tel:"]',
      'button[aria-label^="Phone:"]',
      'button[aria-label*="Phone:"]',
      'a[href^="tel:"]',
    ];

    for (const sel of selectors) {
      for (const el of document.querySelectorAll(sel)) {
        const label = el.getAttribute("aria-label") || "";
        if (PHONE_LABEL_SKIP.test(label)) continue;

        const fromId = (el.getAttribute("data-item-id") || "")
          .replace(/^phone:tel:/i, "")
          .trim();
        if (fromId) {
          const phone = sanitizePhone(fromId);
          if (phone) return phone;
        }

        const fromAria = label.replace(/^Phone:\s*/i, "").trim();
        if (fromAria) {
          const phone = sanitizePhone(fromAria);
          if (phone) return phone;
        }

        const fromHref = (el.getAttribute("href") || "").replace(/^tel:/i, "").trim();
        if (fromHref) {
          const phone = sanitizePhone(fromHref);
          if (phone) return phone;
        }

        const fromText =
          el.querySelector(".Io6YTe")?.textContent?.trim() ||
          el.querySelector(".fontBodyMedium")?.textContent?.trim() ||
          "";
        if (fromText) {
          const phone = sanitizePhone(fromText);
          if (phone) return phone;
        }
      }
    }

    for (const el of document.querySelectorAll('[aria-label*="Copy phone"], [data-tooltip*="Copy phone"]')) {
      const label = el.getAttribute("aria-label") || el.getAttribute("data-tooltip") || "";
      const phone = sanitizePhone(label.replace(/copy phone number/gi, "").trim());
      if (phone) return phone;
    }

    return "";
  }

  function cleanBusinessName(name) {
    return (name || "")
      .replace(/\s*·\s*Visited link.*$/i, "")
      .replace(/\s*·\s*Visited.*$/i, "")
      .replace(/\s*·\s*$/g, "")
      .trim();
  }

  async function goBackToList() {
    const backSelectors = [
      'button[aria-label="Back"]',
      'button[aria-label*="Back to"]',
      'button[jsaction*="pane.back"]',
      'button.HHrUdb',
    ];

    for (const sel of backSelectors) {
      const btn = document.querySelector(sel);
      if (!btn) continue;
      btn.click();
      await sleep(1500);
      if (getFeed()) return;
    }

    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true })
    );
    await sleep(1000);
    if (getFeed()) return;

    window.history.back();
    await sleep(2000);
    if (getFeed()) return;

    if (searchResultsUrl && location.href !== searchResultsUrl) {
      window.location.href = searchResultsUrl;
      await sleep(3000);
      await waitForFeed(15000);
      await scrollFeedToIndex(businesses.size);
    }
  }

  async function scrollFeedToIndex(index) {
    const feed = getFeed();
    if (!feed) return;
    for (let i = 0; i < Math.max(1, Math.floor(index / 3)); i++) {
      feed.scrollTop += feed.clientHeight;
      await sleep(800);
    }
  }

  async function findLinkInFeedWithScroll(placeId) {
    for (let attempt = 0; attempt < 20; attempt++) {
      const found = findLinkInFeed(placeId);
      if (found) return found;

      const feed = getFeed();
      if (!feed) return null;

      feed.scrollTop += Math.max(250, feed.clientHeight / 2);
      await sleep(700);
    }
    return findLinkInFeed(placeId);
  }

  async function waitForDetailPanel(expectedName, timeoutMs) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const title = getValidPlaceName(expectedName);
      const hasInfo =
        document.querySelector('[data-item-id^="phone:tel:"]') ||
        document.querySelector('[data-item-id="address"]') ||
        document.querySelector('a[data-item-id="authority"]') ||
        document.querySelector("h1.DUwDvf");

      if (title && hasInfo) return;
      if (hasInfo) return;
      await sleep(400);
    }
  }

  async function scrollDetailPanel() {
    const panels = document.querySelectorAll(".m6QErb");
    for (const panel of panels) {
      if (panel.scrollHeight <= panel.clientHeight) continue;
      for (let step = 0; step <= 5; step++) {
        panel.scrollTop = (panel.scrollHeight * step) / 5;
        await sleep(200);
      }
    }
  }

  function getPlaceDetailRoot() {
    for (const h1 of document.querySelectorAll("h1.DUwDvf, h1")) {
      const text = h1.textContent?.trim() || "";
      if (text && !isInvalidName(text)) {
        return h1.closest(".m6QErb") || h1.closest('[role="main"]') || document;
      }
    }
    return document.querySelector('[role="main"]') || document;
  }

  function extractPlaceDetails(href, fallbackName) {
    const root = getPlaceDetailRoot();
    const name = cleanBusinessName(getValidPlaceName(fallbackName) || nameFromUrl(href));

    return {
      name,
      phone: extractPhoneFromDetail(),
      address: extractAddress(root),
      website: extractWebsite(root),
      category: extractCategory(root),
      hours: extractHours(root),
      plusCode: extractPlusCode(root),
      ...extractRating(root),
    };
  }

  function getValidPlaceName(fallbackName) {
    for (const h1 of document.querySelectorAll("h1.DUwDvf, h1.fontHeadlineLarge, h1")) {
      const text = cleanBusinessName(h1.textContent?.trim() || "");
      if (text && !isInvalidName(text)) return text;
    }
    if (fallbackName && !isInvalidName(fallbackName)) return cleanBusinessName(fallbackName);
    return "";
  }

  function nameFromUrl(href) {
    const match = href.match(/\/maps\/place\/([^/@?]+)/);
    if (!match) return "";
    return decodeURIComponent(match[1].replace(/\+/g, " ")).trim();
  }

  function extractPhoneFromScripts() {
    for (const script of document.querySelectorAll("script")) {
      const text = script.textContent || "";
      if (!text.includes("tel") && !text.includes("phone")) continue;
      for (const match of text.matchAll(/phone:tel:([^"\\]+)/g)) {
        const phone = sanitizePhone(match[1]);
        if (phone) return phone;
      }
      for (const match of text.matchAll(/"telephone"\s*:\s*"([^"]+)"/g)) {
        const phone = sanitizePhone(match[1]);
        if (phone) return phone;
      }
    }
    return "";
  }

  function extractPhoneFromHtml() {
    const html = document.documentElement.innerHTML
      .replace(/\\u002B/gi, "+")
      .replace(/&amp;/g, "&");

    const patterns = [
      /data-item-id="phone:tel:([^"]+)"/g,
      /phone:tel:([+\d][^"\\&<]{6,30})/g,
      /href="tel:([^"]+)"/g,
      /"tel:([+\d][^"]{6,30})"/g,
    ];

    for (const pattern of patterns) {
      for (const match of html.matchAll(pattern)) {
        const phone = sanitizePhone(match[1]);
        if (phone) return phone;
      }
    }
    return "";
  }

  function sanitizePhone(raw) {
    if (!raw) return "";
    let cleaned = String(raw);
    try {
      cleaned = decodeURIComponent(cleaned);
    } catch {
      /* keep */
    }
    cleaned = cleaned
      .replace(/copy phone number/gi, "")
      .replace(/send to phone/gi, "")
      .replace(/^phone:\s*/i, "")
      .trim();

    if (!cleaned || PHONE_LABEL_SKIP.test(cleaned)) return "";

    const match = cleaned.match(/(\+?\d[\d\s().\-]{6,}\d)/);
    if (match && digitCount(match[1]) >= 7) {
      return match[1].replace(/\s+/g, " ").trim();
    }
    if (digitCount(cleaned) >= 7 && !/https?:/i.test(cleaned)) {
      return cleaned.replace(/\s+/g, " ").trim();
    }
    return "";
  }

  function digitCount(str) {
    return (str.match(/\d/g) || []).length;
  }

  function extractAddress(root) {
    const el = root.querySelector('[data-item-id="address"]');
    if (!el) return "";
    const aria = el.getAttribute("aria-label") || "";
    if (/^address:/i.test(aria)) return aria.replace(/^address:\s*/i, "").trim();
    return el.querySelector(".Io6YTe")?.textContent?.trim() || el.textContent?.trim() || "";
  }

  function extractWebsite(root) {
    const el = root.querySelector('a[data-item-id="authority"]');
    const href = el?.getAttribute("href") || "";
    return /^https?:\/\//i.test(href) ? href : "";
  }

  function extractCategory(root) {
    const text = root.querySelector('button[jsaction*="category"], button.DkEaL')?.textContent?.trim() || "";
    if (!text || isHoursLike(text) || isRatingLike(text)) return "";
    return text;
  }

  function isRatingLike(str) {
    return /^\d+\.?\d*\s*\([\d,]+\)$/.test((str || "").trim());
  }

  function extractHours(root) {
    const el = root.querySelector('[data-item-id*="oh"]');
    if (!el) return "";
    const aria = el.getAttribute("aria-label") || "";
    if (/hours|open|close|am|pm/i.test(aria)) return aria.replace(/^hours?:\s*/i, "").trim();
    const text = el.textContent?.trim() || "";
    return /open|close|am|pm|hours/i.test(text) ? text : "";
  }

  function extractPlusCode(root) {
    const el = root.querySelector('[data-item-id="oloc"], [aria-label*="Plus code"]');
    if (!el) return "";
    const aria = el.getAttribute("aria-label") || "";
    if (/plus code/i.test(aria)) return aria.replace(/^plus code:\s*/i, "").trim();
    return el.textContent?.trim() || "";
  }

  function extractRating(root) {
    let rating = root.querySelector('div.F7nice span[aria-hidden="true"]')?.textContent?.trim() || "";
    let reviewCount = "";
    const reviewEl = root.querySelector('div.F7nice span[aria-label*="review"]');
    const m = reviewEl?.getAttribute("aria-label")?.match(/([\d,]+)/);
    if (m) reviewCount = m[1];
    return { rating, reviewCount };
  }

  function normalizePlaceUrl(href) {
    try {
      const url = new URL(href);
      return url.origin + url.pathname + url.search;
    } catch {
      return href;
    }
  }

  function finish(detail) {
    isRunning = false;
    persist(detail, false);
  }

  async function persist(detail, running = false) {
    chrome.runtime.sendMessage({
      type: "SCRAPE_UPDATE",
      businesses: Array.from(businesses.values()),
      running,
      detail: detail || `Captured ${businesses.size} businesses so far...`,
    });
  }

  async function updateStatus(running, detail) {
    await persist(detail, running);
  }

  function getFeed() {
    return document.querySelector('div[role="feed"]');
  }

  async function waitForFeed(timeoutMs) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (getFeed()) return;
      await sleep(400);
    }
    throw new Error("Could not find Google Maps results panel.");
  }

  async function scrollFeedUntilDone() {
    const feed = getFeed();
    if (!feed) return;

    let previousCount = 0;
    let staleRounds = 0;

    while (staleRounds < 5 && !shouldStop) {
      feed.scrollTop = feed.scrollHeight;
      await sleep(1800);

      const currentCount = countFeedLinks();
      if (currentCount <= previousCount) {
        staleRounds++;
      } else {
        staleRounds = 0;
        previousCount = currentCount;
        await updateStatus(true, `Scrolling... ${currentCount} listings loaded`);
      }

      const endMarker = feed.querySelector("span.HlvSq");
      if (endMarker?.textContent?.toLowerCase().includes("end of list")) break;
    }
  }

  async function scrollFeedStep() {
    const feed = getFeed();
    if (!feed) return false;
    const before = countFeedLinks();
    feed.scrollTop += Math.max(feed.clientHeight, 400);
    await sleep(1500);
    return countFeedLinks() > before;
  }

  function countFeedLinks() {
    const feed = getFeed();
    if (!feed) return 0;
    const seen = new Set();
    feed.querySelectorAll('a[href*="/maps/place/"]').forEach((a) => seen.add(extractPlaceId(a.href)));
    return seen.size;
  }

  function collectPlaceLinksFromFeed() {
    const feed = getFeed();
    if (!feed) return [];

    const seen = new Set();
    const results = [];

    for (const anchor of feed.querySelectorAll('a[href*="/maps/place/"]')) {
      const href = anchor.href;
      const placeId = extractPlaceId(href);
      if (!placeId || seen.has(placeId)) continue;

      const name = getListingName(anchor, href);
      if (!name) continue;

      seen.add(placeId);
      results.push({ href, name, placeId, element: anchor });
    }

    return results;
  }

  function findLinkInFeed(placeId) {
    const feed = getFeed();
    if (!feed) return null;

    for (const anchor of feed.querySelectorAll('a[href*="/maps/place/"]')) {
      if (extractPlaceId(anchor.href) !== placeId) continue;
      return {
        href: anchor.href,
        name: getListingName(anchor, anchor.href),
        placeId,
        element: anchor,
      };
    }
    return null;
  }

  function getListingName(anchor, href) {
    const candidates = [
      anchor.querySelector(".qBF1Pd")?.textContent?.trim(),
      anchor.querySelector(".fontHeadlineSmall")?.textContent?.trim(),
      cleanBusinessName(anchor.getAttribute("aria-label") || ""),
      nameFromUrl(href),
    ];
    for (const c of candidates) {
      const name = cleanBusinessName((c || "").trim());
      if (name && !isInvalidName(name)) return name;
    }
    return "";
  }

  function isInvalidName(name) {
    return INVALID_NAMES.has(name.toLowerCase().trim());
  }

  function extractPlaceId(href) {
    const cid = href.match(/!1s([^!&]+)/);
    if (cid) return cid[1];
    const chid = href.match(/!19s([^!&]+)/);
    if (chid) return chid[1];
    const path = href.match(/\/maps\/place\/([^/?]+)/);
    if (path) return path[1];
    return href.split("?")[0];
  }

  function extractCardData(element, href, name) {
    const container = element?.closest('[role="article"]') || element?.closest("div.Nv2PK");
    let rating = "";
    let reviewCount = "";
    let category = "";
    let address = "";

    if (container) {
      const rm = container.querySelector('span[role="img"][aria-label*="star"]')?.getAttribute("aria-label")?.match(/([\d.]+)/);
      if (rm) rating = rm[1];

      const rvm = container.querySelector('span[aria-label*="review"]')?.getAttribute("aria-label")?.match(/([\d,]+)/);
      if (rvm) reviewCount = rvm[1];

      const parts = (container.querySelector(".W4Efsd")?.textContent || "").split("·").map((p) => p.trim()).filter(Boolean);
      if (parts[0] && !isHoursLike(parts[0]) && !isRatingLike(parts[0])) category = parts[0];
      if (parts.length > 1) address = parts.slice(1).join(" · ");
    }

    return { name, phone: "", address, website: "", rating, reviewCount, category, hours: "", placeUrl: href, plusCode: "" };
  }

  function isHoursLike(str) {
    const lower = (str || "").toLowerCase();
    return lower === "open" || lower === "closed" || /close|reopen|am|pm|hours/.test(lower);
  }
})();
