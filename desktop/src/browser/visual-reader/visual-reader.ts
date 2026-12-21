export interface VisualSnapshot {
  dataUrl: string
  width: number
  height: number
  byteLength: number
  title: string
  url: string
  captureTimestamp: string
  scope: 'visible_viewport'
}

export interface BinaryVisualSnapshot {
  pngBytes: Uint8Array
  width: number
  height: number
  byteLength: number
  title: string
  url: string
  captureTimestamp: string
  scope: 'visible_viewport'
}

export interface NativeImageLike {
  getSize(): { width: number; height: number }
  toPNG(): Buffer
}

export interface VisualCaptureTarget {
  capturePage(): Promise<NativeImageLike>
  getURL(): string
  getTitle(): string
}

export const MAX_SCREENSHOT_BYTES = 15 * 1024 * 1024

/**
 * Captures viewport screenshot as raw Uint8Array bytes to avoid +33% base64
 * inflation and string-copy overhead across Electron IPC structured cloning.
 */
export async function captureViewportBinary(
  target: VisualCaptureTarget,
): Promise<{ ok: true; snapshot: BinaryVisualSnapshot } | { ok: false; error: string }> {
  const image = await target.capturePage()
  const size = image.getSize()
  const png = image.toPNG()
  if (png.length > MAX_SCREENSHOT_BYTES) {
    return { ok: false, error: 'Screenshot exceeds 15 MB memory limit' }
  }
  return {
    ok: true,
    snapshot: {
      pngBytes: new Uint8Array(png.buffer, png.byteOffset, png.byteLength),
      width: size.width,
      height: size.height,
      byteLength: png.length,
      title: target.getTitle() || '',
      url: target.getURL() || '',
      captureTimestamp: new Date().toISOString(),
      scope: 'visible_viewport',
    },
  }
}

export async function captureViewportSnapshot(
  target: VisualCaptureTarget,
): Promise<{ ok: true; snapshot: VisualSnapshot } | { ok: false; error: string }> {
  const bin = await captureViewportBinary(target)
  if (!bin.ok) return bin
  const buf = Buffer.from(
    bin.snapshot.pngBytes.buffer,
    bin.snapshot.pngBytes.byteOffset,
    bin.snapshot.pngBytes.byteLength,
  )
  return {
    ok: true,
    snapshot: {
      dataUrl: `data:image/png;base64,${buf.toString('base64')}`,
      width: bin.snapshot.width,
      height: bin.snapshot.height,
      byteLength: bin.snapshot.byteLength,
      title: bin.snapshot.title,
      url: bin.snapshot.url,
      captureTimestamp: bin.snapshot.captureTimestamp,
      scope: 'visible_viewport',
    },
  }
}
