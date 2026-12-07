<template>
  <div v-if="shouldShow" class="mt-2 mb-1 flex items-center flex-wrap gap-2">
    <button
      v-if="rating"
      type="button"
      class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-sm text-amber-200 transition-colors cursor-pointer"
      @click="$emit('open-reviews', rating)"
    >
      <span class="material-symbols fill text-base text-amber-400 leading-none">star</span>
      <span class="font-semibold text-white">{{ formattedAverage }}</span>
      <span class="text-white/60 text-xs">({{ formattedCount }} {{ rating.numRatings === 1 ? 'rating' : 'ratings' }})</span>
      <span class="text-xs text-amber-300/80 pl-0.5">· Audible</span>
    </button>
    <div v-else-if="loading" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-xs text-white/50">
      <span class="material-symbols text-sm animate-spin">progress_activity</span>
      <span>Loading Audible rating...</span>
    </div>
  </div>
</template>

<script>
export default {
  props: {
    libraryItem: {
      type: Object,
      required: true
    }
  },
  data() {
    return {
      fetchedRating: null,
      loading: false,
      lastFetchedKey: null
    }
  },
  computed: {
    showAudibleRatings() {
      return this.$store.getters['getServerSetting']('showAudibleRatings') !== false
    },
    isBook() {
      return this.libraryItem?.mediaType === 'book'
    },
    asin() {
      return this.libraryItem?.media?.metadata?.asin || null
    },
    rating() {
      if (this.fetchedRating && (!this.asin || this.fetchedRating.asin === this.asin.replace(/[^a-zA-Z0-9]/g, '').toUpperCase())) {
        return this.fetchedRating
      }
      return this.libraryItem?.audibleRating || null
    },
    shouldShow() {
      if (!this.showAudibleRatings || !this.isBook) return false
      return !!(this.rating || (this.asin && this.loading))
    },
    formattedAverage() {
      if (!this.rating?.averageRating) return ''
      return Number(this.rating.averageRating).toFixed(1)
    },
    formattedCount() {
      const n = Number(this.rating?.numRatings) || 0
      if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`
      if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}K`
      return n.toLocaleString()
    }
  },
  watch: {
    'libraryItem.id': {
      immediate: true,
      handler() {
        this.maybeFetchRating()
      }
    },
    asin() {
      this.maybeFetchRating()
    }
  },
  methods: {
    async maybeFetchRating() {
      if (!this.showAudibleRatings || !this.isBook || !this.libraryItem?.id || !this.asin) return
      const key = `${this.libraryItem.id}:${this.asin}`
      if (this.lastFetchedKey === key) return

      const existing = this.libraryItem.audibleRating
      const normalizedAsin = this.asin.replace(/[^a-zA-Z0-9]/g, '').toUpperCase()
      const ttlMs = 7 * 24 * 60 * 60 * 1000
      if (existing && existing.asin === normalizedAsin && typeof existing.fetchedAt === 'number' && Date.now() - existing.fetchedAt < ttlMs) {
        this.lastFetchedKey = key
        return
      }

      this.lastFetchedKey = key
      this.loading = true
      try {
        const res = await this.$axios.$get(`/api/items/${this.libraryItem.id}/audible-rating`)
        if (res?.rating) {
          this.fetchedRating = res.rating
          this.$emit('rating-loaded', res.rating)
        }
      } catch (err) {
        console.warn('[AudibleRatingBadge] Failed to fetch Audible rating', err)
      } finally {
        this.loading = false
      }
    }
  }
}
</script>
