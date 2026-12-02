export type GlobalSearchMode = "always" | "zen_active" | "off"

export interface ZenPluginSettings {
  globalSearchMode: GlobalSearchMode
  includeFavicons: boolean
  maxHistoryItems: number
  profilePath: string
  zenExecutablePath: string
  searchUrlTemplate: string
}

export const DEFAULT_SETTINGS: ZenPluginSettings = {
  globalSearchMode: "always",
  includeFavicons: true,
  maxHistoryItems: 500,
  profilePath: "",
  zenExecutablePath: "",
  searchUrlTemplate: ""
}

export interface ZenSpace {
  uuid: string
  name: string
  icon?: string
  themeColor?: string
  themeColors?: string[]
  containerTabId?: number
  isActive: boolean
}

export interface ZenFolder {
  id: string
  name: string
  workspaceId?: string
  parentId?: string
  collapsed: boolean
  pinned: boolean
  splitViewGroup: boolean
  userIcon?: string
  path: string
}

export type ZenTabKind = "essential" | "pinned" | "open"

export interface ZenTab {
  id: string
  syncId?: string
  title: string
  url: string
  kind: ZenTabKind
  spaceUuid?: string
  spaceName?: string
  folderId?: string
  folderPath?: string
  windowIndex: number
  tabIndex: number
  lastAccessed: number
  isActiveTab: boolean
  favicon?: string
}

export interface ZenBookmark {
  id: number
  guid: string
  title: string
  url: string
  folderPath: string
  spaceUuid?: string
  spaceName?: string
  dateAdded: number
  lastModified: number
  frecency: number
  visitCount: number
  favicon?: string
}

export interface ZenHistoryItem {
  id: number
  title: string
  url: string
  visitCount: number
  frecency: number
  lastVisitDate: number
  favicon?: string
}

export interface ZenSessionData {
  spaces: ZenSpace[]
  activeSpaceUuid?: string
  folders: ZenFolder[]
  tabs: ZenTab[]
  source: "recovery" | "zen-sessions" | "merged" | "none"
}

export interface ZenPlacesData {
  bookmarks: ZenBookmark[]
  history: ZenHistoryItem[]
  faviconsByUrl: Map<string, string>
  faviconsByHost: Map<string, string>
}

export interface ZenSnapshot {
  profileDir: string | null
  spaces: ZenSpace[]
  activeSpaceUuid?: string
  folders: ZenFolder[]
  tabs: ZenTab[]
  bookmarks: ZenBookmark[]
  history: ZenHistoryItem[]
  loadedAt: number
}
