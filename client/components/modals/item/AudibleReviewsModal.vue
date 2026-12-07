<template>
  <modals-modal v-model="show" name="audible-reviews" :width="640" :height="'unset'">
    <template #outer>
      <div class="absolute top-0 left-0 p-5 w-2/3 overflow-hidden">
        <p class="text-2xl text-white truncate">Audible Ratings &amp; Reviews</p>
      </div>
    </template>

    <div class="px-5 py-5 w-full bg-bg rounded-lg border border-white/10 max-h-[82vh] overflow-y-auto">
      <!-- Rating Summary Header -->
      <div v-if="activeRating" class="flex flex-col sm:flex-row gap-5 pb-4 border-b border-white/10">
        <div class="flex flex-col items-center justify-center sm:min-w-36 bg-primary/40 rounded-lg p-4 border border-white/10">
          <div class="text-4xl font-bold text-white leading-none">{{ Number(activeRating.averageRating).toFixed(1) }}</div>
          <div class="flex items-center gap-0.5 mt-2">
            <span
              v-for="n in 5"
              :key="n"
              class="material-symbols text-lg leading-none"
              :class="n <= Math.round(activeRating.averageRating) ? 'fill text-amber-400' : 'text-white/25'"
            >star</span>
          </div>
          <p class="text-xs text-white/60 mt-1.5">{{ Number(activeRating.numRatings).toLocaleString() }} ratings</p>
          <p v-if="activeRating.numReviews" class="text-xs text-white/45">{{ Number(activeRating.numReviews).toLocaleString() }} reviews</p>
        </div>

        <!-- 1-5 Star Distribution Bars -->
        <div class="grow flex flex-col justify-center gap-1.5">
          <div v-for="star in [5, 4, 3, 2, 1]" :key="star" class="flex items-center gap-2 text-xs">
            <span class="w-8 text-right text-white/75 font-medium">{{ star }} ★</span>
            <div class="grow h-2 rounded-full bg-white/10 overflow-hidden">
              <div class="h-full rounded-full bg-amber-400 transition-all duration-300" :style="{ width: starPercent(star) + '%' }" />
            </div>
            <span class="w-10 text-right text-white/55">{{ starPercent(star) }}%</span>
          </div>

          <!-- Performance / Story Sub-Ratings -->
          <div v-if="activeRating.performanceRating || activeRating.storyRating" class="flex flex-wrap items-center gap-2 mt-2 pt-2 border-t border-white/10">
            <span v-if="activeRating.performanceRating" class="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/10 text-xs text-white/85">
              <span class="text-white/55">Performance:</span>
              <span class="text-amber-400 font-semibold">{{ Number(activeRating.performanceRating).toFixed(1) }} ★</span>
            </span>
            <span v-if="activeRating.storyRating" class="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/10 text-xs text-white/85">
              <span class="text-white/55">Story:</span>
              <span class="text-amber-400 font-semibold">{{ Number(activeRating.storyRating).toFixed(1) }} ★</span>
            </span>
          </div>
        </div>
      </div>

      <!-- Action Row -->
      <div class="flex items-center justify-between gap-2 py-3">
        <p class="text-sm font-semibold text-white/85">Top Helpful Reviews</p>
        <div class="flex items-center gap-2">
          <ui-btn small color="bg-primary" :loading="refreshing" @click="refreshRating">Refresh</ui-btn>
          <a
            v-if="activeRating && activeRating.audibleUrl"
            :href="activeRating.audibleUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/35 text-xs font-semibold text-amber-200 transition-colors"
          >
            <span>View on Audible</span>
            <span class="material-symbols text-sm">open_in_new</span>
          </a>
        </div>
      </div>

      <!-- Reviews List -->
      <div v-if="loadingReviews" class="py-8 flex items-center justify-center gap-2 text-white/60 text-sm">
        <widgets-loading-spinner />
        <span>Loading Audible reviews...</span>
      </div>

      <div v-else-if="!reviews.length" class="py-6 text-center text-white/50 text-sm">
        No customer reviews available from Audible for this title.
      </div>

      <div v-else class="space-y-3">
        <div v-for="(review, idx) in reviews" :key="idx" class="p-3.5 rounded-lg bg-primary/40 border border-white/10">
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0">
              <div class="w-8 h-8 rounded-full bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-xs font-bold text-amber-200 shrink-0">
                {{ reviewerInitial(review.author) }}
              </div>
              <div class="min-w-0">
                <p class="text-sm font-semibold text-white truncate">{{ review.title || review.author }}</p>
                <p class="text-xs text-white/55 truncate">
                  {{ review.author }}
                  <span v-if="review.submissionDate"> · {{ formatReviewDate(review.submissionDate) }}</span>
                </p>
              </div>
            </div>
            <div v-if="review.overallRating" class="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-amber-500/15 text-xs font-semibold text-amber-300 shrink-0">
              <span class="material-symbols fill text-sm text-amber-400 leading-none">star</span>
              <span>{{ Number(review.overallRating).toFixed(1) }}</span>
            </div>
          </div>
          <p class="mt-2.5 text-sm text-gray-200 whitespace-pre-line leading-relaxed">{{ review.body }}</p>
          <p v-if="review.helpfulCount > 0" class="mt-2 text-xs text-white/45">{{ review.helpfulCount }} found this helpful</p>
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
      required: true
    },
    rating: {
      type: Object,
      default: null
    }
  },
  data() {
    return {
      localRating: null,
      reviews: [],
      loadingReviews: false,
      refreshing: false,
      loadedForItemId: null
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
    activeRating() {
      return this.localRating || this.rating || this.libraryItem?.audibleRating || null
    }
  },
  watch: {
    show(val) {
      if (val) {
        this.loadReviews()
      }
    }
  },
  methods: {
    starPercent(star) {
      const dist = this.activeRating?.distribution
      const total = Number(this.activeRating?.numRatings) || 0
      if (!dist || !total) return 0
      const count = Number(dist[star]) || 0
      return Math.round((count / total) * 100)
    },
    reviewerInitial(name) {
      if (!name || typeof name !== 'string') return '?'
      const match = name.match(/[A-Za-z0-9]/)
      return match ? match[0].toUpperCase() : '?'
    },
    formatReviewDate(dateStr) {
      if (!dateStr) return ''
      const d = new Date(dateStr)
      if (isNaN(d.getTime())) return dateStr
      return d.toLocaleDateString()
    },
    async loadReviews(force = false) {
      if (!this.libraryItem?.id) return
      if (!force && this.loadedForItemId === this.libraryItem.id && this.reviews.length) return
      this.loadingReviews = true
      try {
        const res = await this.$axios.$get(`/api/items/${this.libraryItem.id}/audible-reviews?limit=10`)
        this.reviews = Array.isArray(res?.reviews) ? res.reviews : []
        this.loadedForItemId = this.libraryItem.id
      } catch (err) {
        console.warn('[AudibleReviewsModal] Failed to load reviews', err)
      } finally {
        this.loadingReviews = false
      }
    },
    async refreshRating() {
      if (!this.libraryItem?.id) return
      this.refreshing = true
      try {
        const res = await this.$axios.$get(`/api/items/${this.libraryItem.id}/audible-rating?refresh=1`)
        if (res?.rating) {
          this.localRating = res.rating
          this.$emit('rating-updated', res.rating)
          this.$toast.success('Audible rating refreshed')
        }
        await this.loadReviews(true)
      } catch (err) {
        console.error('[AudibleReviewsModal] Failed to refresh rating', err)
        this.$toast.error('Failed to refresh Audible rating')
      } finally {
        this.refreshing = false
      }
    }
  }
}
</script>
