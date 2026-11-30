export const site = {
  name: "yunzii-b75-lcd",
  url: "https://syauqi.github.io/yunzii-b75-lcd/",
  repo: "https://github.com/syauqi/yunzii-b75-lcd",
  protocolDoc: "https://github.com/syauqi/yunzii-b75-lcd/blob/main/PROTOCOL.md",
  licenseDoc: "https://github.com/syauqi/yunzii-b75-lcd/blob/main/LICENSE",
  title: "YUNZII B75 PRO MAX screen: live cards, GIFs and a browser studio",
  description:
    "Open source tools for YUNZII keyboard screens. Live cards for the B75 PRO MAX on Windows: now playing, weather, prices, prayer times, scores and alerts. And a studio that sends GIFs, pictures and text to YUNZII keyboards like the AL80 from Chrome or Edge.",
  headline: "Custom display for the YUNZII B75 PRO MAX screen",
  lede: "yunzii-b75-lcd is an open source Python tool for Windows. It draws now playing, weather, prices, prayer times, scores and alerts on the keyboard's 160 x 96 LCD, over the USB cable.",
  disclaimer: "Unofficial. Not affiliated with or endorsed by YUNZII.",
  action: "View on GitHub",
} as const

export type CardId =
  | "music"
  | "weather"
  | "crypto"
  | "prayer"
  | "football"
  | "claude"
  | "whatsapp"
  | "game"
  | "alert"
  | "daily"

export type Card = {
  id: CardId
  /** What the page calls the card. */
  name: string
  /** One line about where its content comes from. */
  caption: string
  /** The pill, main line and second line, as the keyboard shows them. */
  label: string
  main: string
  sub?: string
  /** Main line size in cqw, fitted to the string. */
  size: number
  /** Backdrop colours as r g b: top-left, bottom-right, glow and accent. */
  c1: string
  c2: string
  c3: string
  spark?: boolean
  /** A free sample photo in public/photos (see docs/photos/CREDITS.md). */
  photo?: string
  untested?: boolean
  alt: string
}

export const cards: Card[] = [
  {
    id: "music",
    name: "Now playing",
    caption: "Spotify, YouTube and anything else that uses Windows media controls, with cover art.",
    label: "Now playing",
    main: "Midnight Drive",
    sub: "Neon Harbor",
    size: 11.2,
    c1: "24 20 52",
    c2: "10 60 44",
    c3: "30 215 96",
    photo: "music.jpg",
    alt: "Now playing card: Midnight Drive by Neon Harbor, over a blurred photo of a rainy city street at night",
  },
  {
    id: "weather",
    name: "Weather",
    caption: "City, temperature and conditions from a public weather API.",
    label: "Jakarta",
    main: "29°",
    sub: "Rain",
    size: 25,
    c1: "28 52 92",
    c2: "8 14 34",
    c3: "90 150 230",
    photo: "weather.jpg",
    alt: "Weather card: Jakarta, 29 degrees, rain, over a photo of raindrops on a window",
  },
  {
    id: "crypto",
    name: "Crypto price",
    caption: "A price with its 24-hour line.",
    label: "BTC · USD",
    main: "97,420",
    sub: "+2.4% 24h",
    size: 23,
    c1: "46 28 6",
    c2: "10 8 16",
    c3: "247 147 26",
    spark: true,
    alt: "Crypto card: BTC-USD at 97,420, up 2.4% in 24 hours, with a small line chart",
  },
  {
    id: "prayer",
    name: "Prayer time",
    caption: "The next prayer and when it starts.",
    label: "Next prayer",
    main: "17:51",
    sub: "Maghrib",
    size: 24,
    c1: "20 60 70",
    c2: "8 14 34",
    c3: "120 220 170",
    photo: "prayer.jpg",
    alt: "Prayer card: next prayer Maghrib at 17:51, over a photo of a mosque at sunset",
  },
  {
    id: "football",
    name: "Football",
    caption: "Next match, live score, then full time.",
    label: "Next match",
    main: "NEW v MAN",
    sub: "Sat 22:00",
    size: 15.6,
    c1: "16 80 40",
    c2: "6 26 16",
    c3: "240 240 240",
    photo: "football.jpg",
    alt: "Football card: next match NEW v MAN, Saturday 22:00, over a photo of a floodlit stadium",
  },
  {
    id: "claude",
    name: "Claude Code",
    caption: "\"Needs input\" and \"Done\", sent by hooks.",
    label: "Claude Code",
    main: "Needs input",
    sub: "my-project",
    size: 13.6,
    c1: "92 44 28",
    c2: "26 14 12",
    c3: "217 119 87",
    alt: "Claude Code card: Needs input, my-project",
  },
  {
    id: "whatsapp",
    name: "WhatsApp",
    caption: "A message from one contact you choose, read from Windows' own notifications, from the WhatsApp app or WhatsApp Web. It stays on the PC.",
    label: "WhatsApp",
    main: "Widya",
    sub: "On my way!",
    size: 19,
    c1: "8 70 48",
    c2: "4 20 18",
    c3: "37 211 102",
    untested: true,
    alt: "WhatsApp card: a message from Widya, On my way!",
  },
  {
    id: "game",
    name: "Steam",
    caption: "The game that is running.",
    label: "Playing",
    main: "Hollow Garden",
    sub: "Steam",
    size: 11.8,
    c1: "30 46 80",
    c2: "10 12 26",
    c3: "102 192 244",
    photo: "game.jpg",
    untested: true,
    alt: "Game card: playing Hollow Garden on Steam, over a photo of a foggy forest",
  },
  {
    id: "alert",
    name: "Alerts",
    caption: "Anything you send from the command line.",
    label: "Alert",
    main: "Build failed",
    sub: "main · 3 tests red",
    size: 13,
    c1: "110 20 20",
    c2: "28 6 8",
    c3: "255 96 72",
    alt: "Alert card: Build failed, main, 3 tests red",
  },
  {
    id: "daily",
    name: "Daily picture",
    caption: "A different picture each day.",
    label: "Mon 30 Nov",
    main: "Monday",
    size: 17,
    c1: "150 70 40",
    c2: "40 16 40",
    c3: "255 200 87",
    photo: "daily.jpg",
    alt: "Daily picture card: Monday, 30 November, over a photo of green hills under a blue sky",
  },
]

