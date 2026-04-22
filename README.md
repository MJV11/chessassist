# Chess Assistant — Chrome Extension

A Chrome extension that integrates with chess.com to provide real-time Stockfish evaluation, opening identification, and book move suggestions in a sleek sidebar panel.

## Features

- **Stockfish 18 Evaluation** — Real-time position analysis powered by Stockfish 18 (lite WASM build running locally in your browser). Shows multi-line PV analysis (top 3 lines) with a visual advantage bar.
- **Opening Identification** — Automatically identifies the current opening by ECO code from a database of 150+ named openings and variations.
- **Book Move Suggestions** — Shows canonical next moves from the opening book with the resulting opening name, so you can see where each continuation leads.
- **Non-intrusive UI** — Dark-themed sidebar slides in from the right. Toggle on/off by clicking the extension icon.

## Installation

### 1. Build

```bash
npm install
npm run build
```

### 2. Load in Chrome

1. Open `chrome://extensions/` in Chrome
2. Enable **Developer mode** (toggle in the top-right)
3. Click **Load unpacked**
4. Select the `dist/` folder from this project

### 3. Use

1. Navigate to any game on [chess.com](https://www.chess.com)
2. Click the Chess Assistant icon in the Chrome toolbar to toggle the sidebar
3. The sidebar will automatically detect moves and update the evaluation, opening, and book moves in real time

## How It Works

| Component | Description |
|-----------|-------------|
| **Board Reader** | Uses MutationObserver and DOM parsing to detect moves from chess.com's move list. Tries multiple selector strategies for compatibility across different page layouts. |
| **Engine** | Runs Stockfish 18 (lite, single-threaded, ~7MB WASM) in a Web Worker. Communicates via UCI protocol. MultiPV set to 3 for top-3 line analysis. |
| **Opening Book** | In-memory ECO database with longest-prefix matching. Covers major openings: Ruy Lopez, Sicilian, French, Caro-Kann, Queen's Gambit, King's Indian, Nimzo-Indian, English, and many more. |
| **Sidebar** | Injected as a fixed-position panel on the right side of the page. Styled to complement chess.com's dark theme. |

## Project Structure

```
├── src/
│   ├── content.js        # Main entry point
│   ├── board-reader.js   # Chess.com DOM move detection
│   ├── engine.js         # Stockfish Web Worker wrapper
│   ├── openings.js       # Opening identification logic
│   ├── openings-data.js  # ECO opening database
│   ├── sidebar.js        # Sidebar UI management
│   └── sidebar.css       # Sidebar styles
├── background.js         # Service worker (toggle handling)
├── manifest.json         # Chrome extension manifest (MV3)
├── build.mjs             # Build script (esbuild)
└── dist/                 # Built extension (load this in Chrome)
```

## Tech Stack

- **Stockfish 18** via [stockfish.js](https://github.com/nicfab/stockfish.js) (WASM, GPLv3)
- **chess.js** for move validation and FEN generation
- **esbuild** for bundling
- **Chrome Manifest V3**

## License

MIT (extension code). Stockfish engine files are GPLv3.
