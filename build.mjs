import { build } from "esbuild";
import { cpSync, mkdirSync, writeFileSync } from "fs";
import { execSync } from "child_process";

const DIST = "dist";
mkdirSync(`${DIST}/icons`, { recursive: true });

// 1. Bundle content script (board reader + message bridge only)
await build({
  entryPoints: ["src/content.js"],
  bundle: true,
  outfile: `${DIST}/content.js`,
  format: "iife",
  target: ["chrome120"],
});

// 2. Bundle side panel JSX (Preact components + hooks)
await build({
  entryPoints: ["src/sidepanel.jsx"],
  bundle: true,
  outfile: `${DIST}/sidepanel.js`,
  format: "iife",
  target: ["chrome120"],
  jsx: "automatic",
  jsxImportSource: "preact",
});

// 3. Build Tailwind CSS (v4 uses @tailwindcss/cli)
execSync(
  `npx @tailwindcss/cli -i src/input.css -o ${DIST}/sidepanel.css --minify`,
  { stdio: "inherit" }
);

// 4. Copy static files
cpSync("manifest.json", `${DIST}/manifest.json`);
cpSync("background.js", `${DIST}/background.js`);
cpSync("sidepanel.html", `${DIST}/sidepanel.html`);
cpSync(
  "node_modules/stockfish/bin/stockfish-18-lite-single.js",
  `${DIST}/stockfish-18-lite-single.js`
);
cpSync(
  "node_modules/stockfish/bin/stockfish-18-lite-single.wasm",
  `${DIST}/stockfish-18-lite-single.wasm`
);

generateIcons();
console.log("Build complete → dist/");

function generateIcons() {
  for (const size of [16, 48, 128]) {
    writeFileSync(`${DIST}/icons/icon${size}.png`, createMinimalPng(size));
  }
}

function createMinimalPng(size) {
  const bg = [3, 7, 18];
  const fg = [99, 102, 241];
  const crown = [255, 255, 255];
  const pixels = Buffer.alloc(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const cx = size / 2, cy = size / 2, r = size * 0.4;
      const dist = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);

      let c = bg;
      if (dist < r) c = fg;
      const ny = y / size, nx = x / size;
      if (ny > 0.2 && ny < 0.55 && Math.abs(nx - 0.5) < 0.12) c = crown;
      if (ny > 0.18 && ny < 0.25 && Math.abs(nx - 0.5) < 0.2) c = crown;

      pixels[idx] = c[0];
      pixels[idx + 1] = c[1];
      pixels[idx + 2] = c[2];
      pixels[idx + 3] = 255;
    }
  }

  return encodePng(size, size, pixels);
}

function encodePng(w, h, px) {
  const crc32 = (b) => {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) {
      c ^= b[i];
      for (let j = 0; j < 8; j++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const adler32 = (b) => {
    let a = 1, s = 0;
    for (let i = 0; i < b.length; i++) {
      a = (a + b[i]) % 65521;
      s = (s + a) % 65521;
    }
    return ((s << 16) | a) >>> 0;
  };
  const chunk = (t, d) => {
    const l = Buffer.alloc(4);
    l.writeUInt32BE(d.length);
    const td = Buffer.concat([Buffer.from(t), d]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc32(td));
    return Buffer.concat([l, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = [];
  for (let y = 0; y < h; y++) {
    raw.push(0);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      raw.push(px[i], px[i + 1], px[i + 2]);
    }
  }
  const r = Buffer.from(raw), bl = [];
  let o = 0;
  while (o < r.length) {
    const rem = r.length - o;
    const bs = Math.min(rem, 65535);
    const last = o + bs >= r.length ? 1 : 0;
    const hd = Buffer.alloc(5);
    hd[0] = last;
    hd.writeUInt16LE(bs, 1);
    hd.writeUInt16LE(bs ^ 0xffff, 3);
    bl.push(hd, r.subarray(o, o + bs));
    o += bs;
  }
  const zl = Buffer.from([0x78, 0x01]);
  const ad = Buffer.alloc(4);
  ad.writeUInt32BE(adler32(r));
  const cd = Buffer.concat([zl, ...bl, ad]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", cd),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
