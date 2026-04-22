import { OPENINGS } from "./openings-data.js";

export class OpeningBook {
  constructor() {
    this._openings = OPENINGS;
  }

  identify(moves) {
    if (!moves || moves.length === 0) return null;

    for (const opening of this._openings) {
      if (opening._moveCount > moves.length) continue;

      let match = true;
      for (let i = 0; i < opening._moveCount; i++) {
        if (this._normalize(opening._moves[i]) !== this._normalize(moves[i])) {
          match = false;
          break;
        }
      }

      if (match) return { eco: opening.eco, name: opening.name, moves: opening.moves };
    }

    return null;
  }

  identifyWhiteSystem(moves) {
    if (!moves || moves.length === 0) return null;
    const w = moves.filter((_, i) => i % 2 === 0);

    if (w[0] === "e4") {
      if (w.length >= 3) {
        if (w[1] === "Nf3" && w[2] === "Bb5") return "Ruy Lopez";
        if (w[1] === "Nf3" && w[2] === "Bc4") return "Italian Game";
        if (w[1] === "Nf3" && w[2] === "d4") return "Open Game (Scotch / Open Sicilian)";
        if (w[1] === "Nf3" && w[2] === "Nc3") return "Four Knights / Three Knights";
      }
      if (w.length >= 2) {
        if (w[1] === "Nf3") return "King's Knight Opening";
        if (w[1] === "Nc3") return "Vienna Game";
        if (w[1] === "f4") return "King's Gambit";
        if (w[1] === "d4") return "Center Game";
        if (w[1] === "c3") return "Alapin System";
        if (w[1] === "d3") return "King's Pawn (Closed)";
      }
      return "King's Pawn Opening";
    }

    if (w[0] === "d4") {
      if (w.length >= 2) {
        if (w[1] === "c4") return "Queen's Gambit / Indian Systems";
        if (w[1] === "Bf4") return "London System";
        if (w[1] === "Nf3") return "Queen's Pawn (Nf3)";
        if (w[1] === "Nc3") return "Veresov Attack";
      }
      return "Queen's Pawn Opening";
    }

    if (w[0] === "c4") return "English Opening";
    if (w[0] === "Nf3") return "Reti Opening";
    if (w[0] === "f4") return "Bird's Opening";
    if (w[0] === "b3") return "Larsen's Opening";
    if (w[0] === "g3") return "Hungarian / Benko Opening";
    if (w[0] === "b4") return "Polish (Orangutan) Opening";
    return "Uncommon Opening";
  }

  identifyBlackSystem(moves) {
    if (!moves || moves.length < 2) return null;
    const b = moves.filter((_, i) => i % 2 === 1);
    const w0 = moves[0];

    if (w0 === "e4") {
      if (b[0] === "e5") return "Open Game (1...e5)";
      if (b[0] === "c5") return "Sicilian Defense";
      if (b[0] === "e6") return "French Defense";
      if (b[0] === "c6") return "Caro-Kann Defense";
      if (b[0] === "d5") return "Scandinavian Defense";
      if (b[0] === "d6") return "Pirc Defense";
      if (b[0] === "g6") return "Modern Defense";
      if (b[0] === "Nf6") return "Alekhine's Defense";
      if (b[0] === "Nc6") return "Nimzowitsch Defense";
      if (b[0] === "b6") return "Owen's Defense";
      return "Uncommon Defense vs 1.e4";
    }

    if (w0 === "d4") {
      if (b[0] === "d5") return "Classical (1...d5)";
      if (b[0] === "Nf6") {
        if (b.length >= 2) {
          if (b[1] === "g6") return "King's Indian / Grunfeld";
          if (b[1] === "e6") return "Nimzo-Indian / Queen's Indian";
          if (b[1] === "c5") return "Benoni Defense";
          if (b[1] === "e5") return "Budapest Gambit";
          if (b[1] === "d5") return "Indian: Classical (1...Nf6, 2...d5)";
        }
        return "Indian Defense";
      }
      if (b[0] === "f5") return "Dutch Defense";
      if (b[0] === "e6") return "Franco-Indian";
      if (b[0] === "c5") return "Old Benoni";
      if (b[0] === "g6") return "Modern Defense";
      return "Uncommon Defense vs 1.d4";
    }

    if (w0 === "c4") {
      if (b[0] === "e5") return "Reversed Sicilian";
      if (b[0] === "c5") return "Symmetrical English";
      if (b[0] === "Nf6") return "Anglo-Indian";
      if (b[0] === "e6") return "Agincourt Defense";
      return "English Defense";
    }

    return "Defense";
  }

  getNextMoves(moves) {
    if (!moves) return [];

    const nextMap = new Map();

    // First pass: exact length matches (opening that is exactly 1 move longer)
    for (const opening of this._openings) {
      if (opening._moveCount <= moves.length) continue;

      let match = true;
      for (let i = 0; i < moves.length; i++) {
        if (this._normalize(opening._moves[i]) !== this._normalize(moves[i])) {
          match = false;
          break;
        }
      }

      if (match) {
        const nextMove = opening._moves[moves.length];
        if (!nextMap.has(nextMove)) {
          nextMap.set(nextMove, { move: nextMove, name: opening.name, eco: opening.eco });
        }
      }
    }

    return Array.from(nextMap.values());
  }

  _normalize(move) {
    return move.replace(/[+#!?]/g, "").replace(/0-0-0/g, "O-O-O").replace(/0-0/g, "O-O");
  }
}
