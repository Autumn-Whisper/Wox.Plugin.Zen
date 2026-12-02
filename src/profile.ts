import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { isAbsolute, join, resolve } from "node:path"

interface IniSection {
  name: string
  values: Record<string, string>
}

export function parseIni(content: string): IniSection[] {
  const sections: IniSection[] = []
  let current: IniSection | null = null

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#") || line.startsWith(";")) {
      continue
    }
    if (line.startsWith("[") && line.endsWith("]")) {
      current = { name: line.slice(1, -1).trim(), values: {} }
      sections.push(current)
      continue
    }
    const eqIndex = line.indexOf("=")
    if (eqIndex > 0 && current) {
      const key = line.slice(0, eqIndex).trim()
      const value = line.slice(eqIndex + 1).trim()
      current.values[key] = value
    }
  }

  return sections
}

export function getCandidateZenRoots(platform: NodeJS.Platform = process.platform, home: string = homedir()): string[] {
  if (platform === "darwin") {
    return [join(home, "Library", "Application Support", "zen")]
  }
  if (platform === "win32") {
    const appData = process.env.APPDATA || join(home, "AppData", "Roaming")
    return [join(appData, "zen")]
  }
  return [
    join(home, ".zen"),
    join(home, ".var", "app", "app.zen_browser.zen", ".zen"),
    join(home, "snap", "zen", "common", ".zen"),
    join(home, ".config", "zen")
  ]
}

function resolveProfileEntry(rootDir: string, profilePath: string, isRelative = true): string {
  if (!isRelative || isAbsolute(profilePath)) {
    return resolve(profilePath)
  }
  return resolve(rootDir, profilePath)
}

function isValidZenProfile(dir: string): boolean {
  if (!existsSync(dir)) {
    return false
  }
  return (
    existsSync(join(dir, "places.sqlite")) ||
    existsSync(join(dir, "zen-sessions.jsonlz4")) ||
    existsSync(join(dir, "sessionstore-backups", "recovery.jsonlz4"))
  )
}

function getProfileActivityTimestamp(dir: string): number {
  const probeFiles = [
    join(dir, "sessionstore-backups", "recovery.jsonlz4"),
    join(dir, "zen-sessions.jsonlz4"),
    join(dir, "places.sqlite-wal"),
    join(dir, "places.sqlite")
  ]
  let latest = 0
  for (const file of probeFiles) {
    try {
      const mtime = statSync(file).mtimeMs
      if (mtime > latest) {
        latest = mtime
      }
    } catch {
      // ignore missing file
    }
  }
  return latest
}

function expandHome(inputPath: string, home: string): string {
  if (inputPath === "~") {
    return home
  }
  if (inputPath.startsWith("~/") || inputPath.startsWith("~\\")) {
    return join(home, inputPath.slice(2))
  }
  return inputPath
}

/**
 * Discovers the active Zen Browser profile directory.
 * Follows Firefox/Zen precedence:
 *   1. User-configured custom profile path
 *   2. [Install*] Default= entry in profiles.ini (Locked=1 preferred) / installs.ini
 *   3. [Profile*] Default=1 entry in profiles.ini
 *   4. Most recently active profile under Profiles/
 */
export function findZenProfileDir(
  customProfilePath?: string,
  platform: NodeJS.Platform = process.platform,
  home: string = homedir()
): string | null {
  const trimmedCustom = customProfilePath?.trim()
  if (trimmedCustom) {
    const resolvedCustom = resolve(expandHome(trimmedCustom, home))
    if (existsSync(resolvedCustom)) {
      return resolvedCustom
    }
  }

  for (const rootDir of getCandidateZenRoots(platform, home)) {
    if (!existsSync(rootDir)) {
      continue
    }

    const candidates: Array<{ dir: string; priority: number }> = []

    // Check installs.ini and profiles.ini for [Install*] defaults (highest accuracy for Zen/Firefox)
    for (const iniName of ["profiles.ini", "installs.ini"]) {
      const iniPath = join(rootDir, iniName)
      if (!existsSync(iniPath)) {
        continue
      }
      try {
        const sections = parseIni(readFileSync(iniPath, "utf8"))
        for (const section of sections) {
          if (section.name.startsWith("Install") && section.values.Default) {
            const dir = resolveProfileEntry(rootDir, section.values.Default, true)
            if (isValidZenProfile(dir)) {
              const priority = section.values.Locked === "1" ? 100 : 90
              candidates.push({ dir, priority })
            }
          } else if (section.name.startsWith("Profile") && section.values.Path) {
            const isRel = section.values.IsRelative !== "0"
            const dir = resolveProfileEntry(rootDir, section.values.Path, isRel)
            if (isValidZenProfile(dir)) {
              const isReleaseDefault =
                section.values.Name?.toLowerCase().includes("release") ? 65 : 50
              const priority = section.values.Default === "1" ? 70 : isReleaseDefault
              candidates.push({ dir, priority })
            }
          }
        }
      } catch {
        // ignore parse failure and fall through to directory scan
      }
    }

    // Also scan Profiles/ directory as fallback
    const profilesSubDir = join(rootDir, "Profiles")
    const scanBase = existsSync(profilesSubDir) ? profilesSubDir : rootDir
    try {
      for (const entry of readdirSync(scanBase, { withFileTypes: true })) {
        if (!entry.isDirectory()) {
          continue
        }
        const dir = join(scanBase, entry.name)
        if (isValidZenProfile(dir)) {
          candidates.push({ dir, priority: 30 })
        }
      }
    } catch {
      // ignore read errors
    }

    if (candidates.length > 0) {
      // Deduplicate keeping highest priority per dir, then break ties by recent file activity
      const bestByDir = new Map<string, number>()
      for (const c of candidates) {
        const prev = bestByDir.get(c.dir) ?? -1
        if (c.priority > prev) {
          bestByDir.set(c.dir, c.priority)
        }
      }

      const ranked = Array.from(bestByDir.entries()).map(([dir, priority]) => ({
        dir,
        priority,
        activity: getProfileActivityTimestamp(dir)
      }))

      ranked.sort((a, b) => {
        if (b.priority !== a.priority) {
          return b.priority - a.priority
        }
        return b.activity - a.activity
      })

      return ranked[0].dir
    }
  }

  return null
}
