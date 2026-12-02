import type {
  Context,
  Plugin,
  PluginInitParams,
  PublicAPI,
  Query,
  QueryRefinement,
  QueryResponse,
  Result,
  ResultAction,
  ResultTail,
  WoxPreview,
  WoxPreviewListData
} from "@wox-launcher/wox-plugin"
import { ACTION_ICONS, buildFolderIcon, buildSpaceIcon, faviconToWoxImage, ZEN_APP_ICON } from "./icons"
import {
  openBlankWindowInZen,
  openNewTabInZen,
  openNewWindowInZen,
  openPrivateWindowInZen,
  openUrlInZen,
  openZenPreferences,
  searchInZen,
  switchZenSpace
} from "./launcher"
import { parseDirectUrlInput, searchZenSnapshot, type SearchCategory, type UnifiedSearchHit } from "./search"
import { buildZenSearchUrl } from "./searchEngine"
import { ZenDataStore } from "./store"
import {
  DEFAULT_SETTINGS,
  type GlobalSearchMode,
  type ZenBookmark,
  type ZenFolder,
  type ZenHistoryItem,
  type ZenPluginSettings,
  type ZenSnapshot,
  type ZenSpace,
  type ZenTab
} from "./types"

let api: PublicAPI | undefined
let settings: ZenPluginSettings = { ...DEFAULT_SETTINGS }
let isZh = false
const store = new ZenDataStore()

const isMac = process.platform === "darwin"
const MOD = isMac ? "Cmd" : "Ctrl"

interface UILabels {
  openInZen: string
  openInSpace: (name: string) => string
  openInBackground: string
  openInPrivate: string
  openInNewWindow: string
  copyUrl: string
  copyMarkdown: string
  copiedUrl: string
  copiedMarkdown: string
  switchSpace: string
  newTabInSpace: string
  browseSpaceTabs: string
  browseFolderTabs: string
  openAllInFolder: (count: number) => string
  activeBadge: string
  essentialBadge: string
  pinnedBadge: string
  openTabBadge: string
  folderBadge: string
  bookmarkBadge: string
  historyBadge: string
  tabsCount: (n: number) => string
  visitsCount: (n: number) => string
  quickNewTab: string
  quickNewTabSub: string
  quickNewWindow: string
  quickNewWindowSub: string
  quickPrivateWindow: string
  quickPrivateWindowSub: string
  quickBlankWindow: string
  quickBlankWindowSub: string
  quickPreferences: string
  quickPreferencesSub: string
  quickSearchTitle: (q: string) => string
  quickSearchSub: string
  quickOpenUrlTitle: (url: string) => string
  quickOpenUrlSub: string
  groupQuickActions: string
  groupSpaces: string
  groupEssentialsPinned: string
  groupOpenTabs: string
  groupBookmarks: string
  groupHistory: string
  filterType: string
  filterSpace: string
  filterAll: string
  filterAllSpaces: string
  noProfileTitle: string
  noProfileSub: string
  emptySpaceSubtitle: string
  spaceTabPreviewEmpty: string
}

const EN_LABELS: UILabels = {
  openInZen: "Open in Zen",
  openInSpace: (name) => `Open in Space "${name}"`,
  openInBackground: "Open in Background Tab",
  openInPrivate: "Open in Private Window",
  openInNewWindow: "Open in New Window",
  copyUrl: "Copy URL",
  copyMarkdown: "Copy Markdown Link",
  copiedUrl: "URL copied to clipboard",
  copiedMarkdown: "Markdown link copied",
  switchSpace: "Switch to Space",
  newTabInSpace: "New Tab in Space",
  browseSpaceTabs: "Browse Tabs in Wox",
  browseFolderTabs: "Browse Folder Tabs in Wox",
  openAllInFolder: (count) => `Open All ${count} Tabs in Folder`,
  activeBadge: "Active",
  essentialBadge: "Essential",
  pinnedBadge: "Pinned",
  openTabBadge: "Open Tab",
  folderBadge: "Folder",
  bookmarkBadge: "Bookmark",
  historyBadge: "History",
  tabsCount: (n) => `${n} ${n === 1 ? "tab" : "tabs"}`,
  visitsCount: (n) => `${n} visits`,
  quickNewTab: "New Tab in Zen",
  quickNewTabSub: "Open a new tab in Zen Browser",
  quickNewWindow: "New Zen Window",
  quickNewWindowSub: "Open a new Zen Browser window",
  quickPrivateWindow: "New Private Window",
  quickPrivateWindowSub: "Open a private browsing window in Zen",
  quickBlankWindow: "New Blank Window",
  quickBlankWindowSub: "Open a minimal blank window in Zen",
  quickPreferences: "Zen Browser Settings",
  quickPreferencesSub: "Open Zen Browser preferences",
  quickSearchTitle: (q) => `Search "${q}" in Zen`,
  quickSearchSub: "Search using Zen Browser's default search engine",
  quickOpenUrlTitle: (url) => `Open ${url}`,
  quickOpenUrlSub: "Open URL directly in Zen Browser",
  groupQuickActions: "Quick Actions",
  groupSpaces: "Spaces",
  groupEssentialsPinned: "Essentials & Pinned",
  groupOpenTabs: "Open Tabs",
  groupBookmarks: "Bookmarks",
  groupHistory: "History",
  filterType: "Type",
  filterSpace: "Space",
  filterAll: "All",
  filterAllSpaces: "All Spaces",
  noProfileTitle: "Zen Browser profile not found",
  noProfileSub: "Install Zen Browser or configure a custom profile path in plugin settings",
  emptySpaceSubtitle: "Zen Space",
  spaceTabPreviewEmpty: "No tabs in this Space yet"
}