export const cardById = Object.fromEntries(cards.map((card) => [card.id, card])) as Record<CardId, Card>

export type ThemeId = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I"

export const themes: { id: ThemeId; name: string; look: string }[] = [
  { id: "A", name: "Poster", look: "a soft colour wash, a label pill and heavy white type" },
  { id: "B", name: "Split", look: "a square picture tile on the left and the numbers on the right" },
  { id: "C", name: "Pixel", look: "a coloured header bar, a double border and hard-edged type" },
  { id: "D", name: "Terminal", look: "green monospace on black with a prompt, a cursor and scanlines" },
  { id: "E", name: "Big type", look: "one flat colour and a very large condensed number in black" },
  { id: "F", name: "Glass", look: "a frosted rounded panel over a blurred colour backdrop" },
  { id: "G", name: "E-ink", look: "black serif type on paper with a dithered picture tile" },
  { id: "H", name: "Neon", look: "a glowing outline frame and glowing type on a dark grid" },
  { id: "I", name: "Canvas", look: "this site's look: a pale panel, a white card and dark type" },
]

export const requirements = [
  { name: "Windows", value: "10 or 11" },
  { name: "Python", value: "3.12 or newer" },
  { name: "Connection", value: "USB cable" },
  { name: "YUNZII web configurator", value: "Tab closed" },
]

export type Step = { label: string; command: string }

export const installSteps: Step[] = [
  { label: "Clone the repository", command: "git clone https://github.com/syauqi/yunzii-b75-lcd" },
  { label: "Go into the folder", command: "cd yunzii-b75-lcd" },
  { label: "Create a virtual environment", command: "py -3.12 -m venv .venv" },
  { label: "Install the dependencies", command: ".venv\\Scripts\\python -m pip install -r requirements.txt" },
  { label: "Find the keyboard, read-only", command: ".venv\\Scripts\\python -m b75lcd info" },
  { label: "Render the cards to PNG, nothing sent", command: ".venv\\Scripts\\python -m b75lcd preview" },
  { label: "Start it and open the control panel", command: ".venv\\Scripts\\python -m b75lcd panel --open" },
]

export const limits = [
  { name: "One keyboard tested", text: "A single B75 PRO MAX, USB ID 28E9:31C8." },
  { name: "Flash wear is unknown", text: "Every picture upload is a flash write, so uploads stop at 200 a day." },
  { name: "Two cards are untested", text: "The WhatsApp and Steam cards." },
  { name: "Windows only", text: "The protocol notes are in PROTOCOL.md for anyone porting it." },
  { name: "Wired only", text: "The screen channel does not exist over 2.4G or Bluetooth." },
  { name: "Public data endpoints", text: "Weather, prices, prayer times and scores come from free APIs that can change." },
]

