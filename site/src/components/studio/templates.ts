import type { Variant } from "@/lib/b75/image"

export const accents = [
  { value: "#3b6cf6", name: "Blue" },
  { value: "#e5484d", name: "Red" },
  { value: "#ef8a34", name: "Orange" },
  { value: "#24a36b", name: "Green" },
  { value: "#8b5cf6", name: "Violet" },
  { value: "#e2508c", name: "Pink" },
]

export const variants: { value: Variant; label: string }[] = [
  { value: "poster", label: "Poster" },
  { value: "sign", label: "Sign" },
  { value: "status", label: "Status" },
  { value: "light", label: "Light" },
]

export type Card = { variant: Variant; label: string; main: string; sub: string; accent: string }
export type Template = Card & { id: string; name: string }

// Starting points. Names and places are samples.
export const templates: Template[] = [
  { id: "busy", name: "Busy", variant: "status", label: "Status", main: "In a meeting", sub: "Back at 15:00", accent: "#e2508c" },
  { id: "focus", name: "Focus", variant: "sign", label: "Focus", main: "Deep work", sub: "Notifications off", accent: "#8b5cf6" },
  { id: "air", name: "On air", variant: "sign", label: "Live", main: "On air", sub: "Recording, please keep quiet", accent: "#e5484d" },
  { id: "away", name: "Away", variant: "light", label: "Away", main: "Out for lunch", sub: "Back in 30 minutes", accent: "#ef8a34" },
  { id: "name", name: "Name tag", variant: "light", label: "Hello", main: "Widya", sub: "Frontend, floor 3", accent: "#3b6cf6" },
  { id: "ship", name: "Shipped", variant: "poster", label: "Build", main: "Shipped", sub: "Version 1.2 is live", accent: "#24a36b" },
]
