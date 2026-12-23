# AGENTS.md — `donkevlar/audiobookshelf-plus` (v3 Monorepo)

## 1. Repository Overview & Versioning
- **Fork:** `origin` = `https://github.com/donkevlar/audiobookshelf-plus.git`, `upstream` = `https://github.com/advplyr/audiobookshelf`
- **Upstream base:** `v3.0.0` (commit `6ab988ea`)
- **Monorepo structure:**
  - `server/` — Express + Sequelize/SQLite backend (compiled to `dist-server/` via `tsc -p tsconfig.server.json`).
  - `client-react/` — Vendored React 19 / Next.js 16 web client (forked from `audiobookshelf/audiobookshelf-client-react` `v1.0.1` with all Audiobookshelf Plus UI modules). **This is the sole source of truth for the web UI** (do not edit legacy Vue `client/` paths or any old external `audiobookshelf-client-react` checkout). Built directly in `Dockerfile` Stage 0 (`pnpm build && pnpm assemble-runtime`).
- **Sibling repo:** Mobile Android/Capacitor app fork at `c:\Users\kevin\audiobookshelf-app` (`donkevlar/audiobookshelf-plus-app`)
- **Versioning scheme:** `<upstream-semver>+absplus.<fork-rev>` (SemVer 2.0.0 build metadata, currently `3.0.0+absplus.8`; formerly `+epub3.<fork-rev>`).
  - Preserves upstream DB migrations (`MigrationManager` extracts base SemVer) and mobile app version checks.
  - **Pre-release policy:** Until v3.0.0 parity is explicitly signed off by the user, all `v3.0.*` GitHub releases MUST remain marked as **Pre-release** (`.github/workflows/docker-publish-plus.yml` enforces `--prerelease` for `v3.0.*` tags).
  - **ALWAYS bump `<fork-rev>` on every code change/release** before committing, pushing, and tagging (Docker tag replaces `+` with `-`, e.g., `3.0.0-absplus.8`).
  - When bumping the fork version, update all **5 places**:
    1. `package.json` (`version`)
    2. `package-lock.json` (`version` and `packages[""].version`)
    3. `CHANGELOG.md`
    4. `client-react/src/lib/forkChangelog.ts` (in-app Changelog modal)
    5. `AGENTS.md` (current version note above)
- **Git identity:** `donkevlar <donkevlar@users.noreply.github.com>`

## 2. Custom Fork Features, Key Files & API Contracts

### A. EPUB3 Read-Along (Media Overlays / SMIL 3.0)
- **Scanner & linking:** `server/scanner/Epub3Scanner.js`
  - Separate per-library `library.settings.epub3Folders` (must not overlap standard library folders; validated in `LibraryController.normalizeAndValidateEpub3Folders`), plus co-located subfolders (`readalong/`, `read-along/`, `readaloud/`, `epub3/`) inside audiobook item folders.
  - Auto-matches EPUB3s to existing audiobooks (stored on `libraryItem.extraData.epub3File`, **not** `media.ebookFile` and **not** `libraryFiles`), or imports unmatched files as standalone items (`extraData.isEpub3Standalone = true`).
  - Strict validation: valid Read-Along requires `isEpub3 && hasMediaOverlays && hasEmbeddedAudio`.
  - **Invariant (`audiobooksOnly`):** When `library.settings.audiobooksOnly` is `true`, matched EPUB3s still link to their audiobooks for Read-Along, unmatched EPUB3s are **never** imported as standalone items (they stay unlinked for manual linking in `Epub3SyncModal.tsx`), and existing standalone EPUB3 items are removed from DB on scan or when toggling `audiobooksOnly` on (disk files are never deleted).
- **OPF/SMIL parser & lite EPUB cache:** `server/utils/parsers/parseEpub3MediaOverlays.js`, `server/utils/parsers/parseOpfMetadata.js` (`audible:`, `asin:`, `urn:isbn:`, ONIX identifiers).
- **API routes (`server/routers/ApiRouter.js`, `LibraryItemController.js`, `LibraryController.js`):**
  - `GET /api/items/:id/epub3` — streams linked or primary EPUB3. Accepts `?lite=1` (serves cached audio-stripped EPUB for fast web/mobile reader loading; **never** use `?lite=1` for full offline downloads).
  - `GET /api/items/:id/ebook` — also honors `?lite=1` for `.epub` files.
  - `GET /api/items/:id/epub3/manifest` — returns parsed SMIL cues, chapters, audio tracks, sync config (`?source=linked|ebook`).
  - `GET /api/items/:id/epub3/audio/:trackIndex` — HTTP 206 Range streaming of embedded audio (supports `?token=` auth).
  - `POST /api/items/:id/epub3/link` (**admin-only**), `DELETE /api/items/:id/epub3/link` (**admin-only**), `PATCH /api/items/:id/epub3/sync` (accepts `{ syncMode: 'auto'|'embedded'|'audiobook', audioOffset, chapterMap }`).
  - `GET /api/libraries/:id/epub3/files` (**admin-only**), `POST /api/libraries/:id/epub3/scan` (**admin-only**).
