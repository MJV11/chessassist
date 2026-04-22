import { render } from "preact";
import {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
} from "preact/hooks";
import { OpeningBook } from "./openings.js";

// ── Utilities ──

function parseInfo(line, turn) {
  const depthMatch = line.match(/\bdepth (\d+)/);
  const scoreMatch = line.match(/\bscore (cp|mate) (-?\d+)/);
  if (!scoreMatch) return null;

  const depth = depthMatch ? parseInt(depthMatch[1]) : 0;
  if (depth < 4) return null;

  const flip = turn === "b" ? -1 : 1;
  const scoreValue = parseInt(scoreMatch[2]);

  let evalCp, evalText;
  if (scoreMatch[1] === "cp") {
    evalCp = scoreValue * flip;
    evalText = (evalCp >= 0 ? "+" : "") + (evalCp / 100).toFixed(1);
  } else {
    const mateValue = scoreValue * flip;
    evalCp = mateValue > 0 ? 10000 : -10000;
    evalText = (mateValue > 0 ? "+" : "-") + "M" + Math.abs(scoreValue);
  }

  return { depth, evalCp, evalText };
}

function evalToPercent(cp) {
  const clamped = Math.max(-1500, Math.min(1500, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.004 * clamped)) - 1);
}

function wikiUrl(name) {
  const cleaned = name.replace(/:.*/g, "").trim();
  return `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(cleaned + " chess opening")}`;
}

function lichessExplorerUrl(moves) {
  let pgn = "";
  for (let i = 0; i < moves.length; i++) {
    if (i % 2 === 0) pgn += `${Math.floor(i / 2) + 1}. `;
    pgn += moves[i] + " ";
  }
  return `https://lichess.org/analysis/pgn/${encodeURIComponent(pgn.trim())}`;
}

function openTab(url) {
  const c = globalThis.chrome;
  if (c?.tabs?.create) c.tabs.create({ url });
  else window.open(url, "_blank", "noopener,noreferrer");
}

// ── Hooks ──

const LOG = (...args) => console.log("[CA]", ...args);
const ERR = (...args) => console.error("[CA]", ...args);

