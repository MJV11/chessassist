import { BoardReader } from "./board-reader.js";

class ContentBridge {
  constructor() {
    this.boardReader = new BoardReader();
    this._lastState = null;
  }

  _send(payload) {
    if (!chrome.runtime?.id) return;
    chrome.runtime.sendMessage(payload).catch(() => {});
  }

  start() {
    this.boardReader.onPositionChange = (state) => {
      this._lastState = state;
      this._send({ action: "position-update", ...state });
    };

    this.boardReader.start();

    chrome.runtime.onMessage.addListener((msg) => {
      if (msg.action === "get-position" && this._lastState) {
        this._send({ action: "position-update", ...this._lastState });
      }
      return false;
    });
  }
}

const bridge = new ContentBridge();
bridge.start();
