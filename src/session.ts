import { existsSync } from "node:fs"
import { join } from "node:path"
import { readMozLz4Json } from "./mozlz4"
import type { ZenFolder, ZenSessionData, ZenSpace, ZenTab, ZenTabKind } from "./types"

interface RawGradientColor {
  c?: [number, number, number] | number[]
  isPrimary?: boolean
}

interface RawSpace {
  uuid?: string
  name?: string
  icon?: string | null
  containerTabId?: number
  theme?: {
    gradientColors?: RawGradientColor[]
  }
}

interface RawFolder {
  id?: string
  name?: string
  workspaceId?: string | null
  parentId?: string | null
  collapsed?: boolean
  pinned?: boolean
  splitViewGroup?: boolean
  userIcon?: string | null
}

interface RawTabEntry {
  url?: string
  title?: string
}

interface RawTab {
  entries?: RawTabEntry[]
  index?: number
  lastAccessed?: number
  pinned?: boolean
  hidden?: boolean
  groupId?: string | null
  zenWorkspace?: string | null
  zenSyncId?: string | null
  zenEssential?: boolean
  zenIsEmpty?: boolean
  _zenIsActiveTab?: boolean
  image?: string | null
  _zenPinnedInitialState?: {
    entry?: RawTabEntry
    image?: string | null
  }
}

interface RawWindow {
  tabs?: RawTab[]
  folders?: RawFolder[]
  spaces?: RawSpace[]
  activeZenSpace?: string | null
  selected?: number
}

interface RawRecoverySession {
  windows?: RawWindow[]
  selectedWindow?: number
}

interface RawZenSessions {
  tabs?: RawTab[]
  folders?: RawFolder[]
  spaces?: RawSpace[]
}

const IGNORED_URL_PREFIXES = [
  "about:blank",
  "about:newtab",
  "about:home",
  "about:sessionrestore",
  "about:zen-blank",
  "about:privatebrowsing"
]

function isNavigableUrl(url: string): boolean {
  if (!url) {
    return false
  }
  const lower = url.trim().toLowerCase()
  if (!lower) {
    return false
  }
  for (const ignored of IGNORED_URL_PREFIXES) {
    if (lower === ignored || lower.startsWith(`${ignored}?`) || lower.startsWith(`${ignored}#`)) {
      return false
    }
  }
  return true
}

function rgbToHex(rgb: number[]): string | undefined {
  if (!Array.isArray(rgb) || rgb.length < 3) {
    return undefined
  }
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")
  return `#${toHex(rgb[0])}${toHex(rgb[1])}${toHex(rgb[2])}`
}

function extractThemeColors(raw: RawSpace): { primary?: string; colors: string[] } {
  const grads = raw.theme?.gradientColors
  if (!Array.isArray(grads) || grads.length === 0) {
    return { primary: undefined, colors: [] }
  }

  let primary: string | undefined
  const colors: string[] = []
  for (const stop of grads) {
    const hex = stop?.c ? rgbToHex(stop.c) : undefined
    if (!hex) {
      continue
    }
    colors.push(hex)
    if (stop.isPrimary && !primary) {
      primary = hex
    }
  }
  return {
    primary: primary ?? colors[0],
    colors
  }
}

export function fallbackTitleFromUrl(url: string): string {
  try {
    const parsed = new URL(url)
    return parsed.hostname.replace(/^www\./, "") || url
  } catch {
    return url
  }
}

