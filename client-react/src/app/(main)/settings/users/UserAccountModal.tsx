'use client'

import Modal from '@/components/modals/Modal'
import ModalFooter from '@/components/modals/ModalFooter'
import ModalOuterContent from '@/components/modals/ModalOuterContent'
import Btn from '@/components/ui/Btn'
import Dropdown from '@/components/ui/Dropdown'
import { MultiSelect, MultiSelectItem } from '@/components/ui/MultiSelect'
import TextInput from '@/components/ui/TextInput'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import ConfirmDialog from '@/components/widgets/ConfirmDialog'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { Library, ParentalControls, User, UserPermissions } from '@/types/api'
import { useCallback, useEffect, useState } from 'react'
import { fetchLibraries, fetchTags } from './actions'

type AccountType = 'admin' | 'user' | 'guest'

interface UserFormData {
  username: string
  email: string
  password: string
  type: AccountType
  isActive: boolean
  isLocked: boolean
  permissions: UserPermissions
  librariesAccessible: string[]
  itemTagsSelected: string[]
  requirePinOnSwitch?: boolean
  profilePin?: string
  clearProfilePin?: boolean
  parentalControls: ParentalControls
}

const getEmptyParentalControls = (): ParentalControls => ({
  enabled: false,
  isKidProfile: false,
  requirePinToSwitchOut: false,
  allowedCollectionIds: [],
  allowedGenres: [],
  blockedGenres: [],
  blockedTags: [],
  allowedItemIds: [],
  blockedItemIds: []
})

const getDefaultPermissions = (type: AccountType): UserPermissions => {
  const permissions: UserPermissions = {
    download: type !== 'guest',
    update: type === 'admin',
    delete: type === 'admin',
    upload: type === 'admin',
    accessExplicitContent: type === 'admin',
    accessAllLibraries: true,
    accessAllTags: true,
    selectedTagsNotAccessible: false,
    createEreader: type === 'admin',
    epub3ReadAlong: true
  }
  return permissions
}

const getInitialFormData = (user: User | null): UserFormData => {
  if (user) {
    const pc = user.parentalControls
    return {
      username: user.username,
      email: user.email || '',
      password: '',
      type: user.type === 'root' ? 'admin' : user.type,
      isActive: user.isActive,
      isLocked: !!user.isLocked,
      permissions: { epub3ReadAlong: true, ...user.permissions },
      librariesAccessible: user.librariesAccessible,
      itemTagsSelected: user.itemTagsSelected,
      requirePinOnSwitch: !!user.requirePinOnSwitch,
      profilePin: '',
      clearProfilePin: false,
      parentalControls: {
        ...getEmptyParentalControls(),
        ...(pc || {}),
        enabled: !!pc?.enabled,
        isKidProfile: !!(pc?.enabled && pc?.isKidProfile)
      }
    }
  }

  return {
    username: '',
    email: '',
    password: '',
    type: 'user',
    isActive: true,
    isLocked: false,
    permissions: { ...getDefaultPermissions('user') },
    librariesAccessible: [],
    itemTagsSelected: [],
    requirePinOnSwitch: false,
    profilePin: '',
    clearProfilePin: false,
    parentalControls: getEmptyParentalControls()
  }
}

interface UserAccountModalProps {
  isOpen: boolean
  user: User | null
  processing?: boolean
  onClose: () => void
  onSubmit: (formData: UserFormData) => void
  onUnlinkOpenId?: () => void
}

