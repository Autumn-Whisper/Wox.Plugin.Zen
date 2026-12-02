import { readFileSync } from "node:fs"

const MOZLZ4_MAGIC = Buffer.from("mozLz40\0", "ascii")
const HEADER_LENGTH = 12
// Guard against malformed or corrupted headers claiming huge sizes (64 MiB cap)
const MAX_UNCOMPRESSED_SIZE = 64 * 1024 * 1024

/**
 * Decompresses a Mozilla LZ4 (`mozLz40\0`) buffer into raw bytes.
 * Implements standard LZ4 block decompression with full bounds validation
 * and zero external dependencies.
 */
export function decompressMozLz4(input: Buffer): Buffer {
  if (input.length < HEADER_LENGTH) {
    throw new Error(`Invalid mozLz4 buffer: too short (${input.length} bytes)`)
  }

  if (!input.subarray(0, 8).equals(MOZLZ4_MAGIC)) {
    throw new Error("Invalid mozLz4 header: missing 'mozLz40\\0' magic bytes")
  }

  const expectedSize = input.readUInt32LE(8)
  if (expectedSize > MAX_UNCOMPRESSED_SIZE) {
    throw new Error(`Invalid mozLz4 uncompressed size: ${expectedSize} exceeds safety cap`)
  }

  const output = Buffer.allocUnsafe(expectedSize)
  let src = HEADER_LENGTH
  let dst = 0
  const srcEnd = input.length

  while (src < srcEnd) {
    const token = input[src++]

    // 1. Literal length & bytes
    let literalLength = token >>> 4
    if (literalLength === 15) {
      let extra: number
      do {
        if (src >= srcEnd) {
          throw new Error("Truncated mozLz4 stream while reading literal length")
        }
        extra = input[src++]
        literalLength += extra
      } while (extra === 255)
    }

    if (src + literalLength > srcEnd) {
      throw new Error("Truncated mozLz4 stream while copying literals")
    }
    if (dst + literalLength > expectedSize) {
      throw new Error("mozLz4 output overflow while copying literals")
    }

    if (literalLength > 0) {
      input.copy(output, dst, src, src + literalLength)
      src += literalLength
      dst += literalLength
    }

    // End of block check (LZ4 last sequence has no match part)
    if (src >= srcEnd) {
      break
    }

    // 2. Match offset (2 bytes little-endian)
    if (src + 2 > srcEnd) {
      throw new Error("Truncated mozLz4 stream while reading match offset")
    }
    const offset = input[src] | (input[src + 1] << 8)
    src += 2

    if (offset === 0 || offset > dst) {
      throw new Error(`Invalid mozLz4 match offset: ${offset} at output position ${dst}`)
    }

    // 3. Match length
    let matchLength = (token & 0x0f) + 4
    if ((token & 0x0f) === 15) {
      let extra: number
      do {
        if (src >= srcEnd) {
          throw new Error("Truncated mozLz4 stream while reading match length")
        }
        extra = input[src++]
        matchLength += extra
      } while (extra === 255)
    }

    if (dst + matchLength > expectedSize) {
      throw new Error("mozLz4 output overflow while copying match")
    }

    // Copy match (handle overlapping RLE-style copies byte-by-byte)
    const matchStart = dst - offset
    if (offset >= matchLength) {
      output.copy(output, dst, matchStart, matchStart + matchLength)
      dst += matchLength
    } else {
      for (let i = 0; i < matchLength; i++) {
        output[dst++] = output[matchStart + i]
      }
    }
  }

  if (dst !== expectedSize) {
    throw new Error(`mozLz4 size mismatch: expected ${expectedSize} bytes, decoded ${dst} bytes`)
  }

  return output
}

/**
 * Reads and parses a `.jsonlz4` file from disk.
 */
export function readMozLz4Json<T = unknown>(filePath: string): T {
  const raw = readFileSync(filePath)
  const decompressed = decompressMozLz4(raw)
  return JSON.parse(decompressed.toString("utf8")) as T
}
