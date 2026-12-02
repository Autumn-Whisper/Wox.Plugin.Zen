import { execFileSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fallbackTitleFromUrl } from "./session"
import type { ZenBookmark, ZenHistoryItem, ZenPlacesData } from "./types"

interface SqliteStatement {
  all(...params: unknown[]): Array<Record<string, unknown>>
}

interface SqliteDatabase {
  prepare(sql: string): SqliteStatement
  close(): void
}

interface NodeSqliteModule {
  DatabaseSync: new (path: string, options?: { readOnly?: boolean }) => SqliteDatabase
}

let cachedNodeSqlite: NodeSqliteModule | null | undefined

function getNodeSqlite(): NodeSqliteModule | null {
  if (cachedNodeSqlite !== undefined) {
    return cachedNodeSqlite
  }
  try {
    // Dynamic require avoids bundler resolution and works natively in Node >= 22.5
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("node:sqlite") as NodeSqliteModule
    if (mod && typeof mod.DatabaseSync === "function") {
      cachedNodeSqlite = mod
      return mod
    }
  } catch {
    // Fallback to sqlite3 CLI on Node 20–22.4
  }
  cachedNodeSqlite = null
  return null
}

function querySqliteCli(dbPath: string, sql: string): Array<Record<string, unknown>> {
  try {
    const stdout = execFileSync("sqlite3", ["-json", dbPath, sql], {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"]
    })
    const trimmed = stdout.trim()
    if (!trimmed) {
      return []
    }
    return JSON.parse(trimmed) as Array<Record<string, unknown>>
  } catch {
    return []
  }
}

function copySqliteWithWal(sourceDbPath: string, targetDir: string, baseName: string): string | null {
  if (!existsSync(sourceDbPath)) {
    return null
  }
  mkdirSync(targetDir, { recursive: true })
  const destDb = join(targetDir, baseName)
  copyFileSync(sourceDbPath, destDb)

  for (const suffix of ["-wal", "-shm"]) {
    const srcSidecar = `${sourceDbPath}${suffix}`
    const destSidecar = `${destDb}${suffix}`
    if (existsSync(srcSidecar)) {
      try {
        copyFileSync(srcSidecar, destSidecar)
      } catch {
        // Ignore transient sidecar lock errors
      }
    } else {
      rmSync(destSidecar, { force: true })
    }
  }

  return destDb
}

function openTempDatabase(dbPath: string): SqliteDatabase | null {
  const sqlite = getNodeSqlite()
  if (!sqlite) {
    return null
  }
  try {
    return new sqlite.DatabaseSync(dbPath)
  } catch {
    try {
      return new sqlite.DatabaseSync(dbPath, { readOnly: true })
    } catch {
      return null
    }
  }
}

function runSelect(
  db: SqliteDatabase | null,
  dbPath: string,
  sql: string,
  params: unknown[] = []
): Array<Record<string, unknown>> {
  if (db) {
    try {
      return db.prepare(sql).all(...params)
    } catch {
      return []
    }
  }
  // Safe parameter substitution for fallback CLI (only used with integer LIMIT)
  let cliSql = sql
  for (const p of params) {
    if (typeof p === "number" && Number.isFinite(p)) {
      cliSql = cliSql.replace("?", String(Math.floor(p)))
    }
  }
  return querySqliteCli(dbPath, cliSql)
}

function detectImageMime(buf: Uint8Array): { mime: string; rank: number } | null {
  if (buf.length < 4) {
    return null
  }
  // PNG: 89 50 4E 47
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { mime: "image/png", rank: 4 }
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: "image/jpeg", rank: 3 }
  }
  // GIF: GIF8
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return { mime: "image/gif", rank: 2 }
  }
  // WebP: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { mime: "image/webp", rank: 3 }
  }
  // SVG text check
  const head = Buffer.from(buf.subarray(0, Math.min(buf.length, 160))).toString("utf8").trimStart()
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) {
    return { mime: "image/svg+xml", rank: 5 }
  }
  // ICO: 00 00 01 00
  if (buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00) {
    return { mime: "image/x-icon", rank: 1 }
  }
  return null
}

function getOriginHost(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return null
  }
}

const ROOT_FOLDER_LABELS: Record<string, string> = {
  root________: "",
  toolbar_____: "Bookmarks Toolbar",
  menu________: "Bookmarks Menu",
  unfiled_____: "Other Bookmarks",
  mobile______: "Mobile Bookmarks"
}

