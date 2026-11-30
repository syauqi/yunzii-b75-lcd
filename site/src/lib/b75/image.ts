// Pictures for the 160x96 screen, drawn in the browser: fitting an image, decoding a GIF
// (WebCodecs ImageDecoder, in Chrome and Edge), and making a simple card from text.
import { GIF_MAX_FRAMES, HEIGHT, rgb565, WIDTH } from "./protocol"

export type Fit = "cover" | "contain"

function canvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas")
  c.width = WIDTH
  c.height = HEIGHT
  const ctx = c.getContext("2d", { willReadFrequently: true })!
  ctx.imageSmoothingQuality = "high"
  return [c, ctx]
}

function place(ctx: CanvasRenderingContext2D, src: CanvasImageSource, sw: number, sh: number, fit: Fit) {
  ctx.fillStyle = "#000"
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  const scale = fit === "cover" ? Math.max(WIDTH / sw, HEIGHT / sh) : Math.min(WIDTH / sw, HEIGHT / sh)
  const w = sw * scale
  const h = sh * scale
  ctx.drawImage(src, (WIDTH - w) / 2, (HEIGHT - h) / 2, w, h)
}

/** A still picture fitted to the screen. */
export function fitImage(src: ImageBitmap, fit: Fit): ImageData {
  const [, ctx] = canvas()
  place(ctx, src, src.width, src.height, fit)
  return ctx.getImageData(0, 0, WIDTH, HEIGHT)
}

export const toPixels = (img: ImageData) => rgb565(img.data)

/** The picture as the screen will show it: each colour cut to RGB565. */
export function asShown(img: ImageData): ImageData {
  const out = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height)
  const d = out.data
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] >> 3
    const g = d[i + 1] >> 2
    const b = d[i + 2] >> 3
    d[i] = (r << 3) | (r >> 2)
    d[i + 1] = (g << 2) | (g >> 4)
    d[i + 2] = (b << 3) | (b >> 2)
  }
  return out
}

export type Animation = { frames: ImageData[]; fps: number; sourceFrames: number }

type ImageDecoderLike = {
  tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } }
  decode(o: { frameIndex: number }): Promise<{ image: VideoFrame }>
  close(): void
}

export const gifSupported = () => typeof window !== "undefined" && "ImageDecoder" in window

/** Decode an animation and fit it to the screen. Long ones are thinned evenly to maxFrames
 *  and keep their total length, so the fps drops instead of the animation speeding up. */
export async function animationFrames(file: Blob, maxFrames: number, fit: Fit): Promise<Animation> {
  const Decoder = (window as unknown as { ImageDecoder: new (o: object) => ImageDecoderLike }).ImageDecoder
  const decoder = new Decoder({ data: await file.arrayBuffer(), type: file.type || "image/gif" })
  try {
    await decoder.tracks.ready
    const total = decoder.tracks.selectedTrack.frameCount
    const keep = Math.max(1, Math.min(maxFrames, GIF_MAX_FRAMES, total))
    const picks = keep < total ? Array.from({ length: keep }, (_, i) => Math.round((i * (total - 1)) / Math.max(1, keep - 1))) : [...Array(total).keys()]
    const [, ctx] = canvas()
    let lengthMs = 0
    const frames: ImageData[] = []
    for (let i = 0; i < total; i++) {
      const { image } = await decoder.decode({ frameIndex: i })
      lengthMs += (image.duration ?? 100_000) / 1000 || 100
      if (picks.includes(i)) {
        place(ctx, image, image.displayWidth, image.displayHeight, fit)
        frames.push(ctx.getImageData(0, 0, WIDTH, HEIGHT))
      }
      image.close()
    }
    const fps = Math.max(1, Math.min(60, Math.round((keep * 1000) / Math.max(1, lengthMs))))
    return { frames, fps, sourceFrames: total }
  } finally {
    decoder.close()
  }
}

const font = (size: number, weight: number) => `${weight} ${size}px "Geist Variable", "Segoe UI", system-ui, sans-serif`

export const fontsReady = () =>
  Promise.all([document.fonts.load(font(26, 600)), document.fonts.load(font(11, 500))]).catch(() => undefined)

export type CardText = { label: string; main: string; sub: string; accent: string; background?: ImageBitmap | null }

/** A card in the style of the Poster theme: picture or colour wash, label pill, big text.
 *  Call fontsReady() first so the canvas draws in Geist. */
export function textCard({ label, main, sub, accent, background }: CardText): ImageData {
  const [, ctx] = canvas()
  if (background) {
    place(ctx, background, background.width, background.height, "cover")
  } else {
    const g = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT)
    g.addColorStop(0, accent)
    g.addColorStop(1, "#05060a")
    ctx.fillStyle = g
    ctx.fillRect(0, 0, WIDTH, HEIGHT)
  }
  const fade = ctx.createLinearGradient(0, HEIGHT * 0.25, 0, HEIGHT)
  fade.addColorStop(0, "rgba(0,0,0,0)")
  fade.addColorStop(1, "rgba(0,0,0,0.85)")
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, WIDTH, HEIGHT)

  if (label) {
    ctx.font = font(8, 600)
    const text = label.toUpperCase()
    const w = Math.min(WIDTH - 10, ctx.measureText(text).width + 12)
    ctx.fillStyle = "rgba(0,0,0,0.6)"
    ctx.beginPath()
    ctx.roundRect(5, 5, w, 14, 7)
    ctx.fill()
    ctx.fillStyle = "#fff"
    ctx.textBaseline = "middle"
    ctx.fillText(text, 11, 12.5, WIDTH - 22)
  }
  ctx.textBaseline = "alphabetic"
  let size = 26
  ctx.font = font(size, 600)
  while (size > 12 && ctx.measureText(main).width > WIDTH - 16) ctx.font = font(--size, 600)
  ctx.fillStyle = "#fff"
  ctx.fillText(main, 8, sub ? 74 : 86, WIDTH - 16)
  if (sub) {
    ctx.font = font(11, 500)
    ctx.fillStyle = accent
    ctx.fillText(sub, 8, 89, WIDTH - 16)
  }
  return ctx.getImageData(0, 0, WIDTH, HEIGHT)
}