function buildFolderPaths(rawFolders: RawFolder[]): ZenFolder[] {
  const byId = new Map<string, RawFolder>()
  for (const f of rawFolders) {
    if (f.id && !byId.has(f.id)) {
      byId.set(f.id, f)
    }
  }

  const resolvePath = (id: string, seen = new Set<string>()): string => {
    const folder = byId.get(id)
    if (!folder) {
      return ""
    }
    const name = folder.name?.trim() || "Folder"
    if (!folder.parentId || seen.has(folder.parentId)) {
      return name
    }
    seen.add(id)
    const parentPath = resolvePath(folder.parentId, seen)
    return parentPath ? `${parentPath} / ${name}` : name
  }

  const result: ZenFolder[] = []
  for (const [id, raw] of byId.entries()) {
    // Skip transient split-view wrapper groups that have no user name
    if (raw.splitViewGroup && !raw.name?.trim()) {
      continue
    }
    result.push({
      id,
      name: raw.name?.trim() || "Folder",
      workspaceId: raw.workspaceId || undefined,
      parentId: raw.parentId || undefined,
      collapsed: Boolean(raw.collapsed),
      pinned: Boolean(raw.pinned),
      splitViewGroup: Boolean(raw.splitViewGroup),
      userIcon: raw.userIcon || undefined,
      path: resolvePath(id)
    })
  }
  return result
}

function parseRawTab(
  raw: RawTab,
  windowIndex: number,
  tabIndex: number,
  isSelectedInWindow: boolean,
  spaceMap: Map<string, ZenSpace>,
  folderMap: Map<string, ZenFolder>
): ZenTab | null {
  if (raw.zenIsEmpty) {
    return null
  }

  const entries = Array.isArray(raw.entries) ? raw.entries : []
  const idx = typeof raw.index === "number" && raw.index >= 1 ? Math.min(raw.index - 1, entries.length - 1) : entries.length - 1
  const activeEntry = idx >= 0 ? entries[idx] : undefined
  const initialEntry = raw._zenPinnedInitialState?.entry

  const url = (activeEntry?.url || initialEntry?.url || "").trim()
  if (!isNavigableUrl(url)) {
    return null
  }

  const title = (activeEntry?.title || initialEntry?.title || "").trim() || fallbackTitleFromUrl(url)
  const kind: ZenTabKind = raw.zenEssential ? "essential" : raw.pinned ? "pinned" : "open"
  const folderId = raw.groupId || undefined
  const folder = folderId ? folderMap.get(folderId) : undefined
  const spaceUuid = raw.zenWorkspace || folder?.workspaceId || undefined
  const space = spaceUuid ? spaceMap.get(spaceUuid) : undefined
  const favicon = (raw.image || raw._zenPinnedInitialState?.image || "").trim() || undefined
  const syncId = raw.zenSyncId || undefined
  const id = syncId ? `sync:${syncId}` : `${kind}:${spaceUuid ?? "global"}:${url}`

  return {
    id,
    syncId,
    title,
    url,
    kind,
    spaceUuid,
    spaceName: space?.name,
    folderId,
    folderPath: folder?.path,
    windowIndex,
    tabIndex,
    lastAccessed: typeof raw.lastAccessed === "number" ? raw.lastAccessed : 0,
    isActiveTab: Boolean(raw._zenIsActiveTab || isSelectedInWindow),
    favicon
  }
}

/**
 * Pure parser that combines raw recovery session JSON and zen-sessions JSON into structured ZenSessionData.
 * Exported separately for deterministic unit testing.
 */
