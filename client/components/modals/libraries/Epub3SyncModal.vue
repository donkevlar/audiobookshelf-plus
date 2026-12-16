<template>
  <modals-modal v-model="show" name="epub3-sync-modal" :width="900" :height="'unset'" :processing="processing">
    <template #outer>
      <div class="absolute top-0 left-0 p-5 w-2/3 overflow-hidden">
        <p class="text-xl md:text-2xl text-white truncate">{{ $strings.HeaderEpub3Sync }}</p>
      </div>
    </template>

    <div class="px-4 py-5 w-full text-sm rounded-lg bg-bg shadow-lg border border-black-300 relative overflow-y-auto" style="max-height: 80vh">
      <div class="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-white/10">
        <div>
          <p class="text-sm text-gray-300">
            {{ epub3Folders.length }} EPUB3 folder(s) configured · {{ validFileCount }} valid EPUB3 file(s)
            <span v-if="invalidFileCount > 0" class="text-red-300">· {{ invalidFileCount }} invalid (skipped)</span>
          </p>
        </div>
        <div class="flex items-center gap-2">
          <ui-btn small color="bg-primary" :loading="loading" @click="loadFiles">Refresh</ui-btn>
          <ui-btn small color="bg-success" :loading="scanning" @click="scanFolders">{{ $strings.ButtonScanEpub3Folders }}</ui-btn>
        </div>
      </div>

      <div v-if="loading && !files.length" class="py-12 text-center text-gray-300">
        <ui-loading-indicator />
      </div>

      <div v-else-if="!files.length" class="py-12 text-center text-gray-300">
        <p class="text-base mb-1">No EPUB3 files found in configured EPUB3 folders.</p>
        <p class="text-xs text-gray-400">
          Add EPUB3 folder paths in the library Details tab, or place aligned .epub files inside a <code class="text-gray-200">readalong/</code> subfolder in any audiobook directory, then click Scan EPUB3 Folders.
        </p>
      </div>

      <div v-else>
        <div class="flex flex-wrap items-center gap-2 mb-3">
          <ui-text-input
            v-model="fileFilterQuery"
            placeholder="Filter EPUB3 files by title, author, or path..."
            clearable
            class="flex-1 min-w-[220px] text-xs"
          />
          <div class="flex items-center gap-1">
            <button
              v-for="opt in statusFilterOptions"
              :key="opt.value"
              type="button"
              class="px-2.5 py-1.5 text-xs rounded border cursor-pointer transition-colors"
              :class="statusFilter === opt.value ? 'bg-info/30 border-info/60 text-white' : 'bg-primary/40 border-white/10 text-gray-300 hover:bg-primary/70'"
              @click="statusFilter = opt.value"
            >
              {{ opt.label }}
            </button>
          </div>
          <button
            v-if="invalidFileCount > 0"
            type="button"
            class="px-2.5 py-1.5 text-xs rounded border cursor-pointer transition-colors"
            :class="showInvalid ? 'bg-error/30 border-error/60 text-red-100' : 'bg-primary/40 border-white/10 text-gray-300 hover:bg-primary/70'"
            @click="showInvalid = !showInvalid"
          >
            {{ showInvalid ? `Hide invalid (${invalidFileCount})` : `Show invalid (${invalidFileCount})` }}
          </button>
        </div>

        <div v-if="!filteredFiles.length" class="py-10 text-center text-gray-300">
          <p class="text-sm">No matching EPUB3 files.</p>
          <p v-if="!showInvalid && invalidFileCount > 0 && validFileCount === 0" class="text-xs text-gray-400 mt-1">
            All {{ invalidFileCount }} discovered .epub file(s) are invalid (missing SMIL media overlays or embedded audio). Click "Show invalid" to inspect them.
          </p>
        </div>

        <div v-else class="space-y-3">
          <div v-for="file in filteredFiles" :key="file.path" class="p-3 rounded-md border" :class="file.isValidEpub3 === false ? 'bg-error/10 border-error/40' : 'bg-primary/60 border-white/10'">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0 flex-1">
              <div class="flex items-center flex-wrap gap-2">
                <p class="font-semibold text-base text-white truncate">{{ file.title || file.filename }}</p>
                <span v-if="file.isValidEpub3 === false" class="px-2 py-0.5 text-xs rounded bg-error/30 text-red-200 border border-error/60">
                  Invalid: {{ file.validationError || 'Not a valid EPUB3 with audio' }}
                </span>
                <template v-else>
                  <span v-if="file.hasMediaOverlays" class="px-2 py-0.5 text-xs rounded bg-success/30 text-green-200 border border-success/50">
                    EPUB3 Read-Along ({{ file.cueCount }} cues)
                  </span>
                  <span v-else-if="file.isEpub3" class="px-2 py-0.5 text-xs rounded bg-info/30 text-blue-200 border border-info/50">
                    EPUB {{ file.epubVersion }}
                  </span>
                  <span v-if="file.hasEmbeddedAudio" class="px-2 py-0.5 text-xs rounded bg-info/20 text-blue-200 border border-info/40">
                    Embedded Audio ({{ $elapsedPretty(file.duration) }})
                  </span>
                </template>
              </div>
              <p v-if="file.authors && file.authors.length" class="text-xs text-gray-300 mt-0.5">{{ file.authors.join(', ') }}</p>
              <p class="text-xs font-mono text-gray-400 truncate mt-1" :title="file.path">{{ file.relPath }}</p>
            </div>

            <div class="flex items-center gap-2">
              <template v-if="file.linkedLibraryItemId && !file.isStandalone">
                <span class="px-2 py-1 text-xs rounded bg-success/20 text-green-200">
                  Synced: {{ file.linkedLibraryItemTitle }}
                </span>
                <ui-btn small color="bg-error" @click="unlinkItem(file)">{{ $strings.ButtonUnlinkEpub3 }}</ui-btn>
              </template>
              <template v-else-if="file.linkedLibraryItemId && file.isStandalone">
                <span class="px-2 py-1 text-xs rounded bg-warning/20 text-yellow-200">Standalone EPUB3</span>
              </template>
              <template v-else-if="file.isValidEpub3 === false">
                <span class="px-2 py-1 text-xs rounded bg-error/20 text-red-200">Skipped</span>
              </template>
              <template v-else>
                <span class="px-2 py-1 text-xs rounded bg-gray-700 text-gray-300">Unlinked</span>
              </template>
            </div>
          </div>

          <!-- Suggested matches for valid unlinked or standalone files -->
          <div v-if="file.isValidEpub3 !== false && (!file.linkedLibraryItemId || file.isStandalone) && file.suggestedMatches && file.suggestedMatches.length" class="mt-3 pt-2 border-t border-white/10">
            <p class="text-xs font-semibold text-gray-300 mb-1.5">Suggested Audiobook Matches:</p>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="match in file.suggestedMatches"
                :key="match.libraryItemId"
                type="button"
                class="px-2.5 py-1 rounded text-xs bg-bg hover:bg-info/30 border border-white/15 flex items-center gap-1.5 cursor-pointer"
                @click="linkFileToBook(file, match.libraryItemId)"
              >
                <span class="material-symbols text-sm text-info">link</span>
                <span class="font-medium text-white">{{ match.title }}</span>
                <span v-if="match.authorName" class="text-gray-400">({{ match.authorName }})</span>
                <span class="text-gray-500">[{{ match.reason }}]</span>
              </button>
            </div>
          </div>

          <!-- Manual search to link to any existing audiobook -->
          <div v-if="file.isValidEpub3 !== false && (!file.linkedLibraryItemId || file.isStandalone)" class="mt-2 pt-2 border-t border-white/5">
            <div class="flex items-center gap-2">
              <ui-text-input
                v-model="searchQueries[file.path]"
                placeholder="Search an existing audiobook in this library to link..."
                class="flex-1 text-xs"
                @input="searchAudiobooks(file.path)"
              />
            </div>
            <div v-if="searchResults[file.path] && searchResults[file.path].length" class="mt-1.5 flex flex-wrap gap-1.5">
              <button
                v-for="item in searchResults[file.path]"
                :key="item.id"
                type="button"
                class="px-2 py-1 rounded text-xs bg-bg hover:bg-success/30 border border-white/15 flex items-center gap-1 cursor-pointer"
                @click="linkFileToBook(file, item.id)"
              >
                <span class="material-symbols text-sm text-success">sync</span>
                <span>{{ item.media.metadata.title }}</span>
              </button>
            </div>
          </div>
          </div>
        </div>
      </div>
    </div>
  </modals-modal>