export default function UserAccountModal({ isOpen, user, processing = false, onClose, onSubmit, onUnlinkOpenId }: UserAccountModalProps) {
  const t = useTypeSafeTranslations()
  const { showToast } = useGlobalToast()
  const [formData, setFormData] = useState<UserFormData>(getInitialFormData(user))
  const [showUnlinkConfirm, setShowUnlinkConfirm] = useState(false)

  // Available libraries and tags for multi-selects
  const [availableLibraries, setAvailableLibraries] = useState<Library[]>([])
  const [availableTags, setAvailableTags] = useState<string[]>([])
  const [librariesLoaded, setLibrariesLoaded] = useState(false)
  const [tagsLoaded, setTagsLoaded] = useState(false)

  const isEditing = !!user
  const isRootUser = user?.type === 'root'

  // Load libraries when needed
  const loadLibraries = useCallback(async () => {
    if (librariesLoaded) return availableLibraries
    setLibrariesLoaded(true)
    try {
      const libraries = await fetchLibraries()
      setAvailableLibraries(libraries)
      return libraries
    } catch (error) {
      console.error('Failed to fetch libraries:', error)
      setLibrariesLoaded(false) // Allow retry on error
      return []
    }
  }, [availableLibraries, librariesLoaded])

  // Load tags when needed
  const loadTags = useCallback(async () => {
    if (tagsLoaded) return
    setTagsLoaded(true)
    try {
      const tags = await fetchTags()
      setAvailableTags(tags)
    } catch (error) {
      console.error('Failed to fetch tags:', error)
      setTagsLoaded(false) // Allow retry on error
    }
  }, [tagsLoaded])

  // Reset form when modal opens or user changes
  useEffect(() => {
    if (isOpen) {
      setFormData(getInitialFormData(user))
      setShowUnlinkConfirm(false)
    }
  }, [isOpen, user])

  // Load libraries/tags when modal opens if user doesn't have access to all
  useEffect(() => {
    if (isOpen) {
      if (!user || !user.permissions.accessAllLibraries) {
        loadLibraries()
      }
      if (!user || !user.permissions.accessAllTags) {
        loadTags()
      }
    }
  }, [isOpen, user, loadLibraries, loadTags])

  const handleSubmit = () => {
    if (!formData.username.trim()) {
      showToast(t('ToastNewUserUsernameError'), { type: 'error' })
      return
    }
    if (!formData.permissions.accessAllLibraries && !formData.librariesAccessible.length) {
      showToast(t('ToastNewUserLibraryError'), { type: 'error' })
      return
    }
    if (!formData.permissions.accessAllTags && !formData.itemTagsSelected.length) {
      showToast(t('ToastNewUserTagError'), { type: 'error' })
      return
    }
    if (!isEditing && !formData.password) {
      showToast(t('ToastNewUserPasswordError'), { type: 'error' })
      return
    }

    onSubmit({
      ...formData,
      username: formData.username.trim(),
      email: formData.email.trim()
    })
  }

  const handleUnlinkOpenIdClick = () => {
    setShowUnlinkConfirm(true)
  }

  const handleConfirmUnlinkOpenId = () => {
    setShowUnlinkConfirm(false)
    onUnlinkOpenId?.()
  }

  const handleAccountTypeChange = (value: AccountType) => {
    setFormData((prev) => ({
      ...prev,
      type: value,
      permissions: { ...getDefaultPermissions(value) }
    }))
  }

  const updatePermission = (key: keyof UserPermissions, value: boolean) => {
    setFormData((prev) => {
      const newFormData = {
        ...prev,
        permissions: {
          ...prev.permissions,
          [key]: value
        }
      }

      // When enabling "access all", clear the corresponding selection array
      if (key === 'accessAllLibraries' && value) {
        newFormData.librariesAccessible = []
      }
      if (key === 'accessAllTags' && value) {
        newFormData.itemTagsSelected = []
        newFormData.permissions.selectedTagsNotAccessible = false
      }

      return newFormData
    })

    // When disabling "access all", load the data if not already loaded
    if (key === 'accessAllLibraries' && !value) {
      loadLibraries().then((libraries) => {
        setFormData((prev) => {
          if (prev.librariesAccessible.length) return prev
          return {
            ...prev,
            librariesAccessible: libraries.map((lib) => lib.id)
          }
        })
      })
    }
    if (key === 'accessAllTags' && !value) {
      loadTags()
    }
  }

  // Convert libraries to multi-select items
  const libraryItems: MultiSelectItem<string>[] = availableLibraries.map((lib) => ({
    value: lib.id,
    content: lib.name
  }))

  const selectedLibraryItems: MultiSelectItem<string>[] = formData.librariesAccessible
    .map((libId) => {
      const lib = availableLibraries.find((l) => l.id === libId)
      return lib ? { value: lib.id, content: lib.name } : null
    })
    .filter((item): item is MultiSelectItem<string> => item !== null)

  // Convert tags to multi-select items
  const tagItems: MultiSelectItem<string>[] = availableTags.map((tag) => ({
    value: tag,
    content: tag
  }))

  const selectedTagItems: MultiSelectItem<string>[] = formData.itemTagsSelected.map((tag) => ({
    value: tag,
    content: tag
  }))

  const accountTypeItems = [
    { text: t('LabelAccountTypeAdmin'), value: 'admin' },
    { text: t('LabelAccountTypeUser'), value: 'user' },
    { text: t('LabelAccountTypeGuest'), value: 'guest' }
  ]

  // Basic permissions (without access all libraries/tags)
  const basicPermissionsList: { key: keyof UserPermissions; label: string }[] = [
    { key: 'download', label: t('LabelPermissionsDownload') },
    { key: 'update', label: t('LabelPermissionsUpdate') },
    { key: 'delete', label: t('LabelPermissionsDelete') },
    { key: 'upload', label: t('LabelPermissionsUpload') },
    { key: 'createEreader', label: t('LabelPermissionsCreateEreader') },
    { key: 'accessExplicitContent', label: t('LabelPermissionsAccessExplicitContent') },
    { key: 'epub3ReadAlong', label: t('LabelPermissionsEpub3ReadAlong') }
  ]

  const outerContentTitle = <ModalOuterContent>{isEditing ? t('HeaderUpdateAccount') : t('HeaderNewAccount')}</ModalOuterContent>

  return (
    <Modal isOpen={isOpen} processing={processing} onClose={onClose} outerContent={outerContentTitle}>
      <div className="flex max-h-[90vh] flex-col">
        <div className="overflow-y-auto p-4 sm:p-6">
          {/* Basic Info Section */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6">
            {/* Username */}
            <TextInput
              label={t('LabelUsername')}
              value={formData.username}
              placeholder={t('LabelUsername')}
              disabled={processing}
              onChange={(value) => setFormData((prev) => ({ ...prev, username: value }))}
              trimWhitespace
            />

            {/* Change Password */}
            {!isRootUser && (
              <TextInput
                label={isEditing ? t('LabelChangePassword') : t('LabelPassword')}
                type="password"
                value={formData.password}
                placeholder={isEditing ? t('LabelChangePassword') : t('LabelPassword')}
                disabled={processing}
                onChange={(value) => setFormData((prev) => ({ ...prev, password: value }))}
              />
            )}

            {/* Email */}
            <TextInput
              label={t('LabelEmail')}
              type="email"
              value={formData.email}
              placeholder={t('LabelEmail')}
              disabled={processing}
              onChange={(value) => setFormData((prev) => ({ ...prev, email: value }))}
              trimWhitespace
            />

            {/* Account Type & Enable */}
            {!isRootUser && (
              <div className="flex items-end gap-4">
                <Dropdown
                  label={t('LabelAccountType')}
                  value={formData.type}
                  items={accountTypeItems}
                  highlightSelected
                  disabled={processing}
                  onChange={(value) => handleAccountTypeChange(value as AccountType)}
                  className="flex-1"
                />

                <ToggleSwitch
                  value={formData.isActive}
                  label={t('LabelEnable')}
                  disabled={processing}
                  onChange={(value) => setFormData((prev) => ({ ...prev, isActive: value }))}
                />
              </div>
            )}
          </div>

          {/* Permissions Section */}
          {!isRootUser && (
            <div className="border-border mt-6 border-t pt-6">
              <h3 className="mb-4 text-lg font-semibold">{t('HeaderPermissions')}</h3>
              <div>
                {basicPermissionsList.map(({ key, label }) => (
                  <ToggleSwitch
                    key={key}
                    value={formData.permissions[key]}
                    label={label}
                    className="h-fit"
                    disabled={processing}
                    onChange={(value) => updatePermission(key, value)}
                  />
                ))}

                {/* Can Access All Libraries */}
                <ToggleSwitch
                  value={formData.permissions.accessAllLibraries}
                  label={t('LabelPermissionsAccessAllLibraries')}
                  className="h-fit"
                  disabled={processing}
                  onChange={(value) => updatePermission('accessAllLibraries', value)}
                />

                {/* Libraries Accessible to User (shown when accessAllLibraries is false) */}
                {!formData.permissions.accessAllLibraries && (
                  <div className="mt-3 mb-4 ml-4">
                    <MultiSelect
                      label={t('LabelLibrariesAccessibleToUser')}
                      items={libraryItems}
                      selectedItems={selectedLibraryItems}
                      allowNew={false}
                      showEdit={false}
                      disabled={processing}
                      onItemAdded={(item) => {
                        setFormData((prev) => ({
                          ...prev,
                          librariesAccessible: [...prev.librariesAccessible, item.value]
                        }))
                      }}
                      onItemRemoved={(item) => {
                        setFormData((prev) => ({
                          ...prev,
                          librariesAccessible: prev.librariesAccessible.filter((id) => id !== item.value)
                        }))
                      }}
                    />
                  </div>
                )}

                {/* Can Access All Tags */}
                <ToggleSwitch
                  value={formData.permissions.accessAllTags}
                  label={t('LabelPermissionsAccessAllTags')}
                  className="h-fit"
                  disabled={processing}
                  onChange={(value) => updatePermission('accessAllTags', value)}
                />

                {/* Tags Accessible to User (shown when accessAllTags is false) */}
                {!formData.permissions.accessAllTags && (
                  <div className="mt-3 mb-4 ml-4">
                    <div className="flex flex-col sm:flex-row sm:items-end sm:gap-4">
                      <div className="flex-1">
                        <MultiSelect
                          label={formData.permissions.selectedTagsNotAccessible ? t('LabelTagsNotAccessibleToUser') : t('LabelTagsAccessibleToUser')}
                          items={tagItems}
                          selectedItems={selectedTagItems}
                          allowNew={false}
                          showEdit={false}
                          disabled={processing}
                          onItemAdded={(item) => {
                            setFormData((prev) => ({
                              ...prev,
                              itemTagsSelected: [...prev.itemTagsSelected, item.value]
                            }))
                          }}
                          onItemRemoved={(item) => {
                            setFormData((prev) => ({
                              ...prev,
                              itemTagsSelected: prev.itemTagsSelected.filter((tag) => tag !== item.value)
                            }))
                          }}
                        />
                      </div>
                      <ToggleSwitch
                        value={formData.permissions.selectedTagsNotAccessible}
                        label={t('LabelInvert')}
                        disabled={processing}
                        onChange={(value) => updatePermission('selectedTagsNotAccessible', value)}
                      />
                    </div>
                  </div>
                )}

                {/* Profile Switch PIN (Admin Managed) */}
                <div className="border-border mt-6 border-t pt-4">
                  <h4 className="mb-3 text-base font-semibold">{t('HeaderProfilePin')}</h4>
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <TextInput
                        label={user?.hasProfilePin ? t('LabelNewProfilePin') : t('LabelProfilePin')}
                        type="password"
                        value={formData.profilePin || ''}
                        placeholder={t('PlaceholderProfilePin')}
                        disabled={processing || !!formData.clearProfilePin}
                        onChange={(val) =>
                          setFormData((prev) => ({
                            ...prev,
                            profilePin: val,
                            clearProfilePin: false,
                            requirePinOnSwitch: val.trim() ? true : prev.requirePinOnSwitch
                          }))
                        }
                      />
                      <div className="flex items-end gap-2">
                        {user?.hasProfilePin && (
                          <ToggleSwitch
                            value={!!formData.clearProfilePin}
                            label={t('ButtonRemovePin')}
                            disabled={processing}
                            onChange={(value) =>
                              setFormData((prev) => ({
                                ...prev,
                                clearProfilePin: value,
                                profilePin: value ? '' : prev.profilePin,
                                requirePinOnSwitch: value ? false : prev.requirePinOnSwitch
                              }))
                            }
                          />
                        )}
                        <ToggleSwitch
                          value={!!formData.isLocked}
                          label={t('LabelAccountLocked')}
                          disabled={processing}
                          onChange={(value) => setFormData((prev) => ({ ...prev, isLocked: value }))}
                        />
                      </div>
                    </div>
                    <ToggleSwitch
                      value={!!formData.requirePinOnSwitch}
                      label={t('LabelRequirePinOnSwitch')}
                      disabled={processing || (!user?.hasProfilePin && !formData.profilePin?.trim()) || !!formData.clearProfilePin}
                      onChange={(value) => setFormData((prev) => ({ ...prev, requirePinOnSwitch: value }))}
                    />
                  </div>
                </div>

                {/* Parental Controls (non-admin accounts only) */}
                {formData.type !== 'admin' && (
                  <div className="border-border mt-6 border-t pt-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-base font-semibold">{t('HeaderParentalControls')}</h4>
                      <Btn
                        size="small"
                        disabled={processing}
                        onClick={() =>
                          setFormData((prev) => ({
                            ...prev,
                            isLocked: true,
                            permissions: { ...prev.permissions, accessExplicitContent: false },
                            parentalControls: {
                              ...prev.parentalControls,
                              enabled: true,
                              isKidProfile: true,
                              requirePinToSwitchOut: true
                            }
                          }))
                        }
                      >
                        {t('ButtonKidFriendlyPreset')}
                      </Btn>
                    </div>
                    <div className="space-y-2">
                      <ToggleSwitch
                        value={!!formData.parentalControls.enabled}
                        label={t('LabelEnableParentalControls')}
                        disabled={processing}
                        onChange={(value) =>
                          setFormData((prev) => ({
                            ...prev,
                            parentalControls: {
                              ...prev.parentalControls,
                              enabled: value,
                              isKidProfile: value ? prev.parentalControls.isKidProfile : false,
                              requirePinToSwitchOut: value ? prev.parentalControls.requirePinToSwitchOut : false
                            }
                          }))
                        }
                      />
                      {formData.parentalControls.enabled && (
                        <>
                          <ToggleSwitch
                            value={!!formData.parentalControls.isKidProfile}
                            label={t('LabelKidProfile')}
                            disabled={processing}
                            onChange={(value) =>
                              setFormData((prev) => ({
                                ...prev,
                                permissions: value ? { ...prev.permissions, accessExplicitContent: false } : prev.permissions,
                                parentalControls: {
                                  ...prev.parentalControls,
                                  enabled: true,
                                  isKidProfile: value
                                }
                              }))
                            }
                          />
                          <ToggleSwitch
                            value={!!formData.parentalControls.requirePinToSwitchOut}
                            label={t('LabelRequirePinToSwitchOut')}
                            disabled={processing}
                            onChange={(value) =>
                              setFormData((prev) => ({
                                ...prev,
                                parentalControls: {
                                  ...prev.parentalControls,
                                  requirePinToSwitchOut: value
                                }
                              }))
                            }
                          />
                          <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
                            <TextInput
                              label={t('LabelAllowedGenres')}
                              value={(formData.parentalControls.allowedGenres || []).join(', ')}
                              placeholder={t('PlaceholderCommaSeparated')}
                              disabled={processing}
                              onChange={(val) =>
                                setFormData((prev) => ({
                                  ...prev,
                                  parentalControls: {
                                    ...prev.parentalControls,
                                    allowedGenres: val
                                      .split(',')
                                      .map((s) => s.trim())
                                      .filter(Boolean)
                                  }
                                }))
                              }
                            />
                            <TextInput
                              label={t('LabelBlockedGenres')}
                              value={(formData.parentalControls.blockedGenres || []).join(', ')}
                              placeholder={t('PlaceholderCommaSeparated')}
                              disabled={processing}
                              onChange={(val) =>
                                setFormData((prev) => ({
                                  ...prev,
                                  parentalControls: {
                                    ...prev.parentalControls,
                                    blockedGenres: val
                                      .split(',')
                                      .map((s) => s.trim())
                                      .filter(Boolean)
                                  }
                                }))
                              }
                            />
                            <TextInput
                              label={t('LabelBlockedTags')}
                              value={(formData.parentalControls.blockedTags || []).join(', ')}
                              placeholder={t('PlaceholderCommaSeparated')}
                              disabled={processing}
                              onChange={(val) =>
                                setFormData((prev) => ({
                                  ...prev,
                                  parentalControls: {
                                    ...prev.parentalControls,
                                    blockedTags: val
                                      .split(',')
                                      .map((s) => s.trim())
                                      .filter(Boolean)
                                  }
                                }))
                              }
                            />
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <ModalFooter
          start={
            isEditing && user?.hasOpenIDLink ? (
              <Btn disabled={processing} onClick={handleUnlinkOpenIdClick} className="mr-auto">
                {t('ButtonUnlinkOpenId')}
              </Btn>
            ) : undefined
          }
          secondary={isRootUser ? { label: t('ButtonChangeRootPassword'), to: '/account/change-password' } : undefined}
          primary={{
            label: isEditing ? t('ButtonSave') : t('ButtonCreate'),
            onClick: handleSubmit,
            loading: processing,
            disabled: processing
          }}
        />
      </div>

      <ConfirmDialog
        isOpen={showUnlinkConfirm}
        message={t('MessageConfirmUnlinkOpenId')}
        onClose={() => setShowUnlinkConfirm(false)}
        onConfirm={handleConfirmUnlinkOpenId}
      />
    </Modal>
  )
}

export type { UserFormData }
