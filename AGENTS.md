# AGENTS.md — `donkevlar/audiobookshelf` (Server Fork)

## 1. Repository Overview & Versioning
- **Fork:** `origin` = `https://github.com/donkevlar/audiobookshelf-plus.git`, `upstream` = `https://github.com/advplyr/audiobookshelf`
- **Upstream base:** `v3.0.0` (commit `6ab988ea`)
- **Web client:** Vendored React/Next.js client in `client-react/` (forked from `audiobookshelf/audiobookshelf-client-react` `v1.0.1` with all Audiobookshelf Plus UI modules). Built directly in `Dockerfile` Stage 0 (`pnpm build && pnpm assemble-runtime`).
- **Sibling repo:** Mobile Android/Capacitor app fork at `c:\Users\kevin\audiobookshelf-app` (`donkevlar/audiobookshelf-plus-app`)
- **Versioning scheme:** `<upstream-semver>+absplus.<fork-rev>` (SemVer 2.0.0 build metadata, currently `3.0.0+absplus.5`; formerly `+epub3.<fork-rev>`).
  - Preserves upstream DB migrations and mobile app version checks.
  - **ALWAYS bump `<fork-rev>` on every code change/release** before committing, pushing, and building Docker images (update the Docker tag to match, e.g. `3.0.0-absplus.1`).
  - When bumping the fork version, update all 3 places:
    1. `package.json` (`version`)
    2. `package-lock.json` (`version` and `packages[""].version`)
    3. `CHANGELOG.md`
- **Git identity:** `donkevlar <donkevlar@users.noreply.github.com>`

## 2. Custom Fork Features & Key Files

### A. EPUB3 Read-Along (Media Overlays / SMIL 3.0)
- **Scanner & linking:** `server/scanner/Epub3Scanner.js`
  - Separate per-library `library.settings.epub3Folders` (must not overlap standard library folders; validated in `LibraryController.normalizeAndValidateEpub3Folders`).
  - Auto-matches EPUB3s to existing audiobooks (stored on `libraryItem.extraData.epub3File`, **not** `media.ebookFile` and **not** `libraryFiles`), or imports unmatched files as standalone items (`extraData.isEpub3Standalone = true`).
  - **Invariant (`audiobooksOnly`):** When `library.settings.audiobooksOnly` is `true`, matched EPUB3s still link to their audiobooks for Read-Along, unmatched EPUB3s are **never** imported as standalone items (they stay unlinked for manual linking in `Epub3SyncModal.vue`), and existing standalone EPUB3 items are removed from DB on scan or when toggling `audiobooksOnly` on (disk files are never deleted).
- **OPF/SMIL parser & lite EPUB cache:** `server/utils/parsers/parseEpub3MediaOverlays.js`
- **API routes (`server/routers/ApiRouter.js` + `server/controllers/LibraryItemController.js` + `LibraryController.js`):**
  - `GET /api/items/:id/epub3` — streams linked or primary EPUB3. Accepts `?lite=1` (serves cached audio-stripped EPUB for fast web/mobile reader loading; **never** use `?lite=1` for full offline downloads).
  - `GET /api/items/:id/ebook` — also honors `?lite=1` for `.epub` files.
  - `GET /api/items/:id/epub3/manifest` — returns parsed SMIL cues, chapters, audio tracks, sync config (`?source=linked|ebook`).
  - `GET /api/items/:id/epub3/audio/:trackIndex` — HTTP 206 Range streaming of embedded audio (supports `?token=` auth).
  - `POST /api/items/:id/epub3/link`, `PATCH /api/items/:id/epub3/sync`, `DELETE /api/items/:id/epub3/link`
  - `GET /api/libraries/:id/epub3/files`, `POST /api/libraries/:id/epub3/scan`
- **Item JSON contract (`server/models/LibraryItem.js`):**
  - `toOldJSONMinified()` exposes `hasEpub3` (boolean).
  - `toOldJSONExpanded()` / `toOldJSON()` expose `hasEpub3`, `isEpub3Standalone`, `epub3File`, `epub3SyncConfig`.
  - Keep `toOldJSONExpanded()` a strict superset of `toOldJSONMinified()`.
- **Web client:**
  - `client/components/readers/EpubReader.vue` (Read-Along UI, `?lite=1` + download progress bar, spoken-text highlighting, passage highlights, chapter picker/ticks, speed presets, Chapter Track setting)
  - `client/players/Epub3OverlaySync.js` (cue binary search & sync engine)
  - `client/components/modals/libraries/Epub3SyncModal.vue`