export function parseZenSessionObjects(
  recovery: RawRecoverySession | null,
  zenSessions: RawZenSessions | null
): ZenSessionData {
  if (!recovery && !zenSessions) {
    return { spaces: [], folders: [], tabs: [], source: "none" }
  }

  // 1. Determine active Zen Space from selected window (or first window with activeZenSpace)
  let activeSpaceUuid: string | undefined
  const windows = Array.isArray(recovery?.windows) ? recovery.windows : []
  if (windows.length > 0) {
    const selectedIdx = typeof recovery?.selectedWindow === "number" ? recovery.selectedWindow - 1 : 0
    const primaryWindow = windows[selectedIdx] ?? windows[0]
    activeSpaceUuid = primaryWindow?.activeZenSpace || windows.find((w) => w.activeZenSpace)?.activeZenSpace || undefined
  }

  // 2. Collect & merge Spaces (preserve order from zen-sessions / primary window)
  const rawSpaces: RawSpace[] = []
  if (Array.isArray(zenSessions?.spaces)) {
    rawSpaces.push(...zenSessions.spaces)
  }
  for (const w of windows) {
    if (Array.isArray(w.spaces)) {
      rawSpaces.push(...w.spaces)
    }
  }

  const spaceMap = new Map<string, ZenSpace>()
  for (const raw of rawSpaces) {
    if (!raw.uuid) {
      continue
    }
    const existing = spaceMap.get(raw.uuid)
    const { primary, colors } = extractThemeColors(raw)
    if (!existing) {
      spaceMap.set(raw.uuid, {
        uuid: raw.uuid,
        name: raw.name?.trim() || "Space",
        icon: raw.icon || undefined,
        themeColor: primary,
        themeColors: colors.length > 0 ? colors : undefined,
        containerTabId: typeof raw.containerTabId === "number" ? raw.containerTabId : undefined,
        isActive: raw.uuid === activeSpaceUuid
      })
    } else {
      if (!existing.themeColor && primary) {
        existing.themeColor = primary
        existing.themeColors = colors
      }
      if (!existing.icon && raw.icon) {
        existing.icon = raw.icon
      }
    }
  }
  const spaces = Array.from(spaceMap.values())

  // 3. Collect & merge Folders
  const rawFolders: RawFolder[] = []
  for (const w of windows) {
    if (Array.isArray(w.folders)) {
      rawFolders.push(...w.folders)
    }
  }
  if (Array.isArray(zenSessions?.folders)) {
    rawFolders.push(...zenSessions.folders)
  }
  const folders = buildFolderPaths(rawFolders)
  const folderMap = new Map<string, ZenFolder>(folders.map((f) => [f.id, f]))

  // 4. Collect & deduplicate Tabs (recovery takes precedence for freshest URL/title/active status)
  const tabs: ZenTab[] = []
  const seenKeys = new Set<string>()

  const addTab = (tab: ZenTab | null) => {
    if (!tab) {
      return
    }
    const dedupKey = tab.syncId ? `sync:${tab.syncId}` : `${tab.kind}::${tab.spaceUuid ?? ""}::${tab.url}`
    if (seenKeys.has(dedupKey)) {
      return
    }
    seenKeys.add(dedupKey)
    tabs.push(tab)
  }

  windows.forEach((win, winIdx) => {
    const winTabs = Array.isArray(win.tabs) ? win.tabs : []
    const selectedTabIdx = typeof win.selected === "number" ? win.selected - 1 : -1
    winTabs.forEach((rawTab, tabIdx) => {
      addTab(parseRawTab(rawTab, winIdx, tabIdx, tabIdx === selectedTabIdx, spaceMap, folderMap))
    })
  })

  if (Array.isArray(zenSessions?.tabs)) {
    zenSessions.tabs.forEach((rawTab, tabIdx) => {
      addTab(parseRawTab(rawTab, -1, tabIdx, false, spaceMap, folderMap))
    })
  }

  const source =
    recovery && zenSessions ? "merged" : recovery ? "recovery" : zenSessions ? "zen-sessions" : "none"

  return {
    spaces,
    activeSpaceUuid,
    folders,
    tabs,
    source
  }
}

function tryReadJsonLz4<T>(filePath: string): T | null {
  if (!existsSync(filePath)) {
    return null
  }
  try {
    return readMozLz4Json<T>(filePath)
  } catch {
    return null
  }
}

/**
 * Loads Zen Browser Spaces, Folders, Essentials, Pinned Tabs, and Open Tabs
 * directly from the profile's sessionstore / zen-sessions `.jsonlz4` files.
 */
export function loadZenSessionData(profileDir: string): ZenSessionData {
  const recoveryCandidates = [
    join(profileDir, "sessionstore-backups", "recovery.jsonlz4"),
    join(profileDir, "sessionstore-backups", "recovery.baklz4"),
    join(profileDir, "sessionstore.jsonlz4")
  ]

  let recovery: RawRecoverySession | null = null
  for (const candidate of recoveryCandidates) {
    recovery = tryReadJsonLz4<RawRecoverySession>(candidate)
    if (recovery) {
      break
    }
  }

  const zenSessions = tryReadJsonLz4<RawZenSessions>(join(profileDir, "zen-sessions.jsonlz4"))

  return parseZenSessionObjects(recovery, zenSessions)
}