const ZH_LABELS: UILabels = {
  openInZen: "在 Zen 中打开",
  openInSpace: (name) => `在「${name}」Space 中打开`,
  openInBackground: "在后台标签页打开",
  openInPrivate: "在隐私窗口中打开",
  openInNewWindow: "在新窗口中打开",
  copyUrl: "复制链接",
  copyMarkdown: "复制 Markdown 链接",
  copiedUrl: "已复制链接",
  copiedMarkdown: "已复制 Markdown 链接",
  switchSpace: "切换到此 Space",
  newTabInSpace: "在此 Space 新建标签页",
  browseSpaceTabs: "在 Wox 中浏览此 Space 标签页",
  browseFolderTabs: "在 Wox 中浏览此文件夹标签页",
  openAllInFolder: (count) => `在 Zen 中打开文件夹全部 ${count} 个标签`,
  activeBadge: "当前",
  essentialBadge: "Essential",
  pinnedBadge: "固定",
  openTabBadge: "打开中",
  folderBadge: "文件夹",
  bookmarkBadge: "书签",
  historyBadge: "历史",
  tabsCount: (n) => `${n} 个标签`,
  visitsCount: (n) => `访问 ${n} 次`,
  quickNewTab: "新建标签页",
  quickNewTabSub: "在 Zen Browser 中打开一个新标签页",
  quickNewWindow: "新建 Zen 窗口",
  quickNewWindowSub: "打开一个新的 Zen Browser 窗口",
  quickPrivateWindow: "新建隐私窗口",
  quickPrivateWindowSub: "在 Zen 中打开无痕 / 隐私浏览窗口",
  quickBlankWindow: "新建空白窗口",
  quickBlankWindowSub: "打开极简空白窗口",
  quickPreferences: "打开 Zen 设置",
  quickPreferencesSub: "打开 Zen Browser 偏好设置页",
  quickSearchTitle: (q) => `在 Zen 中搜索「${q}」`,
  quickSearchSub: "使用 Zen 默认搜索引擎直接搜索",
  quickOpenUrlTitle: (url) => `在 Zen 中访问 ${url}`,
  quickOpenUrlSub: "直接打开该网址",
  groupQuickActions: "快捷操作",
  groupSpaces: "Spaces 工作区",
  groupEssentialsPinned: "Essentials & 固定标签",
  groupOpenTabs: "打开的标签页",
  groupBookmarks: "书签",
  groupHistory: "历史记录",
  filterType: "分类",
  filterSpace: "Space",
  filterAll: "全部",
  filterAllSpaces: "全部 Space",
  noProfileTitle: "未找到 Zen Browser 配置目录",
  noProfileSub: "请确认已安装 Zen Browser，或在插件设置中手动指定 Profile 目录",
  emptySpaceSubtitle: "Zen Space 工作区",
  spaceTabPreviewEmpty: "该 Space 暂无标签页"
}

function getLabels(): UILabels {
  return isZh ? ZH_LABELS : EN_LABELS
}

function formatRelativeTime(timestampMs: number): string {
  if (!timestampMs || timestampMs <= 0) {
    return ""
  }
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000))
  if (diffSec < 60) return isZh ? "刚刚" : "just now"
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return isZh ? `${diffMin} 分钟前` : `${diffMin}m ago`
  const diffHour = Math.floor(diffMin / 60)
  if (diffHour < 24) return isZh ? `${diffHour} 小时前` : `${diffHour}h ago`
  const diffDay = Math.floor(diffHour / 24)
  if (diffDay < 30) return isZh ? `${diffDay} 天前` : `${diffDay}d ago`
  return new Date(timestampMs).toLocaleDateString()
}

function shortenUrl(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/^www\./i, "")
}

async function copyText(ctx: Context, text: string, toastMessage: string): Promise<void> {
  if (!api) return
  await api.Copy(ctx, { type: "text", text })
  try {
    await api.ShowToastMsg(ctx, { Message: toastMessage, Title: "Zen Browser" })
  } catch {
    await api.Notify(ctx, toastMessage)
  }
}

