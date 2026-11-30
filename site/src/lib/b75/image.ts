// Pictures for a YUNZII keyboard screen, drawn in the browser: fitting an image, decoding a
// GIF (WebCodecs ImageDecoder, in Chrome and Edge), and making a card from text. Every
// function takes the screen's size; the default is the B75 PRO MAX's 160x96.
import { GIF_MAX_FRAMES, HEIGHT, rgb565, WIDTH } from "./protocol"

export type Fit = "cover" | "contain"
export type Size = { width: number; height: number }
export const B75_SIZE: Size = { width: WIDTH, height: HEIGHT }

function canvas({ width, height }: Size): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas")
  c.width = width
  c.height = height
  const ctx = c.getContext("2d", { willReadFrequently: true })!
  ctx.imageSmoothingQuality = "high"
  return [c, ctx]
}

function place(ctx: CanvasRenderingContext2D, src: CanvasImageSource, sw: number, sh: number, fit: Fit, { width, height }: Size) {
  ctx.fillStyle = "#000"
  ctx.fillRect(0, 0, width, height)
  const scale = fit === "cover" ? Math.max(width / sw, height / sh) : Math.min(width / sw, height / sh)
  const w = sw * scale
  const h = sh * scale
  ctx.drawImage(src, (width - w) / 2, (height - h) / 2, w, h)
}

