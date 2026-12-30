# crashpad

A Dynamic-Island-style scratchpad on the edge of your screen (Windows 11).
Hover over the island for 350 ms, push the mouse past the screen edge beside it, or press **Alt+C**.
The first launch opens a short walkthrough. Skipping or finishing it leaves a compact
**Replay tutorial** button at the top of **Settings** (Ctrl+7).
Under **Behaviour**, adjust the hover delay or turn hover and edge slams on or off independently.
Hover works on visible dock styles and leaves keyboard focus in your current app until you click.

https://github.com/user-attachments/assets/e22d0080-0d78-4f9a-8841-2797568855d6

- **Clipboard**: a real clipboard manager. It keeps text, images and files across restarts, has pinned clips,
  and clicking a clip pastes it straight into the window you were in. Copies from password managers are skipped.
  Right-click a text clip → Transform… for UPPER/lower/Title case, trim, join lines, strip formatting, pretty or
  minified JSON, and URL / Base64 encode or decode. Right-click an image clip → Copy text (offline Windows OCR).
  Star a clip with Ctrl+P and use Favourites to find it later. Existing pinned clips appear here too.
  Right-click → Name favourite to add a name or #tags, searchable in Clipboard and Ctrl+K.
  With the pipette active, scroll up for a magnifier (3×, 5×, 9× or 15×), scroll down to zoom out,
  click to copy the centre pixel's hex or press Esc to cancel.
- **Notes**: a folder of markdown notes with a live editor. Type `[] ` for a checkbox, `- ` for bullets,
  `1. ` for a numbered list, and `# ` for a heading. Draw sketches with a pen. The sidebar lists every note, with pinned ones on top.
- **Shots**: your screenshots folder as big previews in a grid (scroll down) or a row (scroll across).
  Click to copy the image, right-click to copy its full path, or drag the file into another app.
  Space or Shift+right-click opens Quick Look. Drop or paste a photo to add it.
  Press P or choose ⋯ → Pin on top to float a screenshot above other windows. Drag it to move,
  resize from the edges, right-click to copy its path and close it with × or Esc.
  Choose **Edit** (M) to crop, rotate, draw, highlight, place labels, add arrows or cover areas with solid blocks.
  Drag to keep a crop, then undo or redo to refine it. Copy the result or save a new “(marked)” PNG.
  The original stays intact. The ⋯ menu also offers offline text recognition.
- **Calculator** (Ctrl+8) supports typed expressions and keypad input. Use parentheses, powers (`^`), and
  remainders (`mod` or `%`). Press Enter or = to calculate. Select a history entry to edit it, or insert
  the last result with Ans. The last 12 calculations stay in memory until you clear them or quit.
- **Downloads** (Ctrl+9) lists up to 100 recent files directly in your Windows Downloads folder by creation
  time. It skips hidden files, subfolders and common partial downloads. Search by name, click to reveal in
  Explorer, drag out, copy a file, or use + to park it on the Shelf. Reopen the tab or refresh to check for new files.
- **Reminders**: type it how you'd say it ("call mom in 10 minutes", "dentist friday 3pm"). When one is due, the
  island shows an alert with Done / Snooze.
- **Shelf**: shake a file or folder you're dragging (three quick changes of direction) and the island pops open.
  The gesture requires a visible Windows drag preview. Drop files there to park them, then drag
  them out into any app later, copy them, or zip them (the zip lands in Downloads).
  Choose **Convert** or press C to save new PNG, JPEG, WebP or BMP copies to Downloads and put them
  on the Shelf. Convert the first page of a PDF or all pages (up to 100 per PDF). Select images to make
  one PDF in Shelf order. JPEG and PDF flatten transparency onto white. Animated images use the first frame.
- **Pomodoro** lives at the top of Live (Ctrl+6). Enter an optional task and choose **Start focus**,
  or press Ctrl+K and type `focus Write report`. The gear sets the durations and chime before starting.
  By default, focus for 25 minutes, then take an automatic 5-minute break. Every fourth break lasts 15 minutes.
  Pause or resume either phase. Choose **Start focus** when ready for the next round, including during a
  break to skip the rest of it. The × on the Pomodoro card ends the cycle. The timer survives restarts.