async function safeExecute(ctx: Context, fn: () => Promise<void>): Promise<void> {
  try {
    await fn()
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    await api?.Log(ctx, "Error", `Zen plugin action failed: ${msg}`)
    await api?.Notify(ctx, `Zen Browser: ${msg}`)
  }
}

function buildUrlActions(title: string, url: string, spaceUuid?: string, spaceName?: string): ResultAction[] {
  const L = getLabels()
  const primaryName = spaceUuid && spaceName ? L.openInSpace(spaceName) : L.openInZen

  return [
    {
      Name: primaryName,
      IsDefault: true,
      Icon: ZEN_APP_ICON,
      Action: async (ctx) => {
        await safeExecute(ctx, () => openUrlInZen(url, settings, { spaceUuid }))
      }
    },
    {
      Name: L.openInBackground,
      Hotkey: `${MOD}+Enter`,
      Icon: ACTION_ICONS.newTab,
      Action: async (ctx) => {
        await safeExecute(ctx, () => openUrlInZen(url, settings, { background: true }))
      }
    },
    {
      Name: L.openInPrivate,
      Hotkey: `${MOD}+Shift+P`,
      Icon: ACTION_ICONS.privateWindow,
      Action: async (ctx) => {
        await safeExecute(ctx, () => openUrlInZen(url, settings, { privateWindow: true }))
      }
    },
    {
      Name: L.openInNewWindow,
      Hotkey: `${MOD}+Shift+N`,
      Icon: ACTION_ICONS.newWindow,
      Action: async (ctx) => {
        await safeExecute(ctx, () => openUrlInZen(url, settings, { newWindow: true }))
      }
    },
    {
      Name: L.copyUrl,
      Hotkey: `${MOD}+C`,
      Icon: { ImageType: "emoji", ImageData: "📋" },
      Action: async (ctx) => {
        await copyText(ctx, url, L.copiedUrl)
      }
    },
    {
      Name: L.copyMarkdown,
      Hotkey: `${MOD}+Shift+C`,
      Icon: { ImageType: "emoji", ImageData: "📝" },
      Action: async (ctx) => {
        const safeTitle = title.replace(/[\[\]]/g, "")
        await copyText(ctx, `[${safeTitle}](${url})`, L.copiedMarkdown)
      }
    }
  ]
}

function buildUrlMarkdownPreview(
  title: string,
  url: string,
  meta: Array<{ label: string; value?: string }>
): WoxPreview {
  const lines = [`### ${title}`, "", `\`${url}\``, ""]
  const tags: Array<{ Label: string; Tooltip?: string }> = []
  for (const m of meta) {
    if (m.value) {
      lines.push(`- **${m.label}**: ${m.value}`)
      tags.push({ Label: m.value, Tooltip: m.label })
    }
  }
  return {
    DefaultHidden: true,
    PreviewType: "markdown",
    PreviewData: lines.join("\n"),
    PreviewTags: tags
  }
}

function buildSpaceResult(space: ZenSpace, snapshot: ZenSnapshot, score: number, triggerKeyword: string): Result {
  const L = getLabels()
  const spaceTabs = snapshot.tabs.filter((t) => t.spaceUuid === space.uuid)
  const pinnedCount = spaceTabs.filter((t) => t.kind === "pinned").length
  const openCount = spaceTabs.filter((t) => t.kind === "open").length

  const tails: ResultTail[] = []
  if (space.isActive) {
    tails.push({ Type: "text", Text: L.activeBadge, TextCategory: "success" })
  }
  tails.push({ Type: "text", Text: L.tabsCount(spaceTabs.length) })

  const previewItems = spaceTabs.slice(0, 20).map((tab) => ({
    icon: faviconToWoxImage(tab.favicon),
    title: tab.title,
    subtitle: shortenUrl(tab.url),
    tails: [
      {
        Type: "text" as const,
        Text: tab.kind === "pinned" ? L.pinnedBadge : L.openTabBadge,
        TextCategory: tab.kind === "open" ? ("success" as const) : ("default" as const)
      }
    ]
  }))

  const previewData: WoxPreviewListData = {
    items:
      previewItems.length > 0
        ? previewItems
        : [{ title: L.spaceTabPreviewEmpty, subtitle: space.name, icon: ZEN_APP_ICON }]
  }

  const subParts: string[] = [L.emptySpaceSubtitle]
  if (pinnedCount > 0) subParts.push(`${L.pinnedBadge}: ${pinnedCount}`)
  if (openCount > 0) subParts.push(`${L.openTabBadge}: ${openCount}`)

  const prefix = triggerKeyword || "zen"

  return {
    Id: `zen-space-${space.uuid}`,
    IdentityKey: `zen-space-${space.uuid}`,
    Title: space.name,
    SubTitle: subParts.join(" · "),
    Icon: buildSpaceIcon(space),
    Score: score,
    Group: L.groupSpaces,
    GroupScore: 500,
    Tails: tails,
    Preview: {
      PreviewType: "list",
      PreviewData: JSON.stringify(previewData),
      PreviewTags: [
        { Label: L.tabsCount(spaceTabs.length), Tooltip: "Tabs" },
        ...(space.isActive ? [{ Label: L.activeBadge, Tooltip: "Status" }] : [])
      ]
    },
    Actions: [
      {
        Name: L.switchSpace,
        IsDefault: true,
        Icon: buildSpaceIcon(space),
        Action: async (ctx) => {
          await safeExecute(ctx, () => switchZenSpace(space.uuid, settings))
        }
      },
      {
        Name: L.newTabInSpace,
        Hotkey: `${MOD}+N`,
        Icon: ACTION_ICONS.newTab,
        Action: async (ctx) => {
          await safeExecute(ctx, () => openNewTabInZen(settings, space.uuid))
        }
      },
      {
        Name: L.browseSpaceTabs,
        Hotkey: `${MOD}+Enter`,
        PreventHideAfterAction: true,
        Icon: ACTION_ICONS.search,
        Action: async (ctx) => {
          await api?.ChangeQuery(ctx, {
            QueryType: "input",
            QueryText: `${prefix} ${space.name} `
          })
        }
      }
    ]
  }
}

