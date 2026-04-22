import { readFileSync, writeFileSync } from "fs";

const files = ["data/a.tsv", "data/b.tsv", "data/c.tsv", "data/d.tsv", "data/e.tsv"];
const openings = [];

for (const file of files) {
  const lines = readFileSync(file, "utf-8").split("\n").slice(1); // skip header
  for (const line of lines) {
    if (!line.trim()) continue;
    const [eco, name, ...pgnParts] = line.split("\t");
    const pgn = pgnParts.join("\t").trim();
    if (!eco || !name || !pgn) continue;

    // Convert PGN "1. e4 e5 2. Nf3 Nc6" → "e4 e5 Nf3 Nc6"
    const moves = pgn
      .replace(/\d+\.\s*/g, "")
      .replace(/\s+/g, " ")
      .trim();

    openings.push({ eco: eco.trim(), name: name.trim(), moves });
  }
}

// Pre-compute move arrays and sort by length descending (longest match first)
const output = `// Auto-generated from lichess-org/chess-openings (CC0 1.0)
// ${openings.length} openings from ECO volumes A–E
export const OPENINGS = ${JSON.stringify(openings)}.map(o => ({
  ...o,
  _moves: o.moves.split(" "),
  _moveCount: o.moves.split(" ").length,
}));
OPENINGS.sort((a, b) => b._moveCount - a._moveCount);
`;

writeFileSync("src/openings-data.js", output);
console.log(`Generated src/openings-data.js with ${openings.length} openings`);