- **Exact Server↔Client Contracts (CRITICAL — do not drift):**
  - **Library filter value:** `filter=read-along` (NOT `epub3`). Checked in `server/utils/queries/libraryItemsBookFilters.js` (`filterGroup === 'read-along'`).
  - **Read-Along session `mediaPlayer`:** `'epub3-read-along'` (with BOTH hyphens) and `playMethod: 0` (`DIRECTPLAY`), with a **valid UUID** `id` (required by `POST /api/sessions/batch/delete`). Server Read-Along stats (`readAlongTime`, `readAlongToday`, `readAlongSessions`, `numReadAlongBooks`) filter specifically on `mediaPlayer === 'epub3-read-along'`.
  - **Linked file metadata path:** `libraryItem.epub3File.metadata.path` and `libraryItem.epub3File.metadata.filename` (NOT top-level `epub3File.path`).
  - **Permission gate:** `user.permissions.epub3ReadAlong !== false` (or admin/root) — check via `userCanAccessEpub3ReadAlong(user)` in `client-react/src/lib/userPermissions.ts`.
  - **Item JSON contract (`server/models/LibraryItem.js`):**
    - `toOldJSONMinified()` exposes `hasEpub3`, `audibleRating`, `serverRating`.
    - `toOldJSONExpanded()` / `toOldJSON()` expose `hasEpub3`, `audibleRating`, `serverRating`, `isEpub3Standalone`, `epub3File`, `epub3SyncConfig`.
    - Keep `toOldJSONExpanded()` a strict superset of `toOldJSONMinified()`.
- **Web client (`client-react/`):**
  - `client-react/src/components/ereader/EreaderOverlay.tsx`, `FoliateView.tsx`, `EreaderSettingsModal.tsx`
  - `client-react/src/lib/ereader/Epub3OverlaySync.ts`
  - `client-react/src/components/modals/Epub3LinkModal.tsx`, `Epub3SyncModal.tsx`
  - `client-react/src/components/widgets/media-card/BookMediaCard.tsx` (top-left **Read-Along** badge)

### B. Library Home Customizer
- **Server:** `server/utils/homeShelves.js`, `server/models/LibraryItem.js` (`getPersonalized`), `server/utils/queries/libraryItemsBookFilters.js` (`getBooksForCustomShelf`), `server/utils/queries/libraryItemsPodcastFilters.js` (`getPodcastsForCustomShelf`), `server/controllers/MeController.js` (`PATCH /api/me/libraries/:id/home-shelves`).
- **Shelf types (`kind`):** `builtin` (includes `read-along-books`), `collection` (`type: 'book'`), `collections` (all collections, opt-in via `?include=collections`), and `filter` (`contains` / `not_contains` / `equals` / `not_equals` rules with `rulesMatch: 'all'|'any'`, `hasEpub3`, `sortBy`, `sortDesc`, `limit`).
- **Web client:** `client-react/src/components/modals/HomeCustomizerModal.tsx`, `client-react/src/app/(main)/library/[library]/LibraryClient.tsx`, `client-react/src/app/actions/homeShelvesActions.ts`.
- **Live refresh:** Saving `homeShelves` emits `library_updated` on Socket.IO.

### C. Branding & Per-User Color Themes
- **Server:** `server/objects/settings/ServerSettings.js` (`branding*`, `brandingAllowUserColorOverride`, `allowUserHomeShelves`, `showAudibleRatings`), `GET /status` returns `branding`, `POST/DELETE /api/settings/branding/icon`, `GET /public/branding/icon`, `PATCH /api/me/branding`.
- **Exact Server↔Client Contract:** `PATCH /api/me/branding` expects **`{ colorScheme, customColors }`** (NOT `brandingColorScheme` / `brandingCustomColors`!).
- **Web client:** `client-react/src/lib/branding.ts`, `client-react/src/app/(main)/settings/branding/`, `client-react/src/components/modals/HomeCustomizerModal.tsx` ("My Theme" tab).
- **Default Plus icons:** `client-react/public/images/` (`icon.svg`, `Logo.png`, `icon64.png`, `icon192.png`, `ios_icon.png`, `favicon.ico`) and `images/Logo.png`.

