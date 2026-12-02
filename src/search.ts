import type {
  ZenBookmark,
  ZenFolder,
  ZenHistoryItem,
  ZenSnapshot,
  ZenSpace,
  ZenTab
} from "./types"

export type SearchCategory = "all" | "space" | "pin" | "tab" | "bookmark" | "history"

export interface ScoredEntry<T> {
  item: T
  score: number
}

export interface UnifiedSearchHit {
  category: "space" | "folder" | "essential" | "pinned" | "open" | "bookmark" | "history"
  score: number
  space?: ZenSpace
  folder?: ZenFolder
  tab?: ZenTab
  bookmark?: ZenBookmark
  history?: ZenHistoryItem
}

function isSubsequence(needle: string, haystack: string): boolean {
  if (!needle) {
    return true
  }
  let ni = 0
  for (let hi = 0; hi < haystack.length && ni < needle.length; hi++) {
    if (haystack[hi] === needle[ni]) {
      ni++
    }
  }
  return ni === needle.length
}

function extractHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase()
  } catch {
    return ""
  }
}

/**
 * Computes a relevance score for a tokenized query against primary and secondary fields.
 * Returns 0 if any query token fails to match all fields.
 */
export function scoreFields(
  rawQuery: string,
  fields: {
    title: string
    url?: string
    context?: string
    keywords?: string
  }
): number {
  const trimmed = rawQuery.trim().toLowerCase()
  if (!trimmed) {
    return 1
  }

  const tokens = trimmed.split(/\s+/).filter(Boolean)
  const title = fields.title.toLowerCase()
  const url = (fields.url ?? "").toLowerCase()
  const host = fields.url ? extractHost(fields.url) : ""
  const context = (fields.context ?? "").toLowerCase()
  const keywords = (fields.keywords ?? "").toLowerCase()

  let totalScore = 0

  for (const token of tokens) {
    let tokenBest = 0

    if (title === token) {
      tokenBest = Math.max(tokenBest, 120)
    } else if (title.startsWith(token)) {
      tokenBest = Math.max(tokenBest, 95)
    } else if (title.includes(token)) {
      tokenBest = Math.max(tokenBest, 72)
    } else if (token.length >= 2 && isSubsequence(token, title)) {
      tokenBest = Math.max(tokenBest, 34)
    }

    if (host) {
      if (host === token || host.startsWith(`${token}.`)) {
        tokenBest = Math.max(tokenBest, 105)
      } else if (host.startsWith(token)) {
        tokenBest = Math.max(tokenBest, 86)
      } else if (host.includes(token)) {
        tokenBest = Math.max(tokenBest, 66)
      }
    }

    if (url && url.includes(token)) {
      tokenBest = Math.max(tokenBest, 45)
    }

    if (context) {
      if (context === token) {
        tokenBest = Math.max(tokenBest, 78)
      } else if (context.includes(token)) {
        tokenBest = Math.max(tokenBest, 54)
      }
    }

    if (keywords && keywords.includes(token)) {
      tokenBest = Math.max(tokenBest, 40)
    }

    if (tokenBest === 0) {
      return 0
    }
    totalScore += tokenBest
  }

  // Whole-phrase bonus when multi-word query appears contiguously in title
  if (tokens.length > 1 && title.includes(trimmed)) {
    totalScore += 30
  }

  return Math.round(totalScore / tokens.length)
}

function frecencyBonus(frecency: number): number {
  if (!frecency || frecency <= 0) {
    return 0
  }
  return Math.min(30, Math.round(Math.log10(frecency + 1) * 8))
}

function recencyBonus(timestampMs: number, now = Date.now()): number {
  if (!timestampMs || timestampMs <= 0) {
    return 0
  }
  const ageHours = Math.max(0, (now - timestampMs) / 3_600_000)
  if (ageHours < 1) return 24
  if (ageHours < 6) return 18
  if (ageHours < 24) return 12
  if (ageHours < 168) return 6
  return 0
}

