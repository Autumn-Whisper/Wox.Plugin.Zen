import { statSync } from "node:fs"
import { join } from "node:path"
import { loadZenPlacesData } from "./places"
import { findZenProfileDir } from "./profile"
import { loadZenSessionData } from "./session"
import type {
  ZenPlacesData,
  ZenPluginSettings,
  ZenSessionData,
  ZenSnapshot
} from "./types"

function fileSignature(filePath: string): string {
  try {
    const s = statSync(filePath)
    return `${s.mtimeMs}:${s.size}`
  } catch {
    return "missing"
  }
}

function getOriginHost(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return null
  }
}

/**
 * Mtime-cached store for Zen Browser local state.
 * Session files (`recovery.jsonlz4`, `zen-sessions.jsonlz4`) and SQLite databases
 * (`places.sqlite`, `favicons.sqlite`) are tracked independently so frequent tab
 * updates never trigger redundant SQLite copies, and steady-state queries take <1ms.
 */
export class ZenDataStore {
  private profileDir: string | null = null
  private lastProfileCheckAt = 0
  private lastSessionSig = ""
  private lastPlacesSig = ""
  private lastPlacesLoadedAt = 0
  private sessionCache: ZenSessionData = { spaces: [], folders: [], tabs: [], source: "none" }
  private placesCache: ZenPlacesData = {
    bookmarks: [],
    history: [],
    faviconsByUrl: new Map(),
    faviconsByHost: new Map()
  }
  private snapshotCache: ZenSnapshot | null = null

  private readonly minPlacesReloadIntervalMs = 3000
  private readonly profileRecheckIntervalMs = 15000

  constructor(private cacheDir?: string) {}

  setCacheDir(dir: string | undefined): void {
    if (dir && dir !== this.cacheDir) {
      this.cacheDir = dir
      this.invalidate()
    }
  }

  invalidate(): void {
    this.profileDir = null
    this.lastProfileCheckAt = 0
    this.lastSessionSig = ""
    this.lastPlacesSig = ""
    this.lastPlacesLoadedAt = 0
    this.snapshotCache = null
  }

  getSnapshot(settings: ZenPluginSettings, force = false): ZenSnapshot {
    const now = Date.now()

    if (force || !this.profileDir || now - this.lastProfileCheckAt > this.profileRecheckIntervalMs) {
      const detected = findZenProfileDir(settings.profilePath)
      if (detected !== this.profileDir) {
        this.profileDir = detected
        this.lastSessionSig = ""
        this.lastPlacesSig = ""
        this.snapshotCache = null
      }
      this.lastProfileCheckAt = now
    }

    if (!this.profileDir) {
      return {
        profileDir: null,
        spaces: [],
        folders: [],
        tabs: [],
        bookmarks: [],
        history: [],
        loadedAt: now
      }
    }

    const sessionSig = [
      fileSignature(join(this.profileDir, "sessionstore-backups", "recovery.jsonlz4")),
      fileSignature(join(this.profileDir, "sessionstore.jsonlz4")),
      fileSignature(join(this.profileDir, "zen-sessions.jsonlz4"))
    ].join("|")

    const placesSig = [
      fileSignature(join(this.profileDir, "places.sqlite")),
      fileSignature(join(this.profileDir, "places.sqlite-wal")),
      settings.includeFavicons ? fileSignature(join(this.profileDir, "favicons.sqlite")) : "no-fav",
      settings.includeFavicons ? fileSignature(join(this.profileDir, "favicons.sqlite-wal")) : "no-fav",
      `max:${settings.maxHistoryItems}`
    ].join("|")

    let dirty = force || !this.snapshotCache

    if (force || sessionSig !== this.lastSessionSig) {
      this.sessionCache = loadZenSessionData(this.profileDir)
      this.lastSessionSig = sessionSig
      dirty = true
    }

    const placesThrottleElapsed = now - this.lastPlacesLoadedAt >= this.minPlacesReloadIntervalMs
    if (force || (placesSig !== this.lastPlacesSig && (placesThrottleElapsed || !this.snapshotCache))) {
      this.placesCache = loadZenPlacesData(this.profileDir, {
        cacheDir: this.cacheDir,
        maxHistoryItems: settings.maxHistoryItems,
        includeFavicons: settings.includeFavicons
      })
      this.lastPlacesSig = placesSig
      this.lastPlacesLoadedAt = now
      dirty = true
    }

    if (!dirty && this.snapshotCache) {
      return this.snapshotCache
    }

    const spaceNameByUuid = new Map(this.sessionCache.spaces.map((s) => [s.uuid, s.name]))

    const enrichFavicon = (existing: string | undefined, url: string): string | undefined => {
      if (!settings.includeFavicons) {
        return undefined
      }
      if (existing) {
        return existing
      }
      const direct = this.placesCache.faviconsByUrl.get(url)
      if (direct) {
        return direct
      }
      const host = getOriginHost(url)
      return host ? this.placesCache.faviconsByHost.get(host) : undefined
    }

    const tabs = this.sessionCache.tabs.map((tab) => ({
      ...tab,
      favicon: enrichFavicon(tab.favicon, tab.url)
    }))

    const bookmarks = this.placesCache.bookmarks.map((bm) => ({
      ...bm,
      spaceName: bm.spaceUuid ? spaceNameByUuid.get(bm.spaceUuid) : undefined
    }))

    this.snapshotCache = {
      profileDir: this.profileDir,
      spaces: this.sessionCache.spaces,
      activeSpaceUuid: this.sessionCache.activeSpaceUuid,
      folders: this.sessionCache.folders,
      tabs,
      bookmarks,
      history: this.placesCache.history,
      loadedAt: now
    }

    return this.snapshotCache
  }
}
