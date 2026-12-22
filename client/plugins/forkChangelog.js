export const UPSTREAM_BASE = {
  version: '2.39.0',
  commit: '113bf039',
  url: 'https://github.com/advplyr/audiobookshelf/commit/113bf039'
}

export const forkReleases = [
  {
    name: 'v2.39.0+absplus.6',
    version: '2.39.0+absplus.6',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-21T05:00:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.39.0\` (last merged commit [\`113bf039\`](https://github.com/advplyr/audiobookshelf/commit/113bf039))

### Fixed
- **Kid & Restricted Profile Content Loading:** Fixed Sequelize v6 literal-array crashes and \`book\` vs \`books\` SQL alias errors that broke personalized shelves (\`Continue Series\`, \`Recent Series\`, \`Discover\`, \`Newest Authors\`), collapsed-series Library grids, Series, Search, and Podcast endpoints for restricted/kid profiles.
- **Parental Controls & Cache Reliability:** Always enforce explicit-content blocking on Kid Profiles, stop \`ApiCacheManager\` from caching 500 error responses, refresh Smart Collection membership caches after commit, and include \`genres\` in progress/podcast access checks.`
  },
  {
    name: 'v2.39.0+absplus.5',
    version: '2.39.0+absplus.5',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-17T04:25:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.39.0\` (last merged commit [\`113bf039\`](https://github.com/advplyr/audiobookshelf/commit/113bf039))

### Added
- **Read-Along Cover Badge:** Added a top-left **Read-Along** badge on book covers in the web client for items with EPUB3 Read-Along support, matching the mobile app.`
  },
  {
    name: 'v2.39.0+absplus.4',
    version: '2.39.0+absplus.4',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-16T16:40:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.39.0\` (last merged commit [\`113bf039\`](https://github.com/advplyr/audiobookshelf/commit/113bf039))

### Added
- **Co-located \`readalong/\` Subfolder Support:** Automatically detects, watches, and links valid EPUB3 Read-Along files inside a \`readalong/\` (or \`read-along/\`, \`readaloud/\`, \`epub3/\`) subfolder of any audiobook directory — even in **Audiobooks Only** libraries.

### Improved
- **EPUB3 Auto-Matching & OPF Identifiers:** Parses EPUB 3 \`audible:\`, \`asin:\`, and \`urn:isbn:\` identifiers from Storyteller/Calibre archives, strips \`(Unabridged)\` / series suffixes / subtitles during title matching, and supports \`Last, First\` author names without false-matching sequels.
- **Manual EPUB3 Sync Modals:** Hides invalid non-read-along \`.epub\` files from the item link modal (and behind a toggle in the library sync modal) and adds instant search and status filtering.`
  },
  {
    name: 'v2.39.0+absplus.3',
    version: '2.39.0+absplus.3',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-16T15:45:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.39.0\` (last merged commit [\`113bf039\`](https://github.com/advplyr/audiobookshelf/commit/113bf039))

### Added
- **Read-Along Library Filter:** Added a **Read-Along** option right in the library filter dropdown to quickly filter to EPUB3 Read-Along books (works with progress sorting and collapsed series).
- **Read-Along Sessions & Stats:** Embedded EPUB3 Read-Along playback now records standard listening sessions via \`POST /api/session/local\` so listening time counts toward overall stats and third-party integrations, plus new **Minutes Read-Along** and **Read-Along Books** stats and session badges.`
  },
  {
    name: 'v2.39.0+absplus.2',
    version: '2.39.0+absplus.2',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-16T04:12:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.39.0\` (last merged commit [\`113bf039\`](https://github.com/advplyr/audiobookshelf/commit/113bf039))

### Improved
- **EPUB3 Reader Interaction:** Single-clicking a Read-Along phrase (< 5px pointer movement) now automatically clears stale text selections and jumps playback immediately, while drags, double-clicks, and long-presses continue to select text for highlighting. Added a **Play from here** action directly on the floating highlight toolbar.`
  },
  {
    name: 'v2.39.0+absplus.1',
    version: '2.39.0+absplus.1',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-16T03:15:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.39.0\` (last merged commit [\`113bf039\`](https://github.com/advplyr/audiobookshelf/commit/113bf039))

### Merged from Upstream
- **Security & Access Control:** Scoped Socket.IO events by library/user access, local session sync user checks, \`createEreader\` permission checks, root OpenID unlink guard, UUID/NUL-byte validation, multi-pass HTML sanitization, and ebook cover image extension checks.
- **Crash Fixes:** Hardened \`/logout\` against non-string cookie payloads while preserving background profile sign-out, and fixed share endpoint start-time crash.
- **Podcasts & Performance:** Added podcast episode batch endpoints and optimized \`LibraryItem.findAllExpandedWhere\` podcast episode loading.`
  },
  {
    name: 'v2.38.0+epub3.26',
    version: '2.38.0+epub3.26',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-09T17:15:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Fixed
- **CI Lint:** Removed duplicate \`updateParentalItemAccess\` method in \`UserController.js\` so GitHub Actions lint & unit tests pass cleanly.`
  },
  {
    name: 'v2.38.0+epub3.25',
    version: '2.38.0+epub3.25',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-09T17:00:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Fixed
- **Corrupted Audible Album Tags:** Ignore \`http(s)://\` or \`|adbl|\` promo-reel URLs in \`.m4b\` album tags during scanning so books automatically fall back to \`tagTitle\` or the folder title.`
  },
  {
    name: 'v2.38.0+epub3.24',
    version: '2.38.0+epub3.24',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-09T16:40:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Added
- **Smart Collection Sorting:** Sort Smart Collections by **Title**, **Series (Name & #)**, **Author**, **Published Year**, **Date Added**, **Duration**, or **Server Rating** (Asc/Desc). Persists exact \`collectionBooks.order\` on sync and live-sorts the Builder preview.`
  },
  {
    name: 'v2.38.0+epub3.23',
    version: '2.38.0+epub3.23',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-09T16:20:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Fixed
- **Smart Collections Returning Empty:** Fixed \`evaluateSmartCollection\` reading \`li.media\` with \`mediaType\` selected (matching \`LibraryItem\`'s \`afterFind\` hook) and fixed \`minServerRating\` reading \`averageRating\`.
- **Kid-Friendly Classifier Precision:** Removed \`fairy tale\` from positive matches and blocked \`dark fantasy\`, \`grimdark\`, \`murder\`, \`crime\`, and \`thriller\` to prevent adult false positives.`
  },
  {
    name: 'v2.38.0+epub3.22',
    version: '2.38.0+epub3.22',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-09T16:00:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Added
- **Smart Collection Builder:** Build auto-syncing collections by genres, tags, narrators, ratings, and explicit filters — or use the **Kid-Friendly** preset with optional Audnexus & Open Library lookup and a live review checklist before adding.`
  },
  {
    name: 'v2.38.0+epub3.21',
    version: '2.38.0+epub3.21',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-09T15:50:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Added
- **Allowed Collections for Kid Profiles:** Restrict a kid profile to only books belonging to selected Collections, enforced across library, home shelves, search, filter dropdowns, collections, and playback.`
  },
  {
    name: 'v2.38.0+epub3.20',
    version: '2.38.0+epub3.20',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-09T15:00:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Added
- **Parental Controls & Kid Profiles:** Added a one-click Kid Profile preset in Settings → Users with genre allow/block lists, blocked tags, per-book allow/block overrides, and locked account settings.
- **Server-Enforced Profile Switch PIN:** Protect adult/admin profiles and lock Kid Profiles with a 4–6 digit PIN enforced directly on the server when switching profiles.

### Fixed
- **Search & Filter Leaks:** Restricted and kid profiles now receive fully scoped search results (authors, narrators, tags, genres) and library filter dropdowns.`
  },
  {
    name: 'v2.38.0+epub3.19',
    version: '2.38.0+epub3.19',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-09T05:00:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Added
- **Netflix-Style Profile Switching:** Quickly switch between multiple signed-in profiles on the same server from the top bar avatar tile, Account page, or Login screen ("Who's listening?"), add new profiles inline without signing out, and manage/sign out individual profiles.`
  },
  {
    name: 'v2.38.0+epub3.18',
    version: '2.38.0+epub3.18',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-07T18:08:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Added
- **Default "Read-along Books" Home Row:** Book libraries now include a **Read-along Books** filtered row (disabled by default) that automatically enables as soon as the first valid EPUB3 book is added or linked.`
  },
  {
    name: 'v2.38.0+epub3.17',
    version: '2.38.0+epub3.17',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-07T17:58:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Fixed
- **EPUB3 Sync Validation:** Validates that every EPUB3 file is truly EPUB 3.x with SMIL 3.0 media overlays and embedded audio before syncing or linking, automatically cleans up invalid legacy links on rescan, and displays the exact validation error in the **EPUB3 Sync** modal.`
  },
  {
    name: 'v2.38.0+epub3.16',
    version: '2.38.0+epub3.16',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-07T16:38:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Added
- **Customize Home — Hide/Show Ratings:** Added per-user toggles in the **Customize Home** modal to hide or show **Audible**, **Server**, and **My Rating** badges on bookshelf cards and book pages.`
  },
  {
    name: 'v2.38.0+epub3.15',
    version: '2.38.0+epub3.15',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-07T16:25:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Added
- **Server Rating:** Automatically computes the average rating across all users on the server for each rated book (shown only once at least one user has rated it) on Web & Android Plus, plus **Server Rating** library filtering and sorting.`
  },
  {
    name: 'v2.38.0+epub3.14',
    version: '2.38.0+epub3.14',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-07T16:06:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Fixed
- **Sync Audible Ratings:** Fixed the library-wide **Sync Audible Ratings** job skipping all books (0 updated) due to Sequelize's \`afterFind\` hook relocating \`item.book\` to \`item.media\`, and wrapped batch saves in a single SQLite transaction.`
  },
  {
    name: 'v2.38.0+epub3.13',
    version: '2.38.0+epub3.13',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-07T15:52:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Added
- **Personal 5-Star Ratings:** Rate any book 1–5 stars directly on the book page (per-user, synced across Web & Android Plus) with personal rating badges on bookshelf cards.
- **Filter & Sort by Rating:** Filter your library by **My Rating** or **Audible Rating**, and sort by **Audible Rating**.`
  },
  {
    name: 'v2.38.0+epub3.12',
    version: '2.38.0+epub3.12',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-07T15:35:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Added
- **Audible Ratings & Reviews:** Displays Audible star ratings on book detail pages and bookshelf cards (fetched by ASIN), a Reviews modal with 1–5 star distribution bars, Performance/Story scores, and top helpful reviews, an admin **Sync Audible Ratings** batch action per library, and a **Show Audible Ratings** toggle in Settings.`
  },
  {
    name: 'v2.38.0+epub3.11',
    version: '2.38.0+epub3.11',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-06T06:36:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Fixed
- **Series Page Crash:** Fixed a SQL error (\`no such column: series.bookSeries.sequence\`) when clicking on a series from any screen.`
  },
  {
    name: 'v2.38.0+epub3.10',
    version: '2.38.0+epub3.10',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-06T05:15:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Improved
- **Large-Library Database Performance:** Tuned SQLite defaults (\`WAL\`, 64 MB page cache, in-memory temp store, 256 MB mmap, 10s busy timeout), added 24 safe non-breaking indexes, and optimized collapsed series, Home shelves (Continue Series / Discover / Custom Filters), Authors, Narrators, Series, FilterData, Search, Stats, and User Stats queries for multi-x speedups on large libraries.`
  },
  {
    name: 'v2.38.0+epub3.9',
    version: '2.38.0+epub3.9',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-04T20:40:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Fixed
- **Web Client Version & Changelog Links:** Synced \`client/package.json\` with the server version so the UI version indicator matches the latest release, and updated changelog links to \`donkevlar/audiobookshelf-plus\`.`
  },
  {
    name: 'v2.38.0+epub3.8',
    version: '2.38.0+epub3.8',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-04T20:30:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf-plus/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Added
- **Audiobookshelf Plus Rebranding:** Updated default branding, icons, and favicons with the emerald \`+\` badge.
- **Native Rich Discord & Webhook Notifications:** Bookshelf Traveler–style Discord embeds with direct multipart cover uploads, accent colors, live preview, generic webhooks, real-time \`onBookAdded\` / \`onBookFinished\` / \`onBookStarted\` events, and most-recent-book test cards.
- **Per-User EPUB3 Read-Along Permission:** Granular \`epub3ReadAlong\` user permission enforced across API and UI.
- **Audiobook Streaming Optimizations:** Faster Direct Play & HLS startup, keep-alive tuning, and zero-DB track hot path.`
  },
  {
    name: 'v2.38.0+epub3.7',
    version: '2.38.0+epub3.7',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-04T00:00:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Added
- **12 Branding Presets:** Added \`OLED Obsidian\`, \`Crimson Velvet\`, \`Amber Library\`, \`Ocean Abyss\`, \`Royal Plum\`, and \`Solarized Dark\`.
- **Per-User Color Themes & Home Screen Rows:** Users can personalize their own color theme in Account and customize their own Home screen rows per library, while admins control global/library defaults and whether user overrides are allowed.

### Fixed
- **Lite EPUB3 Cache (\`?lite=1\`):** Strip embedded \`.mp4\` and \`.webm\` audio (fixes Storyteller EPUB3s).`
  },
  {
    name: 'v2.38.0+epub3.6',
    version: '2.38.0+epub3.6',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-04T00:00:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Fixed
- **EPUB3 + Audiobooks Only:** Unmatched EPUB3 files in separate EPUB3 folders are no longer imported as standalone books when **Audiobooks Only** is enabled (matched EPUB3s still link to audiobooks for Read-Along, and existing standalone EPUB3 items are removed from the library DB on rescan or when enabling **Audiobooks Only**).`
  },
  {
    name: 'v2.38.0+epub3.5',
    version: '2.38.0+epub3.5',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-03T00:00:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Added
- **Filter Rule Operators in Customize Home:** Build dynamic rows using \`contains\`, \`does not contain\`, \`is\`, and \`is not\` rules combined with \`AND\` / \`OR\` across Genre, Tag, Author, Narrator, Series, Title, Publisher, and Language (e.g. \`Genre contains "adventure" AND Genre contains "fantasy"\`).`
  },
  {
    name: 'v2.38.0+epub3.4',
    version: '2.38.0+epub3.4',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-03T00:00:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Fixed
- **Custom Filtered Home Rows (\`Exclude EPUB3\` / \`No Ebook\`):** Fixed SQLite \`NULL\` three-valued logic in \`getBooksForCustomShelf\` where books with \`NULL\` \`ebookFile\` or \`extraData\` were dropped by \`NOT (json_valid(...))\`.
- **Instant Home Refresh:** Saving or resetting Customize Home now refreshes the Library Home shelves immediately.`
  },
  {
    name: 'v2.38.0+epub3.3',
    version: '2.38.0+epub3.3',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-03T00:00:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Added
- **Branding Icon Upload & Guidelines:** Upload \`PNG\`, \`WebP\`, \`JPG\`, or \`ICO\` icons (max \`2 MB\`) directly in **Settings → Branding** (stored in \`/metadata/branding\` and served via \`/public/branding/icon\` with magic-byte validation) alongside clear dimension/format guidelines.

### Fixed
- **Customize Home Modal Layering:** Fixed \`Modal.vue\` \`zIndex\` stacking so Customize Home renders properly above book rows, the app bar, and Library Settings.`
  },
  {
    name: 'v2.38.0+epub3.2',
    version: '2.38.0+epub3.2',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-03T00:00:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))

### Added
- **Branding Module (\`/config/branding\`):** Customize webapp title, login subtitle, custom logo/favicon URL, and choose from **6 WCAG AA-verified color scheme presets** (Default, Midnight Slate, Warm Espresso, Forest Moss, Nordic Graphite, Deep Indigo) or custom 4-color palettes with live preview and contrast warnings.
- **Library Home Page Customizer:** Drag-and-drop shelf reordering, toggle built-in shelves like **Discover** on/off (skipping disabled queries), build **Dynamic Filtered Rows** (Genres, Tags, Authors, Narrators, Series, Progress, Ebook, EPUB3 Read-Along, Explicit, custom sort & limit), and add **Collection Rows** (Specific Collection or All Collections).

### Fixed
- Fixed active sidebar indicator typo (\`route.iod\`) in Config navigation and defined missing \`--color-fg\` / \`--color-secondary\` theme tokens.`
  },
  {
    name: 'v2.38.0+epub3.1',
    version: '2.38.0+epub3.1',
    isFork: true,
    upstreamBase: `v${UPSTREAM_BASE.version} (${UPSTREAM_BASE.commit})`,
    pubdate: new Date('2026-12-03T00:00:00Z'),
    url: 'https://github.com/donkevlar/audiobookshelf/blob/master/CHANGELOG.md',
    changelog: `### Fork Info
- **Upstream Base:** \`advplyr/audiobookshelf\` \`v2.38.0\` (last merged commit [\`625b8542\`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Versioning Scheme:** \`<upstream-semver>+epub3.<fork-rev>\` (SemVer 2.0.0 build metadata — preserves upstream DB migrations and mobile app compatibility)

### Added
- **EPUB3 Read-Along (Media Overlays / SMIL 3.0):** Full server-side OPF + SMIL parser, separate per-library **EPUB3 Folders**, automatic & manual linking to existing audiobooks, standalone EPUB3 import, HTTP 206 Range streaming for embedded audio, click-to-seek, auto-follow page turning, and unified progress tracking.
- **Fast EPUB3 Web Loading (\`?lite=1\`) & Progress Bar:** Server-side cached audio-stripped EPUBs shrink 500 MB–1+ GB EPUB3s to a few MB for instant web loading while keeping full downloads intact for mobile apps. Added a themed loading overlay with live download progress (\`MB / MB %\`) and retry support.
- **Highlighting & Chapter Navigation:** Spoken-text live highlighting (Yellow, Blue, Green, Orange, Underline), persistent user passage highlights with a **Highlights** drawer tab, Previous/Next Chapter buttons, Chapter Picker popover, timeline chapter ticks, and a **Chapter Track** setting to track either chapter or full-book progress.
- **Customizable Playback Speed Menu:** Speed popover with \`1x, 1.2x, 1.25x, 1.5x\` defaults, \`±0.05x\` fine-tuning, and customizable **Speed Presets** in E-Reader Settings.

### Changed
- Aligned EPUB3 reader, bottom bar, play button (\`bg-accent\`), item page, and modals with Audiobookshelf's native theme.
- Improved responsive bottom control bar scaling across desktop and mobile viewports.`
  }
]
