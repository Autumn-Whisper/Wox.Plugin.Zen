import type { Context, PublicAPI } from "@wox-launcher/wox-plugin"
import { describe, expect, it } from "vitest"
import {
  formatTabsCount,
  getActiveLanguage,
  i18nKey,
  setActiveLanguage,
  SUPPORTED_LANG_CODES,
  syncActiveLanguage,
  t,
  TRANSLATIONS,
  type TranslationKey
} from "../src/i18n"

const mockCtx: Context = {
  Values: {},
  Get: () => undefined,
  Set: () => {},
  Exists: () => false
}

function extractPlaceholders(value: string): string[] {
  return Array.from(value.matchAll(/\{([a-zA-Z0-9_]+)\}/g), (m) => m[1]).sort()
}

describe("native Wox i18n", () => {
  it("keeps 100% key and placeholder parity across all 7 Wox languages", () => {
    const baseKeys = Object.keys(TRANSLATIONS.en_US).sort() as TranslationKey[]
    expect(SUPPORTED_LANG_CODES).toEqual(["en_US", "zh_CN", "ja_JP", "ko_KR", "ru_RU", "pt_BR", "es_ES"])

    for (const lang of SUPPORTED_LANG_CODES) {
      const catalog = TRANSLATIONS[lang]
      expect(catalog._lang_code).toBe(lang)
      expect(Object.keys(catalog).sort()).toEqual(baseKeys)

      for (const key of baseKeys) {
        expect(catalog[key].trim().length, `${lang}.${key} should not be empty`).toBeGreaterThan(0)
        expect(extractPlaceholders(catalog[key]), `placeholder mismatch in ${lang}.${key}`).toEqual(
          extractPlaceholders(TRANSLATIONS.en_US[key])
        )
      }
    }
  })

  it("switches active language dynamically from Wox GetTranslation", async () => {
    let woxLang = "en_US"
    const api = {
      GetTranslation: async (_ctx: Context, key: string) => (key === "i18n:_lang_code" ? woxLang : key)
    } as unknown as PublicAPI

    await syncActiveLanguage(mockCtx, api)
    expect(getActiveLanguage()).toBe("en_US")
    expect(formatTabsCount(1)).toBe("1 tab")
    expect(formatTabsCount(3)).toBe("3 tabs")

    woxLang = "zh_CN"
    await syncActiveLanguage(mockCtx, api)
    expect(getActiveLanguage()).toBe("zh_CN")
    expect(t("action_open_in_space", { space: "Work" })).toBe("在「Work」Space 中打开")

    woxLang = "ja_JP"
    await syncActiveLanguage(mockCtx, api)
    expect(getActiveLanguage()).toBe("ja_JP")
    expect(t("quick_search_title", { query: "Wox" })).toBe("Zen で「Wox」を検索")

    expect(i18nKey("action_copy_url")).toBe("i18n:action_copy_url")
    setActiveLanguage("en_US")
  })
})