function buildFolderResult(folder: ZenFolder, snapshot: ZenSnapshot, score: number, triggerKeyword: string): Result {
  const L = getLabels()
  const folderTabs = snapshot.tabs.filter((t) => t.folderId === folder.id)
  const space = folder.workspaceId ? snapshot.spaces.find((s) => s.uuid === folder.workspaceId) : undefined
  const prefix = triggerKeyword || "zen"

  const previewData: WoxPreviewListData = {
    items: folderTabs.slice(0, 20).map((tab) => ({
      icon: faviconToWoxImage(tab.favicon),
      title: tab.title,
      subtitle: shortenUrl(tab.url)
    }))
  }

  const tails: ResultTail[] = [{ Type: "text", Text: L.folderBadge }]
  if (space) {
    tails.push({ Type: "text", Text: space.name })
  }
  tails.push({ Type: "text", Text: L.tabsCount(folderTabs.length) })

  const actions: ResultAction[] = [
    {
      Name: L.browseFolderTabs,
      IsDefault: true,
      PreventHideAfterAction: true,
      Icon: ACTION_ICONS.search,
      Action: async (ctx) => {
        await api?.ChangeQuery(ctx, {
          QueryType: "input",
          QueryText: `${prefix} pin ${folder.name} `
        })
      }
    }
  ]

  if (folderTabs.length > 0) {
    actions.push({
      Name: L.openAllInFolder(folderTabs.length),
      Hotkey: `${MOD}+Enter`,
      Icon: ZEN_APP_ICON,
      Action: async (ctx) => {
        await safeExecute(ctx, async () => {
          for (const tab of folderTabs.slice(0, 12)) {
            await openUrlInZen(tab.url, settings, { spaceUuid: folder.workspaceId })
          }
        })
      }
    })
  }

  if (space) {
    actions.push({
      Name: L.switchSpace,
      Icon: buildSpaceIcon(space),
      Action: async (ctx) => {
        await safeExecute(ctx, () => switchZenSpace(space.uuid, settings))
      }
    })
  }

  return {
    Id: `zen-folder-${folder.id}`,
    IdentityKey: `zen-folder-${folder.id}`,
    Title: folder.path,
    SubTitle: [space?.name, L.tabsCount(folderTabs.length)].filter(Boolean).join(" · "),
    Icon: buildFolderIcon(space?.themeColor),
    Score: score,
    Group: L.groupEssentialsPinned,
    GroupScore: 420,
    Tails: tails,
    Preview: {
      PreviewType: "list",
      PreviewData: JSON.stringify(previewData),
      PreviewTags: [
        { Label: L.folderBadge },
        ...(space ? [{ Label: space.name, Tooltip: "Space" }] : [])
      ]
    },
    Actions: actions
  }
}

