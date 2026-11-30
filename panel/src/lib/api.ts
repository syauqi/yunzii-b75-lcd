// The panel server's API. Every call carries the token the server wrote into
// the page, so other sites cannot drive the keyboard.

export type Card = {
  id: string
  name: string
  group: "live" | "interrupt" | "rotation"
  in_rotation: boolean
  background: string | null
}

export type Now = {
  current?: string | null
  page?: "picture" | "gif" | "home"
  pinned?: string | null
  picked?: string | null
  picked_for?: number
  available?: string[]
  /** Why the current card cannot be uploaded today, when it cannot. */
  waiting?: string | null
  /** The stored card the keyboard shows meanwhile. */
  showing?: string | null
}

export type Settings = {
  location: { name?: string; lat?: number; lon?: number }
  crypto: { coin?: string; symbol?: string; currency?: string }
  football: { league?: string; team_id?: number; name?: string }
  whatsapp: { sender?: string; minutes?: number; show_message?: boolean }
  push: { daily_cap?: number; reserve_for_alerts?: number; min_gap_seconds?: number }
  refresh_minutes: number
}

export type GifJob = { state: "idle" | "running" | "done" | "error"; done: number; total: number; message: string }

export type GifInfo = { frames: number; source_frames: number; fps: number; seconds: number; flash_kb: number }

/** Everything written to the keyboard's flash since `since`, from state/wear.json. */
export type Wear = {
  since: string
  pictures: number
  gif_frames: number
  deletes: number
  kb: number
  writes: number
  /** Typical SPI NOR erases per sector; the chip on the keyboard is unknown. */
  rated: number
  /** writes as a share of rated, in percent, as if every write hit the same sectors. */
  share: number
  not_counted?: string
}

export type Status = {
  running: boolean
  theme: string
  themes: { key: string; name: string }[]
  rotation: string[]
  rotate_seconds: number
  refresh_minutes: number
  uploads: { today: number; cap: number }
  wear?: Wear
  deck: { slots: string[]; showing: string | null }
  whatsapp_sender: string
  cards: Card[]
  log: string[]
  now: Now
  theme_overrides: Record<string, string>
  settings: Settings
  gif: GifJob
}

export type ConfigChange = Partial<{
  theme: string
  rotation: string[]
  rotate_seconds: number
  theme_overrides: Record<string, string>
  location: Settings["location"]
  crypto: Settings["crypto"]
  football: Settings["football"]
  whatsapp: Settings["whatsapp"]
  push: Settings["push"]
  refresh_minutes: number
}>

const token = document.querySelector<HTMLMetaElement>('meta[name="panel-token"]')?.content ?? ""

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "X-Panel-Token": token, ...(init.headers ?? {}) },
  })
  // The panel was restarted and issued a new token: load the page again to get it
  // (at most once a minute, so a real fault cannot loop).
  if (res.status === 401) {
    const last = Number(sessionStorage.getItem("panel-reload") ?? 0)
    if (Date.now() - last > 60_000) {
      sessionStorage.setItem("panel-reload", String(Date.now()))
      location.reload()
    }
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? `request failed (${res.status})`)
  return data as T
}

const post = <T,>(path: string, body: unknown) =>
  call<T>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })

const upload = <T,>(path: string, file: File) =>
  call<T>(path, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file })

export const api = {
  status: () => call<Status>("/api/status"),
  daemon: (action: "start" | "stop" | "restart", refresh = false) => post<Status>("/api/daemon", { action, refresh }),
  config: (change: ConfigChange) => post<Status>("/api/config", change),
  command: (cmd: "show" | "next" | "prev" | "pin" | "unpin" | "page", extra: { card?: string; page?: string } = {}) =>
    post<{ ok: true }>("/api/command", { cmd, ...extra }),
  alert: (text: string, minutes: number) => post<{ ok: true }>("/api/alert", { text, minutes }),
  clearAlerts: () => post<{ ok: true }>("/api/alert/clear", {}),
  uploadBackground: (card: string, file: File) =>
    upload<{ background: string }>(`/api/background?card=${encodeURIComponent(card)}`, file),
  removeBackground: (card: string) =>
    call<Status>(`/api/background?card=${encodeURIComponent(card)}`, { method: "DELETE" }),
  gifInspect: (file: File, frames: number) => upload<GifInfo>(`/api/gif/inspect?frames=${frames}`, file),
  gifFrames: (frames: number) => post<GifInfo>("/api/gif/frames", { frames }),
  gifSend: (frames: number, fps: number) => post<{ ok: true }>("/api/gif/send", { frames, fps }),
}

/** A card as the keyboard would draw it (160x96). Without a theme, the card's own theme. */
export const previewUrl = (card: string, theme: string | undefined, version: number) =>
  `/api/preview?card=${encodeURIComponent(card)}${theme ? `&theme=${theme}` : ""}&v=${version}&t=${encodeURIComponent(token)}`

export const gifPreviewUrl = (version: number) => `/api/gif/preview?v=${version}&t=${encodeURIComponent(token)}`