export const safety = [
  {
    name: "Three opcodes on an allow-list",
    text: "Only 0x40, 0x41 and 0x42 are ever sent.",
  },
  {
    name: "Bootloader opcodes are blocked",
    text: "0xB0 to 0xB7 are refused in the one function that writes to the device.",
  },
  {
    name: "Firmware and keymap stay untouched",
    text: "It never flashes firmware and never touches the keymap.",
  },
  {
    name: "Dry-run by default",
    text: "Nothing is sent to the keyboard until you add --write.",
  },
  {
    name: "A daily cap on uploads",
    text: "The flash endurance is unknown, so uploads stop at 200 a day.",
  },
]

export const priority = [
  { name: "A pinned card", cards: [] as CardId[] },
  { name: "Alerts, WhatsApp and Claude Code", cards: ["alert", "whatsapp", "claude"] as CardId[] },
  { name: "The card you picked with a hotkey", cards: [] as CardId[] },
  { name: "Music or a running game", cards: ["music", "game"] as CardId[] },
  { name: "Rotation, every 30 s", cards: ["weather", "crypto", "prayer", "football", "daily"] as CardId[] },
]

export const hotkeys = [
  { key: "→", name: "Right arrow", action: "Next card" },
  { key: "←", name: "Left arrow", action: "Previous card" },
  { key: "↓", name: "Down arrow", action: "Pin the card" },
  { key: "↑", name: "Up arrow", action: "Pictures, GIF page or clock" },
]

export type Faq = { id: string; question: string; answer: string }

export const faqs: Faq[] = [
  {
    id: "panel",
    question: "Do I need the terminal after the install?",
    answer:
      "No. The control panel at http://127.0.0.1:7575 shows what is on the keyboard and lets you choose cards, switch themes, send alerts and GIFs, and change the settings. It can start when you log in.",
  },
  {
    id: "studio",
    question: "Can I try it without installing anything?",
    answer:
      "Partly. The studio page on this site sends pictures, text cards and GIFs to the keyboard and sets its clock, from Chrome or Edge with nothing to install. The live cards need the Python tool on Windows.",
  },
  {
    id: "wireless",
    question: "Does it work when the keyboard is wireless?",
    answer:
      "No. The screen channel only exists on the USB cable, so the keyboard has to stay plugged in. Over 2.4G or Bluetooth the keyboard does not expose it.",
  },
  {
    id: "damage",
    question: "Will it damage my keyboard?",
    answer:
      "The risky operations are blocked: it refuses bootloader and firmware opcodes and never flashes firmware or touches the keymap. Flash wear from picture uploads is unknown, so uploads are capped at 200 a day and deck mode avoids most of them.",
  },
  {
    id: "keyboards",
    question: "Which keyboards work?",
    answer:
      "The live cards are tested on the B75 PRO MAX. The studio connects to every YUNZII keyboard with a screen that YUNZII's own web app knows: the B75 PRO MAX, which is tested, the AL80, which other open source tools drive with the same commands, and nine more that nobody has tried with it yet.",
  },
  {
    id: "gif",
    question: "How do I put a GIF on my YUNZII keyboard's screen?",
    answer:
      "Open the studio on this site in Chrome or Edge, plug the keyboard in by cable and click Connect keyboard. On the Animation tab, choose a GIF: the studio fits it to the screen and sends it to the keyboard's GIF page. You do not need the YUNZII app.",
  },
  {
    id: "app",
    question: "Does it need the YUNZII app?",
    answer:
      "No. It talks to the keyboard directly. Close the YUNZII web configurator tab while it runs, because only one program at a time can hold the interface.",
  },
  {
    id: "data",
    question: "Does the tool send my data anywhere?",
    answer:
      "No. There is no account and no telemetry. It only fetches weather, prices, prayer times and scores from public APIs. WhatsApp text is read locally and only drawn on the keyboard.",
  },
  {
    id: "custom",
    question: "Can I make my own card or theme?",
    answer:
      "Yes. A card is a small Python function that returns a Spec. A theme is a function that draws a 160x96 image with Pillow.",
  },
  {
    id: "platforms",
    question: "Does the tool run on macOS or Linux?",
    answer:
      "The tool is Windows only for now. The studio page needs only Chrome or Edge, though it has been tried on Windows alone. The protocol notes are in PROTOCOL.md for anyone who wants to port the tool.",
  },
]