function buildTabResult(tab: ZenTab, score: number): Result {
  const L = getLabels()
  const tails: ResultTail[] = []

  if (tab.kind === "essential") {
    tails.push({ Type: "text", Text: L.essentialBadge, TextCategory: "warning" })
  } else if (tab.kind === "pinned") {
    tails.push({ Type: "text", Text: L.pinnedBadge })
  } else {
    tails.push({ Type: "text", Text: L.openTabBadge, TextCategory: "success" })
  }

  if (tab.folderPath) {
    tails.push({ Type: "text", Text: tab.folderPath })
  }
  if (tab.spaceName) {
    tails.push({ Type: "text", Text: tab.spaceName })
  }

  const group = tab.kind === "open" ? L.groupOpenTabs : L.groupEssentialsPinned
  const groupScore = tab.kind === "open" ? 380 : 420

  return {
    Id: `zen-tab-${tab.id}`,
    IdentityKey: `zen-tab-${tab.id}`,
    Title: tab.title,
    SubTitle: shortenUrl(tab.url),
    Icon: faviconToWoxImage(tab.favicon),
    Score: score,
    Group: group,
    GroupScore: groupScore,
    Tails: tails,
    Preview: buildUrlMarkdownPreview(tab.title, tab.url, [
      { label: L.filterType, value: tab.kind === "essential" ? L.essentialBadge : tab.kind === "pinned" ? L.pinnedBadge : L.openTabBadge },
      { label: L.filterSpace, value: tab.spaceName },
      { label: L.folderBadge, value: tab.folderPath },
      { label: isZh ? "最近访问" : "Last Accessed", value: formatRelativeTime(tab.lastAccessed) }
    ]),
    Actions: buildUrlActions(tab.title, tab.url, tab.spaceUuid, tab.spaceName)
  }
}

function buildBookmarkResult(bm: ZenBookmark, score: number): Result {
  const L = getLabels()
  const tails: ResultTail[] = [{ Type: "text", Text: L.bookmarkBadge }]
  if (bm.folderPath) {
    tails.push({ Type: "text", Text: bm.folderPath })
  }
  if (bm.spaceName) {
    tails.push({ Type: "text", Text: bm.spaceName })
  }

  return {
    Id: `zen-bm-${bm.guid}`,
    IdentityKey: `zen-bm-${bm.guid}`,
    Title: bm.title,
    SubTitle: shortenUrl(bm.url),
    Icon: faviconToWoxImage(bm.favicon),
    Score: score,
    Group: L.groupBookmarks,
    GroupScore: 300,
    Tails: tails,
    Preview: buildUrlMarkdownPreview(bm.title, bm.url, [
      { label: L.filterType, value: L.bookmarkBadge },
      { label: L.folderBadge, value: bm.folderPath },
      { label: L.filterSpace, value: bm.spaceName },
      { label: isZh ? "访问次数" : "Visits", value: bm.visitCount > 0 ? String(bm.visitCount) : undefined }
    ]),
    Actions: buildUrlActions(bm.title, bm.url, bm.spaceUuid, bm.spaceName)
  }
}

function buildHistoryResult(item: ZenHistoryItem, score: number): Result {
  const L = getLabels()
  const tails: ResultTail[] = [{ Type: "text", Text: L.historyBadge }]
  const rel = formatRelativeTime(item.lastVisitDate)
  if (rel) {
    tails.push({ Type: "text", Text: rel })
  }

  return {
    Id: `zen-hist-${item.id}`,
    IdentityKey: `zen-hist-${item.id}`,
    Title: item.title,
    SubTitle: shortenUrl(item.url),
    Icon: faviconToWoxImage(item.favicon),
    Score: score,
    Group: L.groupHistory,
    GroupScore: 220,
    Tails: tails,
    Preview: buildUrlMarkdownPreview(item.title, item.url, [
      { label: L.filterType, value: L.historyBadge },
      { label: isZh ? "访问次数" : "Visits", value: L.visitsCount(item.visitCount) },
      { label: isZh ? "上次访问" : "Last Visit", value: rel }
    ]),
    Actions: buildUrlActions(item.title, item.url)
  }
}