function useEngine() {
  const [status, setStatus] = useState("loading");
  const [evalData, setEvalData] = useState(null);
  const [engineKey, setEngineKey] = useState(0);
  const workerRef = useRef(null);
  const turnRef = useRef("w");
  const pendingRef = useRef(null);
  const waitingRef = useRef(false);
  const initDone = useRef(false);
  const lastActivityRef = useRef(Date.now());
  const watchdogRef = useRef(null);
  const analyzingRef = useRef(false);

  useEffect(() => {
    let timeout;
    initDone.current = false;
    waitingRef.current = false;
    analyzingRef.current = false;
    lastActivityRef.current = Date.now();
    setStatus("loading");
    setEvalData(null);

    const restart = (reason) => {
      ERR("Watchdog: restarting engine —", reason);
      setEngineKey((k) => k + 1);
    };

    try {
      LOG("Creating Stockfish worker… (generation", engineKey, ")");
      const worker = new Worker("stockfish-18-lite-single.js");
      workerRef.current = worker;

      worker.onmessage = (e) => {
        const line = typeof e.data === "string" ? e.data : "";
        lastActivityRef.current = Date.now();

        if (line === "uciok") {
          LOG("Engine: uciok received, configuring…");
          worker.postMessage("setoption name Hash value 16");
          worker.postMessage("setoption name MultiPV value 1");
          worker.postMessage("isready");
          return;
        }

        if (line === "readyok") {
          LOG("Engine: readyok | initDone:", initDone.current,
              "| pending:", !!pendingRef.current,
              "| waiting:", waitingRef.current);
          if (!initDone.current) {
            initDone.current = true;
            clearTimeout(timeout);
            setStatus("ready");
            LOG("Engine initialized successfully");
          }
          waitingRef.current = false;
          if (pendingRef.current) {
            const { fen } = pendingRef.current;
            pendingRef.current = null;
            analyzingRef.current = true;
            LOG("Engine: starting analysis →", fen.split(" ").slice(0, 2).join(" "), "…");
            worker.postMessage(`position fen ${fen}`);
            worker.postMessage("go depth 22");
          } else {
            analyzingRef.current = false;
          }
          return;
        }

        if (line.startsWith("bestmove")) {
          LOG("Engine: bestmove received →", line.slice(0, 40));
          analyzingRef.current = false;
          return;
        }

        if (
          line.startsWith("info") &&
          line.includes("score") &&
          line.includes(" pv ")
        ) {
          if (waitingRef.current) return;
          const info = parseInfo(line, turnRef.current);
          if (info) setEvalData(info);
        }
      };

      worker.onerror = (e) => {
        ERR("Worker error:", e?.message || e);
        clearTimeout(timeout);
        restart("worker onerror");
      };

      // Watchdog: poke first; hard-restart if still silent after 20s
      watchdogRef.current = setInterval(() => {
        if (!workerRef.current) return;
        const silentMs = Date.now() - lastActivityRef.current;
        const stuck = (waitingRef.current || analyzingRef.current) && initDone.current;
        if (!stuck) return;
        if (silentMs > 3000) {
          restart(`no engine output for ${Math.round(silentMs / 1000)}s`);
        } else if (silentMs > 5000) {
          ERR("Watchdog: silent for", Math.round(silentMs / 1000), "s — poking engine");
          try { workerRef.current.postMessage("isready"); } catch {}
        }
      }, 6000);

      timeout = setTimeout(() => {
        if (!initDone.current) {
          ERR("Init timeout (15s) — engine never sent readyok");
          restart("init timeout");
        }
      }, 15000);
      worker.postMessage("uci");
    } catch (err) {
      ERR("Worker creation failed:", err);
      setStatus("failed");
    }

    return () => {
      clearTimeout(timeout);
      clearInterval(watchdogRef.current);
      if (workerRef.current) {
        try {
          workerRef.current.postMessage("quit");
          workerRef.current.terminate();
        } catch {}
        workerRef.current = null;
      }
    };
  }, [engineKey]);

  const analyze = useCallback((fen, turn) => {
    if (!initDone.current || !workerRef.current) {
      LOG("analyze() skipped — initDone:", initDone.current,
          "workerRef:", !!workerRef.current);
      return;
    }
    turnRef.current = turn;
    pendingRef.current = { fen, turn };
    LOG("analyze() → sending stop+isready | waiting was:", waitingRef.current);
    try {
      workerRef.current.postMessage("stop");
      waitingRef.current = true;
      workerRef.current.postMessage("isready");
    } catch (err) {
      ERR("analyze() postMessage failed:", err);
    }
  }, []);

  const clearEval = useCallback(() => setEvalData(null), []);

  return { status, evalData, analyze, clearEval };
}

function usePosition() {
  const [position, setPosition] = useState(null);
  const tabIdRef = useRef(null);

  useEffect(() => {
    const api = globalThis.chrome;
    if (!api?.tabs?.query || !api.runtime?.onMessage?.addListener) {
      ERR("Position: Chrome APIs not available");
      return;
    }

    api.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => {
        if (tab) {
          tabIdRef.current = tab.id;
          LOG("Position: requesting initial state from tab", tab.id);
          api.tabs
            .sendMessage(tab.id, { action: "get-position" })
            .catch((e) => LOG("Position: initial request failed (tab may not have content script):", e?.message));
        }
      });

    const onMessage = (msg, sender) => {
      if (msg.action === "position-update" && sender.tab) {
        tabIdRef.current = sender.tab.id;
        LOG("Position: update received — move", msg.moveNumber,
            "| turn:", msg.turn, "| fen:", msg.fen?.split(" ").slice(0, 2).join(" "), "…");
        setPosition({
          fen: msg.fen,
          moves: msg.moves,
          turn: msg.turn,
          moveNumber: msg.moveNumber,
          isGameOver: msg.isGameOver,
        });
      }
    };

    const onTabActivated = (info) => {
      tabIdRef.current = info.tabId;
      LOG("Position: tab switched to", info.tabId);
      api.tabs
        .sendMessage(info.tabId, { action: "get-position" })
        .catch(() => {});
    };

    api.runtime.onMessage.addListener(onMessage);
    api.tabs.onActivated.addListener(onTabActivated);

    return () => {
      api.runtime.onMessage.removeListener(onMessage);
      api.tabs.onActivated.removeListener(onTabActivated);
    };
  }, []);

  return position;
}

// ── Components ──

function Header() {
  return (
    <div class="px-4 py-3 bg-gray-900/80 backdrop-blur border-b border-gray-800 flex items-center gap-2.5 shrink-0">
      <span class="text-xl leading-none">♚</span>
      <h1 class="text-sm font-semibold tracking-tight text-white">
        Chess Assistant
      </h1>
      <span class="ml-auto text-[10px] text-gray-600 font-mono">SF 18</span>
    </div>
  );
}

