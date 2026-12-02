import { describe, expect, it } from "vitest"
import { findZenProfileDir } from "../src/profile"
import { buildZenSearchUrl, getZenDefaultSearchEngine, resolveSearchEngineFromConfig } from "../src/searchEngine"

describe("searchEngine", () => {
  it("resolves appDefaultEngineId and user defaultEngineId from search.json.mozlz4 config", () => {
    const google = resolveSearchEngineFromConfig({
      metaData: { appDefaultEngineId: "google" },
      engines: [{ id: "google", _name: "Google" }]
    })
    expect(google.name).toBe("Google")
    expect(google.template).toContain("google.com/search?q={searchTerms}")

    const ddg = resolveSearchEngineFromConfig({
      metaData: { appDefaultEngineId: "google", defaultEngineId: "ddg" },
      engines: [{ id: "ddg", _name: "DuckDuckGo" }]
    })
    expect(ddg.name).toBe("DuckDuckGo")
    expect(ddg.template).toContain("duckduckgo.com/?q={searchTerms}")
  })

  it("supports custom engines with explicit _urls template and params", () => {
    const custom = resolveSearchEngineFromConfig({
      metaData: { defaultEngineId: "kagi-custom" },
      engines: [
        {
          id: "kagi-custom",
          _name: "My Kagi",
          _urls: [{ template: "https://kagi.com/search", params: [{ name: "q", value: "{searchTerms}" }] }]
        }
      ]
    })
    expect(custom.name).toBe("My Kagi")
    expect(custom.template).toBe("https://kagi.com/search?q={searchTerms}")
  })

  it("honors custom searchUrlTemplate override", () => {
    const res = buildZenSearchUrl("原神", null, "https://www.bing.com/search?q={query}")
    expect(res.url).toBe("https://www.bing.com/search?q=%E5%8E%9F%E7%A5%9E")
    expect(res.engineName).toBe("Custom")
  })

  const profileDir = findZenProfileDir()
  it.skipIf(!profileDir)("reads local Zen default search engine cleanly", () => {
    const engine = getZenDefaultSearchEngine(profileDir)
    expect(engine.template).toContain("{searchTerms}")
    const { url } = buildZenSearchUrl("hello zen", profileDir)
    expect(url).toMatch(/^https:\/\//)
    expect(url).toContain("hello%20zen")
  })
})
