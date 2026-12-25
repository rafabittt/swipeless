# Swipeless: organize your iPhone Home Screen on a Mac

Swipeless is a free, open-source Mac app to organize your iPhone Home Screen. See every page side
by side, rearrange your iPhone apps by hand or automatically (by color, A–Z or usage), see how many
swipes you save, and send the new layout to the phone over USB when you are ready.

Needs a Mac with Apple silicon (M1 or later) and a USB data cable. No account, and nothing to
install on the iPhone.

![Swipeless with the demo iPhone](docs/screenshot.png)

**Website:** [rafabitt.com.br/swipeless/en](https://rafabitt.com.br/swipeless/en/) · [More free apps](https://rafabitt.com.br/)

> The interface is in Brazilian Portuguese for now. [Leia em português](README.pt-BR.md).

## Download

Get the `.dmg` from [Releases](https://github.com/rafabittt/swipeless/releases/latest), open it and drag **Swipeless** to Applications.
Requires a Mac with Apple silicon (M1 or later).

The app is signed with a Developer ID and notarized, so it opens normally. The first time, macOS
only asks if you want to open an app downloaded from the internet: click **Open**.

To sync real usage, turn on **Swipeless** in **System Settings → Privacy & Security → Full Disk
Access**, then quit and reopen it.

## Run from source

Try it with the demo iPhone (Python 3.10+, no dependencies):

```bash
python3 server.py
```

It opens `http://127.0.0.1:5178` with a messy demo Home Screen and 30 days of simulated usage.

With your own iPhone (USB data cable, then tap **Trust** on the phone):

```bash
uv run --with pymobiledevice3 python server.py
```

Click **Ler iPhone** (read iPhone). Nothing changes on the phone until you click
**Aplicar no iPhone** (apply), and the current layout is backed up first to
`~/.swipeless/backups/`.

## What it does

- **Drag and drop** apps, folders and widgets between pages, the Dock and the app bank,
  a holding area for things that don't have a place yet. Lasso to select many, right-click
  for menus, undo and redo with ⌘Z / ⇧⌘Z.
- **Real icons** read from your iPhone. Demo icons come from the public App Store lookup.
- **Quick arrangements**: A–Z, by color, take everything out of
  folders, and bring every App Library–only app to the Home Screen.
- **Optimize by usage**: keep your pages and only reorder them, or move anything anywhere.
  The most used apps go where your thumb reaches.
- **Swipe estimate**: how many swipes the first layout cost compared with the current one.
- **Real usage**: reads, on the Mac, the Screen Time data the iPhone syncs (last 30 days).
  Only opens from the Home Screen count, since those are the ones that cost swipes.
  Needs *Share Across Devices* on the iPhone and Full Disk Access for the app that runs
  Swipeless (for example Terminal, with `sh ~/.swipeless/run.sh`). You can also import a JSON.
- **Text requests** ("most used on page 1") and a local **HTTP API for AI
  agents** such as Claude Code or Codex: an agent rewrites the draft, you see it live and decide
  whether to apply. See [AGENTS.md](AGENTS.md).
- **Mac Dock** (new): the *Dock do Mac* tab shows your Mac's Dock and lets you sort its apps
  by color (rainbow), most used first, A–Z or reversed, or drag them by hand. *Aplicar no Dock*
  saves a backup first and only reorders apps: Finder, folders, Trash and recent apps stay
  where they are. *Voltar o Dock à ordem anterior* undoes the last change. "Most used" comes
  from Screen Time on the Mac when Swipeless has Full Disk Access, otherwise from Spotlight's
  open counts. In demo mode (`python3 server.py` without pymobiledevice3) the tab shows a
  made-up Dock with simulated usage, and *Aplicar no Dock* and undo are turned off.
- **Any grid**: columns, rows, Dock and folder sizes come from the device itself, so the
  iPhone Duo works closed or open. The device frames follow Xcode's device profiles.

## How it works

- `device.py` talks to SpringBoard over USB through the lockdown service
  `com.apple.springboardservices` (`getIconState`, `setIconState`, `getIconPNGData`,
  `getHomeScreenIconMetrics`) using [pymobiledevice3](https://github.com/doronz88/pymobiledevice3).
  Without it the app runs in demo mode.
- `usage.py` reads the Screen Time events that the iPhone syncs to the Mac. Read only.
- `server.py` is a standard-library HTTP server with the draft API and layout validation.
- `app.py` runs the same server inside a native window (pywebview). `scripts/build-mac.sh`
  packages it with PyInstaller into `Swipeless.app` and a `.dmg`; it only needs
  [uv](https://docs.astral.sh/uv/).
- `web/` is plain HTML, CSS and ES modules with no build step. `engine.js` holds the layout
  rules, arrangements, optimizer and swipe model; `app.js` the interface.

## Privacy and safety

- Everything runs on your Mac at `127.0.0.1`. Your apps, layout and usage never leave it.
  The only outside requests are the App Store lookup for the demo apps' icons and, in the Mac app,
  the check for a new version on GitHub (`releases/latest`, at launch and every few hours).
- **Updates (Mac app):** when a new version is out, a banner offers "Atualizar e reiniciar". It downloads
  the `.dmg` from GitHub Releases, checks its SHA-256 against the one GitHub publishes, checks the
  signature, bundle id and version, swaps the app in place and reopens it. If the app's folder is not
  writable or any check fails, nothing is replaced and the release page opens in the browser.
- The server refuses requests coming from other websites open in your browser.
- Every apply saves a backup of the Home Screen layout first (where your apps are, not their data).
  To restore one, with the iPhone connected (in the Mac app, use port `5188` instead of `5178`):

  ```bash
  curl -s http://127.0.0.1:5178/api/backups
  curl -s -X POST http://127.0.0.1:5178/api/restore -H 'Content-Type: application/json' -d '{"name": "2026-12-08_18-42-39.plist"}'
  ```

## Known limits

- Tested on one iPhone 17 Pro with iOS 27.2.1: read, apply and restore. Made on macOS.
- iOS packs icons in reading order, so gaps between apps are not kept.
- When a layout is written, iOS adds every app that was only in the App Library to the end of
  the Home Screen. Swipeless lists them after applying.
- Removing an app from the Home Screen is not possible over USB. The service only reads and
  writes the whole layout, and iOS puts back any app that is missing.
- iPhone Duo support is untested on real hardware. In the demo, the Duo grid is estimated from
  the screen size.
- The Screen Time format is private and may change with macOS or iOS updates.

## Contributing

Issues and pull requests are welcome, especially an English translation of the interface and
tests on iPad and iPhone Duo.

## License

[MIT](LICENSE). Not affiliated with Apple. iPhone is a trademark of Apple Inc.
