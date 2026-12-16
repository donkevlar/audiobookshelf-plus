<template>
  <div id="epub-reader" class="h-full w-full flex flex-col relative">
    <div class="flex-1 min-h-0 flex items-center justify-center pt-14 pb-2 relative">
      <!-- Loading / Download Progress Overlay -->
      <div
        v-if="isLoadingBook || loadError"
        class="absolute top-14 inset-x-0 bottom-0 z-10 flex items-center justify-center px-6 pointer-events-auto"
      >
        <div class="w-full max-w-sm rounded-xl bg-bg/95 text-white border border-white/15 shadow-2xl p-6 text-center">
          <template v-if="loadError">
            <span class="material-symbols text-4xl text-error mb-2">error</span>
            <p class="text-sm font-medium text-white mb-1">Unable to load book</p>
            <p class="text-xs text-gray-400 mb-4 break-words">{{ loadError }}</p>
            <button
              type="button"
              class="px-4 py-1.5 rounded bg-accent hover:bg-accent/90 text-primary text-xs font-semibold cursor-pointer"
              @click="retryInitEpub"
            >
              Retry
            </button>
          </template>
          <template v-else>
            <span class="material-symbols text-4xl text-yellow-400 animate-spin mb-3">progress_activity</span>
            <p class="text-sm font-medium text-white mb-3">{{ loadStatusText }}</p>
            <div class="w-full h-2 rounded-full bg-white/15 overflow-hidden mb-2">
              <div
                v-if="downloadProgressPercent !== null"
                class="h-full bg-yellow-400 rounded-full transition-all duration-150"
                :style="{ width: `${downloadProgressPercent}%` }"
              ></div>
              <div v-else class="h-full w-1/2 bg-yellow-400/80 rounded-full animate-pulse mx-auto"></div>
            </div>
            <p v-if="formattedDownloadProgress" class="text-xs font-mono text-gray-300">
              {{ formattedDownloadProgress }}
            </p>
          </template>
        </div>
      </div>

      <button type="button" aria-label="Previous page" class="w-24 max-w-24 h-full hidden sm:flex items-center overflow-x-hidden justify-center opacity-50 hover:opacity-100">
        <span v-if="hasPrev" class="material-symbols text-6xl" @mousedown.prevent @click="prev">chevron_left</span>
      </button>
      <div id="frame" ref="frame" class="w-full h-full flex items-center justify-center">
        <div id="viewer" ref="viewer"></div>
      </div>
      <button type="button" aria-label="Next page" class="w-24 max-w-24 h-full hidden sm:flex items-center overflow-x-hidden justify-center opacity-50 hover:opacity-100">
        <span v-if="hasNext" class="material-symbols text-6xl" @mousedown.prevent @click="next">chevron_right</span>
      </button>
    </div>

    <!-- Floating Text Selection Highlight Toolbar -->
    <div
      v-if="pendingSelection"
      class="fixed left-1/2 -translate-x-1/2 z-40 px-3 py-2 rounded-full bg-black/90 text-white border border-white/20 shadow-xl flex items-center gap-2 text-xs"
      :style="{ bottom: hasReadAlongBar ? `${(readAlongBarHeight || 64) + 16}px` : '24px' }"
    >
      <span class="text-gray-300 hidden sm:inline">Highlight:</span>
      <button
        v-for="swatch in userHighlightSwatches"
        :key="swatch.id"
        type="button"
        :aria-label="`Highlight text ${swatch.label}`"
        :title="`Highlight ${swatch.label}`"
        class="w-6 h-6 rounded-full border-2 border-white/50 hover:scale-110 transition-transform cursor-pointer"
        :style="{ backgroundColor: swatch.hex }"
        @click="applyUserHighlight(swatch.id)"
      ></button>
      <button
        v-if="pendingSelection.cue && hasReadAlongBar"
        type="button"
        aria-label="Play from here"
        title="Play from here"
        class="px-2 py-1 rounded bg-white/10 hover:bg-white/20 cursor-pointer flex items-center gap-1"
        @click="playFromPendingSelection"
      >
        <span class="material-symbols fill text-sm">play_arrow</span>
        <span class="hidden sm:inline">Play from here</span>
      </button>
      <button
        type="button"
        aria-label="Copy selected text"
        title="Copy text"
        class="px-2 py-1 rounded bg-white/10 hover:bg-white/20 cursor-pointer flex items-center gap-1"
        @click="copyPendingSelection"
      >
        <span class="material-symbols text-sm">content_copy</span>
      </button>
      <button
        type="button"
        aria-label="Dismiss selection toolbar"
        class="p-1 rounded hover:bg-white/10 text-gray-300 cursor-pointer"
        @click="dismissPendingSelection"
      >
        <span class="material-symbols text-base">close</span>
      </button>
    </div>

    <!-- Audio Chapter Picker Popover -->
    <div
      v-if="showChapterPicker && audioChapters.length"
      class="fixed left-1/2 -translate-x-1/2 z-40 w-80 sm:w-96 max-h-72 overflow-y-auto rounded-lg bg-bg text-white border border-white/20 shadow-2xl p-2"
      :style="{ bottom: `${(readAlongBarHeight || 64) + 12}px` }"
    >
      <div class="flex items-center justify-between px-2 py-1.5 border-b border-white/10 mb-1">
        <span class="text-xs font-semibold uppercase tracking-wide text-gray-300">{{ $strings.LabelEpub3Chapters }} ({{ audioChapters.length }})</span>
        <button type="button" aria-label="Close chapter list" class="p-0.5 hover:text-white text-gray-400 cursor-pointer" @click="showChapterPicker = false">
          <span class="material-symbols text-lg">close</span>
        </button>
      </div>
      <div class="space-y-0.5">
        <button
          v-for="(ch, idx) in audioChapters"
          :key="`aud-ch-${idx}`"
          type="button"
          class="w-full text-left px-2.5 py-1.5 rounded text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors"
          :class="currentAudioChapterIndex === idx ? 'bg-white/15 text-yellow-300 font-semibold' : 'hover:bg-white/10 text-gray-200'"
          @click="jumpToAudioChapter(ch)"
        >
          <span class="truncate">{{ ch.title }}</span>
          <span class="font-mono text-[11px] text-gray-400 shrink-0">{{ formatTime(ch.start) }}</span>
        </button>
      </div>
    </div>

    <!-- Playback Speed Popover -->
    <div
      v-if="showSpeedMenu && activeAudioSource === 'embedded'"
      class="fixed right-4 sm:right-8 z-40 w-64 rounded-lg bg-bg text-white border border-white/20 shadow-2xl p-3"
      :style="{ bottom: `${(readAlongBarHeight || 64) + 12}px` }"
    >
      <div class="flex items-center justify-between pb-2 mb-2 border-b border-white/10">
        <span class="text-xs font-semibold uppercase tracking-wide text-gray-300">Playback Speed</span>
        <button type="button" aria-label="Close speed menu" class="p-0.5 hover:text-white text-gray-400 cursor-pointer" @click="showSpeedMenu = false">
          <span class="material-symbols text-lg">close</span>
        </button>
      </div>
      <div class="flex flex-wrap gap-1.5 mb-3">
        <button
          v-for="speed in parsedSpeedPresets"
          :key="`spd-${speed}`"
          type="button"
          class="px-2.5 py-1 rounded text-xs font-mono border cursor-pointer"
          :class="Math.abs(embeddedPlaybackRate - speed) < 0.001 ? 'bg-info border-info text-white font-semibold' : 'bg-white/5 border-white/15 hover:bg-white/15 text-gray-200'"
          @click="setEmbeddedPlaybackRate(speed)"
        >
          {{ speed }}x
        </button>
      </div>
      <div class="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
        <button type="button" aria-label="Decrease playback speed" class="px-2 py-1 rounded bg-white/10 hover:bg-white/20 font-mono text-xs cursor-pointer" @click="nudgeEmbeddedSpeed(-0.05)">-0.05</button>
        <span class="font-mono text-sm font-semibold text-white">{{ embeddedPlaybackRate }}x</span>
        <button type="button" aria-label="Increase playback speed" class="px-2 py-1 rounded bg-white/10 hover:bg-white/20 font-mono text-xs cursor-pointer" @click="nudgeEmbeddedSpeed(0.05)">+0.05</button>
      </div>
    </div>

    <!-- EPUB3 Read-Along Sync Control Bar -->
    <div
      v-if="hasReadAlongBar"
      ref="readAlongBar"
      class="w-full px-3 sm:px-5 md:px-6 py-2 md:py-2.5 border-t border-white/15 bg-primary text-white z-20"
    >
      <div class="w-full max-w-6xl mx-auto flex flex-col gap-2 md:grid md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-center md:gap-5">
        <!-- Timeline / Sync Status (Top row on mobile, Center column on desktop) -->
        <div v-if="activeAudioSource === 'embedded'" class="order-1 md:order-2 w-full min-w-0 flex flex-col gap-1">
          <div class="flex items-center gap-2 sm:gap-2.5">
            <span class="text-[11px] sm:text-xs font-mono text-gray-300 w-10 sm:w-12 text-right shrink-0">{{ formatTime(displayedTimelineTime) }}</span>
            <div class="relative flex-1 flex items-center">
              <input
                type="range"
                min="0"
                :max="timelineDuration || 1"
                step="0.1"
                :value="displayedTimelineTime"
                class="w-full accent-yellow-400 cursor-pointer relative z-10 h-1.5"
                :aria-label="useChapterTrack ? 'Chapter timeline' : 'Read-along timeline'"
                @mousedown="isScrubbing = true"
                @touchstart="isScrubbing = true"
                @input="onScrubPreview($event.target.value)"
                @change="onScrubCommit($event.target.value)"
                @mouseup="isScrubbing = false"
                @touchend="isScrubbing = false"
              />
              <!-- Subtle chapter tick marks (total book mode only) -->
              <div v-if="!useChapterTrack && audioChapters.length > 1 && embeddedTotalDuration > 0" class="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-2 z-0">
                <span
                  v-for="(ch, idx) in audioChapters"
                  :key="`tick-${idx}`"
                  class="absolute top-0 w-0.5 h-2 bg-white/40"
                  :style="{ left: `${Math.min(100, Math.max(0, (ch.start / embeddedTotalDuration) * 100))}%` }"
                ></span>
              </div>
            </div>
            <span class="text-[11px] sm:text-xs font-mono text-gray-300 w-10 sm:w-12 shrink-0">{{ formatTime(timelineDuration) }}</span>
          </div>
          <div v-if="audioChapters.length" class="flex justify-center">
            <button
              type="button"
              class="text-[11px] sm:text-xs text-gray-200 hover:text-yellow-300 flex items-center gap-1 max-w-full truncate cursor-pointer px-1.5 py-0.5 rounded hover:bg-white/5"
              @click="onTransportClick($event, () => { showChapterPicker = !showChapterPicker })"
            >
              <span class="material-symbols text-xs sm:text-sm shrink-0">list</span>
              <span class="truncate">{{ currentAudioChapterTitle }}</span>
              <span class="material-symbols text-xs shrink-0">{{ showChapterPicker ? 'expand_more' : 'expand_less' }}</span>
            </button>
          </div>
        </div>

        <div v-else class="order-1 md:order-2 w-full min-w-0 flex flex-wrap items-center justify-center gap-2 text-xs">
          <button
            v-if="audioChapters.length"
            type="button"
            class="px-2.5 py-1 rounded bg-bg hover:bg-white/10 border border-white/15 text-gray-100 flex items-center gap-1 max-w-[240px] cursor-pointer"
            @click="onTransportClick($event, () => { showChapterPicker = !showChapterPicker })"
          >
            <span class="material-symbols text-sm text-yellow-400 shrink-0">list</span>
            <span class="truncate">{{ currentAudioChapterTitle }}</span>
            <span class="material-symbols text-xs shrink-0">{{ showChapterPicker ? 'expand_more' : 'expand_less' }}</span>
          </button>
          <span v-else class="px-2.5 py-1 rounded bg-bg border border-white/15 text-gray-200 flex items-center gap-1">
            <span class="material-symbols text-sm text-yellow-400">headphones</span>
            Synced with Audiobook
          </span>
          <div class="flex items-center gap-1 bg-white/5 rounded px-2 py-1 border border-white/10">
            <span class="text-gray-300">Offset:</span>
            <button type="button" aria-label="Decrease sync offset by 0.5 seconds" class="px-1 hover:text-yellow-300 cursor-pointer font-mono" title="Shift highlight -0.5s" @click="onTransportClick($event, () => nudgeOffset(-0.5))">-0.5s</button>
            <span class="font-mono text-white min-w-[44px] text-center">{{ formattedOffset }}</span>
            <button type="button" aria-label="Increase sync offset by 0.5 seconds" class="px-1 hover:text-yellow-300 cursor-pointer font-mono" title="Shift highlight +0.5s" @click="onTransportClick($event, () => nudgeOffset(0.5))">+0.5s</button>
            <button
              v-if="offsetDirty && userCanUpdate"
              type="button"
              aria-label="Save sync offset"
              class="ml-1 px-2 py-0.5 rounded bg-accent hover:bg-accent/90 text-primary font-semibold text-[11px] cursor-pointer"
              @click="onTransportClick($event, saveOffsetToServer)"
            >
              Save
            </button>
          </div>
        </div>

        <!-- Controls Wrapper: on mobile splits transport + utilities cleanly in one row; on desktop uses display:contents so they sit in grid cols 1 & 3 -->
        <div class="order-2 md:contents flex items-center justify-between gap-2">
          <!-- Playback & Chapter/Sentence transport controls (Left column on desktop) -->
          <div class="md:order-1 flex items-center gap-0.5 sm:gap-1 md:gap-1.5">
            <button
              v-if="audioChapters.length > 1"
              type="button"
              :aria-label="$strings.LabelEpub3PrevChapter"
              :title="$strings.LabelEpub3PrevChapter"
              class="p-1.5 rounded-full text-gray-200 hover:text-white hover:bg-white/10 cursor-pointer flex items-center"
              @click="onTransportClick($event, jumpPrevChapter)"
            >
              <span class="material-symbols text-xl md:text-2xl">first_page</span>
            </button>

            <button
              type="button"
              aria-label="Previous sentence"
              title="Previous sentence"
              class="hidden sm:flex p-1.5 rounded-full text-gray-200 hover:text-white hover:bg-white/10 cursor-pointer items-center"
              @click="onTransportClick($event, jumpPrevCue)"
            >
              <span class="material-symbols text-xl md:text-2xl">skip_previous</span>
            </button>

            <button
              type="button"
              aria-label="Jump backward 10 seconds"
              title="Back 10s"
              class="p-1.5 rounded-full text-gray-200 hover:text-white hover:bg-white/10 cursor-pointer flex items-center"
              @click="onTransportClick($event, () => seekRelative(-10))"
            >
              <span class="material-symbols text-xl md:text-2xl">replay_10</span>
            </button>

            <button
              type="button"
              class="w-9 h-9 md:w-10 md:h-10 rounded-full bg-accent hover:bg-accent/90 text-primary shadow-sm flex items-center justify-center cursor-pointer mx-1 shrink-0 transition-transform active:scale-95"
              :aria-label="isReadAlongPlaying ? 'Pause Read-Along' : 'Play Read-Along'"
              @click="onTransportClick($event, toggleReadAlongPlay)"
            >
              <span v-if="loadingEmbeddedTrack" class="material-symbols text-xl md:text-2xl animate-spin">progress_activity</span>
              <span v-else class="material-symbols fill text-2xl md:text-[26px]">{{ isReadAlongPlaying ? 'pause' : 'play_arrow' }}</span>
            </button>

            <button
              type="button"
              aria-label="Jump forward 10 seconds"
              title="Forward 10s"
              class="p-1.5 rounded-full text-gray-200 hover:text-white hover:bg-white/10 cursor-pointer flex items-center"
              @click="onTransportClick($event, () => seekRelative(10))"
            >
              <span class="material-symbols text-xl md:text-2xl">forward_10</span>
            </button>

            <button
              type="button"
              aria-label="Next sentence"
              title="Next sentence"
              class="hidden sm:flex p-1.5 rounded-full text-gray-200 hover:text-white hover:bg-white/10 cursor-pointer items-center"
              @click="onTransportClick($event, jumpNextCue)"
            >
              <span class="material-symbols text-xl md:text-2xl">skip_next</span>
            </button>

            <button
              v-if="audioChapters.length > 1"
              type="button"
              :aria-label="$strings.LabelEpub3NextChapter"
              :title="$strings.LabelEpub3NextChapter"
              class="p-1.5 rounded-full text-gray-200 hover:text-white hover:bg-white/10 cursor-pointer flex items-center"
              @click="onTransportClick($event, jumpNextChapter)"
            >
              <span class="material-symbols text-xl md:text-2xl">last_page</span>
            </button>
          </div>

          <!-- Utility buttons: Speed, Highlight Spoken Toggle, Auto-follow, Audio Source switcher (Right column on desktop) -->
          <div class="md:order-3 flex items-center gap-1.5 text-xs shrink-0">
            <button
              v-if="activeAudioSource === 'embedded'"
              type="button"
              aria-label="Playback speed menu"
              :aria-expanded="String(showSpeedMenu)"
              class="h-8 px-2 sm:px-2.5 rounded border font-mono cursor-pointer flex items-center justify-center"
              :class="showSpeedMenu ? 'bg-info/40 border-info text-white' : 'bg-white/10 border-white/15 hover:bg-white/20 text-gray-100'"
              title="Playback speed"
              @click="onTransportClick($event, toggleSpeedMenu)"
            >
              <span>{{ embeddedPlaybackRate }}x</span>
            </button>

            <button
              type="button"
              :aria-label="$strings.LabelEpub3HighlightSpoken"
              :aria-pressed="String(highlightSpokenEnabled)"
              class="h-8 px-2 sm:px-2.5 rounded border flex items-center justify-center gap-1 cursor-pointer"
              :class="highlightSpokenEnabled ? 'bg-yellow-400/20 border-yellow-400/60 text-yellow-200' : 'bg-white/5 border-white/15 text-gray-400 hover:text-gray-200'"
              :title="$strings.LabelEpub3HighlightSpoken"
              @click="onTransportClick($event, toggleHighlightSpoken)"
            >
              <span class="material-symbols text-base">border_color</span>
              <span class="hidden xl:inline">Highlight</span>
            </button>

            <button
              type="button"
              :aria-label="$strings.LabelEpub3AutoFollow"
              :aria-pressed="String(autoFollow)"
              class="h-8 px-2 sm:px-2.5 rounded border flex items-center justify-center gap-1 cursor-pointer"
              :class="autoFollow ? 'bg-info/30 border-info/60 text-white' : 'bg-white/5 border-white/15 text-gray-400 hover:text-gray-200'"
              :title="$strings.LabelEpub3AutoFollow"
              @click="onTransportClick($event, () => { autoFollow = !autoFollow })"
            >
              <span class="material-symbols text-base">{{ autoFollow ? 'sync' : 'sync_disabled' }}</span>
              <span class="hidden xl:inline">{{ $strings.LabelEpub3AutoFollow }}</span>
            </button>

            <button
              v-if="canSwitchAudioSource"
              type="button"
              aria-label="Switch audio source"
              class="h-8 px-2 sm:px-2.5 rounded bg-white/10 hover:bg-white/20 border border-white/15 flex items-center justify-center gap-1 cursor-pointer text-gray-100"
              title="Switch audio source between EPUB3 embedded audio and existing audiobook"
              @click="onTransportClick($event, toggleAudioSource)"
            >
              <span class="material-symbols text-base">swap_horiz</span>
              <span class="hidden lg:inline">{{ activeAudioSource === 'embedded' ? 'EPUB3 Audio' : 'Audiobook' }}</span>
            </button>
          </div>
        </div>
      </div>

      <audio
        ref="epub3Audio"
        class="hidden"
        preload="metadata"
        @timeupdate="onEmbeddedTimeUpdate"
        @ended="onEmbeddedTrackEnded"
        @play="onEmbeddedPlay"
        @pause="onEmbeddedPause"
        @error="onEmbeddedAudioError"
      />
    </div>
  </div>