</template>

<script>
export default {
  props: {
    value: Boolean,
    libraryId: String
  },
  data() {
    return {
      loading: false,
      scanning: false,
      processing: false,
      epub3Folders: [],
      files: [],
      fileFilterQuery: '',
      statusFilter: 'all',
      showInvalid: false,
      searchQueries: {},
      searchResults: {},
      searchTimers: {},
      searchSeq: {}
    }
  },
  computed: {
    show: {
      get() {
        return this.value
      },
      set(val) {
        this.$emit('input', val)
      }
    },
    validFileCount() {
      return this.files.filter((f) => f.isValidEpub3 !== false).length
    },
    invalidFileCount() {
      return this.files.filter((f) => f.isValidEpub3 === false).length
    },
    unlinkedValidCount() {
      return this.files.filter((f) => f.isValidEpub3 !== false && (!f.linkedLibraryItemId || f.isStandalone)).length
    },
    syncedValidCount() {
      return this.files.filter((f) => f.isValidEpub3 !== false && f.linkedLibraryItemId && !f.isStandalone).length
    },
    statusFilterOptions() {
      return [
        { value: 'all', label: `All (${this.validFileCount})` },
        { value: 'unlinked', label: `Unlinked (${this.unlinkedValidCount})` },
        { value: 'synced', label: `Synced (${this.syncedValidCount})` }
      ]
    },
    filteredFiles() {
      const q = (this.fileFilterQuery || '').trim().toLowerCase()
      const rank = (f) => {
        if (f.isValidEpub3 === false) return 0
        if (!f.linkedLibraryItemId || f.isStandalone) return 2
        return 1
      }
      return this.files
        .filter((f) => {
          const isInvalid = f.isValidEpub3 === false
          if (isInvalid) {
            if (!this.showInvalid) return false
          } else {
            if (this.statusFilter === 'unlinked' && f.linkedLibraryItemId && !f.isStandalone) return false
            if (this.statusFilter === 'synced' && (!f.linkedLibraryItemId || f.isStandalone)) return false
          }
          if (!q) return true
          const haystack = [f.title, f.filename, f.relPath, f.linkedLibraryItemTitle, ...(f.authors || [])].filter(Boolean).join(' ').toLowerCase()
          return haystack.includes(q)
        })
        .sort((a, b) => {
          const diff = rank(b) - rank(a)
          if (diff !== 0) return diff
          return (a.title || a.filename || '').localeCompare(b.title || b.filename || '')
        })
    }
  },
  watch: {
    show(newVal) {
      if (newVal && this.libraryId) {
        this.loadFiles()
      } else if (!newVal) {
        this.resetSearchState()
      }
    },
    libraryId() {
      this.resetSearchState()
      this.files = []
      this.epub3Folders = []
    }
  },
  methods: {
    resetSearchState() {
      Object.values(this.searchTimers).forEach((t) => clearTimeout(t))
      this.searchTimers = {}
      this.searchQueries = {}
      this.searchResults = {}
      this.searchSeq = {}
      this.fileFilterQuery = ''
      this.statusFilter = 'all'
      this.showInvalid = false
    },
    async loadFiles() {
      if (!this.libraryId) return
      this.loading = true
      try {
        const res = await this.$axios.$get(`/api/libraries/${this.libraryId}/epub3/files`)
        this.epub3Folders = res.epub3Folders || []
        this.files = res.files || []
      } catch (error) {
        console.error('Failed to load EPUB3 files', error)
        this.$toast.error(this.$strings.ToastFailedToLoadData)
      } finally {
        this.loading = false
      }
    },
    async scanFolders() {
      if (!this.libraryId) return
      this.scanning = true
      try {
        const stats = await this.$axios.$post(`/api/libraries/${this.libraryId}/epub3/scan`)
        const baseMsg = this.$getString('ToastEpub3ScanSuccess', [stats.discovered || 0, stats.linked || 0, stats.standaloneAdded || 0])
        const skippedMsg = stats.invalidSkipped ? ` (${stats.invalidSkipped} invalid skipped)` : ''
        this.$toast.success(`${baseMsg}${skippedMsg}`)
        await this.loadFiles()
      } catch (error) {
        console.error('Failed to scan EPUB3 folders', error)
        this.$toast.error(this.$strings.ToastEpub3ScanFailed)
      } finally {
        this.scanning = false
      }
    },
    searchAudiobooks(filePath) {
      clearTimeout(this.searchTimers[filePath])
      const q = (this.searchQueries[filePath] || '').trim()
      if (q.length < 2) {
        this.$set(this.searchResults, filePath, [])
        return
      }
      const nextSeq = (this.searchSeq[filePath] || 0) + 1
      this.searchSeq[filePath] = nextSeq
      this.searchTimers[filePath] = setTimeout(async () => {
        try {
          const data = await this.$axios.$get(`/api/libraries/${this.libraryId}/search?q=${encodeURIComponent(q)}&limit=5`)
          if (this.searchSeq[filePath] !== nextSeq || !this.show) return
          const books = (data.book || []).map((b) => b.libraryItem).filter((li) => li && li.media?.numTracks > 0)
          this.$set(this.searchResults, filePath, books)
        } catch (error) {
          console.error('Failed to search books for EPUB3 link', error)
        }
      }, 300)
    },
    async linkFileToBook(file, libraryItemId) {
      this.processing = true
      try {
        await this.$axios.$post(`/api/items/${libraryItemId}/epub3/link`, {
          filePath: file.path,
          syncMode: file.hasEmbeddedAudio ? 'auto' : 'audiobook',
          removeStandaloneItem: true
        })
        this.$toast.success(this.$strings.ToastEpub3LinkSuccess)
        this.$set(this.searchQueries, file.path, '')
        this.$set(this.searchResults, file.path, [])
        await this.loadFiles()
      } catch (error) {
        console.error('Failed to link EPUB3 file', error)
        const msg = typeof error.response?.data === 'string' ? error.response.data : this.$strings.ToastEpub3LinkFailed
        this.$toast.error(msg)
      } finally {
        this.processing = false
      }
    },
    async unlinkItem(file) {
      if (!file.linkedLibraryItemId) return
      this.processing = true
      try {
        await this.$axios.$delete(`/api/items/${file.linkedLibraryItemId}/epub3/link`)
        this.$toast.success(this.$strings.ToastEpub3UnlinkSuccess)
        await this.loadFiles()
      } catch (error) {
        console.error('Failed to unlink EPUB3 file', error)
        const msg = typeof error.response?.data === 'string' ? error.response.data : this.$strings.ToastEpub3UnlinkFailed
        this.$toast.error(msg)
      } finally {
        this.processing = false
      }
    }
  },
  beforeDestroy() {
    Object.values(this.searchTimers).forEach((t) => clearTimeout(t))
  }
}
</script>
