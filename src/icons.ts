import type { WoxImage } from "@wox-launcher/wox-plugin"
import type { ZenSpace } from "./types"

export const ZEN_APP_ICON: WoxImage = {
  ImageType: "relative",
  ImageData: "images/app.png"
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/**
 * Extracts an embedded PNG from a modern `.ico` container if present,
 * since many UI renderers (including Flutter) decode PNG natively while ICO fails.
 */
function extractPngFromIco(icoBuffer: Buffer): Buffer | null {
  if (icoBuffer.length < 22) {
    return null
  }
  // ICO header: reserved(2)=0, type(2)=1, count(2)
  if (icoBuffer.readUInt16LE(0) !== 0 || icoBuffer.readUInt16LE(2) !== 1) {
    return null
  }
  const count = icoBuffer.readUInt16LE(4)
  let bestPng: Buffer | null = null
  let bestSize = -1

  for (let i = 0; i < count; i++) {
    const entryOffset = 6 + i * 16
    if (entryOffset + 16 > icoBuffer.length) {
      break
    }
    const width = icoBuffer[entryOffset] || 256
    const bytesInRes = icoBuffer.readUInt32LE(entryOffset + 8)
    const imageOffset = icoBuffer.readUInt32LE(entryOffset + 12)
    if (imageOffset + bytesInRes > icoBuffer.length || bytesInRes < 8) {
      continue
    }
    const slice = icoBuffer.subarray(imageOffset, imageOffset + bytesInRes)
    if (slice.subarray(0, 8).equals(PNG_MAGIC) && width > bestSize) {
      bestSize = width
      bestPng = slice
    }
  }

  return bestPng
}

/**
 * Converts a favicon data URI (from Zen session store or favicons.sqlite)
 * into a Wox-compatible `WoxImage`, falling back gracefully to `ZEN_APP_ICON`.
 */
export function faviconToWoxImage(favicon?: string): WoxImage {
  if (!favicon) {
    return ZEN_APP_ICON
  }
  const trimmed = favicon.trim()
  if (!trimmed.startsWith("data:image/")) {
    return ZEN_APP_ICON
  }

  // SVG data URI -> render via Wox native SVG ImageType
  if (trimmed.startsWith("data:image/svg+xml;base64,")) {
    try {
      const b64 = trimmed.slice("data:image/svg+xml;base64,".length)
      const svg = Buffer.from(b64, "base64").toString("utf8").trim()
      if (svg.includes("<svg")) {
        return { ImageType: "svg", ImageData: svg }
      }
    } catch {
      return ZEN_APP_ICON
    }
  }
  if (trimmed.startsWith("data:image/svg+xml,")) {
    try {
      const svg = decodeURIComponent(trimmed.slice("data:image/svg+xml,".length)).trim()
      if (svg.includes("<svg")) {
        return { ImageType: "svg", ImageData: svg }
      }
    } catch {
      return ZEN_APP_ICON
    }
  }

  // PNG / JPEG / GIF / WebP -> direct base64 data URI
  if (
    trimmed.startsWith("data:image/png;base64,") ||
    trimmed.startsWith("data:image/jpeg;base64,") ||
    trimmed.startsWith("data:image/jpg;base64,") ||
    trimmed.startsWith("data:image/gif;base64,") ||
    trimmed.startsWith("data:image/webp;base64,")
  ) {
    return { ImageType: "base64", ImageData: trimmed }
  }

  // ICO -> extract embedded PNG if available, otherwise fallback cleanly
  const icoPrefix = trimmed.startsWith("data:image/x-icon;base64,")
    ? "data:image/x-icon;base64,"
    : trimmed.startsWith("data:image/vnd.microsoft.icon;base64,")
      ? "data:image/vnd.microsoft.icon;base64,"
      : null

  if (icoPrefix) {
    try {
      const buf = Buffer.from(trimmed.slice(icoPrefix.length), "base64")
      const png = extractPngFromIco(buf)
      if (png) {
        return {
          ImageType: "base64",
          ImageData: `data:image/png;base64,${png.toString("base64")}`
        }
      }
    } catch {
      // ignore
    }
  }

  return ZEN_APP_ICON
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

/**
 * Generates a Zen Space icon matching the Space's actual Zen gradient theme colors
 * (or user emoji if configured on the Space).
 */
export function buildSpaceIcon(space: ZenSpace): WoxImage {
  // Use emoji directly if Zen Space has a custom emoji icon (not chrome:// resource)
  if (space.icon && !space.icon.includes("://") && space.icon.trim().length > 0 && space.icon.trim().length <= 8) {
    return { ImageType: "emoji", ImageData: space.icon.trim() }
  }

  const colors = space.themeColors && space.themeColors.length > 0 ? space.themeColors : ["#6366f1", "#8b5cf6"]
  const c0 = colors[0]
  const c1 = colors[1] ?? colors[0]
  const c2 = colors[2] ?? c1
  const initial = escapeXml((space.name.trim()[0] || "Z").toUpperCase())
  const ring = space.isActive
    ? `<circle cx="32" cy="32" r="29" fill="none" stroke="#ffffff" stroke-opacity="0.9" stroke-width="2.5"/>`
    : ""

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${c0}"/>
      <stop offset="55%" stop-color="${c1}"/>
      <stop offset="100%" stop-color="${c2}"/>
    </linearGradient>
  </defs>
  <rect x="4" y="4" width="56" height="56" rx="16" fill="url(#g)"/>
  ${ring}
  <text x="32" y="40" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="24" font-weight="600" fill="#ffffff">${initial}</text>
</svg>`

  return { ImageType: "svg", ImageData: svg }
}

export function buildFolderIcon(accentColor = "#6366f1"): WoxImage {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect x="4" y="4" width="56" height="56" rx="14" fill="${accentColor}" fill-opacity="0.16"/>
  <path d="M16 22a4 4 0 0 1 4-4h9l4 4h11a4 4 0 0 1 4 4v18a4 4 0 0 1-4 4H20a4 4 0 0 1-4-4V22z" fill="none" stroke="${accentColor}" stroke-width="3.2" stroke-linejoin="round"/>
</svg>`
  return { ImageType: "svg", ImageData: svg }
}

export const ACTION_ICONS = {
  newTab: {
    ImageType: "svg",
    ImageData: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="6" y="6" width="52" height="52" rx="14" fill="#f76f53" fill-opacity="0.16"/><path d="M32 20v24M20 32h24" stroke="#f76f53" stroke-width="4" stroke-linecap="round"/></svg>`
  } satisfies WoxImage,
  newWindow: {
    ImageType: "svg",
    ImageData: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="6" y="6" width="52" height="52" rx="14" fill="#3b82f6" fill-opacity="0.16"/><rect x="16" y="18" width="32" height="28" rx="4" fill="none" stroke="#3b82f6" stroke-width="3.2"/><path d="M16 26h32" stroke="#3b82f6" stroke-width="3"/></svg>`
  } satisfies WoxImage,
  privateWindow: {
    ImageType: "svg",
    ImageData: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="6" y="6" width="52" height="52" rx="14" fill="#8b5cf6" fill-opacity="0.18"/><path d="M18 33c3-6 9-10 14-10s11 4 14 10c-3 6-9 10-14 10s-11-4-14-10z" fill="none" stroke="#8b5cf6" stroke-width="3.2"/><circle cx="32" cy="33" r="4.5" fill="#8b5cf6"/></svg>`
  } satisfies WoxImage,
  search: {
    ImageType: "svg",
    ImageData: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="6" y="6" width="52" height="52" rx="14" fill="#10b981" fill-opacity="0.16"/><circle cx="29" cy="29" r="10" fill="none" stroke="#10b981" stroke-width="3.5"/><path d="M36.5 36.5L46 46" stroke="#10b981" stroke-width="3.8" stroke-linecap="round"/></svg>`
  } satisfies WoxImage,
  settings: {
    ImageType: "svg",
    ImageData: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="6" y="6" width="52" height="52" rx="14" fill="#64748b" fill-opacity="0.16"/><circle cx="32" cy="32" r="7" fill="none" stroke="#64748b" stroke-width="3.2"/><path d="M32 17v4M32 43v4M17 32h4M43 32h4M21.4 21.4l2.8 2.8M39.8 39.8l2.8 2.8M42.6 21.4l-2.8 2.8M24.2 39.8l-2.8 2.8" stroke="#64748b" stroke-width="3" stroke-linecap="round"/></svg>`
  } satisfies WoxImage
}