</template>

<script>
import ePub from 'epubjs'
import Epub3OverlaySync, { normalizeHref } from '@/players/Epub3OverlaySync'

const DEFAULT_SPEED_PRESETS = [1, 1.2, 1.25, 1.5]

const USER_HIGHLIGHT_SWATCHES = [
  { id: 'yellow', label: 'Yellow', hex: '#facc15', fill: 'rgba(250, 204, 21, 0.38)' },
  { id: 'blue', label: 'Blue', hex: '#38bdf8', fill: 'rgba(56, 189, 248, 0.35)' },
  { id: 'green', label: 'Green', hex: '#4ade80', fill: 'rgba(74, 222, 128, 0.35)' },
  { id: 'orange', label: 'Orange', hex: '#fb923c', fill: 'rgba(251, 146, 60, 0.35)' }
]

/**
 * @typedef {object} EpubReader
 * @property {ePub.Book} book
 * @property {ePub.Rendition} rendition
 */
export default {
  props: {
    libraryItem: {
      type: Object,
      default: () => {}
    },
    playerOpen: Boolean,
    keepProgress: Boolean,
    fileId: String,
    readAlong: Boolean,
    useEpub3Endpoint: Boolean
  },
  data() {
    return {
      windowWidth: 0,
      windowHeight: 0,
      readAlongBarHeight: 0,
      isDestroyed: false,
      initSeq: 0,
      isLoadingBook: true,
      loadStatusText: 'Preparing book...',
      downloadLoadedBytes: 0,
      downloadTotalBytes: 0,
      downloadProgressPercent: null,
      loadError: null,
      /** @type {ePub.Book} */
      book: null,
      /** @type {ePub.Rendition} */
      rendition: null,
      chapters: [],
      ereaderSettings: {
        theme: 'dark',
        font: 'serif',
        fontScale: 100,
        lineSpacing: 115,
        spread: 'auto',
        textStroke: 0,
        readAlongHighlight: true,
        readAlongHighlightColor: 'yellow',
        readAlongChapterTrack: false,
        readAlongSpeedPresets: '1, 1.2, 1.25, 1.5'
      },

      // User passage highlights
      userHighlightSwatches: USER_HIGHLIGHT_SWATCHES,
      userHighlights: [],
      pendingSelection: null, // { cfiRange, text, contents }

      // EPUB3 Media Overlays state
      epub3Manifest: null,
      /** @type {Epub3OverlaySync|null} */
      overlaySync: null,
      activeAudioSource: null, // 'embedded' | 'audiobook' | null
      activeCue: null,
      highlightedEl: null,
      autoFollow: true,
      showChapterPicker: false,
      showSpeedMenu: false,
      isNavigatingToCue: false,
      pendingNavCue: null,
      suppressRelocated: false,
      relocatedDebounceTimer: null,
      localAudioOffset: 0,
      offsetDirty: false,

      // Embedded EPUB3 audio state (streamed natively with HTTP 206 Range requests)
      embeddedTrackIndex: -1,
      embeddedPlaying: false,
      embeddedCurrentTime: 0,
      scrubPreviewTime: 0,
      isScrubbing: false,
      isSwitchingTrack: false,
      embeddedSeekSeq: 0,
      embeddedPlaybackRate: 1,
      loadingEmbeddedTrack: false,
      hasPlayedEmbedded: false,
      lastProgressSyncTs: 0,

      // Embedded Read-Along PlaybackSession tracking (synced via POST /api/session/local)
      readAlongSessionId: null,
      readAlongSessionStartTime: 0,
      readAlongSessionStartedAt: 0,
      readAlongSessionDate: null,
      readAlongTimeListening: 0,
      readAlongLastTickAt: 0,
      readAlongLastSyncedTimeListening: 0,

      // Audiobook sync polling timer & iframe listener cleanup
      audiobookPollTimer: null,
      lastAudiobookTime: 0,
      iframeClickHandlers: new Map()
    }
  },
  watch: {
    playerOpen() {
      this.$nextTick(() => this.resize())
    },
    hasReadAlongBar() {
      this.$nextTick(() => this.resize())
    },
    isStreamingThisItem(streaming) {
      if (streaming && this.overlaySync && this.activeAudioSource === 'audiobook') {
        this.startAudiobookPoll()
      } else if (!streaming) {
        this.stopAudiobookPoll()
      }
    }
  },
  computed: {
    /** @returns {string} */
    libraryItemId() {
      return this.libraryItem?.id
    },
    userToken() {
      return this.$store.getters['user/getToken']
    },
    userCanUpdate() {
      return this.$store.getters['user/getUserCanUpdate']
    },
    allowScriptedContent() {
      return this.$store.getters['libraries/getLibraryEpubsAllowScriptedContent']
    },
    hasPrev() {
      return !this.rendition?.location?.atStart
    },
    hasNext() {
      return !this.rendition?.location?.atEnd
    },
    userMediaProgress() {
      if (!this.libraryItemId) return
      return this.$store.getters['user/getUserMediaProgress'](this.libraryItemId)
    },
    savedEbookLocation() {
      if (!this.keepProgress) return null
      if (!this.userMediaProgress?.ebookLocation) return null
      if (!String(this.userMediaProgress.ebookLocation).startsWith('epubcfi')) return null
      return this.userMediaProgress.ebookLocation
    },
    localStorageLocationsKey() {
      return `ebookLocations-${this.libraryItemId}`
    },
    localStorageHighlightsKey() {
      return `epubHighlights-${this.libraryItemId}`
    },
    highlightSpokenEnabled() {
      return this.ereaderSettings.readAlongHighlight !== false
    },
    hasReadAlongBar() {
      return !!(this.overlaySync && this.overlaySync.hasCues && this.activeAudioSource)
    },
    canSwitchAudioSource() {
      return !!(this.epub3Manifest?.hasEmbeddedAudio && this.epub3Manifest?.hasAudiobookAudio)
    },
    isStreamingThisItem() {
      return this.$store.state.streamLibraryItem?.id === this.libraryItemId
    },
    isAudiobookPlaying() {
      return this.isStreamingThisItem && !!this.$store.state.streamIsPlaying
    },
    isReadAlongPlaying() {
      if (this.activeAudioSource === 'embedded') return this.embeddedPlaying
      if (this.activeAudioSource === 'audiobook') return this.isAudiobookPlaying
      return false
    },
    displayedEmbeddedTime() {
      return this.isScrubbing ? this.scrubPreviewTime : this.embeddedCurrentTime
    },
    embeddedTotalDuration() {
      return this.overlaySync?.totalDuration || 0
    },
    useChapterTrack() {
      return !!this.ereaderSettings.readAlongChapterTrack && !!this.currentAudioChapterInfo?.chapter
    },
    timelineChapterStart() {
      if (!this.useChapterTrack) return 0
      return Number(this.currentAudioChapterInfo.chapter.start) || 0
    },
    timelineDuration() {
      if (!this.useChapterTrack) return this.embeddedTotalDuration || 0
      const ch = this.currentAudioChapterInfo.chapter
      const start = Number(ch.start) || 0
      const nextCh = this.audioChapters[this.currentAudioChapterInfo.index + 1]
      const end = Number(ch.end) > start ? Number(ch.end) : nextCh ? Number(nextCh.start) : this.embeddedTotalDuration
      return Math.max(0.1, (end || start) - start)
    },
    displayedTimelineTime() {
      const globalTime = this.displayedEmbeddedTime
      if (!this.useChapterTrack) return globalTime
      return Math.max(0, Math.min(this.timelineDuration, globalTime - this.timelineChapterStart))
    },
    parsedSpeedPresets() {
      const raw = this.ereaderSettings.readAlongSpeedPresets
      if (typeof raw === 'string' && raw.trim()) {
        const parsed = raw
          .split(',')
          .map((v) => Number(v.trim()))
          .filter((n) => Number.isFinite(n) && n >= 0.5 && n <= 3)
          .map((n) => Number(n.toFixed(2)))
        if (parsed.length) {
          return Array.from(new Set(parsed)).sort((a, b) => a - b)
        }
      }
      return DEFAULT_SPEED_PRESETS
    },
    audioChapters() {
      if (!this.overlaySync) return []
      // In audiobook mode, prefer audiobook chapters if available, else SMIL chapters enriched with EPUB ToC titles
      if (this.activeAudioSource === 'audiobook' && Array.isArray(this.epub3Manifest?.audiobookChapters) && this.epub3Manifest.audiobookChapters.length) {
        return this.epub3Manifest.audiobookChapters.map((ch, idx) => ({
          index: idx,
          title: ch.title || `Chapter ${idx + 1}`,
          start: Number(ch.start) || 0,
          end: Number(ch.end) || 0,
          isAudiobookChapter: true
        }))
      }
      return this.overlaySync.getChaptersWithTitles(this.chapters)
    },
    currentPlaybackTime() {
      return this.activeAudioSource === 'audiobook' ? this.lastAudiobookTime : this.embeddedCurrentTime
    },
    currentAudioChapterInfo() {
      if (!this.overlaySync || !this.audioChapters.length) return null
      const applyOffset = this.activeAudioSource === 'audiobook' && !this.audioChapters[0]?.isAudiobookChapter
      return this.overlaySync.findChapterAtTime(this.currentPlaybackTime, this.audioChapters, applyOffset)
    },
    currentAudioChapterIndex() {
      return this.currentAudioChapterInfo?.index ?? -1
    },
    currentAudioChapterTitle() {
      if (this.currentAudioChapterInfo?.chapter?.title) {
        return this.currentAudioChapterInfo.chapter.title
      }
      return this.audioChapters[0]?.title || this.$strings.LabelEpub3Chapters
    },
    formattedOffset() {
      const n = Number(this.localAudioOffset) || 0
      return `${n >= 0 ? '+' : ''}${n.toFixed(1)}s`
    },
    readerWidth() {
      if (this.windowWidth < 640) return this.windowWidth
      return this.windowWidth - 200
    },
    readerHeight() {
      let h = this.windowHeight
      if (h >= 400 && this.playerOpen) {
        h -= 164
      }
      h -= 64 + (this.hasReadAlongBar ? this.readAlongBarHeight || 64 : 0)
      return Math.max(200, h)
    },
    ebookUrl() {
      if (this.fileId) {
        return `/api/items/${this.libraryItemId}/ebook/${this.fileId}`
      }
      if (this.useEpub3Endpoint) {
        return `/api/items/${this.libraryItemId}/epub3`
      }
      return `/api/items/${this.libraryItemId}/ebook`
    },
    formattedDownloadProgress() {
      if (this.downloadTotalBytes > 0 && this.downloadProgressPercent !== null) {
        return `${this.formatBytes(this.downloadLoadedBytes)} / ${this.formatBytes(this.downloadTotalBytes)} (${this.downloadProgressPercent}%)`
      }
      if (this.downloadLoadedBytes > 0) {
        return `${this.formatBytes(this.downloadLoadedBytes)} downloaded`
      }
      return ''
    },
    manifestSourceQuery() {
      return this.useEpub3Endpoint ? 'linked' : 'ebook'
    },
    spokenHighlightStyle() {
      if (!this.highlightSpokenEnabled) return null
      const theme = this.ereaderSettings.theme
      const isDark = theme === 'dark'
      const color = this.ereaderSettings.readAlongHighlightColor || 'yellow'

      if (color === 'underline') {
        const lineColor = isDark ? '#facc15' : '#ca8a04'
        return {
          'text-decoration': `underline solid ${lineColor} 2px!important`,
          'text-underline-offset': '3px!important'
        }
      }

      const palette = {
        yellow: isDark ? 'rgba(250, 204, 21, 0.30)' : 'rgba(250, 204, 21, 0.45)',
        blue: isDark ? 'rgba(56, 189, 248, 0.30)' : 'rgba(56, 189, 248, 0.32)',
        green: isDark ? 'rgba(74, 222, 128, 0.28)' : 'rgba(74, 222, 128, 0.35)',
        orange: isDark ? 'rgba(251, 146, 60, 0.30)' : 'rgba(251, 146, 60, 0.36)'
      }
      return {
        'background-color': `${palette[color] || palette.yellow}!important`,
        'border-radius': '3px'
      }
    },
    themeRules() {
      const theme = this.ereaderSettings.theme
      const isDark = theme === 'dark'
      const isSepia = theme === 'sepia'

      const fontColor = isDark ? '#fff' : isSepia ? '#5b4636' : '#000'
      const backgroundColor = isDark ? 'rgb(35 35 35)' : isSepia ? 'rgb(244, 236, 216)' : 'rgb(255, 255, 255)'

      const lineSpacing = this.ereaderSettings.lineSpacing / 100
      const fontScale = this.ereaderSettings.fontScale / 100
      const textStroke = this.ereaderSettings.textStroke / 100

      const rules = {
        '*': {
          color: `${fontColor}!important`,
          'background-color': `${backgroundColor}!important`,
          'line-height': `${lineSpacing * fontScale}rem!important`,
          '-webkit-text-stroke': `${textStroke}px ${fontColor}!important`
        },
        a: {
          color: `${fontColor}!important`
        }
      }

      if (this.spokenHighlightStyle) {
        rules['.abs-epub3-active, .abs-epub3-active *'] = this.spokenHighlightStyle
        const customClass = this.overlaySync?.activeClass
        if (customClass && customClass !== 'abs-epub3-active') {
          rules[`.${customClass}, .${customClass} *`] = this.spokenHighlightStyle
        }
      }

      return rules
    }
  },
  methods: {
    onTransportClick(event, fn) {
      if (event?.currentTarget?.blur) {
        event.currentTarget.blur()
      }
      if (typeof fn === 'function') fn()
    },
    formatTime(seconds) {
      const s = Math.max(0, Math.floor(Number(seconds) || 0))
      const hrs = Math.floor(s / 3600)
      const mins = Math.floor((s % 3600) / 60)
      const secs = s % 60
      const pad = (v) => String(v).padStart(2, '0')
      return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`
    },
    formatBytes(bytes) {
      const n = Number(bytes) || 0
      if (n < 1024) return `${n} B`
      if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
      return `${(n / (1024 * 1024)).toFixed(1)} MB`
    },
    retryInitEpub() {
      for (const view of Array.from(this.iframeClickHandlers.keys())) {
        this.detachIframeClickHandler(view)
      }
      if (this.rendition) {
        try {
          this.rendition.destroy()
        } catch {}
        this.rendition = null
      }
      if (this.book) {
        try {
          this.book.destroy()
        } catch {}
        this.book = null
      }
      this.initEpub()
    },
    updateSettings(settings) {
      this.ereaderSettings = {
        ...this.ereaderSettings,
        ...settings
      }
      if (!this.rendition) return

      this.applyTheme()
      if (!this.highlightSpokenEnabled) {
        this.clearCurrentHighlight()
      } else if (this.activeCue) {
        this.highlightCue(this.activeCue, { scrollIfNeeded: false })
      }

      const fontScale = settings.fontScale || 100
      this.rendition.themes.fontSize(`${fontScale}%`)
      this.rendition.themes.font(settings.font)
      this.rendition.spread(settings.spread || 'auto')
    },
    toggleHighlightSpoken() {
      const next = !this.highlightSpokenEnabled
      this.$set(this.ereaderSettings, 'readAlongHighlight', next)
      try {
        const stored = JSON.parse(localStorage.getItem('ereaderSettings') || '{}')
        stored.readAlongHighlight = next
        localStorage.setItem('ereaderSettings', JSON.stringify(stored))
      } catch {}
      this.applyTheme()
      if (!next) {
        this.clearCurrentHighlight()
      } else if (this.activeCue) {
        this.highlightCue(this.activeCue, { scrollIfNeeded: false })
      }
    },
    prev() {
      if (!this.rendition?.manager) return
      return this.rendition?.prev()
    },
    next() {
      if (!this.rendition?.manager) return
      return this.rendition?.next()
    },
    goToChapter(href) {
      if (!this.rendition?.manager) return
      this.showChapterPicker = false
      const res = this.rendition?.display(href)
      // Also sync Read-Along audio when user picks a chapter from the ToC drawer
      if (this.overlaySync && this.activeAudioSource && href && !String(href).startsWith('epubcfi')) {
        const sectionCue = this.overlaySync.findFirstCueForSection(href)
        if (sectionCue) {
          const isAudiobook = this.activeAudioSource === 'audiobook'
          const targetTime = this.overlaySync.getAudioTimeForCue(sectionCue, isAudiobook)
          if (isAudiobook && this.isStreamingThisItem) {
            this.$eventBus.$emit('playback-seek', targetTime)
          } else if (this.activeAudioSource === 'embedded') {
            this.seekEmbeddedToGlobalTime(targetTime, this.embeddedPlaying)
          }
        }
      }
      return res
    },

    // =====================================================
    // User Passage Highlights (Persistent per-book in localStorage)
    // =====================================================

    loadUserHighlights() {
      if (!this.libraryItemId) return
      try {
        const raw = localStorage.getItem(this.localStorageHighlightsKey)
        const parsed = raw ? JSON.parse(raw) : []
        this.userHighlights = Array.isArray(parsed) ? parsed : []
      } catch {
        this.userHighlights = []
      }
      this.$emit('highlights-updated', this.userHighlights)
      this.renderAllUserHighlights()
    },

    saveUserHighlights() {
      if (!this.libraryItemId) return
      try {
        localStorage.setItem(this.localStorageHighlightsKey, JSON.stringify(this.userHighlights))
      } catch (error) {
        console.warn('[EpubReader] Failed to persist user highlights', error)
      }
      this.$emit('highlights-updated', this.userHighlights)
    },

    renderUserHighlightAnnotation(hl) {
      if (!this.rendition?.annotations || !hl?.cfiRange) return
      const swatch = USER_HIGHLIGHT_SWATCHES.find((s) => s.id === hl.color) || USER_HIGHLIGHT_SWATCHES[0]
      try {
        this.rendition.annotations.remove(hl.cfiRange, 'highlight')
      } catch {}
      try {
        this.rendition.annotations.highlight(
          hl.cfiRange,
          { id: hl.id },
          () => {
            this.$store.commit('globals/setConfirmPrompt', {
              message: `Remove this highlight? ("${hl.text.slice(0, 80)}${hl.text.length > 80 ? '...' : ''}")`,
              callback: (confirmed) => {
                if (confirmed) this.removeUserHighlight(hl.id)
              },
              type: 'yesNo'
            })
          },
          'abs-user-highlight',
          {
            fill: swatch.fill,
            'fill-opacity': '0.45',
            'mix-blend-mode': 'multiply'
          }
        )
      } catch (error) {
        console.warn('[EpubReader] Failed to render highlight annotation', error)
      }
    },

    renderAllUserHighlights() {
      for (const hl of this.userHighlights) {
        this.renderUserHighlightAnnotation(hl)
      }
    },

    onTextSelected(cfiRange, contents) {
      if (!cfiRange || this.isDestroyed) return
      try {
        const selection = contents?.window?.getSelection?.()
        const text = selection ? selection.toString().trim() : ''
        if (!text) return
        const cue = this.findCueForSelection(selection, contents)
        this.pendingSelection = {
          cfiRange,
          text: text.slice(0, 500),
          contents,
          cue
        }
      } catch {}
    },

    playFromPendingSelection() {
      const cue = this.pendingSelection?.cue
      this.dismissPendingSelection()
      if (cue) {
        this.seekToCue(cue)
      }
    },

    applyUserHighlight(colorId) {
      if (!this.pendingSelection) return
      const { cfiRange, text, contents } = this.pendingSelection
      const existingIdx = this.userHighlights.findIndex((h) => h.cfiRange === cfiRange)
      const hl = {
        id: existingIdx >= 0 ? this.userHighlights[existingIdx].id : `hl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        cfiRange,
        text,
        color: colorId || 'yellow',
        createdAt: Date.now()
      }
      if (existingIdx >= 0) {
        this.$set(this.userHighlights, existingIdx, hl)
      } else {
        this.userHighlights.unshift(hl)
      }
      this.renderUserHighlightAnnotation(hl)
      this.saveUserHighlights()
      try {
        contents?.window?.getSelection?.()?.removeAllRanges?.()
      } catch {}
      this.pendingSelection = null
    },

    removeUserHighlight(id) {
      const idx = this.userHighlights.findIndex((h) => h.id === id)
      if (idx < 0) return
      const [removed] = this.userHighlights.splice(idx, 1)
      if (removed?.cfiRange && this.rendition?.annotations) {
        try {
          this.rendition.annotations.remove(removed.cfiRange, 'highlight')
        } catch {}
      }
      this.saveUserHighlights()
    },

    async copyPendingSelection() {
      if (!this.pendingSelection?.text) return
      try {
        await navigator.clipboard.writeText(this.pendingSelection.text)
        this.$toast.success('Copied to clipboard')
      } catch {}
      this.dismissPendingSelection()
    },

    dismissPendingSelection() {
      if (this.pendingSelection?.contents) {
        try {
          this.pendingSelection.contents.window?.getSelection?.()?.removeAllRanges?.()
        } catch {}
      }
      this.pendingSelection = null
    },

    // =====================================================
    // Audio Chapter Skipping
    // =====================================================

    jumpToAudioChapter(chapter) {
      if (!chapter || !this.overlaySync) return
      this.showChapterPicker = false
      const isAudiobook = this.activeAudioSource === 'audiobook'

      if (isAudiobook) {
        const targetTime = chapter.isAudiobookChapter
          ? Math.max(0, Number(chapter.start) || 0)
          : Math.max(0, (Number(chapter.start) || 0) - this.localAudioOffset)
        this.lastAudiobookTime = targetTime
        const cue = this.overlaySync.findCueAtTime(targetTime, true)
        if (cue) this.highlightCue(cue, { scrollIfNeeded: true })

        if (this.isStreamingThisItem) {
          this.$eventBus.$emit('playback-seek', targetTime)
        } else {
          this.$eventBus.$emit('play-item', {
            libraryItemId: this.libraryItemId,
            episodeId: null,
            startTime: targetTime,
            queueItems: this.buildAudiobookQueueItems()
          })
        }
      } else if (this.activeAudioSource === 'embedded') {
        const targetTime = Math.max(0, Number(chapter.start) || 0)
        this.seekEmbeddedToGlobalTime(targetTime, this.embeddedPlaying || true)
      }
    },

    jumpNextChapter() {
      if (!this.overlaySync || !this.audioChapters.length) return
      const applyOffset = this.activeAudioSource === 'audiobook' && !this.audioChapters[0]?.isAudiobookChapter
      const nextCh = this.overlaySync.getNextChapter(this.currentPlaybackTime, this.audioChapters, applyOffset)
      if (nextCh) {
        this.jumpToAudioChapter(nextCh)
      }
    },

    jumpPrevChapter() {
      if (!this.overlaySync || !this.audioChapters.length) return
      const applyOffset = this.activeAudioSource === 'audiobook' && !this.audioChapters[0]?.isAudiobookChapter
      const prevCh = this.overlaySync.getPrevChapter(this.currentPlaybackTime, this.audioChapters, applyOffset, 3)
      if (prevCh) {
        this.jumpToAudioChapter(prevCh)
      }
    },

    // =====================================================
    // Search & Keyboard Navigation
    // =====================================================

    findChapterFromPosition(chapters, position) {
      let foundChapter
      for (let i = 0; i < chapters.length; i++) {
        if (position >= chapters[i].start && (!chapters[i + 1] || position < chapters[i + 1].start)) {
          foundChapter = chapters[i]
          if (chapters[i].subitems && chapters[i].subitems.length > 0) {
            return this.findChapterFromPosition(chapters[i].subitems, position, foundChapter)
          }
          break
        }
      }
      return foundChapter
    },
    async searchBook(query) {
      const chapters = structuredClone(await this.chapters)
      const searchResults = await Promise.all(this.book.spine.spineItems.map((item) => item.load(this.book.load.bind(this.book)).then(item.find.bind(item, query)).finally(item.unload.bind(item))))
      const mergedResults = [].concat(...searchResults)

      mergedResults.forEach((chapter) => {
        chapter.start = this.book.locations.percentageFromCfi(chapter.cfi)
        const foundChapter = this.findChapterFromPosition(chapters, chapter.start)
        if (foundChapter) foundChapter.searchResults.push(chapter)
      })

      let filteredResults = chapters.filter(function f(o) {
        if (o.searchResults.length) return true
        if (o.subitems.length) {
          return (o.subitems = o.subitems.filter(f)).length
        }
      })
      return filteredResults
    },
    keyUp(e) {
      const code = e.keyCode || e.which
      if (code === 27) {
        if (this.showSpeedMenu) {
          this.showSpeedMenu = false
          return
        }
        if (this.showChapterPicker) {
          this.showChapterPicker = false
          return
        }
        if (this.pendingSelection) {
          this.dismissPendingSelection()
          return
        }
        this.$emit('close')
        return
      }
      if (code === 32 && this.hasReadAlongBar) {
        e.preventDefault()
        this.toggleReadAlongPlay()
        return
      }
      const rtl = this.book?.package?.metadata?.direction === 'rtl'
      if (code == 37) {
        return rtl ? this.next() : this.prev()
      } else if (code == 39) {
        return rtl ? this.prev() : this.next()
      }
    },
    updateProgress(payload) {
      if (!this.keepProgress || this.isDestroyed) return
      this.$axios.$patch(`/api/me/progress/${this.libraryItemId}`, payload, { progress: false }).catch((error) => {
        console.error('EpubReader.updateProgress failed:', error)
      })
    },
    getAllEbookLocationData() {
      const locations = []
      let totalSize = 0

      for (const key in localStorage) {
        if (!localStorage.hasOwnProperty(key) || !key.startsWith('ebookLocations-')) {
          continue
        }

        try {
          const ebookLocations = JSON.parse(localStorage[key])
          if (!ebookLocations.locations) throw new Error('Invalid locations object')

          ebookLocations.key = key
          ebookLocations.size = (localStorage[key].length + key.length) * 2
          locations.push(ebookLocations)
          totalSize += ebookLocations.size
        } catch (error) {
          console.error('Failed to parse ebook locations', key, error)
          localStorage.removeItem(key)
        }
      }

      locations.sort((a, b) => a.lastAccessed - b.lastAccessed)

      return {
        locations,
        totalSize
      }
    },
    checkSaveLocations(locationString) {
      const maxSizeInBytes = 3000000
      const newLocationsSize = JSON.stringify({ lastAccessed: Date.now(), locations: locationString }).length * 2

      if (newLocationsSize > maxSizeInBytes) {
        console.error('Epub locations are too large to store. Size =', newLocationsSize)
        return
      }

      const ebookLocationsData = this.getAllEbookLocationData()
      let availableSpace = maxSizeInBytes - ebookLocationsData.totalSize

      while (availableSpace < newLocationsSize && ebookLocationsData.locations.length) {
        const oldestLocation = ebookLocationsData.locations.shift()
        availableSpace += oldestLocation.size
        localStorage.removeItem(oldestLocation.key)
      }

      this.saveLocations(locationString)
    },
    saveLocations(locationString) {
      localStorage.setItem(
        this.localStorageLocationsKey,
        JSON.stringify({
          lastAccessed: Date.now(),
          locations: locationString
        })
      )
    },
    loadLocations() {
      const locationsObjString = localStorage.getItem(this.localStorageLocationsKey)
      if (!locationsObjString) return null

      const locationsObject = JSON.parse(locationsObjString)
      if (!locationsObject.locations) {
        localStorage.removeItem(this.localStorageLocationsKey)
        return null
      }

      this.saveLocations(locationsObject.locations)
      return locationsObject.locations
    },
    relocated(location) {
      if (this.suppressRelocated || this.isNavigatingToCue || this.isDestroyed) return
      if (this.savedEbookLocation === location.start.cfi) return

      clearTimeout(this.relocatedDebounceTimer)
      this.relocatedDebounceTimer = setTimeout(() => {
        if (this.isDestroyed || this.suppressRelocated) return
        if (location.end.percentage) {
          this.updateProgress({
            ebookLocation: location.start.cfi,
            ebookProgress: location.end.percentage
          })
        } else {
          this.updateProgress({
            ebookLocation: location.start.cfi
          })
        }
      }, 400)
    },

    // =====================================================
    // EPUB3 Media Overlays (Read-Along) Synchronization
    // =====================================================

    buildTrackStreamUrl(track) {
      const base = this.$config?.routerBasePath || ''
      const sep = track.contentUrl.includes('?') ? '&' : '?'
      const tokenParam = this.userToken ? `${sep}token=${encodeURIComponent(this.userToken)}` : ''
      return `${base}${track.contentUrl}${tokenParam}`
    },

    buildAudiobookQueueItems() {
      const media = this.libraryItem?.media || {}
      const metadata = media.metadata || {}
      return [
        {
          libraryItemId: this.libraryItemId,
          libraryId: this.libraryItem?.libraryId,
          episodeId: null,
          title: metadata.title || '',
          subtitle: (metadata.authors || []).map((a) => a.name).join(', '),
          caption: '',
          duration: media.duration || null,
          coverPath: media.coverPath || null
        }
      ]
    },

    async loadEpub3Manifest() {
      if (this.fileId || !this.libraryItemId) return
      if (!this.$store.getters['user/getUserCanAccessEpub3ReadAlong']) return
      if (this.readAlong) {
        this.suppressRelocated = true
      }
      try {
        const manifest = await this.$axios.$get(`/api/items/${this.libraryItemId}/epub3/manifest?source=${this.manifestSourceQuery}`, { progress: false })
        if (this.isDestroyed) return
        if (!manifest || !manifest.hasMediaOverlays) {
          this.suppressRelocated = false
          return
        }

        this.epub3Manifest = manifest
        this.overlaySync = new Epub3OverlaySync(manifest)

        const savedLocalOffset = localStorage.getItem(`epub3Offset-${this.libraryItemId}`)
        this.localAudioOffset = !this.userCanUpdate && savedLocalOffset !== null ? Number(savedLocalOffset) || 0 : Number(manifest.audioOffset) || 0
        this.overlaySync.setAudioOffset(this.localAudioOffset)

        if (manifest.syncMode === 'audiobook' && manifest.hasAudiobookAudio) {
          this.activeAudioSource = 'audiobook'
        } else if (manifest.syncMode === 'embedded' && manifest.hasEmbeddedAudio) {
          this.activeAudioSource = 'embedded'
        } else if (this.isStreamingThisItem && manifest.hasAudiobookAudio) {
          this.activeAudioSource = 'audiobook'
        } else if (manifest.hasEmbeddedAudio) {
          this.activeAudioSource = 'embedded'
        } else if (manifest.hasAudiobookAudio) {
          this.activeAudioSource = 'audiobook'
        }

        this.applyTheme()

        const savedAudioTime = Number(this.userMediaProgress?.currentTime) || 0
        let resumeTime = savedAudioTime > 0 ? savedAudioTime : 0

        if (resumeTime === 0 && this.rendition?.location?.start?.href) {
          const sectionCue = this.overlaySync.findFirstCueForSection(this.rendition.location.start.href)
          if (sectionCue) {
            resumeTime = this.overlaySync.getAudioTimeForCue(sectionCue, this.activeAudioSource === 'audiobook')
          }
        }

        this.embeddedCurrentTime = resumeTime
        this.lastAudiobookTime = resumeTime

        if (resumeTime > 0 && this.readAlong) {
          const resumeCue = this.overlaySync.findCueAtTime(resumeTime, this.activeAudioSource === 'audiobook')
          if (resumeCue) {
            this.highlightCue(resumeCue, { scrollIfNeeded: true })
          }
        }

        if (this.activeAudioSource === 'audiobook' && this.isStreamingThisItem) {
          this.startAudiobookPoll()
        }

        this.$nextTick(() => {
          this.resize()
          if (this.readAlong && !this.isDestroyed) {
            this.startReadAlongPlayback(resumeTime > 0 ? resumeTime : null)
          }
          setTimeout(() => {
            this.suppressRelocated = false
          }, 600)
        })
      } catch (error) {
        this.suppressRelocated = false
        if (error?.response?.status !== 404) {
          console.warn('[EpubReader] Failed to load EPUB3 manifest', error)
        }
      }
    },

    async startReadAlongPlayback(startTime = null) {
      if (this.isDestroyed || !this.overlaySync || !this.activeAudioSource) return

      if (this.activeAudioSource === 'audiobook') {
        if (!this.isStreamingThisItem) {
          this.$eventBus.$emit('play-item', {
            libraryItemId: this.libraryItemId,
            episodeId: null,
            startTime: startTime !== null && startTime > 0 ? startTime : undefined,
            queueItems: this.buildAudiobookQueueItems()
          })
        } else if (!this.isAudiobookPlaying) {
          this.$eventBus.$emit('play-item', {
            libraryItemId: this.libraryItemId,
            episodeId: null,
            queueItems: this.buildAudiobookQueueItems()
          })
        }
        this.startAudiobookPoll()
      } else if (this.activeAudioSource === 'embedded') {
        const t = startTime !== null ? startTime : this.embeddedCurrentTime
        await this.seekEmbeddedToGlobalTime(t, true)
      }
    },

    async toggleReadAlongPlay() {
      if (this.isDestroyed || !this.overlaySync || !this.activeAudioSource) return

      if (this.activeAudioSource === 'audiobook') {
        if (this.isAudiobookPlaying) {
          this.$eventBus.$emit('pause-item')
        } else {
          await this.startReadAlongPlayback(null)
        }
        return
      }

      const audioEl = this.$refs.epub3Audio
      if (!audioEl) return
      if (this.embeddedPlaying) {
        audioEl.pause()
      } else if (this.embeddedTrackIndex < 0) {
        await this.seekEmbeddedToGlobalTime(this.embeddedCurrentTime, true)
      } else {
        audioEl.playbackRate = this.embeddedPlaybackRate
        this.hasPlayedEmbedded = true
        this.lastProgressSyncTs = Date.now()
        audioEl.play().catch((err) => console.error('[EpubReader] Embedded audio play failed', err))
      }
    },

    async toggleAudioSource() {
      if (!this.canSwitchAudioSource || !this.overlaySync) return
      this.showChapterPicker = false

      const currentCue = this.activeCue
      if (this.activeAudioSource === 'embedded') {
        const audioEl = this.$refs.epub3Audio
        if (audioEl) audioEl.pause()
        this.activeAudioSource = 'audiobook'
        const targetAudiobookTime = currentCue
          ? this.overlaySync.getAudioTimeForCue(currentCue, true)
          : Math.max(0, this.embeddedCurrentTime - this.localAudioOffset)
        this.lastAudiobookTime = targetAudiobookTime
        if (this.isStreamingThisItem) {
          this.$eventBus.$emit('playback-seek', targetAudiobookTime)
          this.startAudiobookPoll()
        }
      } else {
        this.stopAudiobookPoll()
        const wasPlaying = this.isAudiobookPlaying
        if (wasPlaying) {
          this.$eventBus.$emit('pause-item')
        }
        this.activeAudioSource = 'embedded'
        const targetEmbeddedTime = currentCue ? currentCue.globalStart : this.overlaySync.toSmilTime(this.lastAudiobookTime, true)
        this.embeddedCurrentTime = targetEmbeddedTime
        if (wasPlaying) {
          await this.seekEmbeddedToGlobalTime(targetEmbeddedTime, true)
        }
      }
    },

    waitForAudioMetadata(audioEl, seq) {
      return new Promise((resolve, reject) => {
        if (this.isDestroyed || seq !== this.embeddedSeekSeq) {
          return reject(new Error('superseded'))
        }
        if (audioEl.readyState >= 1) {
          return resolve()
        }
        const cleanup = () => {
          audioEl.removeEventListener('loadedmetadata', onLoaded)
          audioEl.removeEventListener('error', onError)
        }
        const onLoaded = () => {
          cleanup()
          resolve()
        }
        const onError = () => {
          cleanup()
          reject(new Error('Failed to load audio track metadata'))
        }
        audioEl.addEventListener('loadedmetadata', onLoaded)
        audioEl.addEventListener('error', onError)
      })
    },

    async seekEmbeddedToGlobalTime(globalTime, autoPlay = false) {
      if (this.isDestroyed || !this.overlaySync) return
      const target = this.overlaySync.findTrackAtTime(globalTime)
      if (!target) return

      const audioEl = this.$refs.epub3Audio
      if (!audioEl) return

      const seq = ++this.embeddedSeekSeq
      const { track, localTime } = target

      if (this.embeddedTrackIndex !== track.index) {
        this.isSwitchingTrack = true
        this.loadingEmbeddedTrack = true
        try {
          const streamUrl = this.buildTrackStreamUrl(track)
          audioEl.src = streamUrl
          audioEl.load()
          await this.waitForAudioMetadata(audioEl, seq)
          if (this.isDestroyed || seq !== this.embeddedSeekSeq) return
          this.embeddedTrackIndex = track.index
        } catch (error) {
          if (error?.message !== 'superseded' && !this.isDestroyed) {
            console.error('[EpubReader] Failed to load embedded audio track', track.index, error)
            this.$toast.error('Failed to load embedded EPUB3 audio track')
          }
          return
        } finally {
          if (seq === this.embeddedSeekSeq) {
            this.isSwitchingTrack = false
            this.loadingEmbeddedTrack = false
          }
        }
      }

      if (this.isDestroyed || seq !== this.embeddedSeekSeq) return

      audioEl.currentTime = localTime
      audioEl.playbackRate = this.embeddedPlaybackRate
      this.embeddedCurrentTime = track.startOffset + localTime
      this.hasPlayedEmbedded = true

      const cue = this.overlaySync.findCueAtTime(this.embeddedCurrentTime, false)
      if (cue) this.highlightCue(cue, { scrollIfNeeded: true })

      if (autoPlay) {
        this.lastProgressSyncTs = Date.now()
        audioEl.play().catch((err) => {
          if (!this.isDestroyed) console.error('[EpubReader] Embedded audio play failed', err)
        })
      }
    },

    onEmbeddedTimeUpdate() {
      if (this.isSwitchingTrack || this.isScrubbing || this.isDestroyed) return
      const audioEl = this.$refs.epub3Audio
      if (!audioEl || this.embeddedTrackIndex < 0 || !this.overlaySync) return
      const track = this.overlaySync.audioTracks[this.embeddedTrackIndex]
      if (!track) return

      const globalTime = track.startOffset + (audioEl.currentTime || 0)
      this.embeddedCurrentTime = globalTime

      const cue = this.overlaySync.findCueAtTime(globalTime, false)
      if (cue && cue.id !== this.activeCue?.id) {
        this.highlightCue(cue, { scrollIfNeeded: true })
      }

      const now = Date.now()
      if (this.embeddedPlaying && this.hasPlayedEmbedded) {
        this.accumulateReadAlongListeningTime(now)
        if (now - this.lastProgressSyncTs >= 10000) {
          this.lastProgressSyncTs = now
          this.syncUnifiedProgress(globalTime)
          this.syncReadAlongSession(globalTime)
        }
      }
    },

    async onEmbeddedTrackEnded() {
      if (this.isDestroyed || !this.overlaySync) return
      const nextTrack = this.overlaySync.audioTracks.find((t) => t.index > this.embeddedTrackIndex && t.existsInArchive !== false)
      if (nextTrack) {
        await this.seekEmbeddedToGlobalTime(nextTrack.startOffset, true)
      } else {
        this.accumulateReadAlongListeningTime()
        this.readAlongLastTickAt = 0
        this.embeddedPlaying = false
        this.syncUnifiedProgress(this.overlaySync.totalDuration, { isFinished: true })
        this.syncReadAlongSession(this.overlaySync.totalDuration, { isFinished: true })
      }
    },

    onEmbeddedPlay() {
      this.embeddedPlaying = true
      this.hasPlayedEmbedded = true
      const now = Date.now()
      this.lastProgressSyncTs = now
      this.ensureReadAlongSession(this.embeddedCurrentTime, now)
      this.readAlongLastTickAt = now
    },

    onEmbeddedPause() {
      this.accumulateReadAlongListeningTime()
      this.readAlongLastTickAt = 0
      this.embeddedPlaying = false
      if (this.hasPlayedEmbedded) {
        this.syncUnifiedProgress(this.embeddedCurrentTime)
        this.syncReadAlongSession(this.embeddedCurrentTime)
      }
    },

    onEmbeddedAudioError() {
      if (this.isDestroyed || this.isSwitchingTrack) return
      this.accumulateReadAlongListeningTime()
      this.readAlongLastTickAt = 0
      this.embeddedPlaying = false
      this.loadingEmbeddedTrack = false
    },

    onScrubPreview(val) {
      this.isScrubbing = true
      const raw = Number(val) || 0
      this.scrubPreviewTime = this.useChapterTrack ? this.timelineChapterStart + raw : raw
    },

    onScrubCommit(val) {
      this.isScrubbing = false
      const raw = Number(val) || 0
      const targetTime = this.useChapterTrack ? this.timelineChapterStart + raw : raw
      this.seekEmbeddedToGlobalTime(targetTime, this.embeddedPlaying)
    },

    toggleSpeedMenu() {
      this.showChapterPicker = false
      this.showSpeedMenu = !this.showSpeedMenu
    },

    setEmbeddedPlaybackRate(rate) {
      const clamped = Math.max(0.5, Math.min(3, Number(Number(rate).toFixed(2)) || 1))
      this.embeddedPlaybackRate = clamped
      try {
        localStorage.setItem('epub3PlaybackRate', String(clamped))
      } catch {}
      if (this.$refs.epub3Audio) {
        this.$refs.epub3Audio.playbackRate = clamped
      }
    },

    nudgeEmbeddedSpeed(delta) {
      this.setEmbeddedPlaybackRate((Number(this.embeddedPlaybackRate) || 1) + delta)
    },

    seekRelative(deltaSeconds) {
      if (!this.overlaySync) return
      if (this.activeAudioSource === 'embedded') {
        const next = Math.max(0, Math.min(this.embeddedTotalDuration, this.embeddedCurrentTime + deltaSeconds))
        this.seekEmbeddedToGlobalTime(next, this.embeddedPlaying)
      } else if (this.activeAudioSource === 'audiobook') {
        if (this.isStreamingThisItem) {
          this.$eventBus.$emit('request-playback-time', {
            libraryItemId: this.libraryItemId,
            callback: ({ currentTime, duration, isLoading }) => {
              if (isLoading) return
              const maxDur = duration || this.epub3Manifest?.audiobookDuration || Infinity
              const next = Math.max(0, Math.min(maxDur, (currentTime || 0) + deltaSeconds))
              this.$eventBus.$emit('playback-seek', next)
            }
          })
        } else {
          const maxDur = this.epub3Manifest?.audiobookDuration || Infinity
          const next = Math.max(0, Math.min(maxDur, (this.lastAudiobookTime || 0) + deltaSeconds))
          this.startReadAlongPlayback(next)
        }
      }
    },

    jumpNextCue() {
      if (!this.overlaySync) return
      const nextCue = this.overlaySync.getNextCue(this.activeCue)
      if (nextCue) this.seekToCue(nextCue)
    },

    jumpPrevCue() {
      if (!this.overlaySync) return
      const prevCue = this.overlaySync.getPrevCue(this.activeCue)
      if (prevCue) this.seekToCue(prevCue)
    },

    seekToCue(cue) {
      if (!cue || !this.overlaySync) return
      const isAudiobook = this.activeAudioSource === 'audiobook'
      const targetTime = this.overlaySync.getAudioTimeForCue(cue, isAudiobook)
      this.highlightCue(cue, { scrollIfNeeded: true })

      if (isAudiobook) {
        this.lastAudiobookTime = targetTime
        if (this.isStreamingThisItem) {
          this.$eventBus.$emit('playback-seek', targetTime)
        } else {
          this.$eventBus.$emit('play-item', {
            libraryItemId: this.libraryItemId,
            episodeId: null,
            startTime: targetTime,
            queueItems: this.buildAudiobookQueueItems()
          })
        }
      } else if (this.activeAudioSource === 'embedded') {
        this.seekEmbeddedToGlobalTime(targetTime, true)
      }
    },

    nudgeOffset(delta) {
      this.localAudioOffset = Number((Number(this.localAudioOffset || 0) + delta).toFixed(2))
      this.offsetDirty = true
      if (this.overlaySync) {
        this.overlaySync.setAudioOffset(this.localAudioOffset)
        const cue = this.overlaySync.findCueAtTime(this.lastAudiobookTime, true)
        if (cue) {
          this.highlightCue(cue, { scrollIfNeeded: true })
        }
      }
      if (!this.userCanUpdate) {
        localStorage.setItem(`epub3Offset-${this.libraryItemId}`, String(this.localAudioOffset))
      }
    },

    async saveOffsetToServer() {
      try {
        await this.$axios.$patch(`/api/items/${this.libraryItemId}/epub3/sync`, {
          audioOffset: this.localAudioOffset
        })
        this.offsetDirty = false
        this.$toast.success(this.$strings.ToastEpub3SyncUpdateSuccess)
      } catch (error) {
        console.error('[EpubReader] Failed to save audio offset', error)
        this.$toast.error(this.$strings.ToastEpub3SyncUpdateFailed)
      }
    },

    onAudiobookCurrentTime(payload) {
      if (!this.overlaySync || this.activeAudioSource !== 'audiobook' || this.isDestroyed) return
      if (payload?.libraryItemId !== this.libraryItemId) return
      this.lastAudiobookTime = payload.currentTime || 0
      const cue = this.overlaySync.findCueAtTime(payload.currentTime, true)
      if (cue && cue.id !== this.activeCue?.id) {
        this.highlightCue(cue, { scrollIfNeeded: true })
      }
    },

    startAudiobookPoll() {
      this.stopAudiobookPoll()
      this.audiobookPollTimer = setInterval(() => {
        if (this.isDestroyed || !this.overlaySync || this.activeAudioSource !== 'audiobook' || !this.isStreamingThisItem) return
        this.$eventBus.$emit('request-playback-time', {
          libraryItemId: this.libraryItemId,
          callback: ({ currentTime, isPlaying, isLoading }) => {
            if (isLoading || this.isDestroyed) return
            if (!isPlaying && this.activeCue) return
            this.lastAudiobookTime = currentTime || 0
            const cue = this.overlaySync.findCueAtTime(currentTime, true)
            if (cue && cue.id !== this.activeCue?.id) {
              this.highlightCue(cue, { scrollIfNeeded: true })
            }
          }
        })
      }, 150)
    },

    stopAudiobookPoll() {
      if (this.audiobookPollTimer) {
        clearInterval(this.audiobookPollTimer)
        this.audiobookPollTimer = null
      }
    },

    clearCurrentHighlight() {
      if (this.highlightedEl) {
        this.highlightedEl.classList.remove('abs-epub3-active')
        const customClass = this.overlaySync?.activeClass
        if (customClass && customClass !== 'abs-epub3-active') {
          this.highlightedEl.classList.remove(customClass)
        }
        this.highlightedEl = null
      }
    },

    findRenderedElementForCue(cue) {
      if (!this.rendition || !cue?.fragmentId) return null
      const targetHref = normalizeHref(cue.textHref)
      const targetBase = targetHref.split('/').pop()
      const contentsList = this.rendition.getContents() || []

      // Pass 1: Match by spine section href via book.spine.get(contents.sectionIndex)
      for (const contents of contentsList) {
        const doc = contents?.document
        if (!doc) continue
        const spineItem = this.book?.spine?.get?.(contents.sectionIndex)
        const rawHref = spineItem?.href || contents.section?.href || ''
        const sectionHref = normalizeHref(rawHref)
        const sectionBase = sectionHref.split('/').pop()
        const sameSection =
          sectionHref &&
          (sectionHref === targetHref ||
            sectionHref.endsWith(`/${targetHref}`) ||
            targetHref.endsWith(`/${sectionHref}`) ||
            (targetBase && sectionBase === targetBase))
        if (!sameSection) continue
        const el = doc.getElementById(cue.fragmentId)
        if (el) return { el, contents }
      }

      // Pass 2: Fallback — search currently rendered iframe documents directly by fragmentId
      for (const contents of contentsList) {
        const doc = contents?.document
        if (!doc) continue
        const el = doc.getElementById(cue.fragmentId)
        if (el) return { el, contents }
      }
      return null
    },

    applyHighlightStylesheet(doc) {
      if (!doc?.head) return
      const styleId = 'abs-epub3-highlight-style'
      let styleEl = doc.getElementById(styleId)
      if (!this.spokenHighlightStyle) {
        if (styleEl) styleEl.textContent = ''
        return
      }
      if (!styleEl) {
        styleEl = doc.createElement('style')
        styleEl.id = styleId
      }
      // Always keep at the end of <head> so it wins cascade order over epubjs '* { background-color: ... !important }'
      doc.head.appendChild(styleEl)

      const decls = Object.entries(this.spokenHighlightStyle)
        .map(([prop, val]) => `${prop}: ${val};`)
        .join(' ')
      const selectors = ['.abs-epub3-active', '.abs-epub3-active *']
      const customClass = this.overlaySync?.activeClass
      if (customClass && customClass !== 'abs-epub3-active') {
        selectors.push(`.${customClass}`, `.${customClass} *`)
      }
      styleEl.textContent = `${selectors.join(', ')} { ${decls} }`
    },

    isElementVisibleInViewport(el, contents) {
      try {
        const frameEl = contents?.window?.frameElement
        const containerEl = this.$refs.viewer?.querySelector('.epub-container') || this.$refs.frame
        if (frameEl && containerEl) {
          const elRect = el.getBoundingClientRect()
          const frameRect = frameEl.getBoundingClientRect()
          const containerRect = containerEl.getBoundingClientRect()

          const absLeft = frameRect.left + elRect.left
          const absRight = frameRect.left + elRect.right
          const absTop = frameRect.top + elRect.top
          const absBottom = frameRect.top + elRect.bottom

          const horizVisible = absLeft >= containerRect.left - 4 && absRight <= containerRect.right + 4
          const vertVisible = absBottom > containerRect.top && absTop < containerRect.bottom
          return horizVisible && vertVisible
        }

        const loc = this.rendition?.currentLocation?.()
        if (loc?.start?.cfi && loc?.end?.cfi && typeof contents?.cfiFromNode === 'function') {
          const elCfi = contents.cfiFromNode(el)
          if (elCfi) {
            const cfiHelper = new ePub.CFI()
            return cfiHelper.compare(elCfi, loc.start.cfi) >= 0 && cfiHelper.compare(elCfi, loc.end.cfi) <= 0
          }
        }
        return true
      } catch {
        return true
      }
    },

    resolveSpineHrefForCue(cue) {
      if (!cue?.textHref) return ''
      const targetNorm = normalizeHref(cue.textHref)
      const spineItems = this.book?.spine?.spineItems || []
      const match = spineItems.find((item) => {
        const norm = normalizeHref(item.href)
        return norm === targetNorm || norm.endsWith(`/${targetNorm}`) || targetNorm.endsWith(`/${norm}`)
      })
      return match ? match.href : cue.textHref
    },

    highlightCue(cue, { scrollIfNeeded = true } = {}) {
      if (!cue || this.isDestroyed) return
      this.activeCue = cue
      this.clearCurrentHighlight()

      const found = this.findRenderedElementForCue(cue)
      if (found) {
        const { el, contents } = found
        if (this.highlightSpokenEnabled) {
          this.applyHighlightStylesheet(el.ownerDocument)
          el.classList.add('abs-epub3-active')
          const customClass = this.overlaySync?.activeClass
          if (customClass && customClass !== 'abs-epub3-active') {
            el.classList.add(customClass)
          }
          this.highlightedEl = el
        }

        if (scrollIfNeeded && this.autoFollow && !this.isElementVisibleInViewport(el, contents)) {
          this.navigateToCue(cue, contents, el)
        }
      } else if (scrollIfNeeded && this.autoFollow) {
        this.navigateToCue(cue)
      }
    },

    async navigateToCue(cue, contents = null, el = null) {
      if (!this.rendition || !cue || this.isDestroyed) return
      if (this.isNavigatingToCue) {
        this.pendingNavCue = cue
        return
      }
      this.isNavigatingToCue = true
      try {
        if (contents && el && typeof contents.cfiFromNode === 'function') {
          const cfi = contents.cfiFromNode(el)
          if (cfi) {
            await this.rendition.display(cfi)
            return
          }
        }
        const exactHref = this.resolveSpineHrefForCue(cue)
        const target = cue.fragmentId ? `${exactHref}#${cue.fragmentId}` : exactHref
        await this.rendition.display(target)
      } catch (error) {
        console.warn('[EpubReader] navigateToCue failed', error)
      } finally {
        this.isNavigatingToCue = false
        if (this.isDestroyed) return

        const nextPending = this.pendingNavCue
        this.pendingNavCue = null
        if (nextPending && nextPending.id !== cue.id) {
          this.highlightCue(nextPending, { scrollIfNeeded: true })
        } else if (this.activeCue && this.activeCue.id === cue.id) {
          this.highlightCue(cue, { scrollIfNeeded: false })
        }
      }
    },

    findCueForTargetInSection(targetNode, sectionHref, doc) {
      if (!this.overlaySync || !this.overlaySync.hasCues || !targetNode || !sectionHref) return null
      let node = targetNode
      while (node && node !== doc?.body) {
        if (node.id) {
          const cue = this.overlaySync.findCueByFragment(sectionHref, node.id)
          if (cue) return cue
        }
        node = node.parentElement
      }
      return null
    },

    findCueForSelection(selection, contents) {
      if (!this.overlaySync || !this.overlaySync.hasCues || !selection || selection.rangeCount === 0) return null
      const doc = contents?.document
      if (!doc) return null
      const spineItem = this.book?.spine?.get?.(contents.sectionIndex)
      const sectionHref = spineItem?.href || contents?.section?.href || ''
      if (!sectionHref) return null

      const range = selection.getRangeAt(0)
      const startNode = range.startContainer?.nodeType === 3 ? range.startContainer.parentElement : range.startContainer
      const directCue = this.findCueForTargetInSection(startNode, sectionHref, doc)
      if (directCue) return directCue

      const root = range.commonAncestorContainer?.nodeType === 3 ? range.commonAncestorContainer.parentElement : range.commonAncestorContainer
      if (root && typeof root.querySelectorAll === 'function') {
        const candidates = root.querySelectorAll('[id]')
        for (const el of candidates) {
          try {
            if (range.intersectsNode(el)) {
              const cue = this.overlaySync.findCueByFragment(sectionHref, el.id)
              if (cue) return cue
            }
          } catch {}
        }
      }
      return null
    },

    attachIframeClickHandler(section, view) {
      const doc = view?.document
      if (!doc || this.iframeClickHandlers.has(view)) return

      let pointerDown = null

      const mousedownHandler = (event) => {
        pointerDown = {
          x: event.clientX,
          y: event.clientY,
          time: Date.now()
        }
      }

      const touchstartHandler = (event) => {
        const touch = event?.touches?.[0]
        if (touch) {
          pointerDown = {
            x: touch.clientX,
            y: touch.clientY,
            time: Date.now()
          }
        }
      }

      const handler = (event) => {
        if (this.showChapterPicker) {
          this.showChapterPicker = false
        }
        if (this.showSpeedMenu) {
          this.showSpeedMenu = false
        }
        if (event.target?.closest?.('a[href]')) return

        const down = pointerDown
        pointerDown = null
        const dragDist = down ? Math.hypot(event.clientX - down.x, event.clientY - down.y) : 0
        const pressDuration = down ? Date.now() - down.time : 0
        const selection = view.window?.getSelection?.()
        const hasSelection = Boolean(selection && selection.toString().trim().length > 0)

        // Preserve intentional drag-selections, double/triple-click selections, and long-press selections
        if (dragDist >= 5 || event.detail >= 2 || (hasSelection && pressDuration >= 400)) {
          return
        }

        // Genuine single click/tap (< 5px): clear any stale or accidental selection so phrase seeking works immediately
        if (hasSelection) {
          try {
            selection.removeAllRanges()
          } catch {}
        }
        this.pendingSelection = null

        if (!this.overlaySync || !this.overlaySync.hasCues) return

        const cue = this.findCueForTargetInSection(event.target, section.href, doc)
        if (cue) {
          this.seekToCue(cue)
        }
      }

      doc.addEventListener('mousedown', mousedownHandler)
      doc.addEventListener('touchstart', touchstartHandler, { passive: true })
      doc.addEventListener('click', handler)
      this.iframeClickHandlers.set(view, { doc, mousedownHandler, touchstartHandler, handler })
    },

    detachIframeClickHandler(view) {
      const entry = this.iframeClickHandlers.get(view)
      if (!entry) return
      try {
        if (entry.mousedownHandler) entry.doc.removeEventListener('mousedown', entry.mousedownHandler)
        if (entry.touchstartHandler) entry.doc.removeEventListener('touchstart', entry.touchstartHandler)
        entry.doc.removeEventListener('click', entry.handler)
      } catch {}
      this.iframeClickHandlers.delete(view)
    },

    generateReadAlongSessionId() {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID()
      }
      const bytes = new Uint8Array(16)
      if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        crypto.getRandomValues(bytes)
      } else {
        for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256)
      }
      bytes[6] = (bytes[6] & 0x0f) | 0x40
      bytes[8] = (bytes[8] & 0x3f) | 0x80
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
    },

    getLocalDateParts(ts = Date.now()) {
      const d = new Date(ts)
      const yyyy = d.getFullYear()
      const mm = String(d.getMonth() + 1).padStart(2, '0')
      const dd = String(d.getDate()).padStart(2, '0')
      const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
      return {
        dateStr: `${yyyy}-${mm}-${dd}`,
        dayOfWeek: days[d.getDay()]
      }
    },

    ensureReadAlongSession(startTime = 0, now = Date.now()) {
      const { dateStr } = this.getLocalDateParts(now)
      if (!this.readAlongSessionId || this.readAlongSessionDate !== dateStr) {
        this.readAlongSessionId = this.generateReadAlongSessionId()
        this.readAlongSessionStartTime = Number(startTime) || 0
        this.readAlongSessionStartedAt = now
        this.readAlongSessionDate = dateStr
        this.readAlongTimeListening = 0
        this.readAlongLastSyncedTimeListening = 0
      }
    },

    accumulateReadAlongListeningTime(now = Date.now()) {
      if (!this.embeddedPlaying || this.activeAudioSource !== 'embedded') return
      if (this.readAlongLastTickAt > 0) {
        const deltaSec = (now - this.readAlongLastTickAt) / 1000
        if (deltaSec > 0 && deltaSec <= 5) {
          this.readAlongTimeListening += deltaSec
        }
      }
      this.readAlongLastTickAt = now
    },

    syncReadAlongSession(currentTime, { isFinished = false, force = false } = {}) {
      if (!this.keepProgress || !this.overlaySync || this.activeAudioSource !== 'embedded') return
      if (this.isDestroyed && !force) return
      if (!this.libraryItemId || !this.readAlongSessionId) return

      const timeListening = Math.round(this.readAlongTimeListening)
      if (timeListening < 1) return
      if (!force && !isFinished && timeListening <= this.readAlongLastSyncedTimeListening) return

      const now = Date.now()
      const { dateStr, dayOfWeek } = this.getLocalDateParts(now)
      const duration = this.overlaySync.totalDuration || 0
      const progress = isFinished ? 1 : this.overlaySync.getProgressForTime(currentTime)
      const cfi = this.rendition?.location?.start?.cfi || null
      const ebookPct = this.rendition?.location?.end?.percentage || (progress > 0 ? progress : null)
      const media = this.libraryItem?.media || {}
      const metadata = media.metadata || {}

      const payload = {
        id: this.readAlongSessionId,
        libraryItemId: this.libraryItemId,
        libraryId: this.libraryItem?.libraryId || null,
        mediaType: 'book',
        displayTitle: metadata.title || '',
        displayAuthor: (metadata.authors || []).map((a) => a.name).join(', '),
        coverPath: media.coverPath || null,
        duration,
        playMethod: 0,
        mediaPlayer: 'epub3-read-along',
        startTime: Number(this.readAlongSessionStartTime) || 0,
        currentTime: Number(currentTime) || 0,
        timeListening,
        date: dateStr,
        dayOfWeek,
        startedAt: this.readAlongSessionStartedAt || now,
        updatedAt: now
      }
      if (cfi) payload.ebookLocation = cfi
      if (ebookPct != null) payload.ebookProgress = ebookPct
      if (isFinished) payload.isFinished = true

      this.readAlongLastSyncedTimeListening = timeListening
      this.$axios.$post('/api/session/local', payload, { progress: false }).catch((error) => {
        console.warn('[EpubReader] syncReadAlongSession failed', error)
      })
    },

    syncUnifiedProgress(currentTime, { isFinished = false } = {}) {
      if (!this.keepProgress || !this.overlaySync || this.isDestroyed) return
      const duration = this.overlaySync.totalDuration || 0
      const progress = isFinished ? 1 : this.overlaySync.getProgressForTime(currentTime)
      const payload = {
        currentTime: Number(currentTime) || 0
      }
      if (duration > 0) {
        payload.duration = duration
        payload.progress = progress
      }
      if (isFinished) {
        payload.isFinished = true
      }
      const cfi = this.rendition?.location?.start?.cfi
      if (cfi) {
        payload.ebookLocation = cfi
      }
      const ebookPct = this.rendition?.location?.end?.percentage
      if (ebookPct) {
        payload.ebookProgress = ebookPct
      } else if (progress > 0) {
        payload.ebookProgress = progress
      }
      this.updateProgress(payload)
    },

    // =====================================================
    // EPUB Initialization & ToC
    // =====================================================

    initEpub() {
      /** @type {EpubReader} */
      const reader = this
      const seq = ++this.initSeq

      this.isLoadingBook = true
      this.loadError = null
      this.loadStatusText = 'Preparing book...'
      this.downloadLoadedBytes = 0
      this.downloadTotalBytes = 0
      this.downloadProgressPercent = null

      const customRequest = async (url) => {
        try {
          const data = await this.$axios.$get(url, {
            responseType: 'arraybuffer',
            onDownloadProgress: (progressEvent) => {
              if (this.isDestroyed || seq !== this.initSeq) return
              const loaded = Number(progressEvent?.loaded) || 0
              const total = Number(progressEvent?.total) || 0
              this.downloadLoadedBytes = loaded
              this.downloadTotalBytes = total
              this.loadStatusText = 'Downloading book...'
              if (total > 0) {
                this.downloadProgressPercent = Math.min(100, Math.round((loaded / total) * 100))
              }
            }
          })
          if (!this.isDestroyed && seq === this.initSeq) {
            this.downloadProgressPercent = 100
            this.loadStatusText = 'Rendering pages...'
          }
          return data
        } catch (error) {
          console.error('EpubReader.initEpub customRequest failed:', error)
          if (!this.isDestroyed && seq === this.initSeq) {
            this.isLoadingBook = false
            this.loadError = error?.message || 'Failed to download book'
          }
          throw error
        }
      }

      const sep = reader.ebookUrl.includes('?') ? '&' : '?'
      const loadUrl = `${reader.ebookUrl}${sep}lite=1`

      /** @type {ePub.Book} */
      reader.book = new ePub(loadUrl, {
        width: this.readerWidth,
        height: this.readerHeight,
        openAs: 'epub',
        requestMethod: customRequest
      })

      /** @type {ePub.Rendition} */
      reader.rendition = reader.book.renderTo('viewer', {
        width: this.readerWidth,
        height: this.readerHeight,
        allowScriptedContent: this.allowScriptedContent,
        spread: 'auto',
        snap: true,
        manager: 'continuous',
        flow: 'paginated'
      })

      const initialTarget = this.savedEbookLocation || reader.book.locations.start
      reader.rendition.display(initialTarget).catch((err) => {
        if (this.isDestroyed || seq !== this.initSeq) return
        if (this.savedEbookLocation) {
          return reader.rendition.display().catch((fallbackErr) => {
            if (this.isDestroyed || seq !== this.initSeq) return
            console.error('EpubReader.initEpub fallback display failed:', fallbackErr)
            this.isLoadingBook = false
            this.loadError = this.loadError || fallbackErr?.message || 'Failed to render book'
          })
        }
        console.error('EpubReader.initEpub display failed:', err)
        this.isLoadingBook = false
        this.loadError = this.loadError || err?.message || 'Failed to render book'
      })

      reader.rendition.on('rendered', (section, view) => {
        if (this.isDestroyed || seq !== this.initSeq) return
        this.isLoadingBook = false
        this.applyTheme()
        this.attachIframeClickHandler(section, view)
        if (this.activeCue) {
          this.highlightCue(this.activeCue, { scrollIfNeeded: false })
        }
      })

      reader.rendition.on('removed', (section, view) => {
        this.detachIframeClickHandler(view)
      })

      reader.rendition.on('selected', (cfiRange, contents) => {
        this.onTextSelected(cfiRange, contents)
      })

      reader.book.ready
        .then(() => {
          if (this.isDestroyed || seq !== this.initSeq) return
          reader.rendition.on('relocated', reader.relocated)
          reader.rendition.on('keydown', reader.keyUp)

          reader.rendition.on('touchstart', (event) => {
            this.$emit('touchstart', event)
          })
          reader.rendition.on('touchend', (event) => {
            this.$emit('touchend', event)
          })

          const savedLocations = this.loadLocations()
          if (savedLocations) {
            reader.book.locations.load(savedLocations)
          } else {
            reader.book.locations.generate().then(() => {
              if (!this.isDestroyed) {
                this.checkSaveLocations(reader.book.locations.save())
              }
            })
          }
          this.getChapters()
          this.loadUserHighlights()
          this.loadEpub3Manifest()
        })
        .catch((error) => {
          console.error('EpubReader.initEpub failed:', error)
          if (!this.isDestroyed && seq === this.initSeq) {
            this.isLoadingBook = false
            this.loadError = this.loadError || error?.message || 'Failed to open book'
          }
        })
    },
    getChapters() {
      const toc = this.book?.navigation?.toc || []
      const tocTree = []

      const resolveURL = (url, relativeTo) => {
        const base = 'https://example.invalid/'
        return new URL(url, base + relativeTo).href.replace(base, '')
      }

      const basePath = this.book.packaging.navPath || this.book.packaging.ncxPath

      const createTree = async (toc, parent) => {
        const promises = toc.map(async (tocItem, i) => {
          const href = resolveURL(tocItem.href, basePath)
          const id = href.split('#')[1]
          const item = this.book.spine.get(href)
          await item.load(this.book.load.bind(this.book))
          const el = id ? item.document.getElementById(id) : item.document.body

          const cfi = item.cfiFromElement(el)

          parent[i] = {
            title: tocItem.label.trim(),
            subitems: [],
            href,
            cfi,
            start: this.book.locations.percentageFromCfi(cfi),
            end: null,
            id: null,
            searchResults: []
          }

          if (tocItem.subitems) {
            await createTree(tocItem.subitems, parent[i].subitems)
          }
        })
        await Promise.all(promises)
      }
      return createTree(toc, tocTree).then(() => {
        if (!this.isDestroyed) {
          this.chapters = tocTree
        }
      })
    },
    flattenChapters(chapters) {
      const unwrap = (chapters) => {
        return chapters.reduce((acc, chapter) => {
          return chapter.subitems ? [...acc, chapter, ...unwrap(chapter.subitems)] : [...acc, chapter]
        }, [])
      }
      let flattenedChapters = unwrap(chapters)

      flattenedChapters = flattenedChapters.sort((a, b) => a.start - b.start)
      for (let i = 0; i < flattenedChapters.length; i++) {
        flattenedChapters[i].id = i
        if (i < flattenedChapters.length - 1) {
          flattenedChapters[i].end = flattenedChapters[i + 1].start
        } else {
          flattenedChapters[i].end = 1
        }
      }
      return flattenedChapters
    },
    resize() {
      this.windowWidth = window.innerWidth
      this.windowHeight = window.innerHeight
      this.readAlongBarHeight = this.$refs.readAlongBar?.offsetHeight || 0
      this.rendition?.resize(this.readerWidth, this.readerHeight)
    },
    applyTheme() {
      if (!this.rendition) return
      this.rendition.getContents().forEach((c) => {
        c.addStylesheetRules(this.themeRules)
        this.applyHighlightStylesheet(c.document)
      })
    }
  },
  mounted() {
    this.windowWidth = window.innerWidth
    this.windowHeight = window.innerHeight
    try {
      const savedRate = Number(localStorage.getItem('epub3PlaybackRate'))
      if (Number.isFinite(savedRate) && savedRate >= 0.5 && savedRate <= 3) {
        this.embeddedPlaybackRate = Number(savedRate.toFixed(2))
      }
    } catch {}
    window.addEventListener('resize', this.resize)
    this.$eventBus.$on('playback-current-time', this.onAudiobookCurrentTime)
    this.initEpub()
  },
  beforeDestroy() {
    this.isDestroyed = true
    this.embeddedSeekSeq++
    clearTimeout(this.relocatedDebounceTimer)
    window.removeEventListener('resize', this.resize)
    this.$eventBus.$off('playback-current-time', this.onAudiobookCurrentTime)
    this.stopAudiobookPoll()
    this.clearCurrentHighlight()

    if (this.$refs.epub3Audio) {
      try {
        this.$refs.epub3Audio.pause()
        this.$refs.epub3Audio.removeAttribute('src')
        this.$refs.epub3Audio.load()
      } catch {}
    }
    if (this.activeAudioSource === 'embedded' && this.hasPlayedEmbedded) {
      this.accumulateReadAlongListeningTime()
      this.readAlongLastTickAt = 0
      this.syncReadAlongSession(this.embeddedCurrentTime, { force: true })
    }
    if (this.activeAudioSource === 'embedded' && this.hasPlayedEmbedded && this.embeddedCurrentTime > 0) {
      const duration = this.overlaySync?.totalDuration || 0
      const progress = this.overlaySync?.getProgressForTime(this.embeddedCurrentTime) || 0
      if (this.keepProgress) {
        const payload = {
          currentTime: Number(this.embeddedCurrentTime) || 0,
          ...(duration > 0 ? { duration, progress } : {}),
          ...(this.rendition?.location?.start?.cfi ? { ebookLocation: this.rendition.location.start.cfi } : {})
        }
        this.$axios.$patch(`/api/me/progress/${this.libraryItemId}`, payload, { progress: false }).catch(() => {})
      }
    }

    for (const view of Array.from(this.iframeClickHandlers.keys())) {
      this.detachIframeClickHandler(view)
    }

    if (this.rendition) {
      try {
        this.rendition.destroy()
      } catch {}
    }
    if (this.book) {
      try {
        this.book.destroy()
      } catch {}
    }
  }
}
</script>
