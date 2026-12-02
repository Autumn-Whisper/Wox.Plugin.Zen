import type { Context, PluginInitParams, PublicAPI, Query, QueryResponse } from "@wox-launcher/wox-plugin"
import { describe, expect, it } from "vitest"
import { plugin } from "../src/index"
import { findZenProfileDir } from "../src/profile"

const mockCtx: Context = {
  Values: {},
  Get: () => undefined,
  Set: () => {},
  Exists: () => false
}

let mockLang = "zh_CN"

function createMockApi(): PublicAPI {
  return {
    GetSetting: async (_ctx: Context, key: string) => {
      if (key === "globalSearchMode") return "always"
      if (key === "includeFavicons") return "true"
      if (key === "maxHistoryItems") return "200"
      return ""
    },
    GetTranslation: async (_ctx: Context, key: string) => {
      if (key === "i18n:_lang_code" || key === "_lang_code") return mockLang
      return key
    },
    GetCacheFolder: async () => "",
    OnSettingChanged: async () => {},
    Log: async () => {}
  } as unknown as PublicAPI
}

function makeQuery(partial: Partial<Query> & { isGlobal?: boolean }): Query {
  const isGlobal = Boolean(partial.isGlobal)
  return {
    Id: "q-1",
    Type: "input",
    RawQuery: partial.RawQuery ?? "zen ",
    TriggerKeyword: isGlobal ? "" : (partial.TriggerKeyword ?? "zen"),
    Command: partial.Command ?? "",
    Search: partial.Search ?? "",
    Selection: { Type: "text", Text: "", FilePaths: [] },
    Env: {
      ActiveWindowTitle: "Zen",
      ActiveWindowPid: 1,
      ActiveWindowIcon: { ImageType: "emoji", ImageData: "🌐" },
      ActiveBrowserUrl: ""
    },
    Refinements: partial.Refinements ?? {},
    IsGlobalQuery: () => isGlobal
  }
}

describe("live Zen profile integration", () => {
  const profileDir = findZenProfileDir()

  it.skipIf(!profileDir)("loads local Zen profile and answers all sub-commands cleanly", async () => {
    const initParams: PluginInitParams = {
      API: createMockApi(),
      PluginDirectory: process.cwd()
    }
    await plugin.init(mockCtx, initParams)

    const rootRes = (await plugin.query(mockCtx, makeQuery({ Search: "" }))) as QueryResponse
    expect(rootRes.Results.length).toBeGreaterThan(0)
    expect(rootRes.Refinements?.length).toBeGreaterThanOrEqual(1)

    const spaceRes = (await plugin.query(mockCtx, makeQuery({ Command: "space", Search: "" }))) as QueryResponse
    expect(spaceRes.Results.length).toBeGreaterThan(0)
    expect(spaceRes.Results[0].Preview?.PreviewType).toBe("list")

    const pinRes = (await plugin.query(mockCtx, makeQuery({ Command: "pin", Search: "" }))) as QueryResponse
    expect(pinRes.Results.length).toBeGreaterThan(0)

    const tabRes = (await plugin.query(mockCtx, makeQuery({ Command: "tab", Search: "" }))) as QueryResponse
    expect(tabRes.Results.length).toBeGreaterThan(0)

    const histRes = (await plugin.query(mockCtx, makeQuery({ Command: "hist", Search: "" }))) as QueryResponse
    expect(histRes.Results.length).toBeGreaterThan(0)

    const newRes = (await plugin.query(mockCtx, makeQuery({ Command: "new", Search: "" }))) as QueryResponse
    expect(newRes.Results.length).toBe(5)

    const searchRes = (await plugin.query(mockCtx, makeQuery({ Command: "search", Search: "zen browser" }))) as QueryResponse
    expect(searchRes.Results.length).toBeGreaterThan(0)
    expect(searchRes.Results[0].Title).toContain("在 Zen 中搜索")

    // Verify dynamic language switching without re-init
    mockLang = "ja_JP"
    const jaSearchRes = (await plugin.query(mockCtx, makeQuery({ Command: "search", Search: "zen browser" }))) as QueryResponse
    expect(jaSearchRes.Results[0].Title).toContain("Zen で")
    mockLang = "zh_CN"
  })
})