/** A still picture fitted to the screen. */
export function fitImage(src: ImageBitmap, fit: Fit, size: Size = B75_SIZE): ImageData {
  const [, ctx] = canvas(size)
  place(ctx, src, src.width, src.height, fit, size)
  return ctx.getImageData(0, 0, size.width, size.height)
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
export async function animationFrames(file: Blob, maxFrames: number, fit: Fit, size: Size = B75_SIZE): Promise<Animation> {
  const Decoder = (window as unknown as { ImageDecoder: new (o: object) => ImageDecoderLike }).ImageDecoder
  const decoder = new Decoder({ data: await file.arrayBuffer(), type: file.type || "image/gif" })
  try {
    await decoder.tracks.ready
    const total = decoder.tracks.selectedTrack.frameCount
    const keep = Math.max(1, Math.min(maxFrames, GIF_MAX_FRAMES, total))
    const picks = keep < total ? Array.from({ length: keep }, (_, i) => Math.round((i * (total - 1)) / Math.max(1, keep - 1))) : [...Array(total).keys()]
    const [, ctx] = canvas(size)
    let lengthMs = 0
    const frames: ImageData[] = []
    for (let i = 0; i < total; i++) {
      const { image } = await decoder.decode({ frameIndex: i })
      lengthMs += (image.duration ?? 100_000) / 1000 || 100
      if (picks.includes(i)) {
        place(ctx, image, image.displayWidth, image.displayHeight, fit, size)
        frames.push(ctx.getImageData(0, 0, size.width, size.height))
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

/** How a text card is laid out. */
export type Variant = "poster" | "sign" | "status" | "light"

export type CardText = {
  variant: Variant
  label: string
  main: string
  sub: string
  /** A #rrggbb colour. */
  accent: string
  /** Poster only: a picture behind the text. */
  background?: ImageBitmap | null
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0)
/** a mixed toward b by t (0 = a, 1 = b). */
function mix(a: string, b: string, t: number): string {
  const [x, y] = [rgb(a), rgb(b)]
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(",")})`
}

type Ctx = CanvasRenderingContext2D & { letterSpacing: string }

/** Set the largest font, from start down to min, at which text fits max pixels. */
function fitFont(ctx: CanvasRenderingContext2D, text: string, max: number, start: number, min: number, weight = 600) {
  let size = start
  ctx.font = font(size, weight)
  while (size > min && ctx.measureText(text).width > max) ctx.font = font(--size, weight)
  return size
}

function pill(ctx: Ctx, text: string, x: number, y: number, fill: string, ink: string, W: number) {
  ctx.font = font(8, 600)
  ctx.letterSpacing = "0.4px"
  const w = Math.min(W - x - 4, ctx.measureText(text).width + 12)
  ctx.fillStyle = fill
  ctx.beginPath()
  ctx.roundRect(x, y, w, 14, 7)
  ctx.fill()
  ctx.fillStyle = ink
  ctx.textBaseline = "middle"
  ctx.fillText(text, x + 6, y + 7.5, w - 12)
  ctx.letterSpacing = "0px"
}

/** A card drawn in one of four layouts, for any screen size. The layout is drawn 160 pixels
 *  wide at the screen's shape, then scaled to the screen. Call fontsReady() first so the
 *  canvas draws in Geist. */
export function textCard({ variant, label, main, sub, accent, background }: CardText, size: Size = B75_SIZE): ImageData {
  const W = 160
  const H = Math.round((W * size.height) / size.width)
  const [design, c] = canvas({ width: W, height: H })
  const ctx = c as Ctx
  const cap = label.toUpperCase()
  ctx.letterSpacing = "0px"
  ctx.textAlign = "left"
  ctx.textBaseline = "alphabetic"

  if (variant === "poster") {
    // A picture or a colour wash, darkened toward the foot, the label in a pill.
    if (background) {
      place(ctx, background, background.width, background.height, "cover", { width: W, height: H })
    } else {
      const g = ctx.createLinearGradient(0, 0, W, H)
      g.addColorStop(0, accent)
      g.addColorStop(1, "#05060a")
      ctx.fillStyle = g
      ctx.fillRect(0, 0, W, H)
    }
    const fade = ctx.createLinearGradient(0, H * 0.25, 0, H)
    fade.addColorStop(0, "rgba(0,0,0,0)")
    fade.addColorStop(1, "rgba(0,0,0,0.85)")
    ctx.fillStyle = fade
    ctx.fillRect(0, 0, W, H)
    if (cap) pill(ctx, cap, 6, 6, "rgba(0,0,0,0.55)", "#fff", W)
    ctx.textBaseline = "alphabetic"
    fitFont(ctx, main, W - 16, 26, 12)
    ctx.fillStyle = "#fff"
    ctx.fillText(main, 8, sub ? H - 24 : H - 10, W - 16)
    if (sub) {
      ctx.font = font(11, 500)
      ctx.fillStyle = mix(accent, "#ffffff", 0.45)
      ctx.fillText(sub, 8, H - 8, W - 16)
    }
  } else if (variant === "sign") {
    // A lit sign: solid colour, a thin inner frame, everything centred.
    const g = ctx.createLinearGradient(0, 0, 0, H)
    g.addColorStop(0, mix(accent, "#ffffff", 0.08))
    g.addColorStop(1, mix(accent, "#000000", 0.28))
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
    ctx.strokeStyle = "rgba(255,255,255,0.35)"
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.roundRect(4.5, 4.5, W - 9, H - 9, 8)
    ctx.stroke()
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    if (cap) {
      ctx.font = font(8, 600)
      ctx.letterSpacing = "1.2px"
      ctx.fillStyle = "rgba(255,255,255,0.78)"
      ctx.fillText(cap, W / 2, H * 0.2, W - 24)
      ctx.letterSpacing = "0px"
    }
    fitFont(ctx, main, W - 24, 32, 12)
    ctx.fillStyle = "#fff"
    ctx.fillText(main, W / 2, H * (sub ? 0.51 : 0.55), W - 24)
    if (sub) {
      ctx.font = font(10, 500)
      ctx.fillStyle = "rgba(255,255,255,0.86)"
      ctx.fillText(sub, W / 2, H * 0.77, W - 24)
    }
  } else if (variant === "status") {
    // A status board: dark ground, a coloured edge and a lit dot by the label.
    ctx.fillStyle = "#0d1017"
    ctx.fillRect(0, 0, W, H)
    const glow = ctx.createRadialGradient(W, 0, 0, W, 0, 130)
    glow.addColorStop(0, mix(accent, "#0d1017", 0.55))
    glow.addColorStop(1, "rgba(13,16,23,0)")
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, W, H)
    ctx.fillStyle = accent
    ctx.fillRect(0, 0, 4, H)
    ctx.beginPath()
    ctx.arc(16, 17, 6, 0, Math.PI * 2)
    ctx.fillStyle = mix(accent, "#0d1017", 0.6)
    ctx.fill()
    ctx.beginPath()
    ctx.arc(16, 17, 3.2, 0, Math.PI * 2)
    ctx.fillStyle = accent
    ctx.fill()
    if (cap) {
      ctx.font = font(8, 600)
      ctx.letterSpacing = "0.8px"
      ctx.fillStyle = "#aab2c0"
      ctx.textBaseline = "middle"
      ctx.fillText(cap, 27, 17.5, W - 36)
      ctx.letterSpacing = "0px"
    }
    ctx.textBaseline = "alphabetic"
    fitFont(ctx, main, W - 24, 24, 12)
    ctx.fillStyle = "#fff"
    ctx.fillText(main, 12, sub ? H - 36 : H - 30, W - 24)
    if (sub) {
      ctx.font = font(10.5, 500)
      ctx.fillStyle = mix(accent, "#ffffff", 0.5)
      ctx.fillText(sub, 12, H - 16, W - 24)
    }
  } else {
    // Light: a pale wash of the colour, dark ink, the label as a chip.
    const g = ctx.createLinearGradient(0, 0, W, H)
    g.addColorStop(0, mix(accent, "#ffffff", 0.9))
    g.addColorStop(1, mix(accent, "#ffffff", 0.76))
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
    if (cap) pill(ctx, cap, 8, 8, mix(accent, "#ffffff", 0.62), mix(accent, "#000000", 0.45), W)
    ctx.textBaseline = "alphabetic"
    fitFont(ctx, main, W - 18, 26, 12)
    ctx.fillStyle = "#161a22"
    ctx.fillText(main, 9, sub ? H - 28 : H - 16, W - 18)
    if (sub) {
      ctx.font = font(10.5, 500)
      ctx.fillStyle = "#4f5666"
      ctx.fillText(sub, 9, H - 11, W - 18)
    }
  }

  if (size.width === W && size.height === H) return ctx.getImageData(0, 0, W, H)
  const [, out] = canvas(size)
  out.drawImage(design, 0, 0, size.width, size.height)
  return out.getImageData(0, 0, size.width, size.height)
}