export function normalizeUrlKey(url: string): string {
  try {
    const u = new URL(url)
    const host = u.hostname.replace(/^www\./, "").toLowerCase()
    const path = u.pathname.replace(/\/+$/, "") || "/"
    return `${host}${path}${u.search}`
  } catch {
    return url.trim().toLowerCase()
  }
}

/**
 * Checks if user input looks like a direct URL or hostname (e.g., `github.com`, `localhost:3000`, `https://...`).
 * Returns normalized URL if navigable, or null if it looks like a plain search phrase.
 */
export function parseDirectUrlInput(rawInput: string): string | null {
  const input = rawInput.trim()
  if (!input || /\s/.test(input)) {
    return null
  }
  if (/^https?:\/\/.+/i.test(input)) {
    try {
      return new URL(input).toString()
    } catch {
      return null
    }
  }
  if (/^localhost(:\d+)?(\/.*)?$/i.test(input) || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/.*)?$/.test(input)) {
    return `http://${input}`
  }
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(input)) {
    const tld = input.split("/")[0].split(".").pop() ?? ""
    if (tld.length >= 2 && tld.length <= 15 && /^[a-z]+$/i.test(tld)) {
      return `https://${input}`
    }
  }
  return null
}

export interface SearchOptions {
  category?: SearchCategory
  spaceUuid?: string
  limit?: number
  isGlobal?: boolean
}

/**
 * Runs a unified, deduplicated search across Spaces, Folders, Essentials, Pinned Tabs,
 * Open Tabs, Bookmarks, and History.
 */
