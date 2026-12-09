<template>
  <modals-modal v-model="show" name="smart-collection-builder" :width="820" :z-index="75" :processing="saving">
    <template #outer>
      <div class="absolute top-0 left-0 p-5 w-2/3 overflow-hidden pointer-events-none">
        <p class="text-2xl sm:text-3xl text-white truncate font-semibold">
          {{ isEditing ? `Smart Rules · ${collectionName || targetCollection.name}` : 'Smart Collection Builder' }}
        </p>
      </div>
    </template>

    <div class="px-5 sm:px-7 py-6 w-full bg-bg rounded-xl shadow-2xl border border-white/10 overflow-y-auto" style="max-height: 82vh">
      <!-- Mode / Preset Switcher -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
        <button
          type="button"
          class="text-left p-3.5 rounded-lg border transition-all cursor-pointer"
          :class="config.preset === 'custom' ? 'border-yellow-400 bg-white/10 ring-1 ring-yellow-400/50' : 'border-white/10 bg-primary/30 hover:border-white/25'"
          @click="selectPreset('custom')"
        >
          <div class="flex items-center gap-2 mb-1">
            <span class="material-symbols text-xl text-yellow-400">auto_awesome</span>
            <span class="font-semibold text-white">Genre &amp; Metadata Smart Collection</span>
          </div>
          <p class="text-xs text-gray-300">Auto-group books by genres, tags, narrators, ratings, and explicit filters.</p>
        </button>

        <button
          type="button"
          class="text-left p-3.5 rounded-lg border transition-all cursor-pointer"
          :class="config.preset === 'kids' ? 'border-yellow-400 bg-white/10 ring-1 ring-yellow-400/50' : 'border-white/10 bg-primary/30 hover:border-white/25'"
          @click="selectPreset('kids')"
        >
          <div class="flex items-center gap-2 mb-1">
            <span class="material-symbols text-xl text-yellow-400">family_restroom</span>
            <span class="font-semibold text-white">Kid-Friendly Smart Collection</span>
          </div>
          <p class="text-xs text-gray-300">Auto-detect Children's / Middle Grade / Juvenile books using local metadata + optional Audnexus &amp; Open Library lookup.</p>
        </button>
      </div>

      <!-- Collection Name & Description -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
        <div>
          <ui-text-input-with-label v-model.trim="collectionName" label="Collection Name" placeholder="e.g. Kids, Sci-Fi Favorites, Cozy Fantasy" />
        </div>
        <div>
          <ui-text-input-with-label v-model="collectionDescription" label="Description (optional)" placeholder="Auto-populated smart collection" />
        </div>
      </div>

      <!-- Kid Preset Options -->
      <div v-if="config.preset === 'kids'" class="bg-primary/25 border border-yellow-400/25 rounded-lg p-4 mb-4 space-y-3">
        <p class="text-xs text-gray-200">
          Automatically matches non-explicit books with <strong>Children's, Juvenile, Middle Grade, Picture Book, or Ages 0–12</strong> subjects and excludes explicit, horror, dark fantasy, crime, murder, thriller, erotica, and adult genres/tags.
        </p>

        <div class="flex flex-wrap items-center gap-5">
          <div class="flex items-center gap-2">
            <ui-toggle-switch v-model="config.useExternalKidLookup" />
            <span class="text-xs text-white font-medium">Use Audnexus (ASIN) &amp; Open Library (ISBN/Title) lookup for unmatched books</span>
          </div>
          <div class="flex items-center gap-2">
            <ui-toggle-switch v-model="config.kidIncludeYoungAdult" />
            <span class="text-xs text-gray-200">Also include Teen &amp; Young Adult</span>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <div>
            <ui-multi-select-dropdown v-model="config.genres" :items="genreItems" label="Extra Allowed Genres (optional)" />
          </div>
          <div>
            <ui-multi-select-dropdown v-model="config.excludeGenres" :items="genreItems" label="Extra Blocked Genres" />
          </div>
          <div>
            <ui-multi-select-dropdown v-model="config.excludeTags" :items="tagItems" label="Extra Blocked Tags" />
          </div>
        </div>
      </div>

      <!-- Custom Genre & Metadata Rules -->
      <div v-else class="bg-primary/25 border border-white/10 rounded-lg p-4 mb-4 space-y-3">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <ui-multi-select-dropdown v-model="config.genres" :items="genreItems" label="Include Genres" />
          </div>
          <div>
            <ui-multi-select-dropdown v-model="config.excludeGenres" :items="genreItems" label="Exclude Genres" />
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <ui-multi-select-dropdown v-model="config.tags" :items="tagItems" label="Include Tags" />
          </div>
          <div>
            <ui-multi-select-dropdown v-model="config.excludeTags" :items="tagItems" label="Exclude Tags" />
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <ui-multi-select-dropdown v-model="config.narrators" :items="narratorItems" label="Narrators (optional)" />
          </div>
          <div>
            <ui-dropdown v-model="config.minServerRating" :items="ratingItems" label="Min Server Rating" small />
          </div>
          <div>
            <ui-dropdown v-model="config.matchMode" :items="matchModeItems" label="Combine Rule Groups" small />
          </div>
        </div>

        <div class="flex items-center gap-2 pt-1">
          <ui-toggle-switch v-model="config.excludeExplicit" />
          <span class="text-xs text-gray-200">Exclude explicit books</span>
        </div>
      </div>

      <!-- Sync & Sort Settings -->
      <div class="bg-primary/20 border border-white/10 rounded-lg px-4 py-3 mb-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2">
            <ui-toggle-switch v-model="config.autoSyncOnScan" />
            <span class="text-xs text-white font-medium">Auto-sync after library scans</span>
          </div>
          <div class="flex items-center gap-2">
            <span class="text-xs text-gray-300">Sync mode:</span>
            <ui-dropdown v-model="config.syncMode" :items="syncModeItems" small class="w-48" />
          </div>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
          <div class="flex items-center gap-2">
            <span class="material-symbols text-base text-yellow-400">sort</span>
            <span class="text-xs text-white font-medium">Sort collection books by:</span>
          </div>
          <div class="flex items-center gap-2">
            <ui-dropdown v-model="config.sortBy" :items="sortByItems" small class="w-48" />
            <button
              type="button"
              class="h-9 px-3 rounded-md border border-white/15 bg-primary hover:bg-white/10 text-xs text-white inline-flex items-center gap-1 cursor-pointer transition-colors"
              :title="config.sortDesc ? 'Descending (Z-A / High-Low / Newest)' : 'Ascending (A-Z / Low-High / Oldest)'"
              @click="config.sortDesc = !config.sortDesc"
            >
              <span class="material-symbols text-base">{{ config.sortDesc ? 'arrow_downward' : 'arrow_upward' }}</span>
              <span>{{ config.sortDesc ? 'Desc' : 'Asc' }}</span>
            </button>
          </div>
        </div>
      </div>

      <!-- Preview Action Bar -->
      <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
        <ui-btn type="button" color="bg-primary" small :loading="previewing" @click="runPreview">
          <span class="material-symbols text-base mr-1.5">search</span>
          {{ previewing ? 'Scanning Library...' : 'Preview Matches' }}
        </ui-btn>
        <div v-if="hasPreviewed" class="flex items-center gap-3 text-xs text-gray-300">
          <span>
            <strong class="text-white">{{ selectedIds.length }}</strong> of {{ previewMatches.length }} matched selected
            <span class="text-gray-400">({{ totalScanned }} books scanned<template v-if="externalLookupsUsed">, {{ externalLookupsUsed }} external lookups</template>)</span>
          </span>
          <button v-if="previewMatches.length" type="button" class="text-yellow-300 hover:underline cursor-pointer" @click="toggleSelectAll">
            {{ selectedIds.length === previewMatches.length ? 'Unselect All' : 'Select All' }}
          </button>
        </div>
      </div>

      <!-- Preview Review Checklist -->
      <div v-if="hasPreviewed" class="border border-white/10 rounded-lg bg-primary/30 overflow-hidden mb-5">
        <div v-if="!previewMatches.length" class="p-5 text-center text-sm text-gray-400">
          No books matched these rules yet. Try broadening your genres/tags or enabling Audnexus &amp; Open Library lookup.
        </div>
        <div v-else class="max-h-60 overflow-y-auto divide-y divide-white/5">
          <label
            v-for="item in sortedPreviewMatches"
            :key="item.libraryItemId"
            class="flex items-center gap-3 px-3.5 py-2 hover:bg-white/5 cursor-pointer"
          >
            <input
              type="checkbox"
              :value="item.libraryItemId"
              v-model="selectedIds"
              class="w-4 h-4 rounded accent-emerald-500 cursor-pointer shrink-0"
            />
            <div class="min-w-0 flex-grow">
              <p class="text-sm text-white truncate">{{ item.title }}</p>
              <p class="text-[11px] text-gray-400 truncate">
                <span>{{ item.authorName || 'Unknown Author' }}</span>
                <span v-if="item.seriesName" class="text-yellow-300/80">
                  · {{ item.seriesName }}<template v-if="item.seriesSequence"> #{{ item.seriesSequence }}</template>
                </span>
              </p>
            </div>
            <span
              class="text-[10px] px-2 py-0.5 rounded-full border shrink-0 max-w-[220px] truncate"
              :class="item.source === 'audnexus' || item.source === 'openlibrary' ? 'bg-yellow-400/15 text-yellow-300 border-yellow-400/35' : 'bg-white/5 text-gray-300 border-white/15'"
              :title="item.reason"
            >
              {{ item.reason }}
            </span>
          </label>
        </div>
      </div>

      <!-- Footer Buttons -->
      <div class="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/10">
        <ui-btn v-if="isEditing && targetCollection.smartConfig" type="button" small color="bg-error" :disabled="saving" @click="detachSmartRules">
          Detach Smart Rules
        </ui-btn>
        <div v-else />
        <div class="flex items-center gap-2">
          <ui-btn type="button" color="bg-primary" :disabled="saving" @click="show = false">
            {{ $strings.ButtonCancel }}
          </ui-btn>
          <ui-btn type="button" color="bg-success" :loading="saving" :disabled="!collectionName || saving" @click="saveSmartCollection">
            {{ isEditing ? 'Save & Sync' : 'Create Smart Collection' }}
          </ui-btn>
        </div>
      </div>
    </div>
  </modals-modal>
