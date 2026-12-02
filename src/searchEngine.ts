import { existsSync, statSync } from "node:fs"
import { join } from "node:path"
import { readMozLz4Json } from "./mozlz4"

interface RawSearchUrlParam {
  name?: string
  value?: string
}

interface RawSearchEngine {
  id?: string
  _name?: string
  _urls?: Array<{
    template?: string
    type?: string
    params?: RawSearchUrlParam[]
  }>
}

interface RawSearchConfig {
  engines?: RawSearchEngine[]
  metaData?: {
    defaultEngineId?: string
    appDefaultEngineId?: string
  }
}

export interface ResolvedSearchEngine {
  id: string
  name: string
  template: string
}

const BUILTIN_ENGINE_TEMPLATES: Record<string, { name: string; template: string }> = {
  google: { name: "Google", template: "https://www.google.com/search?q={searchTerms}" },
  bing: { name: "Bing", template: "https://www.bing.com/search?q={searchTerms}" },
  ddg: { name: "DuckDuckGo", template: "https://duckduckgo.com/?q={searchTerms}" },
  duckduckgo: { name: "DuckDuckGo", template: "https://duckduckgo.com/?q={searchTerms}" },
  perplexity: { name: "Perplexity", template: "https://www.perplexity.ai/search?q={searchTerms}" },
  baidu: { name: "百度", template: "https://www.baidu.com/s?wd={searchTerms}" },
  kagi: { name: "Kagi", template: "https://kagi.com/search?q={searchTerms}" },
  startpage: { name: "Startpage", template: "https://www.startpage.com/do/search?query={searchTerms}" },
  ecosia: { name: "Ecosia", template: "https://www.ecosia.org/search?q={searchTerms}" },
  yandex: { name: "Yandex", template: "https://yandex.com/search/?text={searchTerms}" },
  qwant: { name: "Qwant", template: "https://www.qwant.com/?q={searchTerms}" },
  yahoo: { name: "Yahoo", template: "https://search.yahoo.com/search?p={searchTerms}" },
  "wikipedia-zh-cn": { name: "维基百科", template: "https://zh.wikipedia.org/w/index.php?search={searchTerms}" },
  wikipedia: { name: "Wikipedia", template: "https://en.wikipedia.org/w/index.php?search={searchTerms}" }
}

const DEFAULT_ENGINE: ResolvedSearchEngine = {
  id: "google",
  name: "Google",
  template: "https://www.google.com/search?q={searchTerms}"
}

function buildTemplateFromRawEngine(engine: RawSearchEngine): string | null {
  if (!Array.isArray(engine._urls)) {
    return null
  }
  const htmlUrl = engine._urls.find((u) => !u.type || u.type === "text/html") ?? engine._urls[0]
  if (!htmlUrl?.template) {
    return null
  }
  let tpl = htmlUrl.template
  if (Array.isArray(htmlUrl.params) && htmlUrl.params.length > 0 && !tpl.includes("{searchTerms}")) {
    const queryParams = htmlUrl.params
      .filter((p) => p.name && p.value !== undefined)
      .map((p) => `${encodeURIComponent(p.name!)}=${p.value === "{searchTerms}" ? "{searchTerms}" : encodeURIComponent(p.value!)}`)
      .join("&")
    if (queryParams) {
      tpl += (tpl.includes("?") ? "&" : "?") + queryParams
    }
  }
  return tpl
}

export function resolveSearchEngineFromConfig(config: RawSearchConfig | null): ResolvedSearchEngine {
  if (!config) {
    return DEFAULT_ENGINE
  }

  const rawId = (config.metaData?.defaultEngineId || config.metaData?.appDefaultEngineId || "").trim()
  if (!rawId) {
    return DEFAULT_ENGINE
  }

  const engines = Array.isArray(config.engines) ? config.engines : []
  const matchedEngine = engines.find((e) => e.id === rawId)

  // Check if the matched engine carries an explicit custom URL template
  if (matchedEngine) {
    const customTpl = buildTemplateFromRawEngine(matchedEngine)
    if (customTpl) {
      return {
        id: rawId,
        name: matchedEngine._name || rawId,
        template: customTpl
      }
    }
  }

  // Match known built-in engine IDs (including regional suffixes like `google-b-d`, `bing-foo`, etc.)
  const lower = rawId.toLowerCase()
  if (BUILTIN_ENGINE_TEMPLATES[lower]) {
    const preset = BUILTIN_ENGINE_TEMPLATES[lower]
    return {
      id: rawId,
      name: matchedEngine?._name || preset.name,
      template: preset.template
    }
  }

  for (const [prefix, preset] of Object.entries(BUILTIN_ENGINE_TEMPLATES)) {
    if (lower.startsWith(`${prefix}-`) || lower.startsWith(`${prefix}_`) || lower.includes(prefix)) {
      return {
        id: rawId,
        name: matchedEngine?._name || preset.name,
        template: preset.template
      }
    }
  }

  return DEFAULT_ENGINE
}

let cachedPath = ""
let cachedSig = ""
let cachedEngine: ResolvedSearchEngine = DEFAULT_ENGINE

export function getZenDefaultSearchEngine(profileDir?: string | null): ResolvedSearchEngine {
  if (!profileDir) {
    return DEFAULT_ENGINE
  }
  const searchFile = join(profileDir, "search.json.mozlz4")
  if (!existsSync(searchFile)) {
    return DEFAULT_ENGINE
  }
  try {
    const s = statSync(searchFile)
    const sig = `${s.mtimeMs}:${s.size}`
    if (cachedPath === searchFile && cachedSig === sig) {
      return cachedEngine
    }
    const raw = readMozLz4Json<RawSearchConfig>(searchFile)
    cachedPath = searchFile
    cachedSig = sig
    cachedEngine = resolveSearchEngineFromConfig(raw)
    return cachedEngine
  } catch {
    return DEFAULT_ENGINE
  }
}

export function buildZenSearchUrl(
  term: string,
  profileDir?: string | null,
  customTemplate?: string
): { url: string; engineName: string } {
  const encoded = encodeURIComponent(term.trim())
  const trimmedCustom = customTemplate?.trim()
  if (trimmedCustom) {
    const url = trimmedCustom.includes("{query}")
      ? trimmedCustom.replaceAll("{query}", encoded)
      : trimmedCustom.includes("{searchTerms}")
        ? trimmedCustom.replaceAll("{searchTerms}", encoded)
        : trimmedCustom.includes("%s")
          ? trimmedCustom.replaceAll("%s", encoded)
          : `${trimmedCustom}${encoded}`
    return { url, engineName: "Custom" }
  }

  const engine = getZenDefaultSearchEngine(profileDir)
  const url = engine.template.includes("{searchTerms}")
    ? engine.template.replaceAll("{searchTerms}", encoded)
    : `${engine.template}${encoded}`

  return { url, engineName: engine.name }
}
