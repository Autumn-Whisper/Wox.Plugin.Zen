import { describe, expect, it } from "vitest"
import { faviconToWoxImage, buildSpaceIcon } from "../src/icons"
import { parseDirectUrlInput, scoreFields, searchZenSnapshot } from "../src/search"
import type { ZenSnapshot } from "../src/types"

const mockSnapshot: ZenSnapshot = {
  profileDir: "/mock/profile",
  activeSpaceUuid: "sp-1",
  loadedAt: Date.now(),
  spaces: [
    { uuid: "sp-1", name: "Work", isActive: true, themeColor: "#4f5d8a", themeColors: ["#4f5d8a", "#724f8a"] },
    { uuid: "sp-2", name: "Reading", isActive: false, icon: "📚" }
  ],
  folders: [
    {
      id: "fld-1",
      name: "AI Tools",
      workspaceId: "sp-1",
      collapsed: false,
      pinned: true,
      splitViewGroup: false,
      path: "AI Tools"
    }
  ],
  tabs: [
    {
      id: "t-1",
      title: "GitHub Dashboard",
      url: "https://github.com/Wox-launcher/Wox",
      kind: "essential",
      windowIndex: 0,
      tabIndex: 0,
      lastAccessed: Date.now(),
      isActiveTab: false
    },
    {
      id: "t-2",
      title: "Zen Browser Docs",
      url: "https://docs.zen-browser.app/",
      kind: "open",
      spaceUuid: "sp-1",
      spaceName: "Work",
      windowIndex: 0,
      tabIndex: 1,
      lastAccessed: Date.now() - 1000,
      isActiveTab: true
    }
  ],
  bookmarks: [
    // Same URL as essential tab -> should deduplicate in unified search
    {
      id: 1,
      guid: "bm-dup",
      title: "GitHub Wox Bookmark",
      url: "https://github.com/Wox-launcher/Wox/",
      folderPath: "Dev",
      dateAdded: 0,
      lastModified: 0,
      frecency: 500,
      visitCount: 20
    },
    {
      id: 2,
      guid: "bm-mdn",
      title: "MDN Web Docs",
      url: "https://developer.mozilla.org/en-US/",
      folderPath: "Reference",
      dateAdded: 0,
      lastModified: 0,
      frecency: 1000,
      visitCount: 50
    }
  ],
  history: [
    {
      id: 10,
      title: "TypeScript Handbook",
      url: "https://www.typescriptlang.org/docs/",
      visitCount: 15,
      frecency: 800,
      lastVisitDate: Date.now() - 3600_000
    }
  ]
}

describe("search & icons", () => {
  it("scores multi-token and subsequence matches accurately", () => {
    expect(scoreFields("github wox", { title: "GitHub Dashboard", url: "https://github.com/Wox-launcher/Wox" })).toBeGreaterThan(60)
    expect(scoreFields("ghd", { title: "GitHub Dashboard" })).toBeGreaterThan(0)
    expect(scoreFields("nonexistent", { title: "GitHub Dashboard" })).toBe(0)
  })

  it("deduplicates same URLs in unified search keeping higher-priority tab", () => {
    const hits = searchZenSnapshot(mockSnapshot, "github", { category: "all" })
    expect(hits).toHaveLength(1)
    expect(hits[0].category).toBe("essential")
  })

  it("filters by category and space", () => {
    const spaceHits = searchZenSnapshot(mockSnapshot, "", { category: "space" })
    expect(spaceHits.map((h) => h.space?.name)).toEqual(["Work", "Reading"])

    const bmHits = searchZenSnapshot(mockSnapshot, "mdn", { category: "bookmark" })
    expect(bmHits).toHaveLength(1)
    expect(bmHits[0].bookmark?.title).toBe("MDN Web Docs")
  })

  it("parses direct URL inputs properly", () => {
    expect(parseDirectUrlInput("github.com/Wox-launcher/Wox")).toBe("https://github.com/Wox-launcher/Wox")
    expect(parseDirectUrlInput("localhost:3000/test")).toBe("http://localhost:3000/test")
    expect(parseDirectUrlInput("https://zen-browser.app")).toBe("https://zen-browser.app/")
    expect(parseDirectUrlInput("how to build wox plugin")).toBeNull()
  })

  it("converts SVG/PNG favicons and builds space gradient/emoji icons", () => {
    const svgB64 = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString("base64")
    const svgIcon = faviconToWoxImage(`data:image/svg+xml;base64,${svgB64}`)
    expect(svgIcon.ImageType).toBe("svg")

    const spaceGradient = buildSpaceIcon(mockSnapshot.spaces[0])
    expect(spaceGradient.ImageType).toBe("svg")
    expect(spaceGradient.ImageData).toContain("#4f5d8a")

    const spaceEmoji = buildSpaceIcon(mockSnapshot.spaces[1])
    expect(spaceEmoji).toEqual({ ImageType: "emoji", ImageData: "📚" })
  })
})
