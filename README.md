# 🗺️ MapeMap

**MapeMap** is a Chrome extension (Manifest V3) that turns Google Maps search results into structured business data — scroll every listing, capture details, and export a CSV in one click.

> 🚀 **No build step.** No Node.js. Download this repo, load it in Chrome, and start scraping.

---

## ✨ Features

| Feature | What it does |
|--------|----------------|
| 🔍 **Keyword search** | Run any Maps-style query (e.g. `dentists in Chicago`) |
| 📜 **Infinite scroll** | Loads the full result list automatically |
| 📇 **Rich fields** | Name, phone, address, website, rating, reviews, category, hours, Maps URL, Plus Code |
| 📥 **CSV export** | One-click download with UTF-8 headers |
| ⏹️ **Start / Stop** | Control the run from the popup |
| 🎨 **Clean UI** | Modern popup with live status and capture counter |

---

## 📦 What’s in this repo

This repository is the **full extension source** — not a RAR or packaged CRX. New users should use this folder as-is with **Load unpacked**.

```
├── manifest.json           # Extension manifest (MV3)
├── background/             # Service worker (tabs, storage)
├── content/                # Scraper logic (runs on Google Maps)
├── popup/                  # Popup UI + logo
└── icons/                  # Toolbar icons
```

---

## 🧑‍💻 Installation (beginners)

### Option A — Download ZIP (easiest)

1. On GitHub, open **[MapeMap-google-maps-scraper](https://github.com/vibedevops-agency/MapeMap-google-maps-scraper)**
2. Click **Code** → **Download ZIP**
3. Unzip the folder on your computer
4. Open Chrome and go to `chrome://extensions/`
5. Turn on **Developer mode** (top-right)
6. Click **Load unpacked**
7. Select the folder that contains `manifest.json` (the project root)

### Option B — Git clone

```bash
git clone https://github.com/vibedevops-agency/MapeMap-google-maps-scraper.git
cd MapeMap-google-maps-scraper
```

Then follow steps 4–7 from Option A.

### Pin the extension

Click the puzzle icon in Chrome’s toolbar → pin **MapeMap** for quick access.

---

## 🎯 How to use

1. Click the **MapeMap** icon in your toolbar
2. Enter a search keyword (e.g. `coffee shops in Seattle`)
3. Click **Start** ▶️
   - Chrome opens Google Maps (or reuses an existing Maps tab)
   - The extension scrolls results and opens each place for details
4. Watch **Captured** increase in the popup
5. When finished (or after **Stop** ⏹️), click **Export CSV** 📥
6. Use **Clear** 🗑️ before a new search if you want a fresh export

### 💡 Tips for best results

- Keep the **Google Maps tab visible** and in the foreground while scraping
- Large result sets take longer — each listing is opened briefly for phone & website
- If results don’t load, wait for Maps to finish loading and try again

---

## 📊 CSV columns

| Column | Description |
|--------|-------------|
| `name` | Business name |
| `phone` | Phone number |
| `address` | Street address |
| `website` | Website URL |
| `rating` | Star rating (e.g. 4.5) |
| `reviewCount` | Number of reviews |
| `category` | Business category |
| `hours` | Hours when available |
| `placeUrl` | Direct Google Maps link |
| `plusCode` | Plus Code when available |

---

## 🛠️ Development

| Item | Value |
|------|--------|
| Manifest | V3 |
| Version | 1.6.0 |
| Permissions | `storage`, `activeTab`, `scripting`, `tabs` |
| Host | `https://www.google.com/maps/*` |

After changing code, go to `chrome://extensions/` and click **Reload** on MapeMap.

---

## 🔗 Related repos ([vibedevops-agency](https://github.com/vibedevops-agency))

| Repository | Purpose |
|------------|---------|
| **[MapeMap-google-maps-scraper](https://github.com/vibedevops-agency/MapeMap-google-maps-scraper)** | This extension — Google Maps → CSV |
| **[vDrop](https://github.com/vibedevops-agency/vDrop)** | Local file sharing tool |

---

## ⚠️ Disclaimer

This tool is intended for **personal research and lead generation**. Respect [Google Maps Terms of Service](https://maps.google.com/help/terms_maps.html) and applicable privacy laws. Do not use scraped data for spam or unauthorized commercial use.

---

## 🤝 Contributing

Issues and pull requests are welcome on this repository.

---

## 📄 License

If no `LICENSE` file is present, clarify usage with the repository owner before redistributing.

**Made with ❤️ by [vibedevops-agency](https://github.com/vibedevops-agency) — map it, export it.**