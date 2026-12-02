import { describe, expect, it } from "vitest"
import { decompressMozLz4 } from "../src/mozlz4"

function buildMozLz4(uncompressedLen: number, blockBytes: number[]): Buffer {
  const header = Buffer.alloc(12)
  header.write("mozLz40\0", 0, "ascii")
  header.writeUInt32LE(uncompressedLen, 8)
  return Buffer.concat([header, Buffer.from(blockBytes)])
}

describe("decompressMozLz4", () => {
  it("decompresses pure literal blocks", () => {
    const text = "hello zen!"
    const litBytes = Array.from(Buffer.from(text, "utf8"))
    // token: literalLen=10 (0xA0), matchLen=0 (end of block)
    const buf = buildMozLz4(litBytes.length, [0xa0, ...litBytes])
    expect(decompressMozLz4(buf).toString("utf8")).toBe(text)
  })

  it("decompresses back-reference matches including overlapping RLE copies", () => {
    // Emit literal "ab" (len=2), then match offset=2, length=6 -> "abababab"
    // token: lit=2 (0x20), match-4=2 (0x02) -> 0x22
    const buf = buildMozLz4(8, [0x22, 0x61, 0x62, 0x02, 0x00])
    expect(decompressMozLz4(buf).toString("utf8")).toBe("abababab")
  })

  it("handles extended literal lengths (>= 15)", () => {
    const text = "0123456789abcdefghij" // 20 bytes -> 15 + 5
    const litBytes = Array.from(Buffer.from(text, "utf8"))
    const buf = buildMozLz4(litBytes.length, [0xf0, 5, ...litBytes])
    expect(decompressMozLz4(buf).toString("utf8")).toBe(text)
  })

  it("rejects invalid magic bytes and truncated input", () => {
    expect(() => decompressMozLz4(Buffer.from("notLz40\0\x00\x00\x00\x00"))).toThrow(/magic/i)
    expect(() => decompressMozLz4(Buffer.from("short"))).toThrow(/too short/i)
    expect(() => decompressMozLz4(buildMozLz4(10, [0x50, 0x61, 0x62]))).toThrow(/Truncated/i)
  })
})