### D. Audible, Personal & Server 5-Star Ratings
- **Server:** `server/providers/AudibleRatingProvider.js` (7-day cache on `extraData.audibleRating`), `GET /api/items/:id/audible-rating`, `GET /api/items/:id/audible-reviews`, `POST /api/libraries/:id/audible-ratings/sync`, `PATCH /api/me/item/:id/rating` (`user.extraData.bookRatings` + automatic `extraData.serverRating` recalculation).
- **Exact Server↔Client Contracts:**
  - Review object fields returned by `AudibleRatingProvider`: `{ author, title, body, overallRating, performanceRating, storyRating, submissionDate, helpfulCount }`.
  - Library filter groups: `personalRating`, `serverRating`, `audibleRating` (supporting `'rated'`, `'unrated'`, and numeric/star thresholds). Library sort keys: `audibleRating`, `serverRating`.
- **Web client:** `client-react/src/components/widgets/ItemRatingsBar.tsx`, `client-react/src/components/modals/AudibleReviewsModal.tsx`, `LibraryFilterSelect.tsx`, `LibrarySortSelect.tsx`, `formatSortLine.ts`.

### E. Multi-Profile Switching, Parental Controls & Profile PINs
- **Server:** `server/utils/parentalControls.js`, `server/utils/profilePin.js`, `server/controllers/UserController.js`, `server/controllers/MeController.js`, `server/Auth.js` (`POST /auth/refresh` PIN verification with `x-profile-switch`, `x-profile-pin`, `PROFILE_PIN_REQUIRED` / `INVALID_PROFILE_PIN` / `PIN_RATE_LIMITED`).
- **Exact Server↔Client Contracts:**
  - `parentalControls` lives under `user.parentalControls` with `{ enabled, isKidProfile, requirePinToSwitchOut, allowedCollectionIds, allowedGenres, blockedGenres, blockedTags, allowedItemIds, blockedItemIds }`. There is **NO** top-level `user.isKidProfile` — always check `Boolean(user.parentalControls?.enabled && user.parentalControls?.isKidProfile)` and always set `parentalControls.enabled: true` when saving restrictions!
  - `PATCH /api/me/pin`: PIN length is **4 to 6 digits** (`isValidPin`). Clearing a PIN requires **`{ clearPin: true, currentPin? }`** (sending `{ pin: null }` does NOT clear it).
  - Admin user update (`PATCH /api/users/:id`): supports `profilePin`, `clearProfilePin: true`, `requirePinOnSwitch`, `isLocked`, and `parentalControls` (ignored/cleared for `admin`/`root`).
- **Web client:** `client-react/src/app/(main)/settings/users/UserAccountModal.tsx`, `UsersClient.tsx`, `client-react/src/app/(main)/account/AccountProfilePin.tsx`, `client-react/src/components/modals/SwitchProfileModal.tsx`, `client-react/src/app/(blank)/login/LoginForm.tsx`.

### F. Smart Collections Builder
- **Server:** `server/utils/smartCollections.js`, `server/controllers/CollectionController.js` (`preview`, create/update, `smart-sync`, `smart-config`), stored in `library.settings.smartCollections[collectionId]`.
- **Web client:** `client-react/src/components/modals/SmartCollectionBuilderModal.tsx`, `client-react/src/components/widgets/media-card/CollectionCard.tsx` (Smart badge).

### G. Rich Discord & Webhook Notifications
- **Server:** `server/managers/NotificationManager.js`, `server/objects/Notification.js` (`deliveryType`: `'apprise' | 'discord' | 'webhook'`, `embedColor`, `coverStyle`: `'image' | 'thumbnail' | 'none'`, `publicUrl`, multipart cover attachment, `onBookAdded`/`onBookFinished`/`onBookStarted`).
- **Web client:** `client-react/src/app/(main)/settings/notifications/NotificationEditModal.tsx`, `NotificationsClient.tsx`.

### H. Update Checker & In-App Changelog
- `client-react/src/lib/version.ts` — compares against `donkevlar/audiobookshelf-plus` releases only (never upstream `advplyr/audiobookshelf`) using `major.minor.patch` + `+absplus.<rev>`.
- `client-react/src/lib/forkChangelog.ts` & `client-react/src/components/modals/ChangelogModal.tsx` — bundled in-app Plus release notes; `VersionFooter.tsx` wraps `+absplus.N` onto its own line.

