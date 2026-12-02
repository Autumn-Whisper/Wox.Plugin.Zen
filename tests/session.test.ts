import { describe, expect, it } from "vitest"
import { parseZenSessionObjects } from "../src/session"

describe("parseZenSessionObjects", () => {
  it("parses spaces, nested folders, essentials, pinned and open tabs with deduplication", () => {
    const recovery = {
      selectedWindow: 1,
      windows: [
        {
          activeZenSpace: "space-work",
          selected: 2,
          spaces: [
            {
              uuid: "space-work",
              name: "Work",
              theme: {
                gradientColors: [
                  { c: [79, 93, 138], isPrimary: true },
                  { c: [114, 79, 138], isPrimary: false }
                ]
              }
            }
          ],
          folders: [
            { id: "f-root", name: "Engineering", workspaceId: "space-work", pinned: true },
            { id: "f-sub", name: "Docs", workspaceId: "space-work", parentId: "f-root", pinned: true }
          ],
          tabs: [
            {
              zenSyncId: "sync-1",
              zenEssential: true,
              pinned: true,
              entries: [{ url: "https://github.com", title: "GitHub" }],
              index: 1,
              lastAccessed: 1000
            },
            {
              zenSyncId: "sync-2",
              pinned: true,
              groupId: "f-sub",
              zenWorkspace: "space-work",
              entries: [{ url: "https://docs.zen-browser.app", title: "Zen Docs" }],
              index: 1,
              lastAccessed: 2000
            },
            {
              pinned: false,
              zenWorkspace: "space-work",
              entries: [
                { url: "https://example.com/old", title: "Old" },
                { url: "https://example.com/live", title: "Live Tab" }
              ],
              index: 2,
              lastAccessed: 3000
            },
            {
              zenIsEmpty: true,
              entries: [{ url: "about:blank", title: "Empty" }],
              index: 1
            }
          ]
        }
      ]
    }

    const zenSessions = {
      spaces: [
        { uuid: "space-work", name: "Work" },
        { uuid: "space-personal", name: "Personal", icon: "🌿" }
      ],
      folders: [],
      tabs: [
        // Duplicate of sync-1 with older title -> recovery version must win
        {
          zenSyncId: "sync-1",
          zenEssential: true,
          pinned: true,
          entries: [{ url: "https://github.com", title: "GitHub Old" }],
          index: 1,
          lastAccessed: 500
        }
      ]
    }

    const parsed = parseZenSessionObjects(recovery, zenSessions)
    expect(parsed.source).toBe("merged")
    expect(parsed.activeSpaceUuid).toBe("space-work")
    expect(parsed.spaces).toHaveLength(2)

    const workSpace = parsed.spaces.find((s) => s.uuid === "space-work")
    expect(workSpace?.isActive).toBe(true)
    expect(workSpace?.themeColor).toBe("#4f5d8a")
    expect(workSpace?.themeColors).toEqual(["#4f5d8a", "#724f8a"])

    const subFolder = parsed.folders.find((f) => f.id === "f-sub")
    expect(subFolder?.path).toBe("Engineering / Docs")

    expect(parsed.tabs).toHaveLength(3)
    const essential = parsed.tabs.find((t) => t.kind === "essential")
    expect(essential?.title).toBe("GitHub")

    const pinned = parsed.tabs.find((t) => t.kind === "pinned")
    expect(pinned?.folderPath).toBe("Engineering / Docs")
    expect(pinned?.spaceName).toBe("Work")
    expect(pinned?.isActiveTab).toBe(true)

    const openTab = parsed.tabs.find((t) => t.kind === "open")
    expect(openTab?.url).toBe("https://example.com/live")
    expect(openTab?.title).toBe("Live Tab")
  })
})