function buildBookmarkFolderPaths(
  folderRows: Array<Record<string, unknown>>
): Map<number, string> {
  const byId = new Map<number, { parent: number; title: string; guid: string }>()
  for (const row of folderRows) {
    const id = Number(row.id)
    if (!Number.isFinite(id)) {
      continue
    }
    byId.set(id, {
      parent: Number(row.parent) || 0,
      title: typeof row.title === "string" ? row.title.trim() : "",
      guid: typeof row.guid === "string" ? row.guid : ""
    })
  }

  const cache = new Map<number, string>()
  const resolvePath = (id: number, depth = 0): string => {
    if (cache.has(id)) {
      return cache.get(id)!
    }
    if (depth > 20) {
      return ""
    }
    const node = byId.get(id)
    if (!node) {
      return ""
    }
    if (node.guid in ROOT_FOLDER_LABELS) {
      const label = ROOT_FOLDER_LABELS[node.guid]
      cache.set(id, label)
      return label
    }
    const parentPath = node.parent > 0 ? resolvePath(node.parent, depth + 1) : ""
    const name = node.title || ""
    const full = parentPath && name ? `${parentPath} / ${name}` : name || parentPath
    cache.set(id, full)
    return full
  }

  for (const id of byId.keys()) {
    resolvePath(id)
  }
  return cache
}

function loadFaviconsFromCopy(
  faviconsCopyPath: string | null
): { faviconsByUrl: Map<string, string>; faviconsByHost: Map<string, string> } {
  const faviconsByUrl = new Map<string, string>()
  const faviconsByHost = new Map<string, string>()
  if (!faviconsCopyPath) {
    return { faviconsByUrl, faviconsByHost }
  }

  const db = openTempDatabase(faviconsCopyPath)
  if (!db) {
    // Avoid pulling large binary blobs through sqlite3 CLI stdout
    return { faviconsByUrl, faviconsByHost }
  }

  try {
    const rows = runSelect(
      db,
      faviconsCopyPath,
      `SELECT p.page_url, i.width, i.root, i.data
       FROM moz_pages_w_icons p
       JOIN moz_icons_to_pages ip ON p.id = ip.page_id
       JOIN moz_icons i ON ip.icon_id = i.id
       WHERE i.data IS NOT NULL
         AND length(i.data) > 0
         AND length(i.data) <= 65536
       LIMIT 4000`
    )

    const bestUrlScore = new Map<string, number>()
    const bestHostScore = new Map<string, number>()

    for (const row of rows) {
      const pageUrl = typeof row.page_url === "string" ? row.page_url : ""
      const data = row.data
      if (!pageUrl || !(data instanceof Uint8Array)) {
        continue
      }
      const detected = detectImageMime(data)
      if (!detected) {
        continue
      }
      const width = Number(row.width) || 0
      const isRoot = Number(row.root) === 1
      // Prefer PNG/SVG around 32–64px over tiny or ICO icons
      const sizeBonus = width >= 24 && width <= 128 ? 20 : width >= 16 ? 10 : 0
      const score = detected.rank * 100 + sizeBonus

      const prevUrlScore = bestUrlScore.get(pageUrl) ?? -1
      const host = getOriginHost(pageUrl)
      const prevHostScore = host ? (bestHostScore.get(host) ?? -1) : Infinity

      if (score <= prevUrlScore && (!host || score + (isRoot ? 30 : 0) <= prevHostScore)) {
        continue
      }

      const dataUri = `data:${detected.mime};base64,${Buffer.from(data).toString("base64")}`

      if (score > prevUrlScore) {
        bestUrlScore.set(pageUrl, score)
        faviconsByUrl.set(pageUrl, dataUri)
      }
      if (host) {
        const hostScore = score + (isRoot ? 30 : 0)
        if (hostScore > prevHostScore) {
          bestHostScore.set(host, hostScore)
          faviconsByHost.set(host, dataUri)
        }
      }
    }
  } finally {
    db.close()
  }

  return { faviconsByUrl, faviconsByHost }
}

/**
 * Loads Zen Bookmarks, History, and Favicons from `places.sqlite` and `favicons.sqlite`
 * using a WAL-safe temp copy so Zen Browser's active SQLite locks are never contended.
 */
