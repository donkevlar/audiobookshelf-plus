<template>
  <modals-modal v-model="show" name="switch-profile" :width="680" :z-index="75" :processing="processing" :bg-opacity="85">
    <template #outer>
      <div class="absolute top-0 left-0 p-5 w-2/3 overflow-hidden pointer-events-none">
        <p class="text-2xl sm:text-3xl text-white truncate font-semibold">
          <template v-if="viewMode === 'pin'">Enter Profile PIN</template>
          <template v-else-if="viewMode === 'add'">{{ reauthUsername ? `Sign in as ${reauthUsername}` : 'Add Profile' }}</template>
          <template v-else>Who's listening?</template>
        </p>
      </div>
    </template>

    <div class="px-5 sm:px-8 py-6 w-full bg-bg rounded-xl shadow-2xl border border-white/10">
      <!-- Profile Grid View -->
      <div v-if="viewMode === 'grid'">
        <div class="flex items-center justify-between gap-2 mb-5">
          <p class="text-sm text-gray-300">
            Select a signed-in profile to switch instantly.
          </p>
          <button
            v-if="profiles.length > 0 && !isCurrentUserPinLockedOut"
            type="button"
            class="text-xs font-medium px-3 py-1.5 rounded-md border transition-colors cursor-pointer"
            :class="manageMode ? 'border-yellow-400 text-yellow-300 bg-yellow-400/10' : 'border-white/15 text-gray-300 hover:text-white hover:border-white/30'"
            @click="manageMode = !manageMode"
          >
            {{ manageMode ? 'Done' : 'Manage Profiles' }}
          </button>
        </div>

        <p v-if="error" class="mb-4 text-sm text-error bg-error/10 border border-error/30 rounded-md px-3 py-2 text-center">
          {{ error }}
        </p>

        <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 sm:gap-5">
          <!-- Saved Profile Cards -->
          <div
            v-for="profile in profiles"
            :key="profile.id"
            class="group flex flex-col items-center relative"
          >
            <button
              type="button"
              :disabled="switchingProfileId !== null"
              class="relative w-24 h-24 sm:w-28 sm:h-28 rounded-xl flex items-center justify-center shadow-lg transition-all duration-150 cursor-pointer focus:outline-none"
              :class="[
                isCurrentProfile(profile)
                  ? 'ring-3 ring-white scale-[1.02]'
                  : 'ring-2 ring-transparent group-hover:ring-white/80 group-hover:scale-105',
                manageMode ? 'opacity-90' : ''
              ]"
              :style="getAvatarStyle(profile.username)"
              @click="onProfileCardClick(profile)"
            >
              <span class="text-3xl sm:text-4xl font-bold text-white tracking-wide drop-shadow select-none">
                {{ getInitials(profile.username) }}
              </span>

              <!-- Kid Pill Badge -->
              <span
                v-if="profile.isKidProfile"
                class="absolute bottom-1.5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-bold uppercase tracking-wider text-yellow-300 border border-yellow-300/40 leading-none"
              >
                KIDS
              </span>

              <!-- PIN Lock Indicator -->
              <span
                v-if="!isCurrentProfile(profile) && !manageMode && (profile.requirePinOnSwitch || isCurrentUserPinLockedOut)"
                class="absolute top-1.5 left-1.5 w-5 h-5 rounded-full bg-black/65 text-white/90 flex items-center justify-center"
                title="PIN protected"
              >
                <span class="material-symbols text-xs leading-none">lock</span>
              </span>

              <!-- Active Check Badge -->
              <span
                v-if="isCurrentProfile(profile)"
                class="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-success text-white flex items-center justify-center shadow-md border-2 border-bg"
                title="Current profile"
              >
                <span class="material-symbols text-sm leading-none">check</span>
              </span>

              <!-- Switching Spinner -->
              <div
                v-if="switchingProfileId === profile.id"
                class="absolute inset-0 rounded-xl bg-black/60 flex items-center justify-center"
              >
                <ui-loading-indicator />
              </div>

              <!-- Manage Mode Sign Out Overlay -->
              <button
                v-if="manageMode && !isCurrentProfile(profile)"
                type="button"
                title="Sign out this profile"
                class="absolute -top-2 -right-2 w-7 h-7 rounded-full bg-error text-white flex items-center justify-center shadow-md border-2 border-bg hover:brightness-110 cursor-pointer"
                @click.stop="signOutProfile(profile)"
              >
                <span class="material-symbols text-base leading-none">close</span>
              </button>
            </button>

            <p class="mt-2.5 text-sm font-medium text-white truncate max-w-[7.5rem] text-center" :title="profile.username">
              {{ profile.username }}
            </p>
            <div class="flex items-center gap-1 mt-0.5">
              <span v-if="isCurrentProfile(profile)" class="text-[11px] font-semibold text-success">
                Active
              </span>
              <span v-else-if="!profile.refreshToken" class="text-[11px] text-yellow-300">
                Sign in needed
              </span>
              <span v-else-if="profile.isKidProfile" class="text-[11px] text-yellow-300">
                Kid Profile
              </span>
              <span v-else class="text-[11px] text-gray-400 capitalize">
                {{ profile.type || 'user' }}
              </span>
            </div>
          </div>

          <!-- Add Profile Tile -->
          <div class="group flex flex-col items-center">
            <button
              type="button"
              :disabled="switchingProfileId !== null"
              class="w-24 h-24 sm:w-28 sm:h-28 rounded-xl border-2 border-dashed border-white/25 bg-white/5 hover:bg-white/10 hover:border-white/60 flex items-center justify-center transition-all duration-150 cursor-pointer group-hover:scale-105"
              @click="openAddProfileForm()"
            >
              <span class="material-symbols text-4xl text-gray-300 group-hover:text-white">add</span>
            </button>
            <p class="mt-2.5 text-sm font-medium text-gray-300 group-hover:text-white text-center">
              Add Profile
            </p>
            <span class="text-[11px] text-gray-500 mt-0.5">Sign in</span>
          </div>
        </div>

        <div class="mt-6 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-400">
          <span>{{ profiles.length }} {{ profiles.length === 1 ? 'profile' : 'profiles' }} on this browser</span>
          <button
            type="button"
            class="text-gray-200 hover:text-white underline cursor-pointer"
            @click="goToAccount"
          >
            Account Settings
          </button>
        </div>
      </div>

      <!-- PIN Verification View -->
      <div v-else-if="viewMode === 'pin'" class="max-w-sm mx-auto text-center">
        <button
          type="button"
          class="inline-flex items-center gap-1 text-sm text-gray-300 hover:text-white mb-4 cursor-pointer"
          @click="backToGrid"
        >
          <span class="material-symbols text-lg">arrow_back</span>
          Back to profiles
        </button>

        <div v-if="pendingPinProfile" class="flex flex-col items-center mb-4">
          <div
            class="w-16 h-16 rounded-xl flex items-center justify-center shadow-lg mb-2"
            :style="getAvatarStyle(pendingPinProfile.username)"
          >
            <span class="text-2xl font-bold text-white select-none">{{ getInitials(pendingPinProfile.username) }}</span>
          </div>
          <p class="text-base font-semibold text-white">Switch to {{ pendingPinProfile.username }}</p>
          <p class="text-xs text-gray-400 mt-0.5">
            Enter {{ pinOwnerLabel }} PIN (4–6 digits) to continue
          </p>
        </div>

        <p v-if="error" class="mb-4 text-sm text-error bg-error/10 border border-error/30 rounded-md px-3 py-2">
          {{ error }}
        </p>

        <form @submit.prevent="submitPinSwitch">
          <input
            ref="pinInput"
            v-model="pinValue"
            type="password"
            inputmode="numeric"
            pattern="[0-9]*"
            maxlength="6"
            autocomplete="one-time-code"
            placeholder="••••"
            :disabled="processing"
            class="w-48 mx-auto block text-center text-2xl tracking-[0.5em] font-mono bg-primary border border-white/20 rounded-lg px-4 py-2.5 text-white focus:outline-none focus:border-white/60 mb-4"
            @input="onPinInput"
          />

          <div class="grid grid-cols-3 gap-2 max-w-[220px] mx-auto mb-5">
            <button
              v-for="digit in ['1', '2', '3', '4', '5', '6', '7', '8', '9']"
              :key="digit"
              type="button"
              :disabled="processing"
              class="h-11 rounded-lg bg-primary/80 hover:bg-white/15 border border-white/10 text-lg font-semibold text-white cursor-pointer"
              @click="appendPinDigit(digit)"
            >
              {{ digit }}
            </button>
            <button
              type="button"
              :disabled="processing"
              class="h-11 rounded-lg bg-primary/40 hover:bg-white/10 border border-white/10 text-xs text-gray-300 cursor-pointer"
              @click="pinValue = ''"
            >
              Clear
            </button>
            <button
              type="button"
              :disabled="processing"
              class="h-11 rounded-lg bg-primary/80 hover:bg-white/15 border border-white/10 text-lg font-semibold text-white cursor-pointer"
              @click="appendPinDigit('0')"
            >
              0
            </button>
            <button
              type="button"
              :disabled="processing"
              class="h-11 rounded-lg bg-primary/40 hover:bg-white/10 border border-white/10 text-gray-300 flex items-center justify-center cursor-pointer"
              @click="pinValue = pinValue.slice(0, -1)"
            >
              <span class="material-symbols text-lg">backspace</span>
            </button>
          </div>

          <div class="flex items-center justify-center gap-2">
            <ui-btn type="button" color="bg-primary" :disabled="processing" @click="backToGrid">
              {{ $strings.ButtonCancel }}
            </ui-btn>
            <ui-btn type="submit" color="bg-success" :loading="processing" :disabled="pinValue.length < 4">
              Unlock &amp; Switch
            </ui-btn>
          </div>
        </form>
      </div>

      <!-- Add Profile / Re-auth Form View -->
      <div v-else>
        <button
          type="button"
          class="inline-flex items-center gap-1 text-sm text-gray-300 hover:text-white mb-4 cursor-pointer"
          @click="backToGrid"
        >
          <span class="material-symbols text-lg">arrow_back</span>
          Back to profiles
        </button>

        <p v-if="reauthUsername" class="text-sm text-gray-300 mb-4">
          Your saved session for <strong class="text-white">{{ reauthUsername }}</strong> expired. Enter your password to sign back in and switch.
        </p>
        <p v-else class="text-sm text-gray-300 mb-4">
          Sign in with another account on this server. Your current profile will stay signed in for 1-click switching.
        </p>

        <p v-if="error" class="mb-4 text-sm text-error bg-error/10 border border-error/30 rounded-md px-3 py-2">
          {{ error }}
        </p>

        <form @submit.prevent="submitAddProfile">
          <div class="mb-3">
            <label class="block text-xs text-gray-300 uppercase mb-1">{{ $strings.LabelUsername }}</label>
            <ui-text-input
              v-model.trim="formUsername"
              :disabled="processing || !!reauthUsername"
              autocomplete="username"
              class="w-full"
              inputName="profile-username"
            />
          </div>

          <div class="mb-4">
            <label class="block text-xs text-gray-300 uppercase mb-1">{{ $strings.LabelPassword }}</label>
            <ui-text-input
              v-model="formPassword"
              type="password"
              :disabled="processing"
              autocomplete="current-password"
              class="w-full"
              inputName="profile-password"
            />
          </div>

          <div class="flex items-center justify-end gap-2 pt-2">
            <ui-btn type="button" color="bg-primary" :disabled="processing" @click="backToGrid">
              {{ $strings.ButtonCancel }}
            </ui-btn>
            <ui-btn type="submit" color="bg-success" :loading="processing" :disabled="!formUsername">
              Sign In &amp; Switch
            </ui-btn>
          </div>
        </form>
      </div>
    </div>
  </modals-modal>