function EvalCard({ evalData }) {
  const score = evalData?.evalText ?? "…";
  const depth = evalData?.depth;
  const pct = evalData ? evalToPercent(evalData.evalCp) : 50;

  let scoreClass = "text-gray-500";
  if (evalData?.evalCp > 30) scoreClass = "text-gray-900";
  else if (evalData?.evalCp < -30) scoreClass = "text-white";
  else if (evalData) scoreClass = "text-gray-400";

  return (
    <div class="bg-gray-900/20 rounded-xl border border-gray-700 p-3.5 shadow-sm">
      <div class="text-[10px] font-semibold text-gray-300 uppercase tracking-widest mb-2.5">
        Evaluation
      </div>
      <div class="relative h-7 bg-gray-700 rounded-lg overflow-hidden mb-2 border border-gray-600">
        <div
          class="absolute inset-y-0 left-0 bg-white/90 transition-all duration-500 ease-out"
          style={{ width: `${pct}%` }}
        />
        <div
          class="absolute inset-y-0 right-0 bg-gray-950 transition-all duration-500 ease-out"
          style={{ width: `${100 - pct}%` }}
        />
        <div class="absolute inset-0 flex items-center justify-center">
          <span class={`text-xs font-bold drop-shadow-sm z-10 ${scoreClass}`}>
            {score}
          </span>
        </div>
      </div>
      <div class="text-[10px] text-gray-400 font-mono">
        {depth != null ? `Depth: ${depth}` : "Depth: —"}
      </div>
    </div>
  );
}