function buildQuickActionResults(searchTerm: string): Result[] {
  const L = getLabels()
  const q = searchTerm.trim().toLowerCase()

  const items: Array<{ keywords: string; result: Result }> = [
    {
      keywords: "new tab nt 新建 标签",
      result: {
        Id: "zen-action-new-tab",
        IdentityKey: "zen-action-new-tab",
        Title: L.quickNewTab,
        SubTitle: L.quickNewTabSub,
        Icon: ACTION_ICONS.newTab,
        Score: 150,
        Group: L.groupQuickActions,
        GroupScore: 600,
        Actions: [
          {
            Name: L.quickNewTab,
            IsDefault: true,
            Action: async (ctx) => {
              await safeExecute(ctx, () => openNewTabInZen(settings))
            }
          }
        ]
      }
    },
    {
      keywords: "new window nw 新建 窗口",
      result: {
        Id: "zen-action-new-window",
        IdentityKey: "zen-action-new-window",
        Title: L.quickNewWindow,
        SubTitle: L.quickNewWindowSub,
        Icon: ACTION_ICONS.newWindow,
        Score: 140,
        Group: L.groupQuickActions,
        GroupScore: 600,
        Actions: [
          {
            Name: L.quickNewWindow,
            IsDefault: true,
            Action: async (ctx) => {
              await safeExecute(ctx, () => openNewWindowInZen(settings))
            }
          }
        ]
      }
    },
    {
      keywords: "private incognito window 隐私 无痕 窗口",
      result: {
        Id: "zen-action-private-window",
        IdentityKey: "zen-action-private-window",
        Title: L.quickPrivateWindow,
        SubTitle: L.quickPrivateWindowSub,
        Icon: ACTION_ICONS.privateWindow,
        Score: 135,
        Group: L.groupQuickActions,
        GroupScore: 600,
        Actions: [
          {
            Name: L.quickPrivateWindow,
            IsDefault: true,
            Action: async (ctx) => {
              await safeExecute(ctx, () => openPrivateWindowInZen(settings))
            }
          }
        ]
      }
    },
    {
      keywords: "blank window 空白 窗口",
      result: {
        Id: "zen-action-blank-window",
        IdentityKey: "zen-action-blank-window",
        Title: L.quickBlankWindow,
        SubTitle: L.quickBlankWindowSub,
        Icon: ACTION_ICONS.newWindow,
        Score: 120,
        Group: L.groupQuickActions,
        GroupScore: 600,
        Actions: [
          {
            Name: L.quickBlankWindow,
            IsDefault: true,
            Action: async (ctx) => {
              await safeExecute(ctx, () => openBlankWindowInZen(settings))
            }
          }
        ]
      }
    },
    {
      keywords: "settings preferences config 设置 偏好",
      result: {
        Id: "zen-action-preferences",
        IdentityKey: "zen-action-preferences",
        Title: L.quickPreferences,
        SubTitle: L.quickPreferencesSub,
        Icon: ACTION_ICONS.settings,
        Score: 115,
        Group: L.groupQuickActions,
        GroupScore: 600,
        Actions: [
          {
            Name: L.quickPreferences,
            IsDefault: true,
            Action: async (ctx) => {
              await safeExecute(ctx, () => openZenPreferences(settings))
            }
          }
        ]
      }
    }
  ]

  if (!q) {
    return items.map((i) => i.result)
  }
  return items
    .filter((i) => i.keywords.includes(q) || i.result.Title.toLowerCase().includes(q))
    .map((i) => i.result)
}

function buildSearchFallbackResults(searchText: string, profileDir: string | null, forceTop = false): Result[] {
  const L = getLabels()
  const trimmed = searchText.trim()
  if (!trimmed) {
    return []
  }

  const out: Result[] = []
  const directUrl = parseDirectUrlInput(trimmed)
  if (directUrl) {
    out.push({
      Id: `zen-open-url-${directUrl}`,
      Title: L.quickOpenUrlTitle(shortenUrl(directUrl)),
      SubTitle: L.quickOpenUrlSub,
      Icon: ZEN_APP_ICON,
      Score: forceTop ? 260 : 90,
      Group: L.groupQuickActions,
      GroupScore: forceTop ? 650 : 120,
      Actions: buildUrlActions(directUrl, directUrl)
    })
  }

  const { url: searchUrl, engineName } = buildZenSearchUrl(trimmed, profileDir, settings.searchUrlTemplate)
  const searchSub =
    engineName === "Custom"
      ? L.quickSearchSub
      : isZh
        ? `使用 Zen 默认搜索引擎（${engineName}）在新标签页中搜索`
        : `Search in a new Zen tab using ${engineName}`

  out.push({
    Id: `zen-web-search-${trimmed}`,
    Title: L.quickSearchTitle(trimmed),
    SubTitle: searchSub,
    Icon: ACTION_ICONS.search,
    Score: forceTop ? 250 : 50,
    Group: L.groupQuickActions,
    GroupScore: forceTop ? 650 : 100,
    Actions: [
      {
        Name: L.quickSearchTitle(trimmed),
        IsDefault: true,
        Icon: ACTION_ICONS.search,
        Action: async (ctx) => {
          await safeExecute(ctx, () => searchInZen(trimmed, settings, profileDir))
        }
      },
      {
        Name: L.openInBackground,
        Hotkey: `${MOD}+Enter`,
        Icon: ACTION_ICONS.newTab,
        Action: async (ctx) => {
          await safeExecute(ctx, () => openUrlInZen(searchUrl, settings, { background: true }))
        }
      },
      {
        Name: L.openInPrivate,
        Hotkey: `${MOD}+Shift+P`,
        Icon: ACTION_ICONS.privateWindow,
        Action: async (ctx) => {
          await safeExecute(ctx, () => openPrivateWindowInZen(settings, directUrl || searchUrl))
        }
      }
    ]
  })

  return out
}

