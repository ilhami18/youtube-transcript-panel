# Transcript Panel for YouTube

A lightweight Manifest V3 Chrome extension that adds a Shadow DOM transcript panel directly inside the YouTube video player.

## Features
- **Player Integration:** Adds a `SUB` button inside `#movie_player .ytp-right-controls` without polluting the rest of the page.
- **Shadow DOM Isolation:** Renders the floating panel inside an open Shadow DOM host so styles stay isolated across tabs and SPA navigations.
- **Language Switcher:** Reads available `captionTracks` via a `MAIN`-world bridge (`page-bridge.js`) and remembers your preferred language in `localStorage`.
- **Instant Search:** Filters lines live, highlights matches, shows match counts, and supports `Esc` / clear controls.
- **Export & Copy:** Copies transcript lines to the clipboard or exports them as `.TXT` and `.SRT` files using the `Blob` API.
- **Live Sync:** Highlights the active line as the video plays, auto-scrolls with a `Takip` toggle, and seeks to the clicked timestamp.

## Project Structure
- `manifest.json` — Extension metadata, icons, and `MAIN` / isolated content script definitions.
- `page-bridge.js` — Bridges `captionTracks` from the YouTube player response in the `MAIN` world.
- `content.js` — Builds the Shadow DOM panel, handles search/export/sync, and manages player button injection.
- `icons/` — `16x16`, `48x48`, and `128x128` PNG assets.

## Local Installation (Unpacked)
1. Download or clone this repository.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the folder containing `manifest.json`.
4. Open any YouTube video with captions and click **SUB**.

## Privacy & Disclaimer
- Runs client-side; no external backend or telemetry.
- Not affiliated with, endorsed by, or an official product of YouTube or Google LLC.