function OpeningCard({ opening, moves }) {
  return (
    <div class="bg-gray-900/20 rounded-xl border border-gray-700 p-3.5 shadow-sm">
      <div class="text-[10px] font-semibold text-gray-300 uppercase tracking-widest mb-2">
        Opening
      </div>
      <div class="text-sm font-medium text-white leading-snug">
        {opening ? opening.name : "Waiting for moves…"}
      </div>
      {opening && (
        <>
          <div class="mt-1.5 flex items-center gap-1.5">
            <span class="bg-indigo-500/20 text-indigo-400 text-[10px] font-bold px-1.5 py-0.5 rounded font-mono">
              {opening.eco}
            </span>
            <span class="text-[10px] text-gray-600 font-mono truncate">
              {opening.moves}
            </span>
          </div>
          <div class="mt-2.5 flex items-center gap-3">
            <button
              onClick={() =>
                openTab(wikiUrl(opening.name))
              }
              class="text-[10px] text-indigo-400 hover:text-indigo-300 transition-colors flex items-center gap-1 cursor-pointer"
            >
              <svg
                class="w-3 h-3"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
                />
              </svg>
              Learn more
            </button>
            {moves?.length > 0 && (
              <button
                onClick={() =>
                  openTab(lichessExplorerUrl(moves))
                }
                class="text-[10px] text-emerald-400 hover:text-emerald-300 transition-colors flex items-center gap-1 cursor-pointer"
              >
                <svg
                  class="w-3 h-3"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                  />
                </svg>
                Explore on Lichess
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function SystemCard({ icon, label, system }) {
  const isWhite = icon === "♔";

  return (
    <div class="bg-gray-900/20 rounded-xl border border-gray-700 p-3 shadow-sm">
      <div class="text-[10px] font-semibold text-gray-300 uppercase tracking-widest mb-1.5 flex items-center gap-1">
        <span class={`text-xs ${isWhite ? "text-white" : ""}`}>{icon}</span>{" "}
        {label}
      </div>
      <div
        class="text-xs text-gray-300 leading-snug cursor-pointer hover:text-indigo-400 transition-colors"
        title="Click to learn more"
        onClick={() => {
          if (system && system !== "—")
            openTab(wikiUrl(system));
        }}
      >
        {system || "—"}
      </div>
    </div>
  );
}

function BookMovesCard({ bookMoves, turn }) {
  const sideLabel = turn === "w" ? "White" : "Black";

  return (
    <div class="bg-gray-900/20 rounded-xl border border-gray-700 p-3.5 shadow-sm">
      <div class="text-[10px] font-semibold text-gray-300 uppercase tracking-widest mb-2.5">
        BOOK MOVES · {sideLabel} to move
      </div>
      <div class="space-y-1">
        {bookMoves && bookMoves.length > 0 ? (
          bookMoves.slice(0, 10).map((m) => (
            <div
              key={m.move + m.eco}
              class="flex items-center gap-2 py-1.5 px-2.5 rounded-lg bg-gray-900/20/60 hover:bg-gray-900/20 transition-colors group"
            >
              <span class="font-mono font-bold text-white text-xs w-10 shrink-0">
                {m.move}
              </span>
              <span
                class="text-[11px] text-gray-300 truncate flex-1 group-hover:text-indigo-400 transition-colors cursor-pointer"
                onClick={() => openTab(wikiUrl(m.name))}
              >
                {m.name}
              </span>
              <span class="text-[10px] font-mono text-indigo-400/70 shrink-0">
                {m.eco}
              </span>
            </div>
          ))
        ) : (
          <div class="text-[11px] text-gray-300 italic py-1">
            {bookMoves ? "Out of book" : "No book moves yet"}
          </div>
        )}
      </div>
    </div>
  );
}

function StatusBar({ text, color }) {
  const colorClass =
    {
      amber: "bg-amber-400",
      emerald: "bg-emerald-400",
      rose: "bg-rose-400",
      gray: "bg-gray-500",
    }[color] || "bg-gray-500";

  return (
    <div class="px-4 py-2 bg-gray-900/20 backdrop-blur border-t border-gray-700 shrink-0">
      <div class="text-[11px] text-gray-300 flex items-center gap-1.5">
        <span class="relative flex h-1.5 w-1.5">
          <span
            class={`animate-ping absolute inline-flex h-full w-full rounded-full ${colorClass} opacity-75`}
          />
          <span
            class={`relative inline-flex rounded-full h-1.5 w-1.5 ${colorClass}`}
          />
        </span>
        <span>{text}</span>
      </div>
    </div>
  );
}

// ── App ──

const openingBook = new OpeningBook();

function App() {
  const { status: engineStatus, evalData, analyze, clearEval } = useEngine();
  const position = usePosition();

  const ready = engineStatus === "ready";
  const lastAnalyzedFen = useRef(null);

  useEffect(() => {
    if (!position || !ready || position.isGameOver) {
      LOG("App: analysis skipped — position:", !!position,
          "ready:", ready, "gameOver:", position?.isGameOver);
      return;
    }
    if (position.fen === lastAnalyzedFen.current) return;
    lastAnalyzedFen.current = position.fen;
    LOG("App: new position → triggering analysis");
    clearEval();
    analyze(position.fen, position.turn);
  }, [position, ready]);

  const openingData = useMemo(() => {
    if (!position?.moves) return null;
    return {
      full: openingBook.identify(position.moves),
      white: openingBook.identifyWhiteSystem(position.moves),
      black: openingBook.identifyBlackSystem(position.moves),
      next: openingBook.getNextMoves(position.moves),
    };
  }, [position?.moves]);

  const statusInfo = useMemo(() => {
    if (engineStatus === "failed")
      return { text: "Engine failed to load", color: "rose" };
    if (engineStatus === "loading")
      return { text: "Starting Stockfish engine…", color: "amber" };
    if (!position)
      return { text: "Engine ready · waiting for moves", color: "emerald" };
    if (position.isGameOver) return { text: "Game over", color: "gray" };
    if (evalData) {
      const side = position.turn === "w" ? "White" : "Black";
      return {
        text: `Depth ${evalData.depth} · ${side} to move`,
        color: "emerald",
      };
    }
    const side = position.turn === "w" ? "White" : "Black";
    return {
      text: `Analyzing · ${side} to move · Move ${position.moveNumber}`,
      color: "amber",
    };
  }, [engineStatus, position, evalData]);

  return (
    <div class="flex flex-col h-screen">
      <Header />
      <div class="flex-1 overflow-y-auto p-3 space-y-2.5">
        <EvalCard evalData={evalData} />
        <OpeningCard opening={openingData?.full} moves={position?.moves} />
        <div class="grid grid-cols-2 gap-2">
          <SystemCard icon="♔" label="White" system={openingData?.white} />
          <SystemCard icon="♚" label="Black" system={openingData?.black} />
        </div>
        <BookMovesCard
          bookMoves={openingData?.next}
          turn={position?.turn || "w"}
        />
      </div>
      <StatusBar text={statusInfo.text} color={statusInfo.color} />
    </div>
  );
}

render(<App />, document.getElementById("root"));