export function loadZenPlacesData(
  profileDir: string,
  options: { cacheDir?: string; maxHistoryItems?: number; includeFavicons?: boolean } = {}
): ZenPlacesData {
  const cacheDir = options.cacheDir || join(tmpdir(), "wox-plugin-zen-cache")
  const maxHistoryItems = Math.max(10, Math.min(5000, options.maxHistoryItems ?? 500))
  const includeFavicons = options.includeFavicons !== false

  const placesCopy = copySqliteWithWal(join(profileDir, "places.sqlite"), cacheDir, "places-copy.sqlite")
  const faviconsCopy = includeFavicons
    ? copySqliteWithWal(join(profileDir, "favicons.sqlite"), cacheDir, "favicons-copy.sqlite")
    : null

  const { faviconsByUrl, faviconsByHost } = loadFaviconsFromCopy(faviconsCopy)

  const lookupFavicon = (url: string): string | undefined => {
    const direct = faviconsByUrl.get(url)
    if (direct) {
      return direct
    }
    const host = getOriginHost(url)
    return host ? faviconsByHost.get(host) : undefined
  }

  const bookmarks: ZenBookmark[] = []
  const history: ZenHistoryItem[] = []

  if (!placesCopy) {
    return { bookmarks, history, faviconsByUrl, faviconsByHost }
  }

  const db = openTempDatabase(placesCopy)
  try {
    // 1. Folder paths for bookmarks
    const folderRows = runSelect(
      db,
      placesCopy,
      `SELECT id, parent, title, guid FROM moz_bookmarks WHERE type = 2`
    )
    const folderPathMap = buildBookmarkFolderPaths(folderRows)

    // 2. Check whether Zen's workspace-bookmark mapping table exists
    const tableCheck = runSelect(
      db,
      placesCopy,
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'zen_bookmarks_workspaces'`
    )
    const hasZenBookmarkWorkspaces = tableCheck.length > 0

    // 3. Load Bookmarks
    const bookmarkSql = hasZenBookmarkWorkspaces
      ? `SELECT b.id, b.guid, b.title AS bm_title, b.parent, b.dateAdded, b.lastModified,
                p.url, p.title AS place_title, p.frecency, p.visit_count,
                z.workspace_uuid
         FROM moz_bookmarks b
         JOIN moz_places p ON b.fk = p.id
         LEFT JOIN zen_bookmarks_workspaces z ON b.guid = z.bookmark_guid
         WHERE b.type = 1
           AND p.url IS NOT NULL
           AND p.url NOT LIKE 'place:%'
           AND p.url NOT LIKE 'about:%'
         ORDER BY p.frecency DESC, b.lastModified DESC
         LIMIT 2000`
      : `SELECT b.id, b.guid, b.title AS bm_title, b.parent, b.dateAdded, b.lastModified,
                p.url, p.title AS place_title, p.frecency, p.visit_count
         FROM moz_bookmarks b
         JOIN moz_places p ON b.fk = p.id
         WHERE b.type = 1
           AND p.url IS NOT NULL
           AND p.url NOT LIKE 'place:%'
           AND p.url NOT LIKE 'about:%'
         ORDER BY p.frecency DESC, b.lastModified DESC
         LIMIT 2000`

    const bmRows = runSelect(db, placesCopy, bookmarkSql)
    const seenBookmarkGuids = new Set<string>()
    for (const row of bmRows) {
      const url = typeof row.url === "string" ? row.url.trim() : ""
      if (!url) {
        continue
      }
      const guid = typeof row.guid === "string" ? row.guid : String(row.id)
      if (seenBookmarkGuids.has(guid)) {
        continue
      }
      seenBookmarkGuids.add(guid)

      const bmTitle = typeof row.bm_title === "string" ? row.bm_title.trim() : ""
      const placeTitle = typeof row.place_title === "string" ? row.place_title.trim() : ""
      const title = bmTitle || placeTitle || fallbackTitleFromUrl(url)
      const parentId = Number(row.parent) || 0
      const folderPath = folderPathMap.get(parentId) || ""

      bookmarks.push({
        id: Number(row.id) || 0,
        guid,
        title,
        url,
        folderPath,
        spaceUuid: typeof row.workspace_uuid === "string" && row.workspace_uuid ? row.workspace_uuid : undefined,
        dateAdded: Math.floor((Number(row.dateAdded) || 0) / 1000),
        lastModified: Math.floor((Number(row.lastModified) || 0) / 1000),
        frecency: Number(row.frecency) || 0,
        visitCount: Number(row.visit_count) || 0,
        favicon: includeFavicons ? lookupFavicon(url) : undefined
      })
    }

    // 4. Load Browsing History ordered by frecency & recency
    const histRows = runSelect(
      db,
      placesCopy,
      `SELECT id, url, title, visit_count, frecency, last_visit_date
       FROM moz_places
       WHERE hidden = 0
         AND visit_count > 0
         AND url IS NOT NULL
         AND url NOT LIKE 'place:%'
         AND url NOT LIKE 'about:%'
         AND url NOT LIKE 'moz-extension:%'
       ORDER BY frecency DESC, last_visit_date DESC
       LIMIT ?`,
      [maxHistoryItems]
    )

    for (const row of histRows) {
      const url = typeof row.url === "string" ? row.url.trim() : ""
      if (!url) {
        continue
      }
      const rawTitle = typeof row.title === "string" ? row.title.trim() : ""
      history.push({
        id: Number(row.id) || 0,
        title: rawTitle || fallbackTitleFromUrl(url),
        url,
        visitCount: Number(row.visit_count) || 0,
        frecency: Number(row.frecency) || 0,
        lastVisitDate: Math.floor((Number(row.last_visit_date) || 0) / 1000),
        favicon: includeFavicons ? lookupFavicon(url) : undefined
      })
    }
  } finally {
    db?.close()
  }

  return { bookmarks, history, faviconsByUrl, faviconsByHost }
}
