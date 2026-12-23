<br />
<div align="center">
  <img alt="Audiobookshelf Plus Banner" src="./images/banner.svg" width="640">

  <p align="center">
    <br />
    <a href="https://github.com/donkevlar/audiobookshelf-plus-app">Android App</a>
    ·
    <a href="https://github.com/donkevlar/audiobookshelf-plus-app/releases/latest">Download Latest APK</a>
    ·
    <a href="https://github.com/donkevlar/audiobookshelf-plus/pkgs/container/audiobookshelf-plus">Docker Image (GHCR)</a>
    ·
    <a href="https://github.com/donkevlar/Unraid-Docker-Templates/blob/master/audiobookshelf-plus.xml">Unraid Template</a>
  </p>
</div>

# Audiobookshelf Plus

**Audiobookshelf Plus** is an enhanced, drop-in fork of [Audiobookshelf](https://github.com/advplyr/audiobookshelf) (currently based on `v3.0.0`, versioned as `<upstream>+absplus.<rev>`) — a self-hosted audiobook and podcast server — built for power users and families who want **EPUB3 Read-Along**, **Multi-Profile Switching & Parental Controls**, **Smart Collections**, **Audible & Personal 5-Star Ratings**, **native Discord rich notification cards**, **custom branding & themes**, **customizable home shelves**, and **optimized audiobook streaming & SQLite performance**, while remaining 100% compatible with existing Audiobookshelf libraries, third-party integrations, and both upstream and Plus Android apps.

> [!NOTE]
> In Audiobookshelf Plus v3, the customized React/Next.js web client (forked from [audiobookshelf-client-react](https://github.com/audiobookshelf/audiobookshelf-client-react) with all Audiobookshelf Plus UI features and custom branding) is vendored directly in `client-react/` and built automatically inside Docker & GitHub Actions releases. *(While v3.0 feature parity is being finalized, `v3.0.x` builds are published as GitHub Pre-releases.)*

> [!NOTE]
> **AI-Assisted Development Notice:** The additional features, UI enhancements, tests, and optimizations introduced in this **Audiobookshelf Plus** fork were developed with the assistance of AI coding tools and reviewed/tested by the maintainer. Core server and client architecture remains based on upstream [Audiobookshelf](https://github.com/advplyr/audiobookshelf).

---

## ✨ What's New in Audiobookshelf Plus

- **EPUB3 Read-Along (SMIL 3.0 Media Overlays)**
  - Dedicated per-library EPUB3 folders **plus** co-located `readalong/` (or `read-along/`, `readaloud/`, `epub3/`) subfolder auto-detection inside audiobook folders, OPF identifier matching (`audible:`, `asin:`, `urn:isbn:`), and manual link & audio-offset sync modals
  - Fast `?lite=1` audio-stripped EPUB streaming, HTTP 206 Range streaming for embedded audio, spoken-text highlighting with customizable **Highlight Colors** (`Yellow`, `Blue`, `Green`, `Orange`, `Underline`), **Auto-Follow Text**, **Chapter Track** timeline & chapter picker, **EPUB3 Audio / Audiobook Audio** source switching, click-to-seek, and customizable speed presets
  - Top-left **Read-Along** cover badges on bookshelf cards, **Read-Along Library Filter**, automatic **Read-along Books** home shelf, and **Read-Along Playback Sessions & Stats** (synced via standard `POST /api/session/local` so total listening time flows into all existing stats and third-party integrations)
  - Per-user **EPUB3 Read-Along** permission (`epub3ReadAlong`) configurable by admins
  - Full respect for **Audiobooks Only** library mode (linked Read-Along without importing unmatched standalone EPUB3s)
- **Netflix-Style Multi-Profile Switching**
  - **"Who's listening?"** profile switcher in the top app bar, Account page, and `/login` screen for instant 1-click switching across multiple signed-in profiles with isolated per-profile refresh tokens and automatic per-user theme/library reload
- **Parental Controls, Kid Profiles & Profile Switch PIN**
  - Server-side parental policy engine supporting **Allowed/Blocked Genres**, **Blocked Tags**, **Allowed Collections**, per-book Allow/Block overrides, Account Settings Lock, and a one-click **Kid Preset** — with metadata leak protection across search, filter menus, authors, and series
  - Optional 4–6 digit bcrypt-hashed **Profile Switch PIN** enforced server-side on profile switching (including PIN-locked exit from Kid Profiles)
- **Smart Collection Builder**
  - Auto-populated Smart Collections using genre, tag, narrator, rating, and explicit rules plus a **Kid-Friendly** preset (with optional Audnexus/Open Library lookup), live Preview & Review, configurable sorting (Title, Series #, Author, Year, Date Added, Duration, Server Rating), and Auto-Sync after library scans
- **Audible Ratings & Customer Reviews**
  - Keyless Audible catalog rating lookups keyed by ASIN (7-day SQLite cache, zero schema migrations) with amber star badges on library cards and full star distribution, Performance/Story sub-ratings, and top helpful customer reviews on book pages
  - Batch **Sync Audible Ratings** job in **Settings → Libraries** (50 ASINs per request) plus automatic background refresh on book match
  - Server-wide **Show Audible Ratings** toggle in **Settings → General** and per-device toggle in the Android Plus app
- **Personal 5-Star Ratings, Server Average Rating & Rating Filters**
  - Per-user 1–5 star rating picker on book detail pages (synced across Web & Android Plus via Socket.IO) with emerald star badges on bookshelf cards
  - **Server Rating** automatically averages ratings across all users on the server (shown as a sky-blue star badge & pill only on books that have been rated)
  - Filter any book library by **My Rating**, **Server Rating**, or **Audible Rating**, and sort libraries by **Audible Rating** or **Server Rating**
- **Native Rich Discord & Webhook Notification Engine**
  - Send Bookshelf Traveler–style **Discord Embed Cards** (with cover art, clickable item links, custom accent colors, metadata fields, and a live card preview in Settings) and **Generic JSON Webhooks** directly from the server — no external bot or Apprise server required
  - Real-time audiobook events: `onBookAdded`, `onBookFinished`, and `onBookStarted` (with per-library filtering and deduplication), alongside podcast & backup events and optional Apprise support
- **Custom Branding & Themes**
  - Custom app title, subtitle, uploaded logo/icon, 12 built-in color presets, and custom hex palette support
  - Global admin defaults with optional per-user color theme overrides (accessible from Account or Customize Home)
- **Library Home Customizer**
  - Reorder, toggle, and create custom home shelves (built-in shelves, specific collections, all collections, and dynamic multi-rule filter shelves)
  - Global library defaults with optional per-user Home screen customization
- **Optimized Audiobook Streaming**
  - 65s HTTP keep-alive & streaming headers (`Accept-Ranges`, `X-Accel-Buffering: no`, private range caching), zero-DB direct-play Range hot path, lightweight 15s progress sync, atomic HLS segment writes, and faster HLS startup/seek recovery
- **Large-Library SQLite Performance**
  - Tuned SQLite defaults (`WAL` mode, 64 MB page cache, in-memory temp store, 256 MB mmap, 10s busy timeout), 24 non-breaking additive indexes (100% compatible with upstream migrations), and rewritten queries for collapsed series, Home shelves, Authors, Narrators, Series, Search, FilterData, and Stats

---

## ⚡ Database Performance Benchmarks

Measured against the same realistic **8,000-book library** (`165 MB` SQLite database with `1,230` authors, `662` series, `2,000` progress records, and `3,000` listening sessions). All numbers are median latency across repeated runs:

| Action | Before | After | Speedup |
|---|---:|---:|---:|
| **Authors Page** (Sort by # of Books) | 347.8 ms | **3.0 ms** | **117.5x faster** |
| **Library Grid** (Collapse Series) | 1,421.2 ms | **75.6 ms** | **18.8x faster** |
| **Authors Page** (Sort by Name) | 41.0 ms | **2.6 ms** | **16.0x faster** |
| **Narrators Page** | 202.8 ms | **23.0 ms** | **8.8x faster** |
| **Filter Menu Data** (Cold Load) | 566.5 ms | **81.0 ms** | **7.0x faster** |
| **Live Library Search** | 458.3 ms | **79.8 ms** | **5.7x faster** |
| **Concurrent Load** (15 Progress Writes + 3 Reads) | 575.6 ms | **113.2 ms** | **5.1x faster** |
| **Home Shelf — Discover** | 119.2 ms | **26.2 ms** | **4.5x faster** |
| **Library Grid** (Sort by Duration) | 121.7 ms | **30.0 ms** | **4.1x faster** |
| **Custom Filtered Home Shelf** | 157.2 ms | **39.7 ms** | **4.0x faster** |
| **Library Grid** (Filter by Genre) | 173.1 ms | **44.0 ms** | **3.9x faster** |
| **Home Shelf — Continue Series** | 79.9 ms | **20.4 ms** | **3.9x faster** |
| **Full Home Page** (All 7 Shelves) | 295.1 ms | **83.7 ms** | **3.5x faster** |
| **User Yearly Listening Stats** | 788.0 ms | **227.0 ms** | **3.5x faster** |
| **Server Startup DB Cleanup** | 100.1 ms | **29.1 ms** | **3.4x faster** |
| **Library Stats Page** | 566.8 ms | **179.2 ms** | **3.2x faster** |
| **Series Page** (Sort by Last Book Added) | 336.0 ms | **135.4 ms** | **2.5x faster** |
| **Library Grid** (Deep Page, Offset 5,000) | 54.6 ms | **25.3 ms** | **2.2x faster** |
| **Series Page** (Sort by Name / # of Books) | 245.9 / 373.0 ms | **138.6 / 214.8 ms** | **1.7–1.8x faster** |

> [!TIP]
> All SQLite PRAGMA defaults can be overridden via environment variables (`SQLITE_JOURNAL_MODE`, `SQLITE_SYNCHRONOUS`, `SQLITE_CACHE_SIZE`, `SQLITE_TEMP_STORE`, `SQLITE_MMAP_SIZE`, `SQLITE_BUSY_TIMEOUT`). If your `/config` volume sits on an NFSv3 network share that does not support WAL locking, set `SQLITE_JOURNAL_MODE=DELETE`.

---

## 📱 Companion Android App

Pair this server with the **[Audiobookshelf Plus Android App](https://github.com/donkevlar/audiobookshelf-plus-app)** for full EPUB3 Read-Along (streaming & offline, with session/stats sync and screen-awake reading), Netflix-style multi-profile switching with Parental PIN keypad, Audible & personal 5-star ratings with library filtering/sorting, synced server branding & per-user themes, customizable Android Auto navigation tabs & profile switching, and ExoPlayer audiobook streaming optimizations.

- **Repository:** [donkevlar/audiobookshelf-plus-app](https://github.com/donkevlar/audiobookshelf-plus-app)
- **Direct APK Download:** [Latest Android Release (APK)](https://github.com/donkevlar/audiobookshelf-plus-app/releases/latest)

*(This server also remains 100% compatible with the upstream production Audiobookshelf mobile app.)*

---

## 🐳 Quick Start (Docker & Unraid)

Multi-architecture (`linux/amd64`, `linux/arm64`) images are automatically published to GitHub Container Registry:

```yaml
services:
  audiobookshelf-plus:
    image: ghcr.io/donkevlar/audiobookshelf-plus:latest
    container_name: audiobookshelf-plus
    ports:
      - "13378:80"
    volumes:
      - /path/to/audiobooks:/audiobooks
      - /path/to/epub3:/epub3          # Optional: separate EPUB3 Read-Along folder
      - /path/to/podcasts:/podcasts    # Optional: podcasts library
      - /path/to/config:/config
      - /path/to/metadata:/metadata
    environment:
      - TZ=America/New_York
    restart: unless-stopped
```

### Unraid
Use the ready-to-install Unraid template:
- [audiobookshelf-plus.xml](https://github.com/donkevlar/Unraid-Docker-Templates/blob/master/audiobookshelf-plus.xml)

### Reverse Proxy
WebSocket support is required for live updates. If hosting under a subfolder, use `/audiobookshelf`. See upstream [reverse proxy docs](https://audiobookshelf.org/docs/category/reverse-proxy) and [library organization docs](https://audiobookshelf.org/docs/category/libraries) for standard folder structure guidance.

---

## 📚 Core Audiobookshelf Capabilities

Everything from upstream Audiobookshelf is preserved:
- Stream all audio formats on the fly (Direct Play & HLS transcoding)
- Multi-user accounts with granular permissions and per-user synced progress across devices
- Podcast search, auto-download, and open RSS feeds
- Automatic library watcher, chapter editor, metadata/cover matching, M4B merging, and metadata embedding
- Built-in eReader (`epub`, `pdf`, `cbr`, `cbz`), Chromecast support, PWA support, and automated backups

---

## 🛠️ Building & Running from Source (v3)

Requires **Node.js 24**, **pnpm 12**, and **FFmpeg**. The customized Audiobookshelf Plus React/Next.js web client lives in `client-react/`:

```sh
# 1. Install & build the server
npm ci
npm run build:server
npm test

# 2. Install & build the bundled React web client
cd client-react
pnpm install --frozen-lockfile
pnpm build
pnpm assemble-runtime
cd ..

# 3. Run the server pointed at the assembled client runtime
REACT_CLIENT_PATH=./client-react/dist/client-react npm start
```

- In Docker (`Dockerfile` Stage 0), `client-react/` is automatically installed, built, assembled, and configured with the default `/audiobookshelf` base path.
- For development, run `npm run dev` (or point `ReactClientPath` in `dev.js` at `./client-react`).

---

## Attribution

Audiobookshelf Plus is based on [advplyr/audiobookshelf](https://github.com/advplyr/audiobookshelf) and licensed under GPL-3.0.