function buildRefinements(snapshot: ZenSnapshot): QueryRefinement[] {
  const L = getLabels()
  const pinCount = snapshot.tabs.filter((t) => t.kind === "essential" || t.kind === "pinned").length + snapshot.folders.length
  const openCount = snapshot.tabs.filter((t) => t.kind === "open").length

  const refinements: QueryRefinement[] = [
    {
      Id: "type",
      Title: L.filterType,
      Type: "singleSelect",
      DefaultValue: ["all"],
      Hotkey: isMac ? "cmd+shift+t" : "ctrl+shift+t",
      Options: [
        { Value: "all", Title: L.filterAll },
        { Value: "space", Title: L.groupSpaces, Count: snapshot.spaces.length },
        { Value: "pin", Title: L.groupEssentialsPinned, Count: pinCount },
        { Value: "tab", Title: L.groupOpenTabs, Count: openCount },
        { Value: "bookmark", Title: L.groupBookmarks, Count: snapshot.bookmarks.length },
        { Value: "history", Title: L.groupHistory, Count: snapshot.history.length }
      ]
    }
  ]

  if (snapshot.spaces.length > 0) {
    refinements.push({
      Id: "space",
      Title: L.filterSpace,
      Type: "singleSelect",
      DefaultValue: ["all"],
      Hotkey: isMac ? "cmd+shift+s" : "ctrl+shift+s",
      Options: [
        { Value: "all", Title: L.filterAllSpaces },
        ...snapshot.spaces.map((s) => ({
          Value: s.uuid,
          Title: s.name,
          Icon: buildSpaceIcon(s),
          Count: snapshot.tabs.filter((t) => t.spaceUuid === s.uuid).length
        }))
      ]
    })
  }

  return refinements
}

function hitToResult(hit: UnifiedSearchHit, snapshot: ZenSnapshot, triggerKeyword: string): Result | null {
  switch (hit.category) {
    case "space":
      return hit.space ? buildSpaceResult(hit.space, snapshot, hit.score, triggerKeyword) : null
    case "folder":
      return hit.folder ? buildFolderResult(hit.folder, snapshot, hit.score, triggerKeyword) : null
    case "essential":
    case "pinned":
    case "open":
      return hit.tab ? buildTabResult(hit.tab, hit.score) : null
    case "bookmark":
      return hit.bookmark ? buildBookmarkResult(hit.bookmark, hit.score) : null
    case "history":
      return hit.history ? buildHistoryResult(hit.history, hit.score) : null
  }
}

function isZenActiveWindow(query: Query): boolean {
  const title = (query.Env?.ActiveWindowTitle ?? "").toLowerCase()
  return title === "zen" || title.includes("zen browser") || title.includes("zen twilight")
}

async function loadSettings(ctx: Context): Promise<void> {
  if (!api) return
  const [globalModeRaw, faviconsRaw, maxHistoryRaw, profilePath, exePath, searchUrlTemplate, descTranslation] =
    await Promise.all([
      api.GetSetting(ctx, "globalSearchMode"),
      api.GetSetting(ctx, "includeFavicons"),
      api.GetSetting(ctx, "maxHistoryItems"),
      api.GetSetting(ctx, "profilePath"),
      api.GetSetting(ctx, "zenExecutablePath"),
      api.GetSetting(ctx, "searchUrlTemplate"),
      api.GetTranslation(ctx, "plugin_description")
    ])

  const parsedMode: GlobalSearchMode =
    globalModeRaw === "zen_active" || globalModeRaw === "off" || globalModeRaw === "always"
      ? globalModeRaw
      : DEFAULT_SETTINGS.globalSearchMode

  const parsedHistory = Number.parseInt(maxHistoryRaw, 10)

  settings = {
    globalSearchMode: parsedMode,
    includeFavicons: faviconsRaw ? faviconsRaw !== "false" : DEFAULT_SETTINGS.includeFavicons,
    maxHistoryItems:
      Number.isFinite(parsedHistory) && parsedHistory >= 10
        ? Math.min(5000, parsedHistory)
        : DEFAULT_SETTINGS.maxHistoryItems,
    profilePath: profilePath?.trim() || "",
    zenExecutablePath: exePath?.trim() || "",
    searchUrlTemplate: searchUrlTemplate?.trim() || ""
  }

  isZh = /[\u4e00-\u9fff]/.test(descTranslation || "")
}

