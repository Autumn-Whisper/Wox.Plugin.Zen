import type { Context, PublicAPI } from "@wox-launcher/wox-plugin"
import enUS from "../lang/en_US.json"
import esES from "../lang/es_ES.json"
import jaJP from "../lang/ja_JP.json"
import koKR from "../lang/ko_KR.json"
import ptBR from "../lang/pt_BR.json"
import ruRU from "../lang/ru_RU.json"
import zhCN from "../lang/zh_CN.json"

export type SupportedLangCode = "en_US" | "zh_CN" | "ja_JP" | "ko_KR" | "ru_RU" | "pt_BR" | "es_ES"
export type TranslationKey = keyof typeof enUS

export const TRANSLATIONS: Record<SupportedLangCode, Record<TranslationKey, string>> = {
  en_US: enUS,
  zh_CN: zhCN,
  ja_JP: jaJP,
  ko_KR: koKR,
  ru_RU: ruRU,
  pt_BR: ptBR,
  es_ES: esES
}

export const SUPPORTED_LANG_CODES = Object.keys(TRANSLATIONS) as SupportedLangCode[]

let activeLang: SupportedLangCode = "en_US"

export function isSupportedLangCode(code: string): code is SupportedLangCode {
  return Object.prototype.hasOwnProperty.call(TRANSLATIONS, code)
}

export function getActiveLanguage(): SupportedLangCode {
  return activeLang
}

export function setActiveLanguage(code: string): SupportedLangCode {
  const trimmed = code.trim()
  if (isSupportedLangCode(trimmed)) {
    activeLang = trimmed
    return activeLang
  }
  activeLang = "en_US"
  return activeLang
}

/**
 * Queries Wox's active language dynamically using the `_lang_code` sentinel key in `lang/*.json`.
 * Because Wox resolves `GetTranslation` against its live `ActiveLanguage()`, switching Wox's
 * language in Settings takes effect on the very next query without restarting Wox.
 */
export async function syncActiveLanguage(ctx: Context, api?: PublicAPI): Promise<SupportedLangCode> {
  if (!api) {
    return activeLang
  }
  try {
    const resolved = await api.GetTranslation(ctx, "i18n:_lang_code")
    if (isSupportedLangCode(resolved.trim())) {
      activeLang = resolved.trim() as SupportedLangCode
      return activeLang
    }
  } catch {
    // Keep last known language on transient IPC errors
  }
  return activeLang
}

/**
 * Returns a Wox native `i18n:<key>` reference so Wox core translates static result fields
 * (`Title`, `SubTitle`, `Group`, `Tails`, `Actions`, `ShowToastMsg`) automatically and
 * generates English search aliases for actions.
 */
export function i18nKey(key: TranslationKey): string {
  return `i18n:${key}`
}

/**
 * Formats a translation template in the current active Wox language with `{var}` substitution.
 * Used for dynamic/interpolated strings and controls that Wox does not expand with parameters.
 */
export function t(key: TranslationKey, vars?: Record<string, string | number>, lang: SupportedLangCode = activeLang): string {
  const catalog = TRANSLATIONS[lang] ?? TRANSLATIONS.en_US
  let template = catalog[key] ?? TRANSLATIONS.en_US[key] ?? key
  if (vars) {
    for (const [varName, value] of Object.entries(vars)) {
      template = template.replaceAll(`{${varName}}`, String(value))
    }
  }
  return template
}

export function formatTabsCount(count: number, lang: SupportedLangCode = activeLang): string {
  const key: TranslationKey = count === 1 ? "meta_tabs_count_one" : "meta_tabs_count_other"
  return t(key, { count }, lang)
}

export function formatRelativeTime(timestampMs: number, lang: SupportedLangCode = activeLang): string {
  if (!timestampMs || timestampMs <= 0) {
    return ""
  }
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000))
  if (diffSec < 60) {
    return t("time_just_now", undefined, lang)
  }
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) {
    return t("time_minutes_ago", { n: diffMin }, lang)
  }
  const diffHour = Math.floor(diffMin / 60)
  if (diffHour < 24) {
    return t("time_hours_ago", { n: diffHour }, lang)
  }
  const diffDay = Math.floor(diffHour / 24)
  if (diffDay < 30) {
    return t("time_days_ago", { n: diffDay }, lang)
  }
  return new Date(timestampMs).toLocaleDateString(lang.replace("_", "-"))
}
