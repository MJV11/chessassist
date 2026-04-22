import { Chess } from "chess.js";

const UNICODE_PIECES = {
  "\u2654": "K", "\u2655": "Q", "\u2656": "R", "\u2657": "B", "\u2658": "N",
  "\u265A": "K", "\u265B": "Q", "\u265C": "R", "\u265D": "B", "\u265E": "N",
};

export class BoardReader {
  constructor() {
    this.chess = new Chess();
    this.observers = [];
    this.onPositionChange = null;
    this._lastPositionKey = "";
    this._pollInterval = null;
  }

  start() {
    this._watchForMoveList();
    this._watchForBoard();
    this._startPolling();
  }

  stop() {
    this.observers.forEach((o) => o.disconnect());
    this.observers = [];
    if (this._pollInterval) {
      clearInterval(this._pollInterval);
      this._pollInterval = null;
    }
  }

  _startPolling() {
    this._pollInterval = setInterval(() => this._readPosition(), 250);
    this._readPosition();
  }

  _watchForMoveList() {
    const selectors = [
      "wc-move-list",
      ".move-list-v3-vertical",
      ".vertical-move-list",
      ".move-list-wrapper",
      ".move-list",
    ];

    const tryWatch = () => {
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (el) {
          const obs = new MutationObserver(() => this._readPosition());
          obs.observe(el, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeFilter: ["class", "data-ply", "data-selected-ply"],
          });
          this.observers.push(obs);
          return true;
        }
      }
      return false;
    };

    if (tryWatch()) return;

    const bodyObs = new MutationObserver(() => {
      if (tryWatch()) bodyObs.disconnect();
    });
    bodyObs.observe(document.body, { childList: true, subtree: true });
    this.observers.push(bodyObs);
  }

  _watchForBoard() {
    const boardSelectors = [
      "wc-chess-board",
      "chess-board",
      ".board",
      "#board-single",
      "#board-layout-main",
    ];

    const tryWatch = () => {
      for (const sel of boardSelectors) {
        const el = document.querySelector(sel);
        if (el) {
          const obs = new MutationObserver(() => this._readPosition());
          obs.observe(el, {
            childList: true,
            subtree: true,
            attributes: true,
          });
          this.observers.push(obs);
          return true;
        }
      }
      return false;
    };

    if (tryWatch()) return;

    const bodyObs = new MutationObserver(() => {
      if (tryWatch()) bodyObs.disconnect();
    });
    bodyObs.observe(document.body, { childList: true, subtree: true });
    this.observers.push(bodyObs);
  }

  _readPosition() {
    const allMoves = this._extractMoves();
    const selectedPly = this._getSelectedPly(allMoves);

    const moves =
      selectedPly !== null && allMoves
        ? allMoves.slice(0, selectedPly)
        : allMoves;

    // Include selectedPly in the key so navigating through moves triggers updates
    const positionKey = `${selectedPly ?? "end"}:${moves ? moves.join(",") : ""}`;

    if (positionKey === this._lastPositionKey) return;
    this._lastPositionKey = positionKey;

    this.chess.reset();
    if (moves) {
      for (const m of moves) {
        try {
          this.chess.move(m);
        } catch {
          break;
        }
      }
    }

    if (this.onPositionChange) {
      const history = this.chess.history();
      this.onPositionChange({
        fen: this.chess.fen(),
        moves: history,
        turn: this.chess.turn(),
        moveNumber: Math.floor(history.length / 2) + 1,
        isGameOver: this.chess.isGameOver(),
      });
    }
  }

  _getSelectedPly(allMoves) {
    if (!allMoves || allMoves.length === 0) return null;

    // Strategy 1 (most reliable): wc-move-list exposes a selected-ply attribute
    const moveList = document.querySelector("wc-move-list");
    if (moveList) {
      for (const attr of ["data-selected-ply", "selectedply"]) {
        const val = moveList.getAttribute(attr);
        if (val) {
          const ply = parseInt(val);
          if (!isNaN(ply) && ply > 0) return ply;
        }
      }
    }

    // Strategy 2: Explicit highlight/selection classes on move nodes
    const highlightSelectors = [
      "[data-ply].selected",
      "[data-ply].active",
      "[data-ply].highlight",
      "[data-ply][aria-current='true']",
      ".node.selected [data-ply]",
      ".node-highlight-content",
      ".move-node.selected",
    ];

    for (const sel of highlightSelectors) {
      const el = document.querySelector(sel);
      if (el) {
        const plyEl = el.closest("[data-ply]") || el;
        const ply = parseInt(plyEl.dataset?.ply);
        if (!isNaN(ply) && ply > 0) return ply;
      }
    }

    return null;
  }

  _extractMoves() {
    let moves = this._fromMoveNodes();
    if (moves && moves.length > 0) return moves;

    moves = this._fromMoveListText();
    if (moves && moves.length > 0) return moves;

    return null;
  }

  _fromMoveNodes() {
    const nodeSelectors = [
      "[data-ply]",
      ".move-text-component",
      ".move-node",
      ".node",
    ];

    for (const sel of nodeSelectors) {
      const nodes = document.querySelectorAll(sel);
      if (nodes.length === 0) continue;

      const sorted = Array.from(nodes);
      if (sorted[0]?.dataset?.ply || sorted[0]?.closest?.("[data-ply]")) {
        sorted.sort((a, b) => {
          const pa = parseInt(
            a.dataset?.ply || a.closest("[data-ply]")?.dataset?.ply || "0"
          );
          const pb = parseInt(
            b.dataset?.ply || b.closest("[data-ply]")?.dataset?.ply || "0"
          );
          return pa - pb;
        });
      }

      const moves = [];
      for (const node of sorted) {
        const text = this._extractMoveFromElement(node);
        if (text && /^[a-hKQRBNO]/.test(text)) {
          moves.push(text);
        }
      }
      if (moves.length > 0) return moves;
    }
    return null;
  }

  _extractMoveFromElement(el) {
    const figurineEl = el.querySelector("[data-figurine]");
    let piece = "";
    if (figurineEl) {
      piece = figurineEl.getAttribute("data-figurine").toUpperCase();
      if (piece === "P") piece = "";
    }

    let rawText = "";
    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        rawText += node.textContent;
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        if (node.hasAttribute("data-figurine")) return;
        if (node.classList?.contains("icon-font-chess")) return;
        for (const child of node.childNodes) walk(child);
      }
    };
    walk(el);

    let fullText = el.textContent || "";
    for (const [unicode, letter] of Object.entries(UNICODE_PIECES)) {
      if (fullText.includes(unicode)) {
        piece = piece || letter;
        fullText = fullText.replace(unicode, "");
      }
    }

    let moveText = rawText.trim() || fullText.trim();
    moveText = moveText.replace(/^\d+\.+\s*/, "").replace(/\s+/g, "").trim();
    moveText = moveText.replace(/0-0-0/g, "O-O-O").replace(/0-0/g, "O-O");
    if (/^O-O/.test(moveText)) return moveText;

    if (piece && !moveText.startsWith(piece) && !/^[KQRBN]/.test(moveText)) {
      moveText = piece + moveText;
    }

    moveText = moveText.replace(/[.…]+$/, "");
    return moveText;
  }

  _fromMoveListText() {
    const containers = [
      "wc-move-list",
      ".move-list-v3-vertical",
      ".vertical-move-list",
      ".move-list-wrapper",
      ".move-list",
    ];

    for (const sel of containers) {
      const el = document.querySelector(sel);
      if (!el) continue;

      const text = el.textContent || "";
      let cleaned = text;
      for (const [unicode, letter] of Object.entries(UNICODE_PIECES)) {
        cleaned = cleaned.replaceAll(unicode, letter);
      }

      const moveRegex =
        /([KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?|O-O-O|O-O|0-0-0|0-0)/g;
      const matches = cleaned.match(moveRegex);
      if (matches && matches.length > 0) {
        return matches.map((m) =>
          m.replace(/0-0-0/g, "O-O-O").replace(/0-0/g, "O-O")
        );
      }
    }
    return null;
  }
}