export const plugin: Plugin = {
  init: async (ctx: Context, initParams: PluginInitParams) => {
    api = initParams.API
    await loadSettings(ctx)

    try {
      const cacheDir = await api.GetCacheFolder(ctx)
      if (cacheDir) {
        store.setCacheDir(cacheDir)
      }
    } catch {
      // Fallback to os.tmpdir() inside store
    }

    await api.OnSettingChanged(ctx, (settingCtx, key, value) => {
      if (key === "globalSearchMode") {
        if (value === "always" || value === "zen_active" || value === "off") {
          settings.globalSearchMode = value
        }
      } else if (key === "includeFavicons") {
        settings.includeFavicons = value !== "false"
        store.invalidate()
      } else if (key === "maxHistoryItems") {
        const n = Number.parseInt(value, 10)
        if (Number.isFinite(n) && n >= 10) {
          settings.maxHistoryItems = Math.min(5000, n)
          store.invalidate()
        }
      } else if (key === "profilePath") {
        settings.profilePath = value.trim()
        store.invalidate()
      } else if (key === "zenExecutablePath") {
        settings.zenExecutablePath = value.trim()
      } else if (key === "searchUrlTemplate") {
        settings.searchUrlTemplate = value.trim()
      }
      void api?.Log(settingCtx, "Info", `Updated Zen setting ${key}`)
    })

    // Warm up cache in background so first query is instant
    try {
      const snap = store.getSnapshot(settings, true)
      await api.Log(
        ctx,
        "Info",
        `Zen plugin initialized (profile=${snap.profileDir ?? "none"}, spaces=${snap.spaces.length}, tabs=${snap.tabs.length}, bookmarks=${snap.bookmarks.length}, history=${snap.history.length})`
      )
    } catch (err) {
      await api.Log(ctx, "Warning", `Zen initial cache warm-up warning: ${String(err)}`)
    }
  },

  query: async (_ctx: Context, query: Query): Promise<QueryResponse> => {
    if (query.Type !== "input") {
      return { Results: [] }
    }

    const searchText = (query.Search ?? "").trim()
    const command = (query.Command ?? "").trim().toLowerCase()
    const isGlobal = query.IsGlobalQuery()

    // Global query gating (without `zen` keyword)
    if (isGlobal) {
      if (settings.globalSearchMode === "off") {
        return { Results: [] }
      }
      if (settings.globalSearchMode === "zen_active" && !isZenActiveWindow(query)) {
        return { Results: [] }
      }
      if (searchText.length < 2) {
        return { Results: [] }
      }

      const snapshot = store.getSnapshot(settings)
      if (!snapshot.profileDir) {
        return { Results: [] }
      }

      const hits = searchZenSnapshot(snapshot, searchText, {
        category: "all",
        limit: 8,
        isGlobal: true
      })
      const results = hits
        .map((h) => hitToResult(h, snapshot, "zen"))
        .filter((r): r is Result => r !== null)
      return { Results: results }
    }

    // Explicit `zen` keyword queries
    const trigger = query.TriggerKeyword || "zen"

    // Dedicated quick-action commands (`zen search`, `zen new`)
    if (command === "search") {
      if (!searchText) {
        return { Results: buildQuickActionResults("") }
      }
      const snapshot = store.getSnapshot(settings)
      return { Results: buildSearchFallbackResults(searchText, snapshot.profileDir, true) }
    }

    if (command === "new") {
      const directUrl = parseDirectUrlInput(searchText)
      const quick = buildQuickActionResults(searchText)
      if (directUrl) {
        const snapshot = store.getSnapshot(settings)
        return { Results: [...buildSearchFallbackResults(searchText, snapshot.profileDir, true), ...quick] }
      }
      return { Results: quick.length > 0 ? quick : buildQuickActionResults("") }
    }

    const snapshot = store.getSnapshot(settings)
    if (!snapshot.profileDir) {
      const L = getLabels()
      return {
        Results: [
          {
            Id: "zen-no-profile",
            Title: L.noProfileTitle,
            SubTitle: L.noProfileSub,
            Icon: ZEN_APP_ICON,
            Score: 100
          },
          ...buildQuickActionResults(searchText)
        ]
      }
    }

    // Map command or refinement chip to category
    let category: SearchCategory = "all"
    if (command === "space") category = "space"
    else if (command === "tab") category = "tab"
    else if (command === "pin") category = "pin"
    else if (command === "bm") category = "bookmark"
    else if (command === "hist") category = "history"
    else {
      const refType = query.Refinements?.type as SearchCategory | undefined
      if (refType && ["all", "space", "pin", "tab", "bookmark", "history"].includes(refType)) {
        category = refType
      }
    }

    const spaceFilter = query.Refinements?.space

    const hits = searchZenSnapshot(snapshot, searchText, {
      category,
      spaceUuid: spaceFilter,
      limit: 40,
      isGlobal: false
    })

    const results: Result[] = hits
      .map((h) => hitToResult(h, snapshot, trigger))
      .filter((r): r is Result => r !== null)

    // In default `zen` view:
    // - Empty search: append top quick actions (New Tab, New Window, Private Window)
    // - Non-empty search: append "Open URL" / "Search in Zen" fallback actions
    if (!command && category === "all" && (!spaceFilter || spaceFilter === "all")) {
      if (!searchText) {
        results.push(...buildQuickActionResults("").slice(0, 3))
      } else {
        results.push(...buildSearchFallbackResults(searchText, snapshot.profileDir, false))
      }
    }

    return {
      Results: results,
      Refinements: !command ? buildRefinements(snapshot) : undefined
    }
  }
}
