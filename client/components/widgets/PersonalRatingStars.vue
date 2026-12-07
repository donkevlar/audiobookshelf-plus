<template>
  <div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-sm">
    <span class="text-xs text-white/60 mr-0.5">My Rating</span>
    <div class="inline-flex items-center" @mouseleave="hoverStar = 0">
      <button
        v-for="star in 5"
        :key="star"
        type="button"
        :disabled="saving"
        :aria-label="`Rate ${star} ${star === 1 ? 'star' : 'stars'}`"
        class="p-0.5 cursor-pointer transition-transform hover:scale-115 focus:outline-none disabled:opacity-50"
        @mouseenter="hoverStar = star"
        @click="selectStar(star)"
      >
        <span
          class="material-symbols text-lg leading-none block"
          :class="star <= displayStars ? 'fill text-emerald-400' : 'text-white/25 hover:text-white/50'"
        >star</span>
      </button>
    </div>
    <button
      v-if="currentRating"
      type="button"
      :disabled="saving"
      aria-label="Clear rating"
      title="Clear rating"
      class="ml-0.5 text-white/40 hover:text-white/80 cursor-pointer flex items-center"
      @click="selectStar(null)"
    >
      <span class="material-symbols text-sm leading-none">close</span>
    </button>
  </div>
</template>

<script>
export default {
  props: {
    libraryItemId: {
      type: String,
      required: true
    }
  },
  data() {
    return {
      hoverStar: 0,
      saving: false
    }
  },
  computed: {
    currentRating() {
      const ratings = this.$store.state.user?.user?.bookRatings || {}
      const val = Number(ratings[this.libraryItemId])
      return Number.isInteger(val) && val >= 1 && val <= 5 ? val : 0
    },
    displayStars() {
      return this.hoverStar || this.currentRating
    }
  },
  methods: {
    async selectStar(star) {
      if (this.saving || !this.libraryItemId) return
      const nextRating = star === null || star === this.currentRating ? null : star
      const previousRating = this.currentRating || null

      this.$store.commit('user/setBookRating', { libraryItemId: this.libraryItemId, rating: nextRating })
      this.saving = true
      try {
        const res = await this.$axios.$patch(`/api/me/item/${this.libraryItemId}/rating`, { rating: nextRating })
        if (res && Object.prototype.hasOwnProperty.call(res, 'serverRating')) {
          this.$emit('server-rating-updated', res.serverRating)
        }
      } catch (err) {
        console.error('[PersonalRatingStars] Failed to save rating', err)
        this.$store.commit('user/setBookRating', { libraryItemId: this.libraryItemId, rating: previousRating })
        this.$toast.error('Failed to save rating')
      } finally {
        this.saving = false
      }
    }
  }
}
</script>
