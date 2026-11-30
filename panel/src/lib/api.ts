// The panel server's API. Every call carries the token the server wrote into
// the page, so other sites cannot drive the keyboard.

export type Card = {
  id: string
  name: string
  group: "live" | "interrupt" | "rotation"
  in_rotation: boolean
  background: string | null
}

export type Status = {
  running: boolean
  theme: string
  themes: { key: string; name: string }[]
  rotation: string[]
  rotate_seconds: number
  refresh_minutes: number
  uploads: { today: number; cap: number }
  deck: { slots: string[]; showing: string | null }
  whatsapp_sender: string
  cards: Card[]
  log: string[]
}

const token = document.querySelector<HTMLMetaElement>('meta[name="panel-token"]')?.content ?? ""

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "X-Panel-Token": token, ...(init.headers ?? {}) },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? `request failed (${res.status})`)
  return data as T
}

const post = <T,>(path: string, body: unknown) =>
  call<T>(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })

export const api = {
  status: () => call<Status>("/api/status"),
  daemon: (action: "start" | "stop" | "restart", refresh = false) => post<Status>("/api/daemon", { action, refresh }),
  config: (change: Partial<{ theme: string; rotation: string[]; rotate_seconds: number }>) =>
    post<Status>("/api/config", change),
  alert: (text: string, minutes: number) => post<{ ok: true }>("/api/alert", { text, minutes }),
  clearAlerts: () => post<{ ok: true }>("/api/alert/clear", {}),
  uploadBackground: (card: string, file: File) =>
    call<{ background: string }>(`/api/background?card=${encodeURIComponent(card)}`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: file,
    }),
  removeBackground: (card: string) =>
    call<Status>(`/api/background?card=${encodeURIComponent(card)}`, { method: "DELETE" }),
}

/** URL of a card rendered in a theme, as the keyboard would show it (160x96). */
export const previewUrl = (card: string, theme: string, version: number) =>
  `/api/preview?card=${encodeURIComponent(card)}&theme=${theme}&v=${version}&t=${encodeURIComponent(token)}`
