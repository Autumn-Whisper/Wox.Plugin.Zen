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
import { formatRelativeTime, formatTabsCount, i18nKey, syncActiveLanguage, t } from "./i18n"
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
const store = new ZenDataStore()

const isMac = process.platform === "darwin"
const MOD = isMac ? "Cmd" : "Ctrl"

function shortenUrl(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/^www\./i, "")
}

async function copyText(ctx: Context, text: string, toastMessageKey: "toast_copied_url" | "toast_copied_markdown"): Promise<void> {
  if (!api) return
  await api.Copy(ctx, { type: "text", text })
  try {
    await api.ShowToastMsg(ctx, { Message: i18nKey(toastMessageKey), Title: i18nKey("plugin_name") })
  } catch {
    await api.Notify(ctx, t(toastMessageKey))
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
  const primaryName =
    spaceUuid && spaceName ? t("action_open_in_space", { space: spaceName }) : i18nKey("action_open_in_zen")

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
      Name: i18nKey("action_open_in_background"),
      Hotkey: `${MOD}+Enter`,
      Icon: ACTION_ICONS.newTab,
      Action: async (ctx) => {
        await safeExecute(ctx, () => openUrlInZen(url, settings, { background: true }))
      }
    },
    {
      Name: i18nKey("action_open_in_private"),
      Hotkey: `${MOD}+Shift+P`,
      Icon: ACTION_ICONS.privateWindow,
      Action: async (ctx) => {
        await safeExecute(ctx, () => openUrlInZen(url, settings, { privateWindow: true }))
      }
    },
    {
      Name: i18nKey("action_open_in_new_window"),
      Hotkey: `${MOD}+Shift+N`,
      Icon: ACTION_ICONS.newWindow,
      Action: async (ctx) => {
        await safeExecute(ctx, () => openUrlInZen(url, settings, { newWindow: true }))
      }
    },
    {
      Name: i18nKey("action_copy_url"),
      Hotkey: `${MOD}+C`,
      Icon: { ImageType: "emoji", ImageData: "📋" },
      Action: async (ctx) => {
        await copyText(ctx, url, "toast_copied_url")
      }
    },
    {
      Name: i18nKey("action_copy_markdown"),
      Hotkey: `${MOD}+Shift+C`,
      Icon: { ImageType: "emoji", ImageData: "📝" },
      Action: async (ctx) => {
        const safeTitle = title.replace(/[\[\]]/g, "")
        await copyText(ctx, `[${safeTitle}](${url})`, "toast_copied_markdown")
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
  const spaceTabs = snapshot.tabs.filter((t) => t.spaceUuid === space.uuid)
  const pinnedCount = spaceTabs.filter((t) => t.kind === "pinned").length
  const openCount = spaceTabs.filter((t) => t.kind === "open").length

  const tails: ResultTail[] = []
  if (space.isActive) {
    tails.push({ Type: "text", Text: i18nKey("badge_active"), TextCategory: "success" })
  }
  tails.push({ Type: "text", Text: formatTabsCount(spaceTabs.length) })

  const previewItems = spaceTabs.slice(0, 20).map((tab) => ({
    icon: faviconToWoxImage(tab.favicon),
    title: tab.title,
    subtitle: shortenUrl(tab.url),
    tails: [
      {
        Type: "text" as const,
        Text: tab.kind === "pinned" ? i18nKey("badge_pinned") : i18nKey("badge_open_tab"),
        TextCategory: tab.kind === "open" ? ("success" as const) : ("default" as const)
      }
    ]
  }))

  const previewData: WoxPreviewListData = {
    items:
      previewItems.length > 0
        ? previewItems
        : [{ title: i18nKey("space_preview_empty"), subtitle: space.name, icon: ZEN_APP_ICON }]
  }

  const subParts: string[] = [t("space_subtitle")]
  if (pinnedCount > 0) subParts.push(`${t("badge_pinned")}: ${pinnedCount}`)
  if (openCount > 0) subParts.push(`${t("badge_open_tab")}: ${openCount}`)

  const prefix = triggerKeyword || "zen"

  return {
    Id: `zen-space-${space.uuid}`,
    IdentityKey: `zen-space-${space.uuid}`,
    Title: space.name,
    SubTitle: subParts.join(" · "),
    Icon: buildSpaceIcon(space),
    Score: score,
    Group: i18nKey("group_spaces"),
    GroupScore: 500,
    Tails: tails,
    Preview: {
      PreviewType: "list",
      PreviewData: JSON.stringify(previewData),
      PreviewTags: [
        { Label: formatTabsCount(spaceTabs.length), Tooltip: t("meta_tabs") },
        ...(space.isActive ? [{ Label: t("badge_active"), Tooltip: t("meta_status") }] : [])
      ]
    },
    Actions: [
      {
        Name: i18nKey("action_switch_space"),
        IsDefault: true,
        Icon: buildSpaceIcon(space),
        Action: async (ctx) => {
          await safeExecute(ctx, () => switchZenSpace(space.uuid, settings))
        }
      },
      {
        Name: i18nKey("action_new_tab_in_space"),
        Hotkey: `${MOD}+N`,
        Icon: ACTION_ICONS.newTab,
        Action: async (ctx) => {
          await safeExecute(ctx, () => openNewTabInZen(settings, space.uuid))
        }
      },
      {
        Name: i18nKey("action_browse_space_tabs"),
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

  const tails: ResultTail[] = [{ Type: "text", Text: i18nKey("badge_folder") }]
  if (space) {
    tails.push({ Type: "text", Text: space.name })
  }
  tails.push({ Type: "text", Text: formatTabsCount(folderTabs.length) })

  const actions: ResultAction[] = [
    {
      Name: i18nKey("action_browse_folder_tabs"),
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
      Name: t("action_open_all_in_folder", { count: folderTabs.length }),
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
      Name: i18nKey("action_switch_space"),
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
    SubTitle: [space?.name, formatTabsCount(folderTabs.length)].filter(Boolean).join(" · "),
    Icon: buildFolderIcon(space?.themeColor),
    Score: score,
    Group: i18nKey("group_essentials_pinned"),
    GroupScore: 420,
    Tails: tails,
    Preview: {
      PreviewType: "list",
      PreviewData: JSON.stringify(previewData),
      PreviewTags: [
        { Label: t("badge_folder") },
        ...(space ? [{ Label: space.name, Tooltip: t("filter_space") }] : [])
      ]
    },
    Actions: actions
  }
}

function buildTabResult(tab: ZenTab, score: number): Result {
  const tails: ResultTail[] = []

  if (tab.kind === "essential") {
    tails.push({ Type: "text", Text: i18nKey("badge_essential"), TextCategory: "warning" })
  } else if (tab.kind === "pinned") {
    tails.push({ Type: "text", Text: i18nKey("badge_pinned") })
  } else {
    tails.push({ Type: "text", Text: i18nKey("badge_open_tab"), TextCategory: "success" })
  }

  if (tab.folderPath) {
    tails.push({ Type: "text", Text: tab.folderPath })
  }
  if (tab.spaceName) {
    tails.push({ Type: "text", Text: tab.spaceName })
  }

  const group = tab.kind === "open" ? i18nKey("group_open_tabs") : i18nKey("group_essentials_pinned")
  const groupScore = tab.kind === "open" ? 380 : 420

  const tabKindLabel =
    tab.kind === "essential" ? t("badge_essential") : tab.kind === "pinned" ? t("badge_pinned") : t("badge_open_tab")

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
      { label: t("filter_type"), value: tabKindLabel },
      { label: t("filter_space"), value: tab.spaceName },
      { label: t("badge_folder"), value: tab.folderPath },
      { label: t("meta_last_accessed"), value: formatRelativeTime(tab.lastAccessed) }
    ]),
    Actions: buildUrlActions(tab.title, tab.url, tab.spaceUuid, tab.spaceName)
  }
}

function buildBookmarkResult(bm: ZenBookmark, score: number): Result {
  const tails: ResultTail[] = [{ Type: "text", Text: i18nKey("badge_bookmark") }]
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
    Group: i18nKey("group_bookmarks"),
    GroupScore: 300,
    Tails: tails,
    Preview: buildUrlMarkdownPreview(bm.title, bm.url, [
      { label: t("filter_type"), value: t("badge_bookmark") },
      { label: t("badge_folder"), value: bm.folderPath },
      { label: t("filter_space"), value: bm.spaceName },
      { label: t("meta_visits"), value: bm.visitCount > 0 ? String(bm.visitCount) : undefined }
    ]),
    Actions: buildUrlActions(bm.title, bm.url, bm.spaceUuid, bm.spaceName)
  }
}

function buildHistoryResult(item: ZenHistoryItem, score: number): Result {
  const tails: ResultTail[] = [{ Type: "text", Text: i18nKey("badge_history") }]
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
    Group: i18nKey("group_history"),
    GroupScore: 220,
    Tails: tails,
    Preview: buildUrlMarkdownPreview(item.title, item.url, [
      { label: t("filter_type"), value: t("badge_history") },
      { label: t("meta_visits"), value: t("meta_visits_count", { count: item.visitCount }) },
      { label: t("meta_last_visit"), value: rel }
    ]),
    Actions: buildUrlActions(item.title, item.url)
  }
}

function buildQuickActionResults(searchTerm: string): Result[] {
  const q = searchTerm.trim().toLowerCase()

  const items: Array<{ keywords: string; localizedTitle: string; result: Result }> = [
    {
      keywords: "new tab nt 新建 标签 新しい 새 новая nova nueva",
      localizedTitle: t("quick_new_tab"),
      result: {
        Id: "zen-action-new-tab",
        IdentityKey: "zen-action-new-tab",
        Title: i18nKey("quick_new_tab"),
        SubTitle: i18nKey("quick_new_tab_sub"),
        Icon: ACTION_ICONS.newTab,
        Score: 150,
        Group: i18nKey("group_quick_actions"),
        GroupScore: 600,
        Actions: [
          {
            Name: i18nKey("quick_new_tab"),
            IsDefault: true,
            Action: async (ctx) => {
              await safeExecute(ctx, () => openNewTabInZen(settings))
            }
          }
        ]
      }
    },
    {
      keywords: "new window nw 新建 窗口 ウィンドウ 창 окно janela ventana",
      localizedTitle: t("quick_new_window"),
      result: {
        Id: "zen-action-new-window",
        IdentityKey: "zen-action-new-window",
        Title: i18nKey("quick_new_window"),
        SubTitle: i18nKey("quick_new_window_sub"),
        Icon: ACTION_ICONS.newWindow,
        Score: 140,
        Group: i18nKey("group_quick_actions"),
        GroupScore: 600,
        Actions: [
          {
            Name: i18nKey("quick_new_window"),
            IsDefault: true,
            Action: async (ctx) => {
              await safeExecute(ctx, () => openNewWindowInZen(settings))
            }
          }
        ]
      }
    },
    {
      keywords: "private incognito window 隐私 无痕 プライベート 사생활 приватное privativa privada",
      localizedTitle: t("quick_private_window"),
      result: {
        Id: "zen-action-private-window",
        IdentityKey: "zen-action-private-window",
        Title: i18nKey("quick_private_window"),
        SubTitle: i18nKey("quick_private_window_sub"),
        Icon: ACTION_ICONS.privateWindow,
        Score: 135,
        Group: i18nKey("group_quick_actions"),
        GroupScore: 600,
        Actions: [
          {
            Name: i18nKey("quick_private_window"),
            IsDefault: true,
            Action: async (ctx) => {
              await safeExecute(ctx, () => openPrivateWindowInZen(settings))
            }
          }
        ]
      }
    },
    {
      keywords: "blank window 空白 窗口 빈 пустое branco blanco",
      localizedTitle: t("quick_blank_window"),
      result: {
        Id: "zen-action-blank-window",
        IdentityKey: "zen-action-blank-window",
        Title: i18nKey("quick_blank_window"),
        SubTitle: i18nKey("quick_blank_window_sub"),
        Icon: ACTION_ICONS.newWindow,
        Score: 120,
        Group: i18nKey("group_quick_actions"),
        GroupScore: 600,
        Actions: [
          {
            Name: i18nKey("quick_blank_window"),
            IsDefault: true,
            Action: async (ctx) => {
              await safeExecute(ctx, () => openBlankWindowInZen(settings))
            }
          }
        ]
      }
    },
    {
      keywords: "settings preferences config 设置 偏好 設定 설정 настройки configurações ajustes",
      localizedTitle: t("quick_preferences"),
      result: {
        Id: "zen-action-preferences",
        IdentityKey: "zen-action-preferences",
        Title: i18nKey("quick_preferences"),
        SubTitle: i18nKey("quick_preferences_sub"),
        Icon: ACTION_ICONS.settings,
        Score: 115,
        Group: i18nKey("group_quick_actions"),
        GroupScore: 600,
        Actions: [
          {
            Name: i18nKey("quick_preferences"),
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
    .filter((i) => i.keywords.includes(q) || i.localizedTitle.toLowerCase().includes(q))
    .map((i) => i.result)
}

function buildSearchFallbackResults(searchText: string, profileDir: string | null, forceTop = false): Result[] {
  const trimmed = searchText.trim()
  if (!trimmed) {
    return []
  }

  const out: Result[] = []
  const directUrl = parseDirectUrlInput(trimmed)
  if (directUrl) {
    out.push({
      Id: `zen-open-url-${directUrl}`,
      Title: t("quick_open_url_title", { url: shortenUrl(directUrl) }),
      SubTitle: i18nKey("quick_open_url_sub"),
      Icon: ZEN_APP_ICON,
      Score: forceTop ? 260 : 90,
      Group: i18nKey("group_quick_actions"),
      GroupScore: forceTop ? 650 : 120,
      Actions: buildUrlActions(directUrl, directUrl)
    })
  }

  const { url: searchUrl, engineName } = buildZenSearchUrl(trimmed, profileDir, settings.searchUrlTemplate)
  const searchSub =
    engineName === "Custom" ? i18nKey("quick_search_sub") : t("quick_search_sub_engine", { engine: engineName })

  const searchTitle = t("quick_search_title", { query: trimmed })

  out.push({
    Id: `zen-web-search-${trimmed}`,
    Title: searchTitle,
    SubTitle: searchSub,
    Icon: ACTION_ICONS.search,
    Score: forceTop ? 250 : 50,
    Group: i18nKey("group_quick_actions"),
    GroupScore: forceTop ? 650 : 100,
    Actions: [
      {
        Name: searchTitle,
        IsDefault: true,
        Icon: ACTION_ICONS.search,
        Action: async (ctx) => {
          await safeExecute(ctx, () => searchInZen(trimmed, settings, profileDir))
        }
      },
      {
        Name: i18nKey("action_open_in_background"),
        Hotkey: `${MOD}+Enter`,
        Icon: ACTION_ICONS.newTab,
        Action: async (ctx) => {
          await safeExecute(ctx, () => openUrlInZen(searchUrl, settings, { background: true }))
        }
      },
      {
        Name: i18nKey("action_open_in_private"),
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
  const pinCount =
    snapshot.tabs.filter((tab) => tab.kind === "essential" || tab.kind === "pinned").length + snapshot.folders.length
  const openCount = snapshot.tabs.filter((tab) => tab.kind === "open").length

  const refinements: QueryRefinement[] = [
    {
      Id: "type",
      Title: t("filter_type"),
      Type: "singleSelect",
      DefaultValue: ["all"],
      Hotkey: isMac ? "cmd+shift+t" : "ctrl+shift+t",
      Options: [
        { Value: "all", Title: t("filter_all") },
        { Value: "space", Title: t("group_spaces"), Count: snapshot.spaces.length },
        { Value: "pin", Title: t("group_essentials_pinned"), Count: pinCount },
        { Value: "tab", Title: t("group_open_tabs"), Count: openCount },
        { Value: "bookmark", Title: t("group_bookmarks"), Count: snapshot.bookmarks.length },
        { Value: "history", Title: t("group_history"), Count: snapshot.history.length }
      ]
    }
  ]

  if (snapshot.spaces.length > 0) {
    refinements.push({
      Id: "space",
      Title: t("filter_space"),
      Type: "singleSelect",
      DefaultValue: ["all"],
      Hotkey: isMac ? "cmd+shift+s" : "ctrl+shift+s",
      Options: [
        { Value: "all", Title: t("filter_all_spaces") },
        ...snapshot.spaces.map((s) => ({
          Value: s.uuid,
          Title: s.name,
          Icon: buildSpaceIcon(s),
          Count: snapshot.tabs.filter((tab) => tab.spaceUuid === s.uuid).length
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
  const [globalModeRaw, faviconsRaw, maxHistoryRaw, profilePath, exePath, searchUrlTemplate] =
    await Promise.all([
      api.GetSetting(ctx, "globalSearchMode"),
      api.GetSetting(ctx, "includeFavicons"),
      api.GetSetting(ctx, "maxHistoryItems"),
      api.GetSetting(ctx, "profilePath"),
      api.GetSetting(ctx, "zenExecutablePath"),
      api.GetSetting(ctx, "searchUrlTemplate")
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

  await syncActiveLanguage(ctx, api)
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

  query: async (ctx: Context, query: Query): Promise<QueryResponse> => {
    if (query.Type !== "input") {
      return { Results: [] }
    }

    const searchText = (query.Search ?? "").trim()
    const command = (query.Command ?? "").trim().toLowerCase()
    const isGlobal = query.IsGlobalQuery()

    // Global query gating (without `zen` keyword) — check fast before IPC calls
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

      await syncActiveLanguage(ctx, api)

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

    // Sync active Wox language dynamically so language changes take effect immediately
    await syncActiveLanguage(ctx, api)

    const trigger = query.TriggerKeyword || "zen"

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
      return {
        Results: [
          {
            Id: "zen-no-profile",
            Title: i18nKey("no_profile_title"),
            SubTitle: i18nKey("no_profile_sub"),
            Icon: ZEN_APP_ICON,
            Score: 100
          },
          ...buildQuickActionResults(searchText)
        ]
      }
    }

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