</template>

<script>
import {
  getProfileAvatarStyle,
  getProfileInitials,
  getSavedProfiles,
  removeSavedProfile,
  saveProfileSession
} from '@/plugins/profiles'

export default {
  data() {
    return {
      profiles: [],
      viewMode: 'grid',
      manageMode: false,
      processing: false,
      switchingProfileId: null,
      error: null,
      reauthUsername: null,
      formUsername: '',
      formPassword: '',
      pendingPinProfile: null,
      pinOwnerLabel: 'Profile',
      pinValue: ''
    }
  },
  watch: {
    show(newVal) {
      if (newVal) {
        this.initModal()
      }
    }
  },
  computed: {
    show: {
      get() {
        return this.$store.state.showProfileSwitcherModal
      },
      set(val) {
        this.$store.commit('setShowProfileSwitcherModal', val)
      }
    },
    currentUser() {
      return this.$store.state.user.user
    },
    isCurrentUserPinLockedOut() {
      return Boolean(this.currentUser?.parentalControls?.enabled && this.currentUser?.parentalControls?.requirePinToSwitchOut)
    }
  },
  methods: {
    getInitials(username) {
      return getProfileInitials(username)
    },
    getAvatarStyle(username) {
      return getProfileAvatarStyle(username)
    },
    isCurrentProfile(profile) {
      return !!this.currentUser && this.currentUser.id === profile.id
    },
    refreshProfileList() {
      if (this.currentUser?.id) {
        saveProfileSession(this.currentUser, {
          accessToken: this.$store.getters['user/getToken']
        })
      }
      const list = getSavedProfiles()
      if (this.currentUser?.id) {
        list.sort((a, b) => {
          if (a.id === this.currentUser.id) return -1
          if (b.id === this.currentUser.id) return 1
          return (b.lastUsedAt || 0) - (a.lastUsedAt || 0)
        })
      }
      this.profiles = list
    },
    initModal() {
      this.viewMode = 'grid'
      this.manageMode = false
      this.error = null
      this.reauthUsername = null
      this.formUsername = ''
      this.formPassword = ''
      this.pendingPinProfile = null
      this.pinValue = ''
      this.switchingProfileId = null
      this.refreshProfileList()
    },
    openAddProfileForm(username = null) {
      this.error = null
      this.reauthUsername = username || null
      this.formUsername = username || ''
      this.formPassword = ''
      this.viewMode = 'add'
    },
    openPinPrompt(profile, ownerLabel = null) {
      this.error = null
      this.pendingPinProfile = profile
      this.pinOwnerLabel = ownerLabel || (profile.requirePinOnSwitch ? `${profile.username}'s` : 'Parent')
      this.pinValue = ''
      this.viewMode = 'pin'
      this.$nextTick(() => {
        if (this.$refs.pinInput) this.$refs.pinInput.focus()
      })
    },
    onPinInput() {
      this.pinValue = (this.pinValue || '').replace(/\D+/g, '').slice(0, 6)
    },
    appendPinDigit(digit) {
      if (this.pinValue.length >= 6) return
      this.pinValue += digit
    },
    backToGrid() {
      this.error = null
      this.reauthUsername = null
      this.formPassword = ''
      this.pendingPinProfile = null
      this.pinValue = ''
      this.viewMode = 'grid'
      this.refreshProfileList()
    },
    async onProfileCardClick(profile) {
      if (this.manageMode) return
      if (this.isCurrentProfile(profile)) {
        this.show = false
        return
      }

      if (!profile.refreshToken) {
        this.openAddProfileForm(profile.username)
        return
      }

      // If we already know this switch requires a PIN, show the PIN pad immediately
      if (profile.requirePinOnSwitch) {
        this.openPinPrompt(profile, `${profile.username}'s`)
        return
      }

      await this.executeProfileSwitch(profile, null)
    },
    async executeProfileSwitch(profile, pin = null) {
      this.error = null
      this.switchingProfileId = profile.id
      this.processing = Boolean(pin)
      try {
        await this.$store.dispatch('user/switchProfile', {
          userId: profile.id,
          refreshToken: profile.refreshToken,
          pin
        })
        this.$toast.success(`Switched to ${profile.username}`)
        this.show = false
      } catch (err) {
        console.error('[SwitchProfileModal] Failed to switch profile', err)
        const status = err?.response?.status
        const code = err?.response?.data?.code
        if (status === 403 && (code === 'PROFILE_PIN_REQUIRED' || code === 'INVALID_PROFILE_PIN')) {
          const owner = err.response.data.pinOwner
          this.openPinPrompt(profile, owner === 'Parent' ? 'Parent' : `${owner || profile.username}'s`)
          if (code === 'INVALID_PROFILE_PIN') {
            this.error = 'Incorrect PIN. Please try again.'
          }
        } else if (status === 429 && code === 'PIN_RATE_LIMITED') {
          this.error = err.response.data.error || 'Too many failed PIN attempts. Please wait.'
        } else if (status === 401 || err?.requiresReauth) {
          this.openAddProfileForm(profile.username)
        } else {
          this.error = err?.response?.data?.error || err?.response?.data || 'Failed to switch profile'
        }
      } finally {
        this.switchingProfileId = null
        this.processing = false
      }
    },
    async submitPinSwitch() {
      if (!this.pendingPinProfile || this.pinValue.length < 4) return
      await this.executeProfileSwitch(this.pendingPinProfile, this.pinValue)
    },
    async submitAddProfile() {
      if (!this.formUsername) return
      this.error = null
      this.processing = true
      try {
        const authRes = await this.$axios.$post(
          '/login',
          {
            username: this.formUsername,
            password: this.formPassword || ''
          },
          {
            headers: {
              'x-return-tokens': 'true'
            },
            _skipAuthInterceptor: true
          }
        )

        if (authRes?.error || !authRes?.user) {
          this.error = authRes?.error || 'Invalid username or password'
          return
        }

        await this.$store.dispatch('user/applyProfileSession', authRes)
        this.$toast.success(`Switched to ${authRes.user.username}`)
        this.show = false
      } catch (err) {
        console.error('[SwitchProfileModal] Failed to sign in profile', err)
        const msg = err?.response?.data?.error || err?.response?.data
        this.error = typeof msg === 'string' && msg ? msg : 'Invalid username or password'
      } finally {
        this.processing = false
      }
    },
    async signOutProfile(profile) {
      if (!profile || this.isCurrentProfile(profile)) return
      this.processing = true
      this.error = null
      try {
        if (profile.refreshToken) {
          await this.$axios
            .$post('/logout', null, {
              headers: {
                'x-refresh-token': profile.refreshToken
              },
              _skipAuthInterceptor: true
            })
            .catch((err) => {
              console.warn('[SwitchProfileModal] Background profile logout request failed (removing locally)', err)
            })
        }
        removeSavedProfile(profile.id)
        this.refreshProfileList()
        this.$toast.info(`Signed out ${profile.username}`)
      } finally {
        this.processing = false
      }
    },
    goToAccount() {
      this.show = false
      this.$router.push('/account')
    }
  }
}
</script>