</template>

<script>
function defaultSmartConfig() {
  return {
    enabled: true,
    preset: 'custom',
    autoSyncOnScan: true,
    syncMode: 'replace',
    matchMode: 'all',
    sortBy: 'title',
    sortDesc: false,
    genres: [],
    excludeGenres: [],
    tags: [],
    excludeTags: [],
    narrators: [],
    excludeExplicit: false,
    minServerRating: '',
    useExternalKidLookup: false,
    kidIncludeYoungAdult: false
  }
}

export default {
  data() {
    return {
      collectionName: '',
      collectionDescription: '',
      config: defaultSmartConfig(),
      previewing: false,
      saving: false,
      hasPreviewed: false,
      previewMatches: [],
      selectedIds: [],
      totalScanned: 0,
      externalLookupsUsed: 0,
      ratingItems: [
        { text: 'Any Rating', value: '' },
        { text: '3+ Stars', value: 3 },
        { text: '3.5+ Stars', value: 3.5 },
        { text: '4+ Stars', value: 4 },
        { text: '4.5+ Stars', value: 4.5 }
      ],
      matchModeItems: [
        { text: 'Match ALL groups (AND)', value: 'all' },
        { text: 'Match ANY group (OR)', value: 'any' }
      ],
      syncModeItems: [
        { text: 'Replace (strict sync)', value: 'replace' },
        { text: 'Add Only (keep manual)', value: 'add_only' }
      ],
      sortByItems: [
        { text: 'Title', value: 'title' },
        { text: 'Series (Name & #)', value: 'series' },
        { text: 'Author', value: 'author' },
        { text: 'Published Year', value: 'publishedYear' },
        { text: 'Date Added', value: 'addedAt' },
        { text: 'Duration', value: 'duration' },
        { text: 'Server Rating', value: 'rating' }
      ]
    }
  },
  watch: {
    show(newVal) {
      if (newVal) {
        this.init()
      }
    }
  },
  computed: {
    show: {
      get() {
        return this.$store.state.globals.showSmartCollectionModal
      },
      set(val) {
        this.$store.commit('globals/setShowSmartCollectionModal', val)
      }
    },
    targetCollection() {
      return this.$store.state.globals.smartCollectionTarget || null
    },
    isEditing() {
      return Boolean(this.targetCollection?.id)
    },
    libraryId() {
      return this.targetCollection?.libraryId || this.$store.state.libraries.currentLibraryId
    },
    filterData() {
      return this.$store.state.libraries.filterData || {}
    },
    genreItems() {
      return (this.filterData.genres || []).map((g) => ({ text: g, value: g }))
    },
    tagItems() {
      return (this.filterData.tags || []).map((t) => ({ text: t, value: t }))
    },
    narratorItems() {
      return (this.filterData.narrators || []).map((n) => ({ text: n, value: n }))
    },
    sortedPreviewMatches() {
      const list = [...this.previewMatches]
      const field = this.config.sortBy || 'title'
      const dir = this.config.sortDesc ? -1 : 1
      const cmpStr = (a, b) => String(a || '').localeCompare(String(b || ''), undefined, { numeric: true, sensitivity: 'base' })
      const parseSeq = (seq) => {
        if (seq === null || seq === undefined || seq === '') return null
        const n = Number.parseFloat(String(seq).trim())
        return Number.isFinite(n) ? n : null
      }
      const cmpTitle = (a, b) => cmpStr(a.titleSort || a.title, b.titleSort || b.title)
      const cmpSeriesSub = (a, b) => {
        const aHas = Boolean(a.seriesName)
        const bHas = Boolean(b.seriesName)
        if (aHas !== bHas) return aHas ? -1 : 1
        if (aHas && bHas) {
          const nc = cmpStr(a.seriesNameSort || a.seriesName, b.seriesNameSort || b.seriesName)
          if (nc !== 0) return nc
          const an = parseSeq(a.seriesSequence)
          const bn = parseSeq(b.seriesSequence)
          if (an !== null && bn !== null && an !== bn) return an - bn
          if (an !== null && bn === null) return -1
          if (an === null && bn !== null) return 1
          const sc = cmpStr(a.seriesSequence, b.seriesSequence)
          if (sc !== 0) return sc
        }
        return cmpTitle(a, b)
      }

      return list.sort((a, b) => {
        if (field === 'series') {
          const aHas = Boolean(a.seriesName)
          const bHas = Boolean(b.seriesName)
          if (aHas !== bHas) return aHas ? -1 : 1
          if (aHas && bHas) {
            const nc = cmpStr(a.seriesNameSort || a.seriesName, b.seriesNameSort || b.seriesName)
            if (nc !== 0) return nc * dir
            const an = parseSeq(a.seriesSequence)
            const bn = parseSeq(b.seriesSequence)
            if (an !== null && bn !== null && an !== bn) return (an - bn) * dir
            if (an !== null && bn === null) return -1
            if (an === null && bn !== null) return 1
            const sc = cmpStr(a.seriesSequence, b.seriesSequence)
            if (sc !== 0) return sc * dir
          }
          return cmpTitle(a, b) * dir
        }
        if (field === 'author') {
          const aHas = Boolean(a.authorName)
          const bHas = Boolean(b.authorName)
          if (aHas !== bHas) return aHas ? -1 : 1
          const ac = cmpStr(a.authorName, b.authorName)
          if (ac !== 0) return ac * dir
          return cmpSeriesSub(a, b)
        }
        if (field === 'publishedYear') {
          const ay = Number.parseInt(a.publishedYear, 10)
          const by = Number.parseInt(b.publishedYear, 10)
          const av = Number.isFinite(ay)
          const bv = Number.isFinite(by)
          if (av !== bv) return av ? -1 : 1
          if (av && bv && ay !== by) return (ay - by) * dir
          return cmpTitle(a, b)
        }
        if (field === 'addedAt') {
          const at = Number(a.addedAt || 0)
          const bt = Number(b.addedAt || 0)
          if (at !== bt) return (at - bt) * dir
          return cmpTitle(a, b)
        }
        if (field === 'duration') {
          const ad = Number(a.duration || 0)
          const bd = Number(b.duration || 0)
          if (ad !== bd) return (ad - bd) * dir
          return cmpTitle(a, b)
        }
        if (field === 'rating') {
          const ar = Number(a.rating || 0)
          const br = Number(b.rating || 0)
          const av = ar > 0
          const bv = br > 0
          if (av !== bv) return av ? -1 : 1
          if (av && bv && ar !== br) return (ar - br) * dir
          return cmpTitle(a, b)
        }
        return cmpTitle(a, b) * dir
      })
    }
  },
  methods: {
    init() {
      this.hasPreviewed = false
      this.previewMatches = []
      this.selectedIds = []
      this.totalScanned = 0
      this.externalLookupsUsed = 0

      if (this.targetCollection?.id) {
        this.collectionName = this.targetCollection.name || ''
        this.collectionDescription = this.targetCollection.description || ''
        const sc = this.targetCollection.smartConfig || {}
        this.config = {
          ...defaultSmartConfig(),
          ...sc,
          genres: [...(sc.genres || [])],
          excludeGenres: [...(sc.excludeGenres || [])],
          tags: [...(sc.tags || [])],
          excludeTags: [...(sc.excludeTags || [])],
          narrators: [...(sc.narrators || [])],
          minServerRating: sc.minServerRating || ''
        }
      } else {
        this.collectionName = ''
        this.collectionDescription = ''
        this.config = defaultSmartConfig()
      }
    },
    selectPreset(preset) {
      this.config.preset = preset
      this.hasPreviewed = false
      if (preset === 'kids') {
        this.config.excludeExplicit = true
        this.config.syncMode = 'add_only'
        if (!this.collectionName) {
          this.collectionName = 'Kids'
        }
      }
    },
    toggleSelectAll() {
      if (this.selectedIds.length === this.previewMatches.length) {
        this.selectedIds = []
      } else {
        this.selectedIds = this.previewMatches.map((m) => m.libraryItemId)
      }
    },
    buildConfigPayload() {
      return {
        ...this.config,
        minServerRating: this.config.minServerRating === '' ? null : Number(this.config.minServerRating)
      }
    },
    async runPreview() {
      if (!this.libraryId) return
      this.previewing = true
      try {
        const res = await this.$axios.$post(`/api/libraries/${this.libraryId}/smart-collections/preview`, {
          smartConfig: this.buildConfigPayload()
        })
        this.previewMatches = res.matches || []
        this.selectedIds = this.previewMatches.map((m) => m.libraryItemId)
        this.totalScanned = res.totalScanned || 0
        this.externalLookupsUsed = res.externalLookupsUsed || 0
        this.hasPreviewed = true
      } catch (err) {
        console.error('[SmartBuilderModal] Preview failed', err)
        this.$toast.error(err?.response?.data || 'Failed to preview smart collection')
      } finally {
        this.previewing = false
      }
    },
    async saveSmartCollection() {
      if (!this.libraryId || !this.collectionName) return
      this.saving = true
      try {
        const payload = {
          name: this.collectionName,
          description: this.collectionDescription || null,
          smartConfig: this.buildConfigPayload()
        }
        if (this.isEditing) {
          payload.collectionId = this.targetCollection.id
        }
        if (this.hasPreviewed) {
          const selectedSet = new Set(this.selectedIds)
          payload.selectedLibraryItemIds = this.sortedPreviewMatches.filter((m) => selectedSet.has(m.libraryItemId)).map((m) => m.libraryItemId)
        }

        const res = await this.$axios.$post(`/api/libraries/${this.libraryId}/smart-collections`, payload)
        if (res?.collection) {
          this.$store.commit('libraries/addUpdateCollection', res.collection)
        }
        const total = res?.syncResult?.total ?? 0
        this.$toast.success(`Saved smart collection "${this.collectionName}" (${total} ${total === 1 ? 'book' : 'books'})`)
        this.show = false
      } catch (err) {
        console.error('[SmartBuilderModal] Save failed', err)
        this.$toast.error(err?.response?.data || 'Failed to save smart collection')
      } finally {
        this.saving = false
      }
    },
    async detachSmartRules() {
      if (!this.targetCollection?.id) return
      this.saving = true
      try {
        const res = await this.$axios.$delete(`/api/collections/${this.targetCollection.id}/smart-config`)
        if (res?.collection) {
          this.$store.commit('libraries/addUpdateCollection', res.collection)
        }
        this.$toast.info('Smart rules detached — collection is now manual')
        this.show = false
      } catch (err) {
        console.error('[SmartBuilderModal] Detach failed', err)
        this.$toast.error(err?.response?.data || 'Failed to detach smart rules')
      } finally {
        this.saving = false
      }
    }
  }
}
</script>
