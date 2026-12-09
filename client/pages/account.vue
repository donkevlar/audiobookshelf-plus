<template>
  <div id="page-wrapper" class="page p-6 overflow-y-auto relative" :class="streamLibraryItem ? 'streaming' : ''">
    <div class="w-full max-w-2xl mx-auto">
      <div class="flex items-center gap-3">
        <h1 class="text-2xl">{{ $strings.HeaderAccount }}</h1>
        <span
          v-if="isKidProfile"
          class="px-2 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider bg-yellow-400/20 text-yellow-300 border border-yellow-400/40"
        >
          Kid Profile
        </span>
      </div>

      <div class="my-4">
        <div class="flex -mx-2">
          <div class="w-2/3 px-2">
            <ui-text-input-with-label disabled :value="username" :label="$strings.LabelUsername" />
          </div>
          <div class="w-1/3 px-2">
            <ui-text-input-with-label disabled :value="usertype" :label="$strings.LabelAccountType" />
          </div>
        </div>
        <div class="py-4">
          <p class="px-1 text-sm font-semibold">{{ $strings.LabelLanguage }}</p>
          <ui-dropdown v-model="selectedLanguage" :items="$languageCodeOptions" small class="max-w-48" @input="updateLocalLanguage" />
        </div>

        <div v-if="canCustomizeTheme">
          <div class="w-full h-px bg-white/10 my-4" />

          <div class="bg-primary/25 border border-white/10 rounded-xl p-4 sm:p-5">
            <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 class="text-lg font-semibold text-white">Color Theme</h2>
                <p class="text-xs text-gray-400">Choose your personal color theme. Selections preview live until saved.</p>
                <p v-if="!allowUserColorOverride && userIsAdminOrUp" class="text-[11px] text-yellow-300 mt-1">User theme overrides are disabled globally; available to admins only.</p>
              </div>
              <ui-btn v-if="selectedColorScheme !== 'custom'" small color="bg-primary" @click="startCustomThemeFromCurrent">
                Customize Colors
              </ui-btn>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              <!-- Use Server Default Card -->
              <button
                type="button"
                class="text-left rounded-lg p-3 border transition-all cursor-pointer relative"
                :class="!selectedColorScheme ? 'border-yellow-400 bg-white/10 ring-1 ring-yellow-400/60' : 'border-white/10 bg-bg/60 hover:bg-white/5 hover:border-white/25'"
                @click="selectColorScheme(null)"
              >
                <div class="flex items-center justify-between gap-2 mb-1.5">
                  <span class="text-sm font-semibold text-white truncate">Use Server Default</span>
                  <span v-if="!selectedColorScheme" class="material-symbols text-lg text-yellow-400 shrink-0">check_circle</span>
                </div>
                <p class="text-xs text-gray-400 mb-2.5 min-h-[2rem]">Follows server theme ({{ serverPresetLabel }}).</p>
                <div class="flex items-center gap-1.5">
                  <span class="w-5 h-5 rounded-full border border-white/25" :style="{ backgroundColor: serverPalette.primary }" title="Primary Chrome" />
                  <span class="w-5 h-5 rounded-full border border-white/25" :style="{ backgroundColor: serverPalette.bg }" title="Background" />
                  <span class="w-5 h-5 rounded-full border border-white/25" :style="{ backgroundColor: serverPalette.secondary }" title="Secondary Surface" />
                  <span class="w-5 h-5 rounded-full border border-white/25" :style="{ backgroundColor: serverPalette.accent }" title="Accent" />
                </div>
              </button>

              <!-- 12 Curated Preset Cards -->
              <button
                v-for="preset in brandingPresets"
                :key="preset.id"
                type="button"
                class="text-left rounded-lg p-3 border transition-all cursor-pointer relative"
                :class="selectedColorScheme === preset.id ? 'border-yellow-400 bg-white/10 ring-1 ring-yellow-400/60' : 'border-white/10 bg-bg/60 hover:bg-white/5 hover:border-white/25'"
                @click="selectColorScheme(preset.id)"
              >
                <div class="flex items-center justify-between gap-2 mb-1.5">
                  <span class="text-sm font-semibold text-white truncate">{{ preset.name }}</span>
                  <span v-if="selectedColorScheme === preset.id" class="material-symbols text-lg text-yellow-400 shrink-0">check_circle</span>
                </div>
                <p class="text-xs text-gray-400 mb-2.5 min-h-[2rem]">{{ preset.description }}</p>
                <div class="flex items-center gap-1.5">
                  <span class="w-5 h-5 rounded-full border border-white/25" :style="{ backgroundColor: preset.colors.primary }" title="Primary Chrome" />
                  <span class="w-5 h-5 rounded-full border border-white/25" :style="{ backgroundColor: preset.colors.bg }" title="Background" />
                  <span class="w-5 h-5 rounded-full border border-white/25" :style="{ backgroundColor: preset.colors.secondary }" title="Secondary Surface" />
                  <span class="w-5 h-5 rounded-full border border-white/25" :style="{ backgroundColor: preset.colors.accent }" title="Accent" />
                </div>
              </button>

              <!-- Custom Option Card -->
              <button
                type="button"
                class="text-left rounded-lg p-3 border transition-all cursor-pointer relative"
                :class="selectedColorScheme === 'custom' ? 'border-yellow-400 bg-white/10 ring-1 ring-yellow-400/60' : 'border-white/10 bg-bg/60 hover:bg-white/5 hover:border-white/25'"
                @click="selectColorScheme('custom')"
              >
                <div class="flex items-center justify-between gap-2 mb-1.5">
                  <span class="text-sm font-semibold text-white flex items-center gap-1.5">
                    <span class="material-symbols text-base text-yellow-400">palette</span>
                    Custom Colors
                  </span>
                  <span v-if="selectedColorScheme === 'custom'" class="material-symbols text-lg text-yellow-400 shrink-0">check_circle</span>
                </div>
                <p class="text-xs text-gray-400 mb-2.5 min-h-[2rem]">Define your own 4-color palette with automatic surface shading.</p>
                <div class="flex items-center gap-1.5">
                  <span class="w-5 h-5 rounded-full border border-white/25" :style="{ backgroundColor: customThemeColors.primary }" />
                  <span class="w-5 h-5 rounded-full border border-white/25" :style="{ backgroundColor: customThemeColors.bg }" />
                  <span class="w-5 h-5 rounded-full border border-white/25" :style="{ backgroundColor: customThemeColors.secondary }" />
                  <span class="w-5 h-5 rounded-full border border-white/25" :style="{ backgroundColor: customThemeColors.accent }" />
                </div>
              </button>
            </div>

            <!-- Custom Color Pickers -->
            <div v-if="selectedColorScheme === 'custom'" class="mt-4 pt-4 border-t border-white/10">
              <h3 class="text-sm font-semibold text-white mb-3">Custom Palette</h3>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div v-for="field in customColorFields" :key="field.key" class="bg-bg/70 border border-white/10 rounded-lg p-3">
                  <label class="block text-xs font-medium text-gray-200 mb-1">{{ field.label }}</label>
                  <p class="text-[11px] text-gray-400 mb-2">{{ field.hint }}</p>
                  <div class="flex items-center gap-2">
                    <input
                      type="color"
                      :value="isValidHex(customThemeColors[field.key]) ? customThemeColors[field.key] : '#373838'"
                      class="w-9 h-9 rounded border border-white/20 bg-transparent cursor-pointer shrink-0"
                      @input="updateCustomThemeColor(field.key, $event.target.value)"
                    />
                    <ui-text-input
                      :value="customThemeColors[field.key]"
                      placeholder="#373838"
                      class="w-full font-mono text-xs"
                      @input="updateCustomThemeColor(field.key, $event)"
                    />
                  </div>
                </div>
              </div>

              <div v-if="themeContrastWarnings.length" class="mt-3 p-3 rounded-lg bg-warning/15 border border-warning/40 text-xs text-yellow-100 space-y-1">
                <p class="font-semibold flex items-center gap-1.5">
                  <span class="material-symbols text-base text-warning">warning</span>
                  Contrast notice (WCAG AA recommends ≥ 4.5:1):
                </p>
                <ul class="list-disc list-inside text-gray-200 space-y-0.5">
                  <li v-for="(warn, idx) in themeContrastWarnings" :key="idx">{{ warn }}</li>
                </ul>
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 mt-4 pt-3 border-t border-white/10">
              <ui-btn small color="bg-primary" :disabled="savingTheme || (!user?.brandingColorScheme && !selectedColorScheme)" @click="resetThemeToServerDefault">
                Reset to Server Default
              </ui-btn>
              <div class="flex items-center gap-2">
                <ui-btn v-if="hasUnsavedThemeChanges" small color="bg-primary" :disabled="savingTheme" @click="revertThemeDraft">
                  {{ $strings.ButtonCancel }}
                </ui-btn>
                <ui-btn small color="bg-success" :loading="savingTheme" :disabled="!isCustomThemeColorsValid || !hasUnsavedThemeChanges" @click="saveUserTheme">
                  {{ $strings.ButtonSave }}
                </ui-btn>
              </div>
            </div>
          </div>
        </div>

        <div v-if="canManageProfilePin">
          <div class="w-full h-px bg-white/10 my-4" />

          <div class="bg-primary/25 border border-white/10 rounded-xl p-4 sm:p-5">
            <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h2 class="text-lg font-semibold text-white flex items-center gap-2">
                  <span class="material-symbols text-xl text-yellow-400">lock</span>
                  Profile Switch PIN
                </h2>
                <p class="text-xs text-gray-400">
                  Protect switching into your profile (and unlocking Kid Profiles on shared devices) with a 4–6 digit PIN.
                </p>
              </div>
              <span
                class="px-2.5 py-0.5 rounded-full text-xs font-semibold"
                :class="hasProfilePin ? 'bg-success/20 text-success border border-success/40' : 'bg-white/5 text-gray-400 border border-white/10'"
              >
                {{ hasProfilePin ? 'PIN Active' : 'No PIN Set' }}
              </span>
            </div>

            <form class="space-y-3" @submit.prevent="saveProfilePin">
              <div v-if="hasProfilePin && !userIsAdminOrUp" class="max-w-xs">
                <ui-text-input-with-label
                  v-model="currentProfilePin"
                  type="password"
                  label="Current PIN"
                  placeholder="••••"
                  :disabled="savingPin"
                  @input="currentProfilePin = (currentProfilePin || '').replace(/\D+/g, '').slice(0, 6)"
                />
              </div>

              <div class="flex flex-wrap items-end gap-3">
                <div class="w-48">
                  <ui-text-input-with-label
                    v-model="newProfilePin"
                    type="password"
                    :label="hasProfilePin ? 'New PIN (4–6 digits)' : 'Set PIN (4–6 digits)'"
                    placeholder="••••"
                    :disabled="savingPin"
                    @input="newProfilePin = (newProfilePin || '').replace(/\D+/g, '').slice(0, 6)"
                  />
                </div>
                <div v-if="hasProfilePin || newProfilePin.length >= 4" class="flex items-center pb-2">
                  <ui-toggle-switch v-model="requirePinOnSwitch" :disabled="savingPin" />
                  <span class="ml-2 text-xs text-gray-200">Require PIN when switching into this profile</span>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-2 pt-1">
                <ui-btn type="submit" small color="bg-success" :loading="savingPin" :disabled="!canSubmitPin">
                  {{ hasProfilePin ? 'Update PIN Settings' : 'Save PIN' }}
                </ui-btn>
                <ui-btn v-if="hasProfilePin" type="button" small color="bg-error" :disabled="savingPin" @click="clearMyProfilePin">
                  Remove PIN
                </ui-btn>
              </div>
            </form>
          </div>
        </div>

        <div class="w-full h-px bg-white/10 my-4" />

        <p v-if="showChangePasswordForm" class="mb-4 text-lg">{{ $strings.HeaderChangePassword }}</p>
        <form v-if="showChangePasswordForm" @submit.prevent="submitChangePassword">
          <ui-text-input-with-label v-model="password" :disabled="changingPassword" type="password" :label="$strings.LabelPassword" class="my-2" />
          <ui-text-input-with-label v-model="newPassword" :disabled="changingPassword" type="password" :label="$strings.LabelNewPassword" class="my-2" />
          <ui-text-input-with-label v-model="confirmPassword" :disabled="changingPassword" type="password" :label="$strings.LabelConfirmPassword" class="my-2" />
          <div class="flex items-center py-2">
            <p v-if="isRoot" class="text-error py-2 text-xs">* {{ $strings.NoteChangeRootPassword }}</p>
            <div class="grow" />
            <ui-btn v-show="(password && newPassword && confirmPassword) || isRoot" type="submit" :loading="changingPassword" color="bg-success">{{ $strings.ButtonSubmit }}</ui-btn>
          </div>
        </form>
      </div>

      <div v-if="showEreaderTable">
        <div class="w-full h-px bg-white/10 my-4" />

        <app-settings-content :header-text="$strings.HeaderEreaderDevices">
          <template #header-items>
            <div class="grow" />

            <ui-btn color="bg-primary" small @click="addNewDeviceClick">{{ $strings.ButtonAddDevice }}</ui-btn>
          </template>

          <table v-if="ereaderDevices.length" class="tracksTable mt-4">
            <tr>
              <th class="text-left">{{ $strings.LabelName }}</th>
              <th class="text-left">{{ $strings.LabelEmail }}</th>
              <th class="w-40"></th>
            </tr>
            <tr v-for="device in ereaderDevices" :key="device.name">
              <td>
                <p class="text-sm md:text-base text-gray-100">{{ device.name }}</p>
              </td>
              <td class="text-left">
                <p class="text-sm md:text-base text-gray-100">{{ device.email }}</p>
              </td>
              <td class="w-40">
                <div class="flex justify-end items-center h-10">
                  <ui-icon-btn icon="edit" borderless :size="8" icon-font-size="1.1rem" :disabled="deletingDeviceName === device.name || device.users?.length !== 1" class="mx-1" @click="editDeviceClick(device)" />
                  <ui-icon-btn icon="delete" borderless :size="8" icon-font-size="1.1rem" :disabled="deletingDeviceName === device.name || device.users?.length !== 1" @click="deleteDeviceClick(device)" />
                </div>
              </td>
            </tr>
          </table>
          <div v-else-if="!loading" class="text-center py-4">
            <p class="text-lg text-gray-100">{{ $strings.MessageNoDevices }}</p>
          </div>
        </app-settings-content>
      </div>

      <div v-if="!isGuest">
        <div class="w-full h-px bg-white/10 my-4" />

        <app-settings-content :header-text="$strings.HeaderSessions">
          <table v-if="authSessions.length" class="tracksTable mt-4 table-fixed w-full">
            <tr>
              <th class="text-left">{{ $strings.LabelDeviceInfo }}</th>
              <th class="text-left hidden sm:table-cell w-36">{{ $strings.LabelIpAddress }}</th>
              <th class="text-left w-30 sm:w-40">{{ $strings.LabelLastUpdate }}</th>
              <th class="w-12"></th>
            </tr>
            <tr v-for="session in authSessions" :key="session.id">
              <td class="max-w-0">
                <div class="flex items-center gap-0.5 min-w-0">
                  <span class="text-sm text-gray-100 truncate min-w-0" :title="session.userAgent">{{ getSessionDeviceLabel(session) }}</span>
                  <ui-tooltip v-if="session.current" direction="top" :text="$strings.LabelCurrent" class="inline-flex shrink-0">
                    <span class="material-symbols text-success text-sm leading-none">check</span>
                  </ui-tooltip>
                </div>
              </td>
              <td class="hidden sm:table-cell w-36">
                <p class="text-sm text-gray-100 truncate" :title="session.ipAddress">{{ session.ipAddress || '-' }}</p>
              </td>
              <td class="w-30 sm:w-40">
                <ui-tooltip v-if="session.updatedAt" direction="top" :text="$formatDatetime(session.updatedAt, dateFormat, timeFormat)">
                  <p class="text-xs sm:text-sm text-gray-100">{{ $dateDistanceFromNow(session.updatedAt) }}</p>
                </ui-tooltip>
              </td>
              <td class="w-12">
                <div class="flex justify-end items-center h-10">
                  <ui-icon-btn icon="delete" borderless :size="8" icon-font-size="1.1rem" :disabled="deletingSessionId === session.id || loadingAuthSessions" @click="deleteAuthSessionClick(session)" />
                </div>
              </td>
            </tr>
          </table>
          <div v-if="authSessionsNumPages > 1" class="flex items-center justify-end py-1">
            <ui-icon-btn icon="arrow_back_ios_new" :size="7" icon-font-size="1rem" class="mx-1" :disabled="loadingAuthSessions || authSessionsPage === 0" @click="prevAuthSessionsPage" />
            <p class="text-sm mx-1">{{ $getString('LabelPaginationPageXOfY', [authSessionsPage + 1, authSessionsNumPages]) }}</p>
            <ui-icon-btn icon="arrow_forward_ios" :size="7" icon-font-size="1rem" class="mx-1" :disabled="loadingAuthSessions || authSessionsPage >= authSessionsNumPages - 1" @click="nextAuthSessionsPage" />
          </div>
        </app-settings-content>
      </div>

      <div class="py-4 mt-8 flex flex-wrap gap-2">
        <ui-btn color="bg-primary flex items-center text-lg" :disabled="loggingOut" @click="openProfileSwitcher"><span class="material-symbols mr-4 icon-text">switch_account</span>Switch Profile</ui-btn>
        <ui-btn v-if="!isGuest" color="bg-primary flex items-center text-lg" :disabled="loggingOut" @click="logout(true)"> <span class="material-symbols mr-4 icon-text">devices</span>{{ $strings.ButtonLogoutAllDevices }} </ui-btn>
        <ui-btn color="bg-primary flex items-center text-lg" :disabled="loggingOut" @click="logout(false)"><span class="material-symbols mr-4 icon-text">logout</span>{{ $strings.ButtonLogout }}</ui-btn>
      </div>

      <modals-emails-user-e-reader-device-modal v-model="showEReaderDeviceModal" :existing-devices="revisedEreaderDevices" :ereader-device="selectedEReaderDevice" @update="ereaderDevicesUpdated" />
    </div>
  </div>