export function searchZenSnapshot(
  snapshot: ZenSnapshot,
  query: string,
  options: SearchOptions = {}
): UnifiedSearchHit[] {
  const category = options.category ?? "all"
  const spaceFilter = options.spaceUuid && options.spaceUuid !== "all" ? options.spaceUuid : undefined
  const limit = options.limit ?? 35
  const hasQuery = query.trim().length > 0
  const now = Date.now()
  const hits: UnifiedSearchHit[] = []
  const seenUrlKeys = new Set<string>()

  const includeSpaces = (category === "all" || category === "space") && !spaceFilter
  const includePinsAndFolders = category === "all" || category === "pin"
  const includeOpenTabs = category === "all" || category === "tab"
  const includeBookmarks = category === "all" || category === "bookmark"
  const includeHistory = category === "all" || category === "history"

  // 1. Spaces
  if (includeSpaces) {
    for (const space of snapshot.spaces) {
      const match = scoreFields(query, {
        title: space.name,
        keywords: "space workspace 空间 工作区"
      })
      if (match === 0) continue
      const base = hasQuery ? 140 : 120
      const activeBoost = space.isActive ? 12 : 0
      hits.push({
        category: "space",
        score: base + match + activeBoost,
        space
      })
    }
  }

  // 2. Folders (Zen pinned tab folders)
  if (includePinsAndFolders) {
    const spaceMap = new Map(snapshot.spaces.map((s) => [s.uuid, s]))
    for (const folder of snapshot.folders) {
      if (spaceFilter && folder.workspaceId !== spaceFilter) continue
      const spaceName = folder.workspaceId ? spaceMap.get(folder.workspaceId)?.name : undefined
      const match = scoreFields(query, {
        title: folder.name,
        context: [folder.path, spaceName].filter(Boolean).join(" "),
        keywords: "folder 文件夹 pinned"
      })
      if (match === 0) continue
      hits.push({
        category: "folder",
        score: (hasQuery ? 115 : 88) + match,
        folder
      })
    }
  }

  // 3. Tabs (ordered by priority: essential -> pinned -> open)
  const orderedTabs = [...snapshot.tabs].sort((a, b) => {
    const kindRank = (k: ZenTab["kind"]) => (k === "essential" ? 3 : k === "pinned" ? 2 : 1)
    const diff = kindRank(b.kind) - kindRank(a.kind)
    if (diff !== 0) return diff
    return b.lastAccessed - a.lastAccessed
  })

  for (const tab of orderedTabs) {
    const isPinOrEssential = tab.kind === "essential" || tab.kind === "pinned"
    if (isPinOrEssential && !includePinsAndFolders && category !== "tab") continue
    if (tab.kind === "open" && !includeOpenTabs) continue
    // In `zen tab`, include ALL tabs (open + pinned + essential), prioritizing open & recently accessed
    if (spaceFilter && tab.kind !== "essential" && tab.spaceUuid !== spaceFilter) continue

    const match = scoreFields(query, {
      title: tab.title,
      url: tab.url,
      context: [tab.spaceName, tab.folderPath].filter(Boolean).join(" "),
      keywords:
        tab.kind === "essential"
          ? "essential 常用 置顶"
          : tab.kind === "pinned"
            ? "pinned 固定"
            : "tab 标签页 open"
    })
    if (match === 0) continue

    const urlKey = normalizeUrlKey(tab.url)
    // In unified mode, deduplicate same URL keeping highest-priority tab kind
    if (category === "all" && seenUrlKeys.has(urlKey)) {
      continue
    }
    seenUrlKeys.add(urlKey)

    let base = 100
    if (tab.kind === "essential") {
      base = category === "tab" ? 105 : 130
    } else if (tab.kind === "pinned") {
      base = category === "tab" ? 108 : 118
    } else {
      base = category === "tab" ? 128 : 114
    }

    const activeTabBoost = tab.isActiveTab ? 14 : 0
    hits.push({
      category: tab.kind,
      score: base + match + activeTabBoost + recencyBonus(tab.lastAccessed, now),
      tab
    })
  }

  // 4. Bookmarks
  if (includeBookmarks) {
    for (const bookmark of snapshot.bookmarks) {
      if (spaceFilter && bookmark.spaceUuid && bookmark.spaceUuid !== spaceFilter) continue
      // When filtering by a specific space, only show bookmarks explicitly bound to that space
      if (spaceFilter && !bookmark.spaceUuid) continue

      const match = scoreFields(query, {
        title: bookmark.title,
        url: bookmark.url,
        context: [bookmark.folderPath, bookmark.spaceName].filter(Boolean).join(" "),
        keywords: "bookmark 书签"
      })
      if (match === 0) continue

      const urlKey = normalizeUrlKey(bookmark.url)
      if (category === "all" && seenUrlKeys.has(urlKey)) {
        continue
      }
      seenUrlKeys.add(urlKey)

      hits.push({
        category: "bookmark",
        score: 84 + match + frecencyBonus(bookmark.frecency),
        bookmark
      })
    }
  }

  // 5. History
  if (includeHistory && !spaceFilter) {
    // In empty unified view, skip history clutter unless explicitly viewing history or searching
    if (hasQuery || category === "history") {
      for (const item of snapshot.history) {
        const match = scoreFields(query, {
          title: item.title,
          url: item.url,
          keywords: "history 历史"
        })
        if (match === 0) continue

        const urlKey = normalizeUrlKey(item.url)
        if (category === "all" && seenUrlKeys.has(urlKey)) {
          continue
        }
        seenUrlKeys.add(urlKey)

        hits.push({
          category: "history",
          score: 64 + match + frecencyBonus(item.frecency) + Math.round(recencyBonus(item.lastVisitDate, now) / 2),
          history: item
        })
      }
    }
  }

  // Global queries use calibrated scores so Zen results rank nicely without overpowering local apps
  if (options.isGlobal) {
    for (const hit of hits) {
      hit.score = Math.max(10, Math.round(hit.score * 0.45))
    }
  }

  hits.sort((a, b) => b.score - a.score)
  return hits.slice(0, limit)
}
