<template>
  <modals-modal v-model="show" name="item-epub3-link-modal" :width="720" :height="'unset'" :processing="processing">
    <template #outer>
      <div class="absolute top-0 left-0 p-5 w-2/3 overflow-hidden">
        <p class="text-xl md:text-2xl text-white truncate">{{ $strings.HeaderEpub3Sync }}</p>
      </div>
    </template>

    <div class="px-4 py-5 w-full text-sm rounded-lg bg-bg shadow-lg border border-black-300 relative overflow-y-auto" style="max-height: 80vh">
      <!-- Current linked EPUB3 status & sync controls -->
      <div v-if="linkedEpub3 || hasColocatedEpub3" class="p-3 mb-4 rounded-md bg-primary/70 border border-white/10">
        <div class="flex items-start justify-between gap-2 mb-3">
          <div class="min-w-0">
            <p class="text-xs uppercase tracking-wide text-gray-400">
              {{ linkedEpub3 && linkedEpub3.isColocated ? 'Co-located Read-Along EPUB3' : linkedEpub3 ? 'Linked EPUB3 File' : 'Co-located EPUB3 File' }}
            </p>
            <p class="font-semibold text-white truncate mt-0.5">{{ currentEpub3Filename }}</p>
            <p v-if="linkedEpub3" class="text-xs font-mono text-gray-400 truncate">{{ linkedEpub3.metadata && linkedEpub3.metadata.relPath }}</p>
            <p v-if="linkedEpub3 && linkedEpub3.isColocated" class="text-xs text-gray-400 mt-1">
              Auto-detected from this book's read-along subfolder. Link a file below to override it.
            </p>
            <div class="flex flex-wrap gap-2 mt-1.5">
              <span v-if="currentHasOverlays" class="px-2 py-0.5 text-xs rounded bg-success/30 text-green-200">Media Overlays Ready</span>
              <span v-if="linkedEpub3 && linkedEpub3.duration" class="px-2 py-0.5 text-xs rounded bg-info/20 text-blue-200">
                Overlay Duration: {{ $elapsedPretty(linkedEpub3.duration) }}
              </span>
            </div>
          </div>
          <ui-btn v-if="linkedEpub3 && !isStandaloneEpub3 && !linkedEpub3.isColocated" small color="bg-error" @click="unlinkEpub3">{{ $strings.ButtonUnlinkEpub3 }}</ui-btn>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-white/10">
          <div>
            <ui-dropdown v-model="syncMode" :items="syncModeOptions" :label="$strings.LabelEpub3SyncMode" small />
          </div>
          <div>
            <ui-text-input-with-label v-model="audioOffset" type="number" step="0.1" :label="$strings.LabelEpub3AudioOffset" />
            <p class="text-xs text-gray-400 mt-1">Positive shifts text highlight forward; negative shifts backward to align with m4b/mp3 intro differences.</p>
          </div>
        </div>

        <div class="flex justify-end mt-3">
          <ui-btn small color="bg-success" @click="saveSyncSettings">{{ $strings.ButtonSave }}</ui-btn>
        </div>
      </div>

      <!-- Browse & link EPUB3 files from library's separate epub3Folders -->
      <div v-if="!isStandaloneEpub3">
        <div class="flex items-center justify-between mb-2">
          <div>
            <p class="font-semibold text-base text-white">Select EPUB3 from Library EPUB3 Folders</p>
            <p v-if="!loading && epub3Folders.length" class="text-xs text-gray-400 mt-0.5">
              {{ validAvailableFiles.length }} valid EPUB3 Read-Along file(s)
              <span v-if="invalidFileCount > 0">· {{ invalidFileCount }} non-read-along .epub file(s) hidden</span>
            </p>
          </div>
          <ui-btn small color="bg-primary" :loading="loading" @click="loadAvailableFiles">Refresh</ui-btn>
        </div>

        <div v-if="loading" class="py-8 text-center">
          <ui-loading-indicator />
        </div>

        <div v-else-if="loadError" class="p-4 rounded bg-error/20 border border-error/40 text-red-200 text-center">
          <p>{{ loadError }}</p>
        </div>

        <div v-else-if="!epub3Folders.length" class="p-4 rounded bg-primary/40 text-gray-300 text-center">
          <p>No separate EPUB3 folders are configured for this library yet.</p>
          <p class="text-xs text-gray-400 mt-1">
            Edit this library in Settings → Libraries to configure EPUB3 Read-Along Folders, or place an aligned .epub inside a <code class="text-gray-200">readalong/</code> subfolder in this book's directory and re-scan.
          </p>
        </div>

        <div v-else-if="!validAvailableFiles.length" class="p-4 rounded bg-primary/40 text-gray-300 text-center">
          <p>No valid EPUB3 Read-Along files were found in the configured EPUB3 folders.</p>
          <p v-if="invalidFileCount > 0" class="text-xs text-gray-400 mt-1">
            {{ invalidFileCount }} .epub file(s) were skipped because they are not EPUB3 with SMIL media overlays and embedded audio.
          </p>
        </div>

        <div v-else>
          <div class="mb-2">
            <ui-text-input
              v-model="filterQuery"
              placeholder="Filter EPUB3 files by title, author, or path..."
              clearable
              class="w-full text-xs"
            />
          </div>

          <div v-if="!filteredAvailableFiles.length" class="p-4 rounded bg-primary/40 text-gray-300 text-center text-xs">
            No valid EPUB3 files match "{{ filterQuery }}".
          </div>

          <div v-else class="space-y-2 max-h-72 overflow-y-auto pr-1">
            <div
              v-for="file in filteredAvailableFiles"
              :key="file.path"
              class="p-2.5 rounded bg-primary/50 border flex items-center justify-between gap-3"
              :class="file.linkedLibraryItemId === libraryItemId ? 'border-success/60' : 'border-white/10'"
            >
              <div class="min-w-0 flex-1">
                <div class="flex items-center flex-wrap gap-1.5">
                  <p class="font-medium text-white truncate">{{ file.title || file.filename }}</p>
                  <span v-if="file.hasMediaOverlays" class="px-1.5 py-0.5 text-[11px] rounded bg-success/30 text-green-200">
                    Read-Along{{ file.cueCount ? ` (${file.cueCount} cues)` : '' }}
                  </span>
                  <span v-if="isSuggestedForThisBook(file)" class="px-1.5 py-0.5 text-[11px] rounded bg-info/30 text-blue-200">Match</span>
                </div>
                <p v-if="file.authors && file.authors.length" class="text-xs text-gray-300 truncate">{{ file.authors.join(', ') }}</p>
                <p class="text-xs font-mono text-gray-400 truncate" :title="file.path">{{ file.relPath }}</p>
                <p v-if="file.linkedLibraryItemId && file.linkedLibraryItemId !== libraryItemId && !file.isStandalone" class="text-xs text-yellow-300">
                  Currently linked to: {{ file.linkedLibraryItemTitle }}
                </p>
              </div>
              <ui-btn
                small
                :disabled="file.linkedLibraryItemId === libraryItemId"
                :color="file.linkedLibraryItemId === libraryItemId ? 'bg-primary' : 'bg-info'"
                @click="linkFile(file)"
              >
                {{ file.linkedLibraryItemId === libraryItemId ? 'Synced' : $strings.ButtonLinkEpub3 }}
              </ui-btn>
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
    libraryItem: {
      type: Object,
      default: () => ({})
    }
  },
  data() {
    return {
      loading: false,
      loadError: null,
      processing: false,
      epub3Folders: [],
      availableFiles: [],
      filterQuery: '',
      syncMode: 'auto',
      audioOffset: 0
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
    libraryItemId() {
      return this.libraryItem?.id
    },
    libraryId() {
      return this.libraryItem?.libraryId
    },
    linkedEpub3() {
      return this.libraryItem?.epub3File || null
    },
    hasColocatedEpub3() {
      return !!this.libraryItem?.media?.ebookFile?.hasMediaOverlays
    },
    isStandaloneEpub3() {
      return !!this.libraryItem?.isEpub3Standalone
    },
    hasAudiobookTracks() {
      return (this.libraryItem?.media?.tracks || []).length > 0
    },
    hasEmbeddedAudio() {
      return !!(this.linkedEpub3?.hasEmbeddedAudio || this.libraryItem?.media?.ebookFile?.hasEmbeddedAudio)
    },
    currentEpub3Filename() {
      if (this.linkedEpub3?.metadata?.filename) return this.linkedEpub3.metadata.filename
      return this.libraryItem?.media?.ebookFile?.metadata?.filename || ''
    },
    currentHasOverlays() {
      return !!(this.linkedEpub3?.hasMediaOverlays || this.libraryItem?.media?.ebookFile?.hasMediaOverlays)
    },
    syncModeOptions() {
      const options = [{ text: this.$strings.LabelEpub3SyncModeAuto, value: 'auto' }]
      if (this.hasAudiobookTracks) {
        options.push({ text: this.$strings.LabelEpub3SyncModeAudiobook, value: 'audiobook' })
      }
      if (this.hasEmbeddedAudio || !this.hasAudiobookTracks) {
        options.push({ text: this.$strings.LabelEpub3SyncModeEmbedded, value: 'embedded' })
      }
      return options
    },
    validAvailableFiles() {
      return this.availableFiles.filter((f) => f.isValidEpub3 !== false)
    },
    invalidFileCount() {
      return this.availableFiles.filter((f) => f.isValidEpub3 === false).length
    },
    sortedAvailableFiles() {
      const rank = (f) => {
        if (f.linkedLibraryItemId === this.libraryItemId) return 3
        if (this.isSuggestedForThisBook(f)) return 2
        if (!f.linkedLibraryItemId || f.isStandalone) return 1
        return 0
      }
      return [...this.validAvailableFiles].sort((a, b) => {
        const diff = rank(b) - rank(a)
        if (diff !== 0) return diff
        return (a.title || a.filename || '').localeCompare(b.title || b.filename || '')
      })
    },
    filteredAvailableFiles() {
      const q = (this.filterQuery || '').trim().toLowerCase()
      if (!q) return this.sortedAvailableFiles
      return this.sortedAvailableFiles.filter((f) => {
        const haystack = [f.title, f.filename, f.relPath, ...(f.authors || [])].filter(Boolean).join(' ').toLowerCase()
        return haystack.includes(q)
      })
    }
  },
  watch: {
    show(newVal) {
      if (newVal) {
        this.filterQuery = ''
        this.initFromItem()
        if (!this.isStandaloneEpub3) {
          this.loadAvailableFiles()
        }
      } else {
        this.filterQuery = ''
      }
    }
  },
  methods: {
    initFromItem() {
      const cfg = this.linkedEpub3 || this.libraryItem?.epub3SyncConfig || {}
      this.syncMode = cfg.syncMode || 'auto'
      this.audioOffset = Number(cfg.audioOffset) || 0
    },
    isSuggestedForThisBook(file) {
      return (file.suggestedMatches || []).some((m) => m.libraryItemId === this.libraryItemId)
    },
    async loadAvailableFiles() {
      if (!this.libraryId) return
      this.loading = true
      this.loadError = null
      try {
        const res = await this.$axios.$get(`/api/libraries/${this.libraryId}/epub3/files`)
        this.epub3Folders = res.epub3Folders || []
        this.availableFiles = res.files || []
      } catch (error) {
        console.error('Failed to fetch EPUB3 files', error)
        const msg = typeof error.response?.data === 'string' ? error.response.data : this.$strings.ToastFailedToLoadData
        this.loadError = msg
        this.$toast.error(msg)
      } finally {
        this.loading = false
      }
    },
    linkFile(file) {
      if (file.linkedLibraryItemId && file.linkedLibraryItemId !== this.libraryItemId && !file.isStandalone) {
        this.$store.commit('globals/setConfirmPrompt', {
          message: `"${file.filename}" is currently synced to "${file.linkedLibraryItemTitle}". Move the EPUB3 sync link to this book instead?`,
          callback: (confirmed) => {
            if (confirmed) this.executeLinkFile(file)
          },
          type: 'yesNo'
        })
        return
      }
      this.executeLinkFile(file)
    },
    async executeLinkFile(file) {
      this.processing = true
      try {
        const res = await this.$axios.$post(`/api/items/${this.libraryItemId}/epub3/link`, {
          filePath: file.path,
          syncMode: this.syncMode,
          audioOffset: Number(this.audioOffset) || 0,
          removeStandaloneItem: true
        })
        this.$toast.success(this.$strings.ToastEpub3LinkSuccess)
        if (res.libraryItem) {
          this.$emit('updated', res.libraryItem)
        }
        await this.loadAvailableFiles()
      } catch (error) {
        console.error('Failed to link EPUB3 file', error)
        const msg = typeof error.response?.data === 'string' ? error.response.data : this.$strings.ToastEpub3LinkFailed
        this.$toast.error(msg)
      } finally {
        this.processing = false
      }
    },
    async saveSyncSettings() {
      this.processing = true
      try {
        const res = await this.$axios.$patch(`/api/items/${this.libraryItemId}/epub3/sync`, {
          syncMode: this.syncMode,
          audioOffset: Number(this.audioOffset) || 0
        })
        this.$toast.success(this.$strings.ToastEpub3SyncUpdateSuccess)
        if (res.libraryItem) {
          this.$emit('updated', res.libraryItem)
        }
      } catch (error) {
        console.error('Failed to update EPUB3 sync settings', error)
        const msg = typeof error.response?.data === 'string' ? error.response.data : this.$strings.ToastEpub3SyncUpdateFailed
        this.$toast.error(msg)
      } finally {
        this.processing = false
      }
    },
    async unlinkEpub3() {
      this.processing = true
      try {
        const res = await this.$axios.$delete(`/api/items/${this.libraryItemId}/epub3/link`)
        this.$toast.success(this.$strings.ToastEpub3UnlinkSuccess)
        if (res.libraryItem) {
          this.$emit('updated', res.libraryItem)
        }
        await this.loadAvailableFiles()
      } catch (error) {
        console.error('Failed to unlink EPUB3', error)
        const msg = typeof error.response?.data === 'string' ? error.response.data : this.$strings.ToastEpub3UnlinkFailed
        this.$toast.error(msg)
      } finally {
        this.processing = false
      }
    }
  }
}
</script>