</template>

<script>
import { BRANDING_PRESETS, applyBranding, getContrastRatio, getPresetById, resolvePalette } from '@/plugins/branding'
import { getSavedProfile, removeSavedProfile } from '@/plugins/profiles'

const HEX_RE = /^#[0-9a-fA-F]{6}$/

export default {
  data() {
    return {
      loading: false,
      password: null,
      newPassword: null,
      confirmPassword: null,
      changingPassword: false,
      loggingOut: false,
      authSessions: [],
      authSessionsPage: 0,
      authSessionsNumPages: 0,
      authSessionsItemsPerPage: 10,
      loadingAuthSessions: false,
      deletingSessionId: null,
      selectedLanguage: '',
      newEReaderDevice: {
        name: '',
        email: ''
      },
      ereaderDevices: [],
      deletingDeviceName: null,
      selectedEReaderDevice: null,
      showEReaderDeviceModal: false,
      brandingPresets: BRANDING_PRESETS,
      selectedColorScheme: null,
      savingTheme: false,
      currentProfilePin: '',
      newProfilePin: '',
      requirePinOnSwitch: true,
      savingPin: false,
      customThemeColors: {
        bg: '#373838',
        primary: '#232323',
        secondary: '#2e2e2e',
        accent: '#1ad691'
      },
      customColorFields: [
        { key: 'primary', label: 'Primary Chrome', hint: 'Top bar, player & inputs' },
        { key: 'bg', label: 'Surface Background', hint: 'Cards, modals & sidebars' },
        { key: 'secondary', label: 'Secondary Surface', hint: 'Subtle containers & tables' },
        { key: 'accent', label: 'Accent', hint: 'Play button & key actions' }
      ]
    }
  },
  computed: {
    streamLibraryItem() {
      return this.$store.state.streamLibraryItem
    },
    user() {
      return this.$store.state.user.user || null
    },
    username() {
      return this.user?.username || ''
    },
    usertype() {
      return this.user?.type || ''
    },
    isRoot() {
      return this.usertype === 'root'
    },
    isGuest() {
      return this.usertype === 'guest'
    },
    isKidProfile() {
      return Boolean(this.user?.parentalControls?.enabled && this.user?.parentalControls?.isKidProfile)
    },
    hasProfilePin() {
      return Boolean(this.user?.hasProfilePin)
    },
    canManageProfilePin() {
      if (!this.user || this.isGuest) return false
      if (this.user.isLocked && !this.userIsAdminOrUp) return false
      return true
    },
    canSubmitPin() {
      if (this.savingPin) return false
      if (this.newProfilePin.length >= 4) return true
      if (this.hasProfilePin && this.requirePinOnSwitch !== Boolean(this.user?.requirePinOnSwitch)) return true
      return false
    },
    userIsAdminOrUp() {
      return this.$store.getters['user/getIsAdminOrUp']
    },
    serverBranding() {
      return this.$store.getters.getBranding
    },
    serverPalette() {
      return resolvePalette(this.serverBranding)
    },
    serverPresetLabel() {
      const scheme = this.serverBranding?.colorScheme || 'default'
      if (scheme === 'custom') return 'Custom'
      return getPresetById(scheme).name
    },
    allowUserColorOverride() {
      return this.serverBranding?.allowUserColorOverride !== false
    },
    canCustomizeTheme() {
      return this.allowUserColorOverride || this.userIsAdminOrUp
    },
    routerBasePath() {
      return this.$store.state.routerBasePath || ''
    },
    isCustomThemeColorsValid() {
      if (this.selectedColorScheme !== 'custom') return true
      return ['bg', 'primary', 'secondary', 'accent'].every((k) => HEX_RE.test((this.customThemeColors[k] || '').trim()))
    },
    themeContrastWarnings() {
      if (this.selectedColorScheme !== 'custom' || !this.isCustomThemeColorsValid) return []
      const warnings = []
      const whiteOnBg = getContrastRatio('#ffffff', this.customThemeColors.bg)
      const whiteOnPrimary = getContrastRatio('#ffffff', this.customThemeColors.primary)
      const primaryOnAccent = getContrastRatio(this.customThemeColors.primary, this.customThemeColors.accent)
      if (whiteOnBg < 4.5) warnings.push(`White text on Surface Background is ${whiteOnBg}:1 (darken Surface Background).`)
      if (whiteOnPrimary < 4.5) warnings.push(`White text on Primary Chrome is ${whiteOnPrimary}:1 (darken Primary Chrome).`)
      if (primaryOnAccent < 4.5) warnings.push(`Primary icon on Accent button is ${primaryOnAccent}:1 (brighten Accent or darken Primary Chrome).`)
      return warnings
    },
    hasUnsavedThemeChanges() {
      const savedScheme = this.user?.brandingColorScheme || null
      if ((this.selectedColorScheme || null) !== savedScheme) return true
      if (this.selectedColorScheme === 'custom') {
        return JSON.stringify(this.user?.brandingCustomColors || null) !== JSON.stringify(this.normalizedCustomThemeColors())
      }
      return false
    },
    isPasswordAuthEnabled() {
      const activeAuthMethods = this.$store.getters['getServerSetting']('authActiveAuthMethods') || []
      return activeAuthMethods.includes('local')
    },
    showChangePasswordForm() {
      return !this.isGuest && this.isPasswordAuthEnabled
    },
    showEreaderTable() {
      return this.usertype !== 'root' && this.usertype !== 'admin' && this.user?.permissions?.createEreader
    },
    revisedEreaderDevices() {
      return this.ereaderDevices.filter((device) => device.users?.length === 1)
    },
    dateFormat() {
      return this.$store.getters['getServerSetting']('dateFormat')
    },
    timeFormat() {
      return this.$store.getters['getServerSetting']('timeFormat')
    }
  },
  methods: {
    updateLocalLanguage(lang) {
      this.$setLanguageCode(lang)
    },
    isValidHex(val) {
      return HEX_RE.test((val || '').trim())
    },
    normalizedCustomThemeColors() {
      return {
        bg: (this.customThemeColors.bg || '').trim().toLowerCase(),
        primary: (this.customThemeColors.primary || '').trim().toLowerCase(),
        secondary: (this.customThemeColors.secondary || '').trim().toLowerCase(),
        accent: (this.customThemeColors.accent || '').trim().toLowerCase()
      }
    },
    loadUserThemeFromStore() {
      const savedScheme = this.user?.brandingColorScheme || null
      this.selectedColorScheme = savedScheme
      const fallback = this.serverPalette
      const savedCustom = this.user?.brandingCustomColors
      this.customThemeColors = {
        bg: savedCustom?.bg || fallback.bg,
        primary: savedCustom?.primary || fallback.primary,
        secondary: savedCustom?.secondary || fallback.secondary,
        accent: savedCustom?.accent || fallback.accent
      }
    },
    previewUserTheme() {
      const base = this.serverBranding
      const draft = this.selectedColorScheme
        ? {
            ...base,
            colorScheme: this.selectedColorScheme,
            customColors: this.selectedColorScheme === 'custom' ? { ...this.customThemeColors } : null
          }
        : base
      applyBranding(draft, this.routerBasePath, { persist: false })
    },
    selectColorScheme(schemeId) {
      this.selectedColorScheme = schemeId || null
      this.previewUserTheme()
    },
    startCustomThemeFromCurrent() {
      const sourcePalette = this.selectedColorScheme
        ? resolvePalette({ colorScheme: this.selectedColorScheme, customColors: this.customThemeColors })
        : this.serverPalette
      this.customThemeColors = {
        bg: sourcePalette.bg,
        primary: sourcePalette.primary,
        secondary: sourcePalette.secondary,
        accent: sourcePalette.accent
      }
      this.selectedColorScheme = 'custom'
      this.previewUserTheme()
    },
    updateCustomThemeColor(key, value) {
      this.$set(this.customThemeColors, key, String(value || '').trim())
      if (this.isCustomThemeColorsValid) {
        this.previewUserTheme()
      }
    },
    revertThemeDraft() {
      this.loadUserThemeFromStore()
      applyBranding(this.$store.getters.getEffectiveBranding, this.routerBasePath, { persist: false })
    },
    async saveUserTheme() {
      if (!this.isCustomThemeColorsValid) return
      this.savingTheme = true
      try {
        const payload = {
          colorScheme: this.selectedColorScheme || null
        }
        if (this.selectedColorScheme === 'custom') {
          payload.customColors = this.normalizedCustomThemeColors()
        }
        const res = await this.$axios.$patch('/api/me/branding', payload)
        if (res?.user) {
          this.$store.commit('user/setUser', res.user)
        }
        this.loadUserThemeFromStore()
        this.$toast.success('Color theme saved')
      } catch (error) {
        console.error('Failed to save color theme', error)
        this.$toast.error(error?.response?.data || 'Failed to save color theme')
      } finally {
        this.savingTheme = false
      }
    },
    async resetThemeToServerDefault() {
      this.savingTheme = true
      try {
        const res = await this.$axios.$patch('/api/me/branding', { colorScheme: null })
        if (res?.user) {
          this.$store.commit('user/setUser', res.user)
        }
        this.loadUserThemeFromStore()
        this.$toast.success('Color theme reset to server default')
      } catch (error) {
        console.error('Failed to reset color theme', error)
        this.$toast.error(error?.response?.data || 'Failed to reset color theme')
      } finally {
        this.savingTheme = false
      }
    },
    openProfileSwitcher() {
      this.$store.commit('setShowProfileSwitcherModal', true)
    },
    async saveProfilePin() {
      if (this.newProfilePin && !/^\d{4,6}$/.test(this.newProfilePin)) {
        this.$toast.error('PIN must be 4 to 6 digits')
        return
      }
      this.savingPin = true
      try {
        const payload = {
          requirePinOnSwitch: this.requirePinOnSwitch
        }
        if (this.newProfilePin) {
          payload.pin = this.newProfilePin
        }
        if (this.currentProfilePin) {
          payload.currentPin = this.currentProfilePin
        }
        const res = await this.$axios.$patch('/api/me/pin', payload)
        if (res?.user) {
          this.$store.commit('user/setUser', res.user)
          this.requirePinOnSwitch = Boolean(res.user.requirePinOnSwitch)
        }
        this.currentProfilePin = ''
        this.newProfilePin = ''
        this.$toast.success('Profile PIN settings saved')
      } catch (error) {
        console.error('Failed to save profile PIN', error)
        this.$toast.error(error?.response?.data || 'Failed to save profile PIN')
      } finally {
        this.savingPin = false
      }
    },
    async clearMyProfilePin() {
      this.savingPin = true
      try {
        const payload = { clearPin: true }
        if (this.currentProfilePin) {
          payload.currentPin = this.currentProfilePin
        }
        const res = await this.$axios.$patch('/api/me/pin', payload)
        if (res?.user) {
          this.$store.commit('user/setUser', res.user)
        }
        this.currentProfilePin = ''
        this.newProfilePin = ''
        this.requirePinOnSwitch = true
        this.$toast.success('Profile PIN removed')
      } catch (error) {
        console.error('Failed to remove profile PIN', error)
        this.$toast.error(error?.response?.data || 'Failed to remove profile PIN')
      } finally {
        this.savingPin = false
      }
    },
    logout(allDevices = false) {
      // Disconnect from socket
      if (this.$root.socket) {
        console.log('Disconnecting from socket', this.$root.socket.id)
        this.$root.socket.removeAllListeners()
        this.$root.socket.disconnect()
      }

      const currentUserId = this.user?.id
      const savedProfile = getSavedProfile(currentUserId)
      const logoutConfig = savedProfile?.refreshToken
        ? {
            headers: {
              'x-refresh-token': savedProfile.refreshToken
            }
          }
        : undefined

      if (currentUserId) {
        removeSavedProfile(currentUserId)
      }

      if (localStorage.getItem('token')) {
        localStorage.removeItem('token')
      }
      this.$store.commit('libraries/setUserPlaylists', [])
      this.$store.commit('libraries/setCollections', [])

      this.loggingOut = true
      const url = allDevices ? '/logout?allDevices=1' : '/logout'
      this.$axios
        .$post(url, null, logoutConfig)
        .then((logoutPayload) => {
          this.$store.commit('user/setUser', null)
          this.$store.commit('user/setAccessToken', null)
          const redirect_url = logoutPayload.redirect_url

          if (redirect_url) {
            window.location.href = redirect_url
          } else {
            this.$router.push('/login')
          }
        })
        .catch((error) => {
          console.error(error)
        })
        .finally(() => {
          this.loggingOut = false
        })
    },
    resetForm() {
      this.password = null
      this.newPassword = null
      this.confirmPassword = null
    },
    submitChangePassword() {
      if (this.newPassword !== this.confirmPassword) {
        return this.$toast.error(this.$strings.ToastUserPasswordMismatch)
      }
      if (this.password === this.newPassword) {
        return this.$toast.error(this.$strings.ToastUserPasswordMustChange)
      }
      this.changingPassword = true
      this.$axios
        .$patch('/api/me/password', {
          password: this.password,
          newPassword: this.newPassword
        })
        .then(() => {
          this.$toast.success(this.$strings.ToastUserPasswordChangeSuccess)
          this.resetForm()
        })
        .catch((error) => {
          console.error('Failed to change password', error)
          let errorMessage = this.$strings.ToastUnknownError
          if (error.response?.data && typeof error.response.data === 'string') {
            errorMessage = error.response.data
          }
          this.$toast.error(errorMessage)
        })
        .finally(() => {
          this.changingPassword = false
        })
    },
    addNewDeviceClick() {
      this.selectedEReaderDevice = null
      this.showEReaderDeviceModal = true
    },
    editDeviceClick(device) {
      this.selectedEReaderDevice = device
      this.showEReaderDeviceModal = true
    },
    deleteDeviceClick(device) {
      const payload = {
        message: this.$getString('MessageConfirmDeleteDevice', [device.name]),
        callback: (confirmed) => {
          if (confirmed) {
            this.deleteDevice(device)
          }
        },
        type: 'yesNo'
      }
      this.$store.commit('globals/setConfirmPrompt', payload)
    },
    deleteDevice(device) {
      const payload = {
        ereaderDevices: this.revisedEreaderDevices.filter((d) => d.name !== device.name)
      }
      this.deletingDeviceName = device.name
      this.$axios
        .$post(`/api/me/ereader-devices`, payload)
        .then((data) => {
          this.ereaderDevicesUpdated(data.ereaderDevices)
        })
        .catch((error) => {
          console.error('Failed to delete device', error)
          this.$toast.error(this.$strings.ToastRemoveFailed)
        })
        .finally(() => {
          this.deletingDeviceName = null
        })
    },
    ereaderDevicesUpdated(ereaderDevices) {
      this.ereaderDevices = ereaderDevices
    },
    loadAuthSessions(page = 0) {
      if (this.loadingAuthSessions) return
      if (page < 0) return
      if (this.authSessionsNumPages > 0 && page > this.authSessionsNumPages - 1) return

      this.loadingAuthSessions = true
      this.$axios
        .$get(`/api/me/sessions?page=${page}&itemsPerPage=${this.authSessionsItemsPerPage}`)
        .then((data) => {
          this.authSessions = data.sessions || []
          this.authSessionsPage = data.page ?? page
          this.authSessionsNumPages = data.numPages ?? 0
        })
        .catch((error) => {
          console.error('Failed to load sessions', error)
        })
        .finally(() => {
          this.loadingAuthSessions = false
        })
    },
    prevAuthSessionsPage() {
      if (this.authSessionsPage <= 0) return
      this.loadAuthSessions(this.authSessionsPage - 1)
    },
    nextAuthSessionsPage() {
      if (this.authSessionsPage >= this.authSessionsNumPages - 1) return
      this.loadAuthSessions(this.authSessionsPage + 1)
    },
    deleteAuthSessionClick(session) {
      this.$store.commit('globals/setConfirmPrompt', {
        message: this.$getString('MessageConfirmLogoutDevice', [this.getSessionDeviceLabel(session)]),
        callback: (confirmed) => {
          if (confirmed) this.deleteAuthSession(session)
        },
        type: 'yesNo'
      })
    },
    deleteAuthSession(session) {
      // Call logout instead for current session
      if (session.current) {
        this.logout(false)
        return
      }

      this.deletingSessionId = session.id
      this.$axios
        .$delete(`/api/me/sessions/${session.id}`)
        .then(() => {
          if (this.authSessions.length === 1 && this.authSessionsPage > 0) {
            this.loadAuthSessions(this.authSessionsPage - 1)
          } else {
            this.loadAuthSessions(this.authSessionsPage)
          }
        })
        .catch((error) => {
          console.error('Failed to delete session', error)
          this.$toast.error(this.$strings.ToastFailedToDelete)
        })
        .finally(() => {
          this.deletingSessionId = null
        })
    },
    getSessionDeviceLabel(session) {
      const deviceInfo = session.deviceInfo
      if (!deviceInfo) return session.userAgent || '-'

      const parts = []
      if (deviceInfo.model) parts.push(deviceInfo.model)
      if (deviceInfo.osName) parts.push(`${deviceInfo.osName}${deviceInfo.osVersion ? ` ${deviceInfo.osVersion}` : ''}`)
      if (deviceInfo.browserName) parts.push(deviceInfo.browserName)
      return parts.join(' / ') || session.userAgent || '-'
    }
  },
  mounted() {
    this.selectedLanguage = this.$languageCodes.current
    this.ereaderDevices = this.$store.state.libraries.ereaderDevices || []
    this.loadUserThemeFromStore()
    this.requirePinOnSwitch = this.user?.hasProfilePin ? Boolean(this.user?.requirePinOnSwitch) : true
    if (!this.isGuest) {
      this.loadAuthSessions()
    }
  },
  beforeDestroy() {
    applyBranding(this.$store.getters.getEffectiveBranding, this.routerBasePath, { persist: false })
  }
}
</script>
