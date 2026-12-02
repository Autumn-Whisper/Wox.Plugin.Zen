import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { buildZenSearchUrl } from "./searchEngine"
import type { ZenPluginSettings } from "./types"

export interface OpenUrlOptions {
  spaceUuid?: string
  background?: boolean
  newWindow?: boolean
  privateWindow?: boolean
}

function getCandidateExecutables(platform: NodeJS.Platform = process.platform, home: string = homedir()): string[] {
  if (platform === "darwin") {
    return [
      "/Applications/Zen.app/Contents/MacOS/zen",
      join(home, "Applications", "Zen.app", "Contents", "MacOS", "zen"),
      "/Applications/Zen Browser.app/Contents/MacOS/zen",
      join(home, "Applications", "Zen Browser.app", "Contents", "MacOS", "zen"),
      "/Applications/Zen Twilight.app/Contents/MacOS/zen"
    ]
  }
  if (platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA || join(home, "AppData", "Local")
    const programFiles = process.env.ProgramFiles || "C:\\Program Files"
    const programFilesX86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)"
    return [
      join(programFiles, "Zen Browser", "zen.exe"),
      join(localAppData, "Zen Browser", "zen.exe"),
      join(programFilesX86, "Zen Browser", "zen.exe")
    ]
  }
  return [
    "/usr/bin/zen-browser",
    "/usr/local/bin/zen-browser",
    "/opt/zen-browser-bin/zen-bin",
    "/usr/bin/zen",
    "zen-browser",
    "zen"
  ]
}

export function resolveZenExecutable(customPath?: string, platform: NodeJS.Platform = process.platform): string {
  const trimmed = customPath?.trim()
  if (trimmed) {
    if (platform === "darwin" && trimmed.endsWith(".app")) {
      const inner = join(trimmed, "Contents", "MacOS", "zen")
      if (existsSync(inner)) {
        return inner
      }
    }
    return trimmed
  }

  for (const candidate of getCandidateExecutables(platform)) {
    if (candidate.includes("/") || candidate.includes("\\")) {
      if (existsSync(candidate)) {
        return candidate
      }
    } else {
      return candidate
    }
  }

  if (platform === "darwin") {
    return "/Applications/Zen.app/Contents/MacOS/zen"
  }
  if (platform === "win32") {
    return "zen.exe"
  }
  return "zen-browser"
}

function getMacAppBundleFromExecutable(exePath: string): string | null {
  const marker = ".app/Contents/"
  const idx = exePath.indexOf(marker)
  if (idx > 0) {
    return exePath.slice(0, idx + 4)
  }
  if (exePath.endsWith(".app")) {
    return exePath
  }
  return null
}

function spawnDetached(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      const child = spawn(command, args, {
        detached: true,
        stdio: "ignore"
      })
      child.once("error", (err) => reject(err))
      child.unref()
      setImmediate(resolve)
    } catch (err) {
      reject(err)
    }
  })
}

async function activateMacZen(exePath: string): Promise<void> {
  if (process.platform !== "darwin") {
    return
  }
  const bundle = getMacAppBundleFromExecutable(exePath) || "/Applications/Zen.app"
  try {
    await spawnDetached("open", ["-a", bundle])
  } catch {
    // Non-fatal: the CLI invocation itself may already have raised Zen
  }
}

async function openUrlViaMacLaunchServices(url: string, settings: ZenPluginSettings): Promise<void> {
  const exe = resolveZenExecutable(settings.zenExecutablePath)
  const bundle = getMacAppBundleFromExecutable(exe) || "/Applications/Zen.app"
  await spawnDetached("open", ["-a", bundle, url])
}

async function runZenCommand(
  args: string[],
  settings: ZenPluginSettings,
  activate = true
): Promise<void> {
  const exe = resolveZenExecutable(settings.zenExecutablePath)
  await spawnDetached(exe, args)
  if (activate && process.platform === "darwin") {
    await activateMacZen(exe)
  }
}

export async function switchZenSpace(spaceIdOrName: string, settings: ZenPluginSettings): Promise<void> {
  await runZenCommand(["--space", spaceIdOrName], settings, true)
}

export async function openUrlInZen(
  url: string,
  settings: ZenPluginSettings,
  options: OpenUrlOptions = {}
): Promise<void> {
  if (options.privateWindow) {
    await runZenCommand(["--private-window", url], settings, true)
    return
  }
  if (options.newWindow) {
    await runZenCommand(["--new-window", url], settings, true)
    return
  }
  if (options.background) {
    await runZenCommand(["--url-background", url], settings, false)
    return
  }
  if (options.spaceUuid) {
    // Pass --new-tab explicitly after --space so Zen switches space and opens in existing window
    await runZenCommand(["--space", options.spaceUuid, "--new-tab", url], settings, true)
    return
  }
  if (process.platform === "darwin") {
    // Native LaunchServices URL open reuses existing window without spawning a new window or bouncing Dock
    await openUrlViaMacLaunchServices(url, settings)
    return
  }
  await runZenCommand(["--new-tab", url], settings, true)
}

export async function openNewTabInZen(settings: ZenPluginSettings, spaceUuid?: string): Promise<void> {
  if (spaceUuid) {
    await runZenCommand(["--space", spaceUuid, "--new-tab", "about:newtab"], settings, true)
    return
  }
  await runZenCommand(["--new-tab", "about:newtab"], settings, true)
}

export async function openNewWindowInZen(settings: ZenPluginSettings): Promise<void> {
  await runZenCommand(["--new-window"], settings, true)
}

export async function openPrivateWindowInZen(settings: ZenPluginSettings, url?: string): Promise<void> {
  const args = url ? ["--private-window", url] : ["--private-window"]
  await runZenCommand(args, settings, true)
}

export async function openBlankWindowInZen(settings: ZenPluginSettings): Promise<void> {
  await runZenCommand(["--blank-window"], settings, true)
}

/**
 * Searches in Zen using the user's configured default search engine (read from `search.json.mozlz4`)
 * and opens the results in a new tab in the EXISTING Zen window.
 *
 * Avoids Gecko's `--search` CLI flag, whose upstream `doSearch()` implementation unconditionally
 * calls `openBrowserWindow()` and spawns a brand-new browser window.
 */
export async function searchInZen(
  term: string,
  settings: ZenPluginSettings,
  profileDir?: string | null
): Promise<void> {
  const { url } = buildZenSearchUrl(term, profileDir, settings.searchUrlTemplate)
  await openUrlInZen(url, settings)
}

export async function openZenPreferences(settings: ZenPluginSettings): Promise<void> {
  await runZenCommand(["--preferences"], settings, true)
}
