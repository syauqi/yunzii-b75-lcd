# yunzii-b75-lcd

Put live information on the small screen of a YUNZII B75 PRO MAX keyboard: the song that is playing, the weather, a price, a message, whatever you want to glance at without leaving what you are doing.

It is a Python program for Windows. It talks to the keyboard over the USB cable and draws 160x96 cards on the built-in screen. The YUNZII app is not involved.

[![Tests](https://github.com/syauqi/yunzii-b75-lcd/actions/workflows/tests.yml/badge.svg)](https://github.com/syauqi/yunzii-b75-lcd/actions/workflows/tests.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-2f5bd8)](LICENSE)
![Windows 10 and 11](https://img.shields.io/badge/Windows-10%20%7C%2011-4b5563)
![Python 3.12+](https://img.shields.io/badge/Python-3.12%2B-4b5563)

![The keyboard's top-right corner with its screen showing a now playing card, above the hotkeys and the seven cards stored on the keyboard](docs/readme/hero.png)

[Website](https://syauqi.github.io/yunzii-b75-lcd/) · [Studio, no install](https://syauqi.github.io/yunzii-b75-lcd/studio/) · [Install](#install) · [Control panel](#control-panel) · [How it works](#how-it-works) · [Protocol notes](PROTOCOL.md)

> [!TIP]
> **New: the Studio.** Send GIFs, pictures and text cards to a YUNZII keyboard's screen straight from Chrome or Edge, with nothing to install. It works with the B75 PRO MAX and connects to the AL80 and the other YUNZII keyboards with a screen. **[Open the studio](https://syauqi.github.io/yunzii-b75-lcd/studio/)**

This is an unofficial project. It is not affiliated with or endorsed by YUNZII.

## What it shows

![Ten sample cards: now playing, weather, Bitcoin price, prayer time, football fixture, Claude Code status, WhatsApp message, daily picture, Steam game and alert](docs/readme/cards.png)

| Card | Where the data comes from |
|---|---|
| Now playing | Windows media controls, so Spotify, YouTube in a browser and most players work, with cover art |
| Weather | Open-Meteo, for the coordinates in your config |
| Crypto price | CoinGecko, any coin and currency, with a 24 hour line |
| Next prayer | Aladhan, for your coordinates |
| Football | ESPN public scoreboard: next match, live score, full time |
| Claude Code | A hook writes "Needs input" or "Done" when a long turn ends |
| WhatsApp | Windows' own notification store, filtered to one contact you name. Works with the WhatsApp app and with WhatsApp Web in a browser |
| Steam | The game that is running, with its banner from the local Steam cache |
| Alert | Anything you send from the command line |
| Daily picture | One image a day from your `art/` folder |

Alerts, WhatsApp and Claude Code take over the screen when they fire. Music and a running game come next. When nothing is happening, the screen rotates through the cards listed in your config.

## How it works

![The daemon's log with uploads and toggles, the cost of an upload next to a toggle, the five priority layers, and where each card's data comes from](docs/readme/how.png)

The keyboard exposes a vendor HID interface (usage page `0xFF60`). Three opcodes drive the screen: `0x40` announces a command, `0x41` carries data and `0x42` finishes it. A picture is 30,720 bytes of RGB565 and takes about 1.5 seconds to send. [PROTOCOL.md](PROTOCOL.md) has the details and says which parts were measured on the device.

Uploading a picture writes to flash inside the display module, and nobody outside YUNZII knows how many writes that flash survives. So the program avoids uploads where it can. The keyboard keeps a list of pictures and can step through it with one command that uploads nothing. Each card gets a slot in that list, and rotating, flipping with the hotkeys and coming back from an alert are all steps through it. A card is uploaded again only when its content has changed, with a daily cap on top.

When several cards want the screen, the highest layer wins: a pinned card, then alerts, WhatsApp and Claude Code, then a card you picked with a hotkey, then music or a game, then the rotation.

## Themes

There are nine themes, and each one can draw every card. Canvas (I) is a light theme in the style of the project site. The sheet below is the real output of the renderer, enlarged three times.

![The now playing card drawn in nine themes: Poster, Split, Pixel, Terminal, Big type, Glass, E-ink, Neon and Canvas](docs/themes.png)

Card text uses Segoe UI and the other fonts that ship with Windows. If Font Awesome 6 Free is installed for your user, the cards get icons. Without it they get a coloured dot.

## Requirements

- YUNZII B75 PRO MAX connected with the USB cable. The screen cannot be reached over 2.4G or Bluetooth.
- Windows 10 or 11.
- Python 3.12 or newer.
- The YUNZII web configurator closed. Only one program can hold the screen interface at a time.

## Install

```powershell
git clone https://github.com/syauqi/yunzii-b75-lcd
cd yunzii-b75-lcd
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
```

Check that the keyboard is found. This only reads:

```powershell
.venv\Scripts\python -m b75lcd info
```

Render the cards to PNG files without sending anything, to see what you would get:

```powershell
.venv\Scripts\python -m b75lcd preview
```

The first run creates `config.json` from `config.example.json`. Set your city, coin and team there, or in the control panel's Advanced section.

## Run it

```powershell
.venv\Scripts\python -m b75lcd --write daemon
```

Every command is a dry run unless you add `--write`. Without it the daemon only logs what it would do and saves a preview image.

The first start deletes the pictures stored on the keyboard, because it needs to know what is in each slot. Your GIF is left alone.

| Command | What it does |
|---|---|
| `info` | Lists the screen interface. Read only. |
| `preview` | Renders every card that has data to `state/`. |
| `daemon` | Keeps the screen updated. |
| `stop` | Stops a daemon that was started without a window. |
| `panel` | Opens the control panel on http://127.0.0.1:7575 and starts the daemon. |
| `alert "text" --ttl 300` | Shows an alert card for five minutes. |
| `time` | Sets the clock on the keyboard's own home page. |
| `page home` / `page gif` | Switches the keyboard's page. |
| `image file.png` | Uploads one picture. |
| `gif file.gif --frames 40` | Uploads an animation to the keyboard's GIF page (flash write; dry run without `--write`). |

To start it at login, put a shortcut in the Startup folder (`Win+R`, `shell:startup`) that runs `.venv\Scripts\pythonw.exe -m b75lcd panel` with the project folder as its working directory. That starts the control panel below, and the panel starts the daemon. To run the daemon alone, use `-m b75lcd --write daemon` instead. The log goes to `state/daemon.log`.

## Control panel

```powershell
.venv\Scripts\python -m b75lcd panel --open
```

![The control panel: the card on screen with buttons to step through, pin or switch pages, a grid of every card, the nine themes, and panels for alerts, the rotation, the GIF page, card pictures and the daemon log](docs/readme/panel.png)

The panel is a page on http://127.0.0.1:7575 for everything you would otherwise do in a terminal or in `config.json`:

- see the card on screen and the cards stored on the keyboard, drawn by the real renderer
- choose which card the keyboard shows, pin it, step through cards, or switch to the GIF page or the clock
- pick a theme with every theme previewed on the card that is showing
- send an animation to the keyboard's GIF page, with the frame count, speed and flash cost shown first
- turn rotation cards on and off and set how long each one stays
- send an alert or clear them
- put your own picture behind a card
- start, stop or restart the daemon, and read its log
- change the rest of `config.json` under Advanced: location, coin, team, WhatsApp, upload limits and a theme per card

It starts the daemon if it is not running (`--no-daemon` turns that off). Changing the theme re-sends each stored card once, and the panel tells you how many uploads that costs before it does it.

The panel only listens on 127.0.0.1. Every API call needs a token that is written into the page when it is served, and requests from other sites or other host names are refused, so a web page you visit cannot drive the keyboard.

The built page is in `b75lcd/web`, so you do not need Node to run it. To change it, edit `panel/` and run `npm --prefix panel install` and `npm --prefix panel run build`.

## Studio, no install

[The studio](https://syauqi.github.io/yunzii-b75-lcd/studio/) is a page on the website that talks to a YUNZII keyboard straight from Chrome or Edge through WebHID. It sends a GIF to the GIF page, sends a picture or a text card to the picture page, switches pages and sets the clock. Text cards come in four styles (Poster, Sign, Status, Light) with six templates to start from. Nothing is installed, and the files you pick are resized in the browser tab and sent from there to the keyboard.

It connects to every YUNZII keyboard with a screen that YUNZII's own web app knows, and draws at that keyboard's screen size. The list of USB IDs and sizes comes from [snokatt/yunlcd](https://codeberg.org/snokatt/yunlcd), which took it from the web app.

| Keyboard | USB ID | Screen | Status |
|---|---|---|---|
| YUNZII B75 PRO MAX | `28E9:31C8` | 160 × 96 | Tested with the studio and the Python tool |
| YUNZII AL80 | `28E9:30AF` | 96 × 160 | Same commands work in other open source tools; not tried with the studio |
| Nine more, names not known yet | `3101`, `31AA`, `3191`, `0920`, `3192`, `31BC`, `31CD`, `31B4`, `31CF` | 160 × 96, 160 × 80, 128 × 128 or 240 × 135 | Untested: the studio asks before it uses one |

If your keyboard connects and works, [open an issue](https://github.com/syauqi/yunzii-b75-lcd/issues/new) with its name and USB ID so the list can show it.

It builds its reports with [`site/src/lib/b75/protocol.ts`](site/src/lib/b75/protocol.ts), a port of `protocol.py` with the same opcode allow-list and bootloader block. CI checks it byte for byte against the Python code before every deploy (`node scripts/protocol.test.ts` in `site/`).

Close the YUNZII web configurator and run `python -m b75lcd stop` before you connect, so only one program writes to the screen. Afterwards, start b75lcd again and press **Resync** in its control panel: pictures sent from the studio are stored on the keyboard without b75lcd knowing, and the resync puts its record back in step. Live cards still need the Python tool.

## Hotkeys

| Keys | Action |
|---|---|
| `Ctrl+Alt+Right` | Next card |
| `Ctrl+Alt+Left` | Previous card |
| `Ctrl+Alt+Down` | Pin the current card, press again to unpin |
| `Ctrl+Alt+Up` | Switch the keyboard between your pictures, its GIF page and its clock |

Picking a card by hand dismisses whatever alert was on screen. A new alert still interrupts.

## Configuration

`config.json` is yours and is not tracked by git.

| Key | Meaning |
|---|---|
| `theme` | A letter from A to I, or a map such as `{"default": "A", "claude": "E"}` |
| `location` | Name, latitude and longitude for weather and prayer times |
| `crypto` | CoinGecko coin id, the symbol to print, and the currency |
| `whatsapp.sender` | Contact name as it appears in the notification. Leave empty to turn the card off. |
| `rotation` | Cards to cycle through when nothing else is showing |
| `rotate_seconds` | How long each rotation card stays |
| `refresh_minutes` | How often a rotation card may be uploaded again |
| `push.daily_cap` | Most uploads per day |
| `football` | ESPN league code and team id |
| `backgrounds` | Optional picture behind a card, for example `{"rain": "art/rain.png"}` |
| `ics` | Path or URL of a calendar feed. Recurring events are skipped. |

## Safety

- The program sends three opcodes and refuses everything else. The bootloader and firmware opcodes `0xB0` to `0xB7` are blocked a second time inside the only function that writes to the device.
- It never flashes firmware and never touches the keymap, lighting or macros.
- Nothing is sent unless you pass `--write`.
- Uploads are capped per day (200 by default), with the last few reserved for alerts.

You use this at your own risk. It worked on my keyboard. I cannot promise it will on yours.

## What is not tested

- One keyboard only: a B75 PRO MAX with USB ID `28E9:31C8`.
- The WhatsApp and Steam cards have never seen real data. The live score path of the football card has not been through a real match.
- What the keyboard shows after the last picture in its list is deleted is a guess. If the guess is wrong you see the wrong card until the next upload.
- Nobody has run it for weeks yet.
- The data comes from free public endpoints. They can change or rate limit. When that happens the card keeps its last value.

## Adding a card or a theme

A card is a function in `b75lcd/providers.py` that returns a `Spec` (label, main text, second line, accent colour, optional image) or `None` when it has nothing to show. Add it to `PROVIDERS` and to `rotation` in your config.

A theme is a function in `b75lcd/themes.py` that takes a `Spec` and returns a 160x96 Pillow image. Add it to `THEMES`. `python design_lab/lab.py` renders every card in every theme so you can compare them.

The pictures in this README come from two scripts. `tools/export_demo.py` renders the theme sheet with the real renderer. `tools/export_readme_art.py` captures the other pictures from pages on the website, so build and serve the site first (the script's docstring has the commands).

## Claude Code status

Add this to the `hooks` section of `~/.claude/settings.json`, once each under `UserPromptSubmit`, `Notification` and `Stop`, with your own path:

```json
{
  "hooks": [
    {
      "type": "command",
      "command": "\"C:/path/to/yunzii-b75-lcd/.venv/Scripts/python.exe\" \"C:/path/to/yunzii-b75-lcd/hooks/claude_status.py\"",
      "timeout": 5,
      "async": true
    }
  ]
}
```

## FAQ

**Does it work over 2.4G or Bluetooth?**
No. The screen interface only exists on the USB cable.

**Can it damage the keyboard?**
The opcodes that could are blocked, and it never writes firmware. The open question is flash wear from picture uploads, which is why uploads are capped and most card changes do not upload anything.

**Which keyboards does it support?**
The Python tool and its live cards are tested on the B75 PRO MAX only. Other YUNZII boards with a screen, such as the AL80, use the same protocol family, so the tool may work after changing the product ID and screen size in `b75lcd/protocol.py`. That is untested. [The studio](https://syauqi.github.io/yunzii-b75-lcd/studio/) already connects to all of them; see [Studio, no install](#studio-no-install).

**How do I put a GIF on my YUNZII keyboard's screen?**
Open [the studio](https://syauqi.github.io/yunzii-b75-lcd/studio/) in Chrome or Edge, plug the keyboard in by cable, click Connect keyboard and choose a GIF on the Animation tab. It fits the GIF to the screen and sends it to the keyboard's GIF page. The YUNZII app is not needed.

**Do I need the YUNZII software?**
No. Close the web configurator while this runs, because both want the same interface.

**Does it send my data anywhere?**
There is no account and no telemetry. It asks public APIs for weather, a price, prayer times and scores. WhatsApp text is read from your own PC and drawn on the keyboard, nowhere else.

**Does it run on macOS or Linux?**
Not yet. Media detection, hotkeys and notifications use Windows APIs. The protocol part is plain HID and is written up in PROTOCOL.md for anyone who wants to port it.

**The screen shows the wrong card.**
Pressing the picture key on the keyboard yourself moves its list without the program knowing. It corrects itself at the next upload, or restart the daemon.

## Credits

The protocol work started from two projects on the YUNZII AL80:

- [snackdriven/al80-lcd](https://github.com/snackdriven/al80-lcd), a detailed reverse-engineering log
- [snokatt/yunlcd](https://codeberg.org/snokatt/yunlcd), a Python CLI and a short protocol description

The sample photos on the cards come from Wikimedia Commons and are CC0 or public domain. Authors and links are in [docs/photos/CREDITS.md](docs/photos/CREDITS.md).

## License

[MIT](LICENSE)