- **Live** also has media controls, countdown timers ("tea 10 min"), CPU, memory, GPU, disk, network and
  battery stats, speaker and mic controls, PC specs and upcoming reminders. When collapsed, the pill
  shows Pomodoro progress, a running timer, the music playing, or a reminder coming up
  within the hour, and briefly the volume when it changes or the battery when you plug in or unplug.
- **Settings**:
  - Theme presets.
  - Opaque, translucent, frosted or liquid-glass materials.
  - Dock styles: pill, notch, fade, line, dot or invisible, on any edge or corner.
  - Settings → Dock → Display moves the island to one monitor and remembers its edge, position and gap.
    If that display disconnects, the island uses the primary display until it reconnects.
  - Animation styles and your hotkey.

**Ctrl+K** opens a command palette that searches notes, clips, screenshots, reminders and the shelf at once, and
runs commands: `= 12*7` (calculator, Enter copies), `timer 10m tea`, `remind me to call mum tomorrow 5pm`,
`new note`, snip, pick a colour, switch tabs. Anything else goes to your Inbox note.
**Alt+Shift+C** (configurable, or off) is quick capture from anywhere: a one-line bar grows out of the island;
type and press Enter to add it to Inbox.md, or start with "remind" / "timer".

Press ⤢ (or F11) to pop the panel out into a big floating window you can drag and resize. The pin button
(Ctrl+Shift+P) keeps the docked panel open until you close it yourself. Right-click clips, notes, reminders
and shelf items for a menu. On screenshots, use ⋯ or Shift+F10 for the menu. Settings → "Open to" can be a fixed
tab or the last one used.
Left and right docks get a vertical layout.

**Launch at login** is in Settings → Startup. If you moved the executable or have an older startup entry,
switch it off and back on to register the current path.

## Install

Get it from the [Microsoft Store](https://apps.microsoft.com/store/detail/9N7MR0H88LM0?cid=DevShareMCLPCS):

```sh
winget install --id 9N7MR0H88LM0 --source msstore --exact
```

## Run

```sh
cargo run --release
```

Needs Rust and the WebView2 runtime (preinstalled on Windows 11). `target/release/crashpad.exe` is the whole app.
Config: `%APPDATA%\com.crashpad.app\config.json`. Notes: `Documents\crashpad\*.md`.
Clipboard history and reminders: `%APPDATA%\com.crashpad.app\`.

## Keys

| Key | Where | Does |
|---|---|---|
| Alt+C | anywhere | open and focus / close (configurable) |
| Alt+Shift+C | anywhere | quick capture bar (configurable) |
| Ctrl+K | panel | command palette |
| Esc | panel | close and hand focus back |
| Ctrl+1…6, Ctrl+Tab | panel | Clipboard through Live, cycle through all tabs |
| Ctrl+7, Ctrl+8, Ctrl+9 | panel | Settings, Calculator, Downloads |
| F11 | panel | pop out / dock back |
| Ctrl+Shift+P | docked panel | pin open / unpin |
| type, ↑↓, Enter, Shift+Enter, Ctrl+P, Ctrl+T, Shift+Del | Clipboard | search, pick, paste, copy only, favourite, transform, delete |
| Ctrl+N, Ctrl+Shift+L / 8 / 7, Ctrl+Shift+D, Ctrl+B/I/U | Notes | new note, checklist / bullets / numbers, draw, format |
| arrows, Enter, Space, P, M, T, O, R, S, Ctrl+V | Shots | pick, copy, Quick Look, pin on top, edit, copy text, open, reveal, snip, save pasted image |
| P H A R B T C, 1–6 | Photo editor | pen, highlighter, arrow, outline, solid block, text, crop, colour |
| Ctrl+Z/Y, Ctrl+C, Ctrl+S, Esc | Photo editor | undo/redo, copy, save copy, close |
| type, Enter, Space, S, Delete | Reminders | add, edit, done, snooze 10 min, delete |
| arrows, Space, Ctrl+A, Ctrl+C, C, Z, Enter, R, Delete | Shelf | select, toggle, select all, copy, convert, zip, open, reveal, remove |
| digits/type, Enter, ↑↓, Space, Delete, M | Live | new timer, pause/resume, remove, mute |

Frosted and liquid glass work by capturing what's behind the panel, so while they're on crashpad hides itself from
screenshots and screen shares. Opaque and translucent don't do this.
