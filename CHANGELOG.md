# Changelog (donkevlar/audiobookshelf Fork)

This fork extends [advplyr/audiobookshelf](https://github.com/advplyr/audiobookshelf) with native **EPUB3 Read-Along (Media Overlays / SMIL 3.0)** support while preserving full API and database compatibility with upstream Audiobookshelf and the official mobile apps (`audiobookshelf-app`).

## Versioning Scheme

This project uses **SemVer 2.0.0 build metadata** to track both the upstream Audiobookshelf base version and fork-specific releases without ever colliding with upstream version numbers:

```text
<upstream-major>.<upstream-minor>.<upstream-patch>+absplus.<fork-revision>
```

- **Prefix (`3.0.0`)**: The exact last merged upstream `advplyr/audiobookshelf` release version.
- **Suffix (`+absplus.1`)**: Monotonically increasing revision for fork additions on top of that upstream version (formerly `+epub3.x` during the `v2.38.0` cycle).
- **Why build metadata (`+...`)?**
  - Valid SemVer 2.0.0 (`semver.eq('2.38.0+epub3.1', '2.38.0') === true`).
  - `MigrationManager` extracts the upstream base version (`2.38.0`), so upstream SQLite migrations and rollbacks continue working cleanly.
  - Mobile apps (`audiobookshelf-app`) never mistake the fork for an older pre-release version.
  - Upstream update notifications continue comparing against `advplyr/audiobookshelf` releases so you know when a new upstream release is available to merge.
- **Bumping rules**:
  - Fork-only release on the same upstream base: increment `<fork-revision>` (e.g., `2.39.0+absplus.1` → `2.39.0+absplus.2`).
  - Merging a new upstream release (e.g., `v2.39.0`): update the base version and reset `<fork-revision>` to `1` (e.g., `2.39.0+absplus.1`), and record the new upstream merge commit SHA below.

---

## [v3.0.0+absplus.8] — 2026-12-23 (Pre-release)

- **Upstream Base**: `advplyr/audiobookshelf` `v3.0.0` (last merged upstream commit: [`6ab988ea`](https://github.com/advplyr/audiobookshelf/commit/6ab988ea))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:3.0.0-absplus.8` (`donkevlar/audiobookshelf:3.0.0-absplus.8`)

### Fixed
- **EPUB3 Read-Along Auto-Page-Turn (`FoliateView.tsx`, `EreaderOverlay.tsx`):**
  - Fixed Read-Along `Auto-Follow Text` not turning pages within the same chapter when spoken text advances past the current page. Foliate's `<foliate-paginator>` renders an entire chapter into a single multi-column iframe whose `window.innerWidth` spans all pages in the chapter, causing the previous `rect.left < win.innerWidth` check to always treat off-page cues as visible.
  - Replaced the visibility check with `foliate-paginator`'s exact scroll window (`renderer.start - renderer.size .. renderer.end - renderer.size` in paginated mode, `renderer.start .. renderer.end` in scrolled mode, RTL-aware) and switched intra-chapter page turns to `renderer.scrollToAnchor(targetEl)`.
  - Also re-applies queued Read-Along navigation as soon as the reader becomes ready on open, and snaps immediately to the spoken cue when toggling `Auto-Follow Text` back on.

---

## [v3.0.0+absplus.7] — 2026-12-23 (Pre-release)

- **Upstream Base**: `advplyr/audiobookshelf` `v3.0.0` (last merged upstream commit: [`6ab988ea`](https://github.com/advplyr/audiobookshelf/commit/6ab988ea))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:3.0.0-absplus.7` (`donkevlar/audiobookshelf:3.0.0-absplus.7`)

### Fixed
- **Branded Browser Tab Titles & Login Header (`pageMetadata.ts`, `branding.ts`, `(blank)/layout.tsx`, `(public)/layout.tsx`, `en-us.json`):**
  - Updated all default browser tab titles from `- abs` to `- abs-plus` (including `Login - abs-plus`).
  - Resolved the server's custom branding title dynamically in `generateMetadata()` and `applyBranding()` so tabs display `Login - <Server Name>` (and `<Page> - <Server Name>`) when a custom server name is configured, falling back to `Login - abs-plus` by default.
  - Updated the Login page top-left header to display the configured server branding title and custom logo instead of hardcoded `audiobookshelf`.

---

## [v3.0.0+absplus.6] — 2026-12-23 (Pre-release)

- **Upstream Base**: `advplyr/audiobookshelf` `v3.0.0` (last merged upstream commit: [`6ab988ea`](https://github.com/advplyr/audiobookshelf/commit/6ab988ea))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:3.0.0-absplus.6` (`donkevlar/audiobookshelf:3.0.0-absplus.6`)

### Fixed
- **Library Read-Along Filter, Rating Filters/Sorts & Collapsed-Series Queries:**
  - Fixed the **Read-Along** library filter in `LibraryFilterSelect.tsx` sending `filter=epub3` instead of `filter=read-along` (and gated it + card Read-Along badges on `epub3ReadAlong` permission).
  - Added **My Rating**, **Server Rating**, and **Audible Rating** filter submenus, **Audible Rating** / **Server Rating** sort options (with sort-line formatting), and podcast library switch sanitizers.
  - Fixed `audibleRating` / `serverRating` filters crashing with `SQLITE_ERROR: no such column: libraryItem.extraData` when `collapseseries=1` is enabled (parameterized `buildRatingWhereSql` for `` `books->libraryItem` ``), and added `'rated'` support to `audibleRating`.
- **Personal Theme ("My Theme") & Home Customizer:**
  - Fixed `PATCH /api/me/branding` payload mismatch (`{ colorScheme, customColors }` instead of `{ brandingColorScheme, brandingCustomColors }`) so personal themes persist cleanly.
  - Added `read-along-books` to default book shelves, exposed `Read-Along Only` (`hasEpub3`) and sort controls on custom filter shelves, and allowed opening the Home Customizer when personal theme overrides are enabled even if custom shelves are disabled.
  - Guarded `getPodcastsForCustomShelf` `json_each()` subqueries with `COALESCE(json_valid(...), 0) = 1`.
- **Parental Controls, Kid Profiles & Profile PINs:**
  - Fixed `UserAccountModal` / `UsersClient` sending top-level `isKidProfile` without `parentalControls.enabled` (which previously caused the server to clear all parental controls on save); added master `Enable Parental Controls`, `Kid-Friendly Preset`, `Allowed Genres`, `Lock Account`, and Admin Profile PIN set/clear controls (and hid parental controls for admin accounts).
  - Fixed `LoginForm` and `SwitchProfileModal` reading nonexistent top-level `user.isKidProfile` instead of `user.parentalControls?.enabled && user.parentalControls?.isKidProfile`.
  - Fixed `AccountProfilePin` "Remove PIN" sending `{ pin: null }` instead of `{ clearPin: true }`, updated PIN hints to 4–6 digits, hid PIN controls for guest/locked accounts, and surfaced exact server error messages.
- **EPUB3 Read-Along Sync, Link & Session Tracking:**
  - Fixed `Epub3LinkModal` checking `epub3File.path` instead of `epub3File.metadata.path`, restoring the "Currently Linked" banner and **Unlink** button.
  - Upgraded `Epub3SyncModal` with `All / Linked / Unlinked / Standalone` status tabs, one-click **Unlink**, and **Suggested Matches** quick-linking; gated "Manage EPUB3 Link" on admin-only so non-admins never hit 403.
  - Fixed Read-Along session tracking in `EreaderOverlay.tsx` to send a valid UUID session ID (fixing batch delete), `mediaPlayer: 'epub3-read-along'` + `playMethod: 0` (fixing Read-Along stats), local date rollover, and `keepProgress` gating; displayed `Read-Along` in `ListeningSessionsTable`.
- **Audible Reviews, Ratings Bar, Smart Collections & Discord Notifications:**
  - Fixed `AudibleReviewsModal` reading wrong property names (`author`/`overallRating`/`performanceRating`/`storyRating`/`submissionDate`).
  - Fixed `ItemRatingsBar` to keep Personal & Server ratings visible when Audible ratings are disabled, sync prop updates, and lazily fetch uncached Audible ratings.
  - Fixed inverted `Exclude Explicit Content` toggle label in `SmartCollectionBuilderModal`, wired up `Sync Mode` (`Replace` / `Add Only`) and `Include Young Adult`, and added a **Smart** badge to `CollectionCard`.
  - Fixed `NotificationManager.sendTestNotification` legacy v2 URL & relative `REACT_CLIENT_PATH` logo resolution, initialized `ServerSettings` default flags, and added Discord `Embed Color`, `Cover Image Style`, and context-aware URL labels to `NotificationEditModal`.

---

## [v3.0.0+absplus.5] — 2026-12-22 (Pre-release)

- **Upstream Base**: `advplyr/audiobookshelf` `v3.0.0` (last merged upstream commit: [`6ab988ea`](https://github.com/advplyr/audiobookshelf/commit/6ab988ea))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:3.0.0-absplus.5` (`donkevlar/audiobookshelf:3.0.0-absplus.5`)

### Fixed
- **Update Indicator & Version Wrapping (`client-react/src/lib/version.ts`, `VersionFooter.tsx`):**
  - Restricted the sidebar **Update** indicator to check `donkevlar/audiobookshelf-plus` releases only (comparing both `major.minor.patch` and `+absplus.<rev>`), so upstream `advplyr/audiobookshelf` releases no longer trigger false update prompts.
  - Wrapped the version label cleanly across two lines (`v3.0.0` + `+absplus.5`) in the compact sidebar footer so it is no longer clipped horizontally.

---

## [v3.0.0+absplus.4] — 2026-12-22 (Pre-release)

- **Upstream Base**: `advplyr/audiobookshelf` `v3.0.0` (last merged upstream commit: [`6ab988ea`](https://github.com/advplyr/audiobookshelf/commit/6ab988ea))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:3.0.0-absplus.4` (`donkevlar/audiobookshelf:3.0.0-absplus.4`)

### Added
- **Read-Along Highlight Color & Reader Settings (`EreaderSettingsModal.tsx`, `ereaderSettings.ts`):** Added **Highlight Spoken Text** toggle, **Highlight Color** swatches (`Yellow`, `Blue`, `Green`, `Orange`, `Underline`) with live iframe CSS updates, **Chapter Track** toggle, and customizable **Speed Presets**.

### Fixed
- **Chapter-Change Highlight Reliability (`FoliateView.tsx`, `EreaderOverlay.tsx`):** Fixed spoken-text highlights failing to appear when transitioning across chapters by pruning detached iframe docs, matching live sections by normalized spine href first, resolving SMIL hrefs against `book.sections`, serializing `view.goTo(...)` navigation with `pendingHighlightRef` re-applied on iframe `load`, handling paginated off-screen page turns, and syncing TOC chapter clicks to audio.
- **Audio Source Switching (`EPUB3 Audio` vs `Audiobook Audio`):** Wired `MediaContext` and `playerProgressStore` so switching to `Audiobook Audio` syncs highlights and transport controls with the global player, hid the switcher when only one source exists, applied `audioOffset` only in audiobook mode, and added `localStorage` offset fallback for non-admin users.
- **Progress, Session Sync & UX Polish:** Fixed cumulative Read-Along `timeListening` tracking with 10s periodic sync + `PATCH /api/me/progress/:id`, resumed cue highlighting on open, added scrubber preview/commit on pointer release, added `Space` play/pause hotkey, and fixed `<audio>` play/pause/track-switch race handling.

---

## [v3.0.0+absplus.3] — 2026-12-22 (Pre-release)

- **Upstream Base**: `advplyr/audiobookshelf` `v3.0.0` (last merged upstream commit: [`6ab988ea`](https://github.com/advplyr/audiobookshelf/commit/6ab988ea))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:3.0.0-absplus.3` (`donkevlar/audiobookshelf:3.0.0-absplus.3`)

### Added & Improved
- **EPUB3 Read-Along Transport Bar Parity (`client-react/src/components/ereader/EreaderOverlay.tsx`, `FoliateView.tsx`):** Restored the full v2.39.0+absplus.6 Read-Along control bar:
  - 7-button transport controls (Previous Chapter, Previous Sentence/Cue, Replay 10s, Play/Pause, Forward 10s, Next Sentence/Cue, Next Chapter).
  - Chapter-scoped timeline scrubber with full-book toggle & chapter tick marks, plus clickable chapter picker popover underneath.
  - Speed popover with presets (`0.75x`–`2x`), `-0.05` / `+0.05` fine steppers, and `localStorage` persistence.
  - **`Highlight`** toggle button (enables/disables spoken-text highlighting live).
  - **`Auto-Follow Text`** toggle button (enables/disables automatic scrolling and page-turning).
  - **`EPUB3 Audio` / `Audiobook Audio`** source toggle with `-0.5s` / `+0.5s` sync offset controls.
- **GitHub Pre-Release Workflow (`.github/workflows/docker-publish-plus.yml`):** Automatically marks `v3.0.*` releases as GitHub Pre-releases until full v3.0 verification is complete.

---

## [v3.0.0+absplus.2] — 2026-12-22

- **Upstream Base**: `advplyr/audiobookshelf` `v3.0.0` (last merged upstream commit: [`6ab988ea`](https://github.com/advplyr/audiobookshelf/commit/6ab988ea))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:3.0.0-absplus.2` (`donkevlar/audiobookshelf:3.0.0-absplus.2`)

### Added
- **Bundled Audiobookshelf Plus React Web Client (`client-react/`, `Dockerfile`, `.github/workflows/docker-publish-plus.yml`):** Vendored the full Audiobookshelf Plus Next.js/React web client (`audiobookshelf-client-react` `v1.0.1` + all 8 Plus feature modules) directly into `client-react/` and updated `Dockerfile` Stage 0 to build and assemble the custom client runtime inside every Docker & GitHub Actions release build:
  - **Branding & Per-User Color Themes:** Restored all custom Audiobookshelf Plus icons (`icon.svg`, `Logo.png`, `icon64.png`, `icon192.png`, `ios_icon.png`, `favicon.ico`), `/settings/branding` page with 12 presets, custom hex palettes, icon uploader, login/init branding, and per-user theme overrides.
  - **EPUB3 Read-Along Reader & Tools:** Foliate-js Read-Along mode with SMIL spoken-text highlighting, embedded HTTP 206 Range audio streaming, click-to-seek, sync offset saving, top-left `Read-Along` cover badges, `Read-Along` filter, EPUB3 folder settings, and link/sync modals.
  - **Library Home Customizer:** Built-in, collection, all-collections, and dynamic filter shelves (book & podcast) with per-user and library-default layouts.
  - **Multi-Profile Switching, Parental Controls & PINs:** Profile switcher modal (auto-saving initial login), Kid Profiles, Parental Controls editor, and Profile Switch PIN management.
  - **Audible, Personal & Server Ratings:** Interactive 5-star ratings, Audible reviews modal, cover badges, library rating sync, and settings toggle.
  - **Smart Collections Builder:** Kid-Friendly preset, rule filters, live preview, and auto-sync on scan.
  - **Rich Discord & Webhook Notifications + In-App Fork Changelog:** Delivery type selector/badges, public URL setting, and fixed in-app `ChangelogModal` (`VersionFooter`) to display Audiobookshelf Plus release notes alongside upstream releases.

---

## [v3.0.0+absplus.1] — 2026-12-22

- **Upstream Base**: `advplyr/audiobookshelf` `v3.0.0` (last merged upstream commit: [`6ab988ea`](https://github.com/advplyr/audiobookshelf/commit/6ab988ea))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:3.0.0-absplus.1` (`donkevlar/audiobookshelf:3.0.0-absplus.1`)

### Merged Upstream (`v3.0.0`)
- **React Web Client Architecture (`Server.js`, `Dockerfile`, `scripts/fetch-client-react-runtime.js`, `package.json`):** Removed the legacy Nuxt/Vue `client/` directory in favor of the standalone React/Next.js web client ([audiobookshelf/audiobookshelf-client-react](https://github.com/audiobookshelf/audiobookshelf-client-react), pinned to `v1.0.1`), served via `REACT_CLIENT_PATH` and fetched at build time via `npm run fetch-client` (with optional `CLIENT_REACT_REPOSITORY` and `CLIENT_REACT_RELEASE` Docker build args).
- **Auth & Security Fixes (`Auth.js`, `User.js`, `UserController.js`, `LibraryItemController.js`, `PlaybackSessionManager.js`, `Stream.js`, `Database.js`):** Removed legacy static user tokens (`token`/`isOldToken`, `generateAccessToken`, `Stream.userToken`), tightened raw cover image extension validation, enforced per-item batch access checks in `batchQuickMatch` & `batchScan` (preserving `extraData` and `genres` for Plus EPUB3 & Parental Controls), and enforced `checkCanAccessLibraryItem` in `syncLocalSession`.
- **Preserved All Audiobookshelf Plus Server Features:** EPUB3 Read-Along scanner/manifest/audio streaming/lite cache, Multi-Profile Switch PIN & background logout, Parental Controls & Kid Profiles, Smart Collections, Audible & Personal 5-Star Ratings, Library Home Customizer, Branding `/status` & `/public/branding/icon`, Rich Discord/Webhook Notifications, Streaming/HLS optimizations, and SQLite performance pragmas & indexes.

### Changed
- **Notification Item URLs & Fallback Artwork for v3 (`NotificationManager.js`, `Notification.js`):** Updated generated item links to the v3 React route `${publicUrl}/library/${libraryId}/item/${libraryItemId}` (falling back to `/item/${libraryItemId}` if `libraryId` is unavailable) and updated fallback notification logo resolution to check custom branding icons (`MetadataPath/branding/icon.*`), `${REACT_CLIENT_PATH}/public/Logo.png`, and `/app/images/Logo.png`.

---

## [v2.39.0+absplus.6] — 2026-12-20

- **Upstream Base**: `advplyr/audiobookshelf` `v2.39.0` (last merged upstream commit: [`113bf039`](https://github.com/advplyr/audiobookshelf/commit/113bf039))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.39.0-absplus.6` (`donkevlar/audiobookshelf:2.39.0-absplus.6`)

### Fixed
- **Restricted / Kid Profile Shelf, Series & Search Crashes (`libraryItemsBookFilters.js`, `libraryItemsPodcastFilters.js`, `libraryFilters.js`):** Wrapped `Sequelize.literal` user-restriction clauses in `{ [Op.and]: [...] }` so Sequelize v6 no longer throws `"Support for literal replacements in the where object has been removed"` across 11 endpoints (`Continue Series`, `Recent Series`, `Discover`, `Newest Authors`, `GET /series`, `GET /search`, and podcast libraries) for non-admin/restricted/kid users.
- **Collapsed Series & Newest Authors SQL Alias Crash (`libraryItemsBookFilters.js`, `libraryFilters.js`):** Passed plural `mediaAlias: 'books'` into `belongsToMany(Book)` joins (`getCollapseSeriesBooksToExclude` and `getNewestAuthors`) to eliminate `SQLITE_ERROR: no such column: book.explicit` (which caused empty Library views when `collapseSeries` was enabled), and enforced user restrictions on `progress` and `missing.authors` collapsed-series filters, `Continue Series` CTEs, and `Discover` series sampling.
- **Parental Controls Enforcement & Caching (`parentalControls.js`, `ApiCacheManager.js`, `smartCollections.js`, `CollectionController.js`, `LibraryController.js`, `User.js`, `PodcastController.js`):** Always block explicit content on Kid Profiles, never cache non-2xx responses in `ApiCacheManager`, refresh `collectionBookMembership` after transaction commit on collection creation and Smart Collection syncs, include `genres` in progress-update and podcast batch access checks, and apply media restrictions to `GET /api/libraries/:id/narrators` and podcast tag/genre search.

---

## [v2.39.0+absplus.5] — 2026-12-16

- **Upstream Base**: `advplyr/audiobookshelf` `v2.39.0` (last merged upstream commit: [`113bf039`](https://github.com/advplyr/audiobookshelf/commit/113bf039))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.39.0-absplus.5` (`donkevlar/audiobookshelf:2.39.0-absplus.5`)

### Added
- **Read-Along Cover Badge (`client/components/cards/LazyBookCard.vue`):** Added a compact top-left **Read-Along** badge (`auto_stories` icon + `Read-Along` label) on book covers in the web client for items with EPUB3 Read-Along support (gated by the user's EPUB3 Read-Along permission and automatically offset below RSS/share icons when present), matching the mobile app.

---

## [v2.39.0+absplus.4] — 2026-12-16

- **Upstream Base**: `advplyr/audiobookshelf` `v2.39.0` (last merged upstream commit: [`113bf039`](https://github.com/advplyr/audiobookshelf/commit/113bf039))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.39.0-absplus.4` (`donkevlar/audiobookshelf:2.39.0-absplus.4`)

### Improved
- **EPUB3 OPF Identifier Extraction (`server/utils/parsers/parseOpfMetadata.js`):** Parsed EPUB 3 prefixed `<dc:identifier>` tags (`audible:`, `asin:`, `amazon:`, `mobi-asin:`, `urn:isbn:`, `isbn:`), ONIX codelist 5 ISBN refines, and `EbookISBN` ids while ignoring UUID ASINs and collecting all ISBN/ASIN candidates so Storyteller/Calibre EPUB3s with embedded `audible:` ASINs match their audiobook counterparts directly.
- **EPUB3 Auto-Matching (`server/scanner/Epub3Scanner.js`):** Stripped edition tags like `(Unabridged)` / `(Abridged)` / `(readaloud)`, added core-title normalization (stripping trailing parenthetical series suffixes, colon subtitles, and `Series # - Title` segments), improved `"Last, First"` author matching, and used whole-phrase matching to prevent false sequel matches (e.g. `1` vs `10` or `Dune` vs `Dune Messiah`) while auto-linking unambiguous core-title + author matches.
- **Manual EPUB3 Sync Modals (`Epub3LinkModal.vue`, `Epub3SyncModal.vue`):** Filtered out invalid non-read-along `.epub` files in the item-level link modal, hid invalid files behind a toggle by default in the library-level sync modal, added instant title/author/path search filtering and status filter pills, and sorted suggested/unlinked valid files to the top.

### Added
- **Co-located `readalong/` Subfolder Support (`Epub3Scanner.js`, `scandir.js`, `LibraryItemScanner.js`, `LibraryScanner.js`, `BookScanner.js`):** Automatically discovers, attaches, watches, and reconciles valid EPUB3 Read-Along files placed inside a dedicated read-along subfolder (`readalong/`, `Readalong/`, `read-along/`, `readaloud/`, `read-aloud/`, `epub3/`) within an audiobook's directory — even when `audiobooksOnly` is enabled and without touching `media.ebookFile` or requiring separate `epub3Folders`.

---

## [v2.39.0+absplus.3] — 2026-12-16

- **Upstream Base**: `advplyr/audiobookshelf` `v2.39.0` (last merged upstream commit: [`113bf039`](https://github.com/advplyr/audiobookshelf/commit/113bf039))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.39.0-absplus.3` (`donkevlar/audiobookshelf:2.39.0-absplus.3`)

### Added
- **Read-Along Library Filter (`filter=read-along`):** Added a top-level **Read-Along** option directly in the library filter menu (below **Ebooks**, gated by the user's EPUB3 Read-Along permission) with full SQLite support for linked EPUB3s, primary `ebookFile` EPUB3s, progress sorting, and collapsed series.
- **Read-Along Playback Sessions & Listening Stats:** Embedded EPUB3 Read-Along playback now syncs standard `PlaybackSession` rows (`mediaPlayer: 'epub3-read-along'`) via `POST /api/session/local` (including EPUB3 duration fallback for standalone items and `ebookLocation`/`ebookProgress` passthrough), so Read-Along listening time is automatically included in `totalTime`, `days`, `recentSessions`, and third-party integrations without schema changes. Added additive `readAlongTime`, `readAlongToday`, `readAlongSessions` fields to `/api/me/listening-stats` & `/api/users/:id/listening-stats`, `numReadAlongBooks` to `/api/libraries/:id/stats`, and **Minutes Read-Along** / **Read-Along Books** tiles + session badges in the Stats and Sessions UIs.

---

## [v2.39.0+absplus.2] — 2026-12-15

- **Upstream Base**: `advplyr/audiobookshelf` `v2.39.0` (last merged upstream commit: [`113bf039`](https://github.com/advplyr/audiobookshelf/commit/113bf039))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.39.0-absplus.2` (`donkevlar/audiobookshelf:2.39.0-absplus.2`)

### Improved
- **EPUB3 Reader Phrase Selection & Highlighting (`client/components/readers/EpubReader.vue`):** Distinguished clicks from drags via pointer distance (`< 5px`) and press duration so single-clicking any Read-Along phrase automatically clears stale/accidental text selections and jumps playback immediately, while preserving drag, double-click, and long-press highlighting. Added a **Play from here** button to the floating text selection toolbar.

---

## [v2.39.0+absplus.1] — 2026-12-15

- **Upstream Base**: `advplyr/audiobookshelf` `v2.39.0` (last merged upstream commit: [`113bf039`](https://github.com/advplyr/audiobookshelf/commit/113bf039))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.39.0-absplus.1` (`donkevlar/audiobookshelf:2.39.0-absplus.1`)

### Merged from Upstream (`v2.39.0` + post-release fixes through `113bf039`)
- **Security & Access Control:** Scoped Socket.IO events (`item_removed`, `author_*`, `series_removed`, `library_removed`, `stream_reset`, podcast downloads, and task lists/events) by user permissions; validated user ownership on local session sync, `createEreader` permissions, root OpenID unlink protection, UUID/NUL-byte checks, multi-pass HTML sanitization, and ebook cover image extension validation.
- **Crash & Bug Fixes:** Hardened `/logout` against non-string `"j:"` refresh cookies (preserving background profile sign-out), fixed share endpoint start-time crash, and skipped `urlencoded` body parsing for `/internal-api` routes.
- **Podcasts & Performance:** Added podcast episode batch endpoints (`get`, `update`, `delete`, `download`) and split podcast episode loading in `LibraryItem.findAllExpandedWhere` to avoid repeating `libraryFiles` per row in SQLite.

---

## [v2.38.0+epub3.26] — 2026-12-09

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.38.0-epub3.26` (`donkevlar/audiobookshelf:2.38.0-epub3.26`)

### Fixed
- **CI Lint / Duplicate Method (`server/controllers/UserController.js`):** Removed duplicate `updateParentalItemAccess` class method that was failing ESLint (`no-dupe-class-members`) in GitHub Actions.

---

## [v2.38.0+epub3.25] — 2026-12-09

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.38.0-epub3.25` (`donkevlar/audiobookshelf:2.38.0-epub3.25`)

### Fixed
- **Corrupted Audible Promo-Reel Album Tags (`server/scanner/AudioFileScanner.js`):** Ignore `tagAlbum` / `tagTitle` values starting with `http://`/`https://` or containing `|adbl|` (e.g., Audible promo video URLs embedded by Libation/Audible in `.m4b` album tags) so the scanner automatically falls back to `tagTitle` or the folder-parsed title.

---

## [v2.38.0+epub3.24] — 2026-12-09

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.38.0-epub3.24` (`donkevlar/audiobookshelf:2.38.0-epub3.24`)

### Added
- **Smart Collection Sorting:** Sort Smart Collections by **Title**, **Series (Name & #)**, **Author**, **Published Year**, **Date Added**, **Duration**, or **Server Rating** in Ascending or Descending order. Reorders persisted `collectionBooks.order` on every save/sync (so Web, Mobile, and Android Auto all reflect the sorted order), live-sorts the Preview checklist, displays series badges (`Series #N`) in the preview, and shows the active sort badge on the collection page.

---

## [v2.38.0+epub3.23] — 2026-12-09

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.38.0-epub3.23` (`donkevlar/audiobookshelf:2.38.0-epub3.23`)

### Fixed
- **Smart Collection Evaluation (`server/utils/smartCollections.js`):** Fixed `evaluateSmartCollection` returning 0 items on live libraries because `LibraryItem`'s Sequelize `afterFind` hook moves `li.book` to `li.media` (and requires `mediaType` in `attributes`). Also fixed `minServerRating` to read `serverRating.averageRating`.
- **Kid-Friendly Classifier Precision:** Removed `'fairy tale'` from positive patterns and added `'dark fantasy'`, `'grimdark'`, `'murder'`, `'crime'`, and `'thriller'` to blocked patterns to prevent adult fiction false positives.

---

## [v2.38.0+epub3.22] — 2026-12-09

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.38.0-epub3.22` (`donkevlar/audiobookshelf:2.38.0-epub3.22`)

### Added
- **Smart Collection Builder (Genres, Metadata & Kid-Friendly Preset):** Create and manage auto-populated Smart Collections right from the Collections toolbar or any Collection page. Supports genre/tag/narrator/rating/explicit rule builders, a **Kid-Friendly Smart Collection** preset with optional **Audnexus (ASIN)** and **Open Library (ISBN/Title)** lookup, a live **Preview & Review** checklist showing match reasons before saving, **Sync Now**, and optional **Auto-Sync after library scans**.

---

## [v2.38.0+epub3.21] — 2026-12-09

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.38.0-epub3.21` (`donkevlar/audiobookshelf:2.38.0-epub3.21`)

### Added
- **Allowed Collections Parental Control:** Kid and restricted profiles can now be scoped to one or more **Allowed Collections** (`parentalControls.allowedCollectionIds`) in Settings → Users. Enforced across library browsing, personalized home shelves, search, filter dropdowns, series/author pages, collections, and direct item/playback checks, with automatic live cache updates whenever books are added to or removed from collections.

---

## [v2.38.0+epub3.20] — 2026-12-09

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.38.0-epub3.20` (`donkevlar/audiobookshelf:2.38.0-epub3.20`)

### Added
- **Server-Side Parental Controls & Kid Profiles:** Centralized parental policy engine stored on `user.extraData.parentalControls` (preserving full upstream and third-party client compatibility with `type: 'user'`). Supports **Allowed Genres**, **Blocked Genres**, **Blocked Tags** (working alongside standard tag rules), per-book **Allow/Block overrides** (`PATCH /api/users/:id/parental-access`), **Account Settings Lock**, and a one-click **Apply Kid Preset** in Settings → Users.
- **Server-Enforced Profile Switch PIN:** Users can set a 4–6 digit bcrypt-hashed Profile PIN (`PATCH /api/me/pin`, `POST /api/me/verify-pin`, or via Admin Users modal). Enforced server-side on `POST /auth/refresh` (with per-IP brute-force throttling) when switching into a PIN-protected profile or exiting a Kid Profile with `requirePinToSwitchOut` enabled, backed by a numeric PIN keypad in the Web and Mobile Profile Switchers.

### Fixed
- **Restricted User Metadata Leaks:** Scoped library search (narrators, tags, genres, authors), library `filterdata` dropdowns, series/author counts, and collection book filtering through the centralized parental policy engine so restricted and kid profiles never see adult authors, series, genres, tags, or narrators.

---

## [v2.38.0+epub3.19] — 2026-12-09

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.38.0-epub3.19` (`donkevlar/audiobookshelf:2.38.0-epub3.19`)

### Added
- **Netflix-Style Profile Switching (Web Client):** Added a **"Who's listening?"** profile switcher modal accessible directly from the top app bar avatar button and Account page. Supports keeping multiple signed-in server profiles on the same browser, instant 1-click switching via per-profile refresh tokens (automatically rotating tokens, re-authenticating Socket.IO, reloading libraries, and applying each user's personal color theme), adding new profiles inline without signing out existing sessions, per-profile sign-out, and quick-switch profile tiles on the `/login` screen.

### Fixed
- **Background Profile Logout Isolation (`POST /logout`):** When revoking a different saved profile via `x-refresh-token`, the server now invalidates only that profile's session without clearing the active browser's `refresh_token` cookie.

---

## [v2.38.0+epub3.18] — 2026-12-07

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.38.0-epub3.18` (`donkevlar/audiobookshelf:2.38.0-epub3.18`)

### Added
- **Default "Read-along Books" Filtered Home Row:** Added a built-in default filtered shelf named **Read-along Books** (`hasEpub3: true`) to book libraries, disabled by default until the first valid EPUB3 Read-Along book is added or linked (via EPUB3 folder scan, manual link, or embedded EPUB3 book scan). Automatically enables once on first EPUB3 addition while respecting subsequent manual disabling in **Customize Home**.

---

## [v2.38.0+epub3.17] — 2026-12-07

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.38.0-epub3.17` (`donkevlar/audiobookshelf:2.38.0-epub3.17`)

### Fixed
- **Strict EPUB3 + Audio Validation Before Sync:** `Epub3Scanner` now validates every `.epub` prior to auto-matching, standalone import, manual linking, and item rescan — verifying it is a true **EPUB 3.x** archive (`isEpub3`), contains **SMIL 3.0 Media Overlays** (`hasMediaOverlays`), and includes **embedded audio tracks** (`hasEmbeddedAudio`).
- **Auto-Cleanup & Visibility:** Legacy invalid EPUB3 links are immediately excluded from `LibraryItem.hasEpub3` / custom shelf filters and automatically unlinked/removed (without touching files on disk) on the next EPUB3 folder scan. The **EPUB3 Sync** modal now flags invalid files with the exact validation error and disables linking for them.

---

## [v2.38.0+epub3.16] — 2026-12-07

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.38.0-epub3.16` (`donkevlar/audiobookshelf:2.38.0-epub3.16`)

### Added
- **Customize Home — Ratings Display Toggles:** Added per-user **Show Ratings** toggles (**Audible**, **Server**, and **My Rating**) directly in the **Customize Home** modal so any user can instantly hide or show individual rating types on bookshelf cards and book detail pages (saved locally in browser preferences while still respecting the admin server-wide Audible Ratings setting).

---

## [v2.38.0+epub3.15] — 2026-12-07

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.38.0-epub3.15` (`donkevlar/audiobookshelf:2.38.0-epub3.15`)

### Added
- **Server Average Rating:** Automatically calculates each book's average rating across all users on the server (`libraryItem.extraData.serverRating`, zero schema migrations) whenever any user sets or clears a personal rating, and broadcasts updates in real time via Socket.IO.
- **Conditional Display & Filtering:** Displays the **Server Rating** pill (`★ avg (count)`) on book detail pages and a compact sky-blue star badge on bookshelf cards (Web & Android Plus) **only when at least one user has rated the book**. Also adds **Server Rating** to library filter and sort menus.

---

## [v2.38.0+epub3.14] — 2026-12-07

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.38.0-epub3.14` (`donkevlar/audiobookshelf:2.38.0-epub3.14`)

### Fixed
- **Sync Audible Ratings Batch Job:** Fixed `POST /api/libraries/:id/audible-ratings/sync` reporting `0 updated` because `LibraryItem`'s `afterFind` hook moves `item.book` to `item.media` (and requires `mediaType` in the selected attributes) before deleting `item.book`. Wrapped batch saves in a single SQLite transaction for fast bulk updates and increased the client sync request timeout for large libraries.

---

## [v2.38.0+epub3.13] — 2026-12-07

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.38.0-epub3.13` (`donkevlar/audiobookshelf:2.38.0-epub3.13`)

### Added
- **Personal 5-Star Rating System**:
  - Per-user 5-star rating stored in `user.extraData.bookRatings` (`PATCH /api/me/item/:id/rating`) with zero schema changes and instant Socket.IO sync.
  - Interactive 5-star picker on book detail pages (Web UI & Android Plus app) and subtle emerald `★` personal rating badges on bookshelf cards.
- **Rating Filters & Sorting**:
  - Filter book libraries by **My Rating** (`5 Stars` .. `1 Star`, `4+ Stars`, `3+ Stars`, `Rated`, `Unrated`) or **Audible Rating** (`4.5+`, `4.0+`, `3.5+`, `3.0+`, `Unrated`) on both Web UI and Android Plus app.
  - Added **Audible Rating** sort option to book libraries.

---

## [v2.38.0+epub3.12] — 2026-12-07

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.38.0-epub3.12` (`donkevlar/audiobookshelf:2.38.0-epub3.12`)

### Added
- **Audible Ratings & Customer Reviews**:
  - Added keyless Audible catalog rating provider (`AudibleRatingProvider`) keying by ASIN with 7-day caching in `libraryItem.extraData.audibleRating` (zero schema changes), request throttling, and 50-ASIN batch support.
  - Added `GET /api/items/:id/audible-rating`, `GET /api/items/:id/audible-reviews`, and admin `POST /api/libraries/:id/audible-ratings/sync` endpoints, plus automatic rating refresh on book match.
  - Added Audible star rating pill and full Reviews modal (1–5 star distribution bars, Performance/Story sub-ratings, Audible link, and top helpful customer reviews) on book detail pages, subtle `★` rating badge on bookshelf cards, and an admin **Sync Audible Ratings** action in Library settings.
  - Added **Show Audible Ratings** toggle in Server Settings (`showAudibleRatings`) to hide or show ratings globally.

---

## [v2.38.0+epub3.11] — 2026-12-06

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.38.0-epub3.11` (`donkevlar/audiobookshelf:2.38.0-epub3.11`)

### Fixed
- **Series Page Crash**: Fixed a SQLite `no such column: series.bookSeries.sequence` crash when opening a series (paginated `filter=series.<id>` query) caused by stripping `through.attributes` in the 2-step ID-first query.

---

## [v2.38.0+epub3.10] — 2026-12-06

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.38.0-epub3.10` (`donkevlar/audiobookshelf:2.38.0-epub3.10`)

### Improved
- **Large-Library SQLite Database Performance**:
  - Enabled performance-tuned SQLite PRAGMA defaults (`WAL` journal mode with safe fallback, `synchronous = NORMAL` in WAL, `64 MB` page cache, `MEMORY` temp store, `256 MB` mmap, `10s` busy timeout, and `PRAGMA optimize` on disconnect — all overridable via `SQLITE_*` env vars).
  - Added 24 non-breaking `idx_absplus_*` composite/covering indexes across `playbackSessions`, `mediaProgresses`, `series`, `authors`, `libraryItems`, `books`, `collectionBooks`, `playlistMediaItems`, and `feeds` without touching upstream migrations or table schemas.
  - Rewrote collapsed-series queries (`collapseseries=1`), 2-step ID-first library pagination, `Continue Series` (single CTE + single-book hydration), `Discover` (single-scan Fisher-Yates sampling), `Authors` (pure SQL `COUNT`/`ORDER BY`/`LIMIT`), `Narrators` (SQL `json_each` aggregation), `FilterData` (raw SQL + parallel probes), `Series` (separated joins + blob exclusion), `Search` / `Stats` (parallel execution + JSON pre-filtering), and `UserStats` (indexed queries + batched cover checks).

---

## [v2.38.0+epub3.9] — 2026-12-04

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.38.0-epub3.9` (`donkevlar/audiobookshelf:2.38.0-epub3.9`)

### Fixed
- **Web Client Version & Changelog Links**: Synced `client/package.json` version with the server release version and updated in-app changelog links to `donkevlar/audiobookshelf-plus`.

---

## [v2.38.0+epub3.8] — 2026-12-04

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `ghcr.io/donkevlar/audiobookshelf-plus:latest` / `ghcr.io/donkevlar/audiobookshelf-plus:2.38.0-epub3.8` (`donkevlar/audiobookshelf:2.38.0-epub3.8`)

### Added
- **Audiobookshelf Plus Branding & Identity**: Rebranded default title, banners, favicons, and icons with the Audiobookshelf Plus emerald `+` badge.
- **Native Rich Discord & Webhook Notification Engine**:
  - Direct **Discord** embeds (Bookshelf Traveler–style rich cards with cover art, accent color swatches, metadata fields, branding footer, and live preview in Settings → Notifications), generic **Webhook** JSON delivery, and optional **Apprise** support.
  - Direct multipart cover art uploads (`attachment://cover.*`) so covers always render in Discord even on private/LAN servers.
  - New real-time book events: `onBookAdded`, `onBookFinished`, and `onBookStarted`.
  - Book test notifications now populate with the most recently added book and its matching cover (falling back to sample data if the library is empty).
- **Per-User `epub3ReadAlong` Permission**: Admins can enable or disable EPUB3 Read-Along access per user in Account settings, enforced on both API endpoints (`403`) and web/mobile UI.
- **Audiobook Streaming Optimizations**: Keep-alive tuning (`65s`), optimized range-request headers (`Accept-Ranges`, `X-Accel-Buffering: no`, `Cache-Control`), zero-DB track hot path, lightweight session sync, atomic HLS segments (`temp_file`), and faster 2-segment / 500ms HLS startup.
- **Multi-Arch GHCR Docker Workflow**: Automated `linux/amd64` + `linux/arm64` builds published to `ghcr.io/donkevlar/audiobookshelf-plus`.

---

## [v2.38.0+epub3.7] — 2026-12-04

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `donkevlar/audiobookshelf:latest` / `donkevlar/audiobookshelf:2.38.0-epub3.7`

### Added
- **12 Branding Color Scheme Presets**: Added 6 new curated dark presets (`OLED Obsidian`, `Crimson Velvet`, `Amber Library`, `Ocean Abyss`, `Royal Plum`, `Solarized Dark`).
- **Per-User Color Theme & Home Screen Customization**:
  - Users can now choose their own personal color scheme (or custom colors) in **Account** (`PATCH /api/me/branding`) and customize their own per-library Home screen rows (`PATCH /api/me/libraries/:id/home-shelves`) with one-click reset to the server/library default.
  - Added admin global controls (`brandingAllowUserColorOverride`, `allowUserHomeShelves`) in **Branding Settings** and a per-library **"Allow users to customize Home"** toggle in **Customize Home** (admins can toggle between editing the **Library Default** for all users or **My Home Only**).

### Fixed
- **Lite EPUB3 Cache (`?lite=1`)**: Added `.mp4` and `.webm` to stripped audio extensions so Storyteller EPUB3s with embedded `.mp4` audio strip cleanly down to a few MB for instant loading.

---

## [v2.38.0+epub3.6] — 2026-12-04

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `donkevlar/audiobookshelf:latest` / `donkevlar/audiobookshelf:2.38.0-epub3.6`

### Fixed
- **EPUB3 + "Audiobooks Only" Library Setting**: When **Audiobooks Only** is enabled on a library, matched EPUB3 files still link to their audiobooks for syncing and Read-Along, while unmatched EPUB3 files are no longer imported as standalone book items (they remain available as Unlinked in the EPUB3 Sync modal for manual linking). Existing standalone EPUB3 items are cleaned up from the database on rescan or when toggling **Audiobooks Only** on (disk files are never deleted).

---

## [v2.38.0+epub3.5] — 2026-12-03

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `donkevlar/audiobookshelf:latest` / `donkevlar/audiobookshelf:2.38.0-epub3.5`

### Added
- **Operator-Based Filter Rules in Library Home Customizer**:
  - Added multi-rule filtering with `contains`, `does not contain`, `is (exact)`, and `is not` operators combined with **Match ALL (`AND`)** or **Match ANY (`OR`)** across **Genre**, **Tag**, **Author**, **Narrator**, **Series**, **Title**, **Publisher**, and **Language** (with autocomplete suggestions from library metadata).
  - Enables compound rules like `Genre contains "adventure" AND Genre contains "fantasy" AND Genre does not contain "horror"` even when genres contain comma-separated compound strings.

---

## [v2.38.0+epub3.4] — 2026-12-03

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `donkevlar/audiobookshelf:latest` / `donkevlar/audiobookshelf:2.38.0-epub3.4`

### Fixed
- **Custom Filtered Shelves (`hasEpub3: false` / `hasEbook: false`) SQLite `NULL` Bug**: Fixed SQLite three-valued logic in `libraryItemsBookFilters.getBooksForCustomShelf` where `NOT ((json_valid(extraData) AND ...) OR (json_valid(ebookFile) AND ...))` evaluated to `NULL` (dropping matching books) whenever `ebookFile` or `extraData` was `NULL`.
- **Immediate Home Shelf Refresh & Empty-Shelf Note**: Emits an immediate client refresh event when saving or resetting Home shelves and clarifies in the customizer that empty shelves are automatically hidden.

---

## [v2.38.0+epub3.3] — 2026-12-03

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `donkevlar/audiobookshelf:latest` / `donkevlar/audiobookshelf:2.38.0-epub3.3`

### Added
- **Branding Icon File Upload & Guidelines (`/config/branding`)**:
  - Upload a custom `PNG`, `WebP`, `JPG`, or `ICO` icon (up to `2 MB`) directly in the Branding Identity section (`POST /api/settings/branding/icon`, `DELETE /api/settings/branding/icon`), persisted under `/metadata/branding` and served publicly at `/public/branding/icon` with strict magic-byte validation and `nosniff` + sandbox CSP headers.
  - Added clear in-page **Icon Guidelines** (recommended `128×128` to `512×512 px` square `1:1` dimensions, accepted formats, `2 MB` size limit, and visibility tips).

### Fixed
- **Customize Home Modal Stacking (`Modal.vue`)**: Fixed `zIndex` being applied via a dynamic Tailwind class (`z-${zIndex}`) that Tailwind v4 JIT did not emit for `z-70`, binding inline `:style="{ zIndex: zIndex }"` instead so the Customize Home modal renders cleanly above book rows, app bar, and Library Settings.

---

## [v2.38.0+epub3.2] — 2026-12-03

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `donkevlar/audiobookshelf:latest` / `donkevlar/audiobookshelf:2.38.0-epub3.2`

### Added
- **Branding & Color Scheme Module (`/config/branding`)**:
  - Customize the webapp **Application Title**, optional **Login Subtitle**, and optional **Custom Logo / Favicon URL** (with safe URL validation and live preview across Appbar, Login, Error pages, browser title, and favicon — exposed safely on `/status` while keeping `app: 'audiobookshelf'` intact).
  - **6 WCAG AA-verified color scheme presets** (`Audiobookshelf Default`, `Midnight Slate`, `Warm Espresso`, `Forest Moss`, `Nordic Graphite`, `Deep Indigo`) plus a **Custom Colors** mode (`primary`, `bg`, `secondary`, `accent`) with automatic surface shading, live preview, and WCAG AA contrast warnings.
  - Real-time branding sync across connected sessions via `server_settings_updated` socket broadcast and zero-flash cached startup via `localStorage`.
- **Library Home Page Customizer**:
  - Accessible via **Customize Home** in the Library Home toolbar and **Library Settings** (admin-only, persisted on `library.settings.homeShelves`).
  - **Toggle & reorder built-in shelves** via drag-and-drop (`vuedraggable`) — disabling shelves like **Discover** completely skips their server queries, with optional custom shelf titles and item limits.
  - **Dynamic Filtered Rows**: Create custom Home rows filtering by Genres, Tags, Authors, Narrators, Series (including Standalone / No Series), Progress (`not-started`, `in-progress`, `not-finished`, `finished`), Ebook, EPUB3 Read-Along, and Explicit status, with customizable sort field, direction, and item cap — strictly enforcing per-user explicit and tag permissions.
  - **Collection Rows**: Pin a **Specific Collection** directly as a Home book row (works on both web and `audiobookshelf-app`) or add an **All Collections** browse row (web app, gated via `include=collections` for mobile app backwards compatibility).

### Fixed
- Fixed pre-existing `route.iod` typo in `ConfigSideNav.vue` so the active yellow sidebar indicator displays properly on config pages.
- Added missing `--color-fg` and `--color-secondary` CSS tokens in `tailwind.css` and tokenized page background gradients, scrollbars, and track tables in `app.css`.

---

## [v2.38.0+epub3.1] — 2026-12-03

- **Upstream Base**: `advplyr/audiobookshelf` `v2.38.0` (last merged upstream commit: [`625b8542`](https://github.com/advplyr/audiobookshelf/commit/625b8542))
- **Docker Image**: `donkevlar/audiobookshelf:latest`

### Added
- **EPUB3 Read-Along Engine (Server & Client)**:
  - Server-side EPUB3 OPF & SMIL 3.0 Media Overlays parser (`parseEpub3MediaOverlays.js`) with LRU caching and deduplicated on-demand embedded audio extraction for HTTP 206 Range streaming (`/api/items/:id/epub3/manifest`, `/api/items/:id/epub3/audio/:trackIndex`).
  - Separate **EPUB3 Folders** configuration per library (`library.settings.epub3Folders`) distinct from standard audiobook folders, with file watcher integration and an **EPUB3 Sync** manager (`Epub3Scanner.js`, `Epub3SyncModal.vue`, `Epub3LinkModal.vue`).
  - Automatic ranked matching (ISBN/ASIN → Title + Author → unambiguous Title) to link EPUB3 files to existing audiobooks (`extraData.epub3File`), manual link/unlink/audio-offset controls, and standalone EPUB3 library item import.
  - Real-time client synchronization (`Epub3OverlaySync.js`) supporting both embedded EPUB3 audio and synced existing audiobook playback, click-to-seek on text, auto-follow page turning, and unified progress tracking.
- **Fast Initial EPUB3 Streaming (`?lite=1`) & Download Progress Overlay**:
  - Server-side audio-stripped lightweight EPUB cache (`createAudioStrippedEpub`) replaces embedded audio entries with 0-byte placeholders so `epubjs` downloads only the text/CSS/images (~few MB instead of 500 MB–1+ GB) while Read-Along audio streams independently via HTTP Range requests. Default/mobile app downloads remain untouched.
  - Added a themed loading spinner, live status indicator (`Preparing book...` → `Downloading book...` → `Rendering pages...`), real-time download progress bar (`MB / MB (%)`), and error retry view in `EpubReader.vue`.
- **Highlighting & Chapter Navigation**:
  - Spoken-text live highlighting with toggle button and customizable highlight colors (Yellow, Blue, Green, Orange, Underline) plus reliable spine resolution and cascade-safe iframe stylesheet injection.
  - Persistent user passage highlighting (select text to highlight in Yellow/Blue/Green/Orange or copy) with a **Highlights** tab in the reader drawer.
  - Audio chapter navigation: Previous/Next Chapter buttons, Chapter Picker popover, timeline chapter tick marks, ToC audio sync, and a **Chapter Track** toggle in E-Reader Settings to switch the bottom scrubber between full-book and current-chapter progress.
- **Customizable Playback Speed Menu**:
  - Replaced single speed cycling with a playback speed popover (default presets `1x, 1.2x, 1.25x, 1.5x`, `±0.05x` fine tuning, persisted in `localStorage`) and a **Speed Presets** input in E-Reader Settings.
- **In-App Fork Changelog & Versioning**:
  - Updated the in-app Changelog modal (`version.js`, `forkChangelog.js`, `ViewModal.vue`) to surface fork release notes alongside upstream Audiobookshelf releases while preserving upstream update checks.

### Changed
- Aligned all EPUB3 reader, bottom bar, item page, and modal UI components with Audiobookshelf's native theme (`bg-primary`, `bg-bg`, `bg-accent` play button, `yellow-400` / `bg-info` accents — removing purple and mismatched green accents).
- Redesigned the EPUB3 bottom control bar for balanced responsive scaling across desktop (`grid` layout) and mobile (clean two-row stacked layout).