## 3. Critical Gotchas & Invariants
1. **SQLite `NULL` three-valued logic & `json_valid` ordering:**
   - In custom shelf / rating / JSON filters, `NOT (json_valid(col) AND ...)` evaluates to `NULL` (dropped!) when `col` is `NULL`. Always wrap with `COALESCE(json_valid(col), 0)` or explicit `col IS NULL OR ...`.
   - Always guard `json_each(col)` with `COALESCE(json_valid(col), 0) = 1 AND EXISTS (...)` outside the `FROM json_each(col)` clause so malformed JSON never crashes SQLite.
2. **Sequelize v6 collapsed-series table aliases & literals:**
   - In `libraryItemsBookFilters.js`, normal book queries alias tables as `` `book` `` and `` `libraryItem` ``, whereas `getCollapseSeriesBooksToExclude` (`Series.belongsToMany(Book)`) aliases them as `` `books` `` and `` `books->libraryItem` ``. Always parameterize SQL helper functions (`buildReadAlongWhereSql`, `buildRatingWhereSql`, `buildMediaRestrictionSql`) by table alias!
   - Never pass bare `[Sequelize.literal(...)]` arrays where Sequelize v6 expects `{ [Op.and]: [Sequelize.literal(...)] }`.
3. **SQLite `:memory:` test isolation:**
   - Tests using an in-memory SQLite instance must save/reset `Database.supportsUnaccent = false` and `Database.supportsUnicodeFoldings = false` (otherwise prior tests with `libnusqlite3` leak `unaccent(...)` calls into `:memory:` queries).
4. **Mobile client compatibility:** Never break upstream `/api/libraries/:id/personalized` shapes:
   - Custom shelves with `labelStringKey: null` MUST always include a non-empty `label` string.
   - `type: 'collections'` shelves must remain opt-in via `include=collections`.
   - Standalone EPUB3 items must keep a non-null `folderId` in JSON (`this.libraryFolderId || this.extraData?.epub3FolderId || ''`) and `media.duration = 0` (embedded EPUB3 duration lives on `epub3File.duration`).
5. **`process.chdir(reactClientDir)` in `Server.js`:**
   - At runtime, `Server.js` chdirs into the Next.js runtime directory; always resolve relative server paths against `global.appRoot` (never assume `process.cwd()` is the repo root).
6. **Client i18n checks:**
   - Keep `client-react/src/locales/en-us.json` sorted alphabetically; avoid unlocalized JSX text (run `find-hardcoded-strings.mjs` and `check-locale-markup.mjs`).
7. **Windows PowerShell & Node 26 environment:**
   - Windows PowerShell 5.1 does not support `&&` or `||`; use `;` and check `$LASTEXITCODE`.
   - PowerShell execution policy may block `.ps1` shims (`npm`, `npx`); invoke `node` directly or `npm.cmd`.
   - On Node 26 (`SlowBuffer` removed & extensionless `yargs` ESM check), run Mocha programmatically (`new Mocha()` after polyfilling `buffer.SlowBuffer = Buffer`).

## 4. Build & Test Commands
- **Compile server (`dist-server/`):**
  ```powershell
  node node_modules/typescript/bin/tsc -p tsconfig.server.json
  ```
- **Run full server test suite (CI / Node 20–24):**
  ```powershell
  npm test
  ```
  *(On local Windows Node 26, polyfill `require('buffer').SlowBuffer = Buffer` and invoke `new (require('./node_modules/mocha'))()` over `dist-server/test/**/*.test.js`.)*
- **Run client-react i18n & locale checks:**
  ```powershell
  cd client-react; node scripts/find-hardcoded-strings.mjs; node scripts/check-locale-markup.mjs
  ```
- **Verify full `client-react/` Next.js + TypeScript + standalone runtime build (fast ~45s with cached deps on Unraid Docker host `10.0.0.10:2375`):**
  ```powershell
  docker -H tcp://10.0.0.10:2375 build --platform linux/amd64 --target build-client .
  ```
- **Full remote Docker image build (`10.0.0.10:2375`):**
  ```powershell
  docker -H tcp://10.0.0.10:2375 build --platform linux/amd64 -t donkevlar/audiobookshelf:latest -t donkevlar/audiobookshelf:3.0.0-absplus.6 .
  ```
- **Git pre-release tag & push (`master` + `dev`):**
  ```powershell
  git tag -a v3.0.0+absplus.6 -m "Fork pre-release v3.0.0+absplus.6 (upstream v3.0.0 @ 6ab988ea)"
  git push origin master dev v3.0.0+absplus.6
  ```
