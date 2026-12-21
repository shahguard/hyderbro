import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

function assertSafeSubpath(rootDir: string, relPath: string): string {
  const normalized = path.normalize(relPath).replace(/^([/\\])+/, '')
  if (normalized.includes('..') || path.isAbsolute(normalized)) {
    throw new Error(`Blocked unsafe extension archive path: ${relPath}`)
  }
  const resolved = path.resolve(rootDir, normalized)
  if (!resolved.startsWith(path.resolve(rootDir) + path.sep) && resolved !== path.resolve(rootDir)) {
    throw new Error(`Path traversal detected: ${relPath}`)
  }
  return resolved
}

/**
 * Minimal, dependency-free ZIP extractor supporting stored (0) and deflate (8) entries
 * with strict path-traversal validation.
 */
export function extractZipSafely(zipBuffer: Buffer, targetDir: string): void {
  // Find End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1
  for (let i = zipBuffer.length - 22; i >= Math.max(0, zipBuffer.length - 65557); i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP/CRX archive: EOCD header not found.')
  }

  const cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16)
  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10)
  fs.mkdirSync(targetDir, { recursive: true })

  let ptr = cdOffset
  for (let idx = 0; idx < totalEntries; idx++) {
    if (zipBuffer.readUInt32LE(ptr) !== 0x02014b50) {
      throw new Error('Corrupt ZIP central directory entry.')
    }
    const method = zipBuffer.readUInt16LE(ptr + 10)
    const compressedSize = zipBuffer.readUInt32LE(ptr + 20)
    const nameLen = zipBuffer.readUInt16LE(ptr + 28)
    const extraLen = zipBuffer.readUInt16LE(ptr + 30)
    const commentLen = zipBuffer.readUInt16LE(ptr + 32)
    const localHeaderOffset = zipBuffer.readUInt32LE(ptr + 42)
    const fileName = zipBuffer.toString('utf8', ptr + 46, ptr + 46 + nameLen)
    ptr += 46 + nameLen + extraLen + commentLen

    const outPath = assertSafeSubpath(targetDir, fileName)
    if (fileName.endsWith('/')) {
      fs.mkdirSync(outPath, { recursive: true })
      continue
    }

    if (zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Invalid local file header for ${fileName}`)
    }
    const lNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26)
    const lExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28)
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen
    const compressed = zipBuffer.subarray(dataStart, dataStart + compressedSize)

    let content: Buffer
    if (method === 0) {
      content = compressed
    } else if (method === 8) {
      content = zlib.inflateRawSync(compressed)
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for ${fileName}`)
    }

    fs.mkdirSync(path.dirname(outPath), { recursive: true })
    fs.writeFileSync(outPath, content)
  }
}

export function copyUnpackedExtension(sourceDir: string, persistentRootDir: string): { id: string; installPath: string } {
  const id = crypto.randomUUID()
  const dest = path.join(persistentRootDir, id)
  fs.mkdirSync(dest, { recursive: true })
  fs.cpSync(sourceDir, dest, { recursive: true })
  return { id, installPath: dest }
}

export function unpackExtensionPackage(packagePath: string, persistentRootDir: string): { id: string; installPath: string } {
  const buf = fs.readFileSync(packagePath)
  let zipSlice = buf
  // If CRX3 ("Cr24"), locate embedded ZIP ("PK\x03\x04")
  if (buf.subarray(0, 4).toString('utf8') === 'Cr24') {
    const pkIndex = buf.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]))
    if (pkIndex === -1) throw new Error('Invalid CRX package: ZIP payload not found.')
    zipSlice = buf.subarray(pkIndex)
  }
  const id = crypto.randomUUID()
  const dest = path.join(persistentRootDir, id)
  extractZipSafely(zipSlice, dest)
  return { id, installPath: dest }
}
