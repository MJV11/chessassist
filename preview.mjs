import * as esbuild from "esbuild";
import { cpSync } from "fs";
import { execSync, spawn } from "child_process";
import { setTimeout as sleep } from "timers/promises";

const port = process.env.PORT ?? "8765";

/** Stop anything already listening on this port (e.g. a previous `npm run preview`). */
async function freePort(p) {
  if (process.platform === "win32") {
    try {
      const out = execSync(
        `netstat -ano | findstr :${p}`,
        { encoding: "utf8" }
      );
      const pids = new Set();
      for (const line of out.split("\n")) {
        const m = line.trim().match(/\s+(\d+)\s*$/);
        if (m) pids.add(m[1]);
      }
      for (const pid of pids) {
        try {
          execSync(`taskkill /PID ${pid} /F`, { stdio: "ignore" });
        } catch {
          /* ignore */
        }
      }
      if (pids.size) await sleep(300);
    } catch {
      /* nothing to kill */
    }
    return;
  }

  try {
    const out = execSync(
      `lsof -t -iTCP:${p} -sTCP:LISTEN`,
      { encoding: "utf8" }
    );
    const pids = [...new Set(out.trim().split("\n").filter(Boolean))];
    for (const pid of pids) {
      const n = parseInt(pid, 10);
      if (!Number.isFinite(n) || n === process.pid) continue;
      try {
        process.kill(n, "SIGTERM");
      } catch {
        try {
          execSync(`kill -9 ${n}`, { stdio: "ignore" });
        } catch {
          /* ignore */
        }
      }
    }
    if (pids.length) {
      console.log(`Stopped previous listener(s) on port ${p}: ${pids.join(", ")}`);
      await sleep(300);
    }
  } catch {
    /* lsof: no matching listeners */
  }
}

cpSync(
  "node_modules/stockfish/bin/stockfish-18-lite-single.js",
  "stockfish-18-lite-single.js"
);
cpSync(
  "node_modules/stockfish/bin/stockfish-18-lite-single.wasm",
  "stockfish-18-lite-single.wasm"
);

const ctx = await esbuild.context({
  entryPoints: ["src/sidepanel.jsx"],
  bundle: true,
  outfile: "sidepanel.js",
  format: "iife",
  target: ["chrome120"],
  jsx: "automatic",
  jsxImportSource: "preact",
  logLevel: "info",
});

const tailwind = spawn(
  "npx",
  ["@tailwindcss/cli", "-i", "src/input.css", "-o", "sidepanel.css", "--minify", "--watch"],
  { stdio: "inherit" }
);

await freePort(port);

const server = spawn("python3", ["-m", "http.server", port], { stdio: "inherit" });

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    tailwind.kill("SIGTERM");
  } catch {
    /* ignore */
  }
  try {
    server.kill("SIGTERM");
  } catch {
    /* ignore */
  }
  ctx.dispose().finally(() => process.exit(0));
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

tailwind.on("exit", (code, signal) => {
  if (signal !== "SIGTERM" && code !== 0) {
    console.error(`Tailwind exited (${code})`);
    shutdown();
  }
});
server.on("exit", (code, signal) => {
  if (signal !== "SIGTERM" && code !== 0) {
    console.error(`HTTP server exited (${code})`);
    shutdown();
  }
});

console.log(
  `Preview (watch) → http://127.0.0.1:${port}/sidepanel.html — save files to rebuild; refresh the browser to see changes (Ctrl+C to stop)`
);

await ctx.watch();