### B. Library Home Customizer
- **Validation & schema:** `server/utils/homeShelves.js` (stored in `library.settings.homeShelves`).
- **Query engine:** `server/models/LibraryItem.js` (`getPersonalized`), `server/utils/queries/libraryItemsBookFilters.js` (`getBooksForCustomShelf`).
- **Shelf types:** `builtin`, `collection` (specific collection, `type: 'book'`), `collections` (all collections, only returned when `include=collections`), and `filter` (dynamic rows with `contains` / `not_contains` / `equals` / `not_equals` rules combined with `AND` / `OR`).
- **Web client:** `client/components/modals/libraries/CustomizeHomeModal.vue`, `client/pages/library/_library/index.vue`.
- **Live refresh:** Saving `homeShelves` emits `library_updated` on Socket.IO.

### C. Branding Module
- **Server:** `server/models/ServerSettings.js` (`branding*` fields), `GET /status` returns `branding` object (`title`, `subtitle`, `logoUrl`, `colorScheme`, `customColors`), custom icon served at `/public/branding/icon`, settings updates emit `server_settings_updated`.
- **Web client:** `client/plugins/branding.js` (hex CSS variables `--color-bg`, `--color-primary`, `--color-secondary`, `--color-accent`), Branding settings page & icon uploader.

## 3. Critical Gotchas & Invariants
1. **SQLite `NULL` three-valued logic:** In `getBooksForCustomShelf` / JSON filters, `NOT (json_valid(col) AND ...)` evaluates to `NULL` (dropped!) when `col` is `NULL`. Always wrap with `COALESCE(..., 0)` or explicit `col IS NULL OR ...`.
2. **Mobile client compatibility:** Never break upstream `/api/libraries/:id/personalized` shapes:
   - Custom shelves with `labelStringKey: null` MUST always include a non-empty `label` string.
   - `type: 'collections'` shelves must remain opt-in via `include=collections` (upstream mobile/Android Auto clients don't expect them by default).
   - Standalone EPUB3 items must keep a non-null `folderId` in JSON (`this.libraryFolderId || this.extraData?.epub3FolderId || ''`) and `media.duration = 0` (embedded EPUB3 duration lives on `epub3File.duration`).
3. **Modal z-index stacking:** Custom modals in the web client use explicit `zIndex` handling to avoid overlapping toolbars/drawers.
4. **Windows PowerShell environment:**
   - PowerShell execution policy disables `.ps1` shims (`npx`, `npm` may be blocked if invoked as `.ps1`). Invoke Node binaries directly when needed: `node node_modules/mocha/bin/mocha.js <test-file>`.
   - Windows PowerShell 5.1 does not support `&&` or `||`; use `;` and check `$LASTEXITCODE`.

## 4. Build & Test Commands
- **Run a targeted server test (fast, no full build needed for JS tests):**
  ```powershell
  node node_modules/mocha/bin/mocha.js test/server/scanner/Epub3Scanner.test.js
  node node_modules/mocha/bin/mocha.js test/server/utils/parsers/parseEpub3MediaOverlays.test.js
  ```
- **Compile server TypeScript/JS (`dist-server/`):**
  ```powershell
  node node_modules/typescript/bin/tsc -p tsconfig.server.json
  ```
- **Full server test suite:** `npm test` (or `tsc` + `node node_modules/mocha/bin/mocha.js dist-server/test`)
- **Fetch pinned React web client runtime (`client-react/`):**
  ```powershell
  node scripts/fetch-client-react-runtime.js --out client-react
  ```
  *(Uses `audiobookshelf/audiobookshelf-client-react` pinned by `clientReactRelease` in `package.json`; override with `CLIENT_REACT_REPOSITORY` / `CLIENT_REACT_RELEASE`, or point `REACT_CLIENT_PATH` / `ReactClientPath` in `dev.js` at a local React client checkout.)*
- **Remote Docker build (Linux amd64 host at `10.0.0.10:2375`):**
  ```powershell
  docker -H tcp://10.0.0.10:2375 build --platform linux/amd64 -t donkevlar/audiobookshelf:latest -t donkevlar/audiobookshelf:<version-with-dash> .
  ```
  *(Replace `+` with `-` in the Docker tag, e.g. `3.0.0-absplus.1`, since Docker tags do not allow `+`. Pass `--build-arg CLIENT_REACT_REPOSITORY=... --build-arg CLIENT_REACT_RELEASE=...` to bundle a custom React client fork.)*
- **Git release tag & push:**
  ```powershell
  git tag -a v3.0.0+absplus.1 -m "Fork release v3.0.0+absplus.1 (upstream v3.0.0 @ 6ab988ea)"
  git push origin master v3.0.0+absplus.1
  ```
