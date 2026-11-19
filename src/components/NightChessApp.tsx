"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowUpDown,
  Check,
  Clock,
  Eye,
  Flag,
  Handshake,
  Lock,
  LogOut,
  Play,
  RotateCcw,
  Shuffle,
  Trophy,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Color, Move, PieceType, RoomState, Square } from "@/types/chess";
import { getPlayer, INITIAL_TIME_MS, LOW_TIME_THRESHOLD_MS, PLAYERS } from "@/lib/players";
import {
  FILES,
  findKing,
  formatClock,
  getLegalMovesForSquare,
  getLiveClocks,
  isInCheck,
  PIECE_VALUES,
  toAlg,
} from "@/lib/chessEngine";
import { sound } from "@/lib/sound";
import { ChessPieceSVG } from "@/components/ChessPieces";

function getOrCreateClientId(): string {
  if (typeof window === "undefined") return "ssr";
  try {
    let cid = sessionStorage.getItem("night_chess_client_id");
    if (!cid) {
      cid = "dev-" + Math.random().toString(36).slice(2, 7).toUpperCase();
      sessionStorage.setItem("night_chess_client_id", cid);
    }
    return cid;
  } catch {
    return "dev-" + Math.random().toString(36).slice(2, 7).toUpperCase();
  }
}

export default function NightChessApp() {
  const [clientId] = useState<string>(() => getOrCreateClientId());
  const [room, setRoom] = useState<RoomState | null>(null);
  const [selectedSq, setSelectedSq] = useState<Square | null>(null);
  const [legalMoves, setLegalMoves] = useState<Move[]>([]);
  const [pendingPromotion, setPendingPromotion] = useState<Move | null>(null);
  const [manualFlip, setManualFlip] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [spectatorOverride, setSpectatorOverride] = useState(false);
  const [confirmResign, setConfirmResign] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [clocks, setClocks] = useState<{ w: number; b: number }>({
    w: INITIAL_TIME_MS,
    b: INITIAL_TIME_MS,
  });

  const lastHistoryLenRef = useRef<number>(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }, []);

  const sendAction = useCallback(
    async (action: string, extra: Record<string, unknown> = {}) => {
      try {
        const res = await fetch("/api/room", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, clientId, ...extra }),
        });
        const data = (await res.json()) as { room?: RoomState; error?: string };
        if (data.room) setRoom(data.room);
        if (data.error) showToast(data.error);
      } catch {
        showToast("Connection issue — retrying sync.");
      }
    },
    [clientId, showToast]
  );

  // Poll /api/room every 450ms for live seat & move sync
  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const res = await fetch("/api/room", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { room?: RoomState };
        if (active && data.room) {
          setRoom((prev) => {
            if (!prev || data.room!.version !== prev.version) {
              return data.room!;
            }
            return prev;
          });
        }
      } catch {
        // ignore transient errors
      }
    };
    poll();
    const id = setInterval(poll, 450);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  // Trigger move sound on incoming moves
  useEffect(() => {
    const len = room?.game?.history.length ?? 0;
    if (len > lastHistoryLenRef.current) {
      const last = room?.game?.history[len - 1];
      if (room?.game?.status === "finished") sound.gameOver();
      else if (last?.san.includes("+") || last?.san.includes("#")) sound.check();
      else if (last?.san.startsWith("O-O")) sound.castle();
      else if (last?.san.includes("x")) sound.capture();
      else sound.move();
    }
    lastHistoryLenRef.current = len;
  }, [room?.game?.history.length, room?.game?.status]);

  // Live 10:00 clock ticker
  useEffect(() => {
    const id = setInterval(() => {
      if (!room?.game) return;
      const live = getLiveClocks(room.game);
      setClocks(live);
      if (room.game.status === "playing" && (live.w <= 0 || live.b <= 0)) {
        sendAction("sync_timeout");
      }
    }, 100);
    return () => clearInterval(id);
  }, [room?.game, sendAction]);

  const mySeats = useMemo(
    () => (room ? room.seats.filter((s) => s.claimedByClientId === clientId) : []),
    [room, clientId]
  );

  const isSpectating = useMemo(() => {
    if (spectatorOverride) return true;
    if (!room || room.phase !== "match") return false;
    return mySeats.length === 0;
  }, [room, mySeats, spectatorOverride]);

  const myActiveColor: Color | null = useMemo(() => {
    if (!room?.game || isSpectating) return null;
    if (mySeats.length === 2) return room.game.turn;
    if (mySeats.length === 1) {
      if (room.game.whitePlayerId === mySeats[0].playerId) return "w";
      if (room.game.blackPlayerId === mySeats[0].playerId) return "b";
    }
    return null;
  }, [room?.game, mySeats, isSpectating]);

  const handleSquareClick = (r: number, c: number) => {
    const game = room?.game;
    if (!game || game.status !== "playing") return;
    if (isSpectating) {
      showToast("Spectator Mode active — board movement is locked.");
      return;
    }
    if (myActiveColor && myActiveColor !== game.turn) {
      const activeName = getPlayer(game.turn === "w" ? game.whitePlayerId : game.blackPlayerId)?.name;
      showToast(`Waiting for ${activeName ?? "opponent"} to move.`);
      return;
    }
    if (selectedSq) {
      const target = legalMoves.find((m) => m.to.r === r && m.to.c === c);
      if (target) {
        if (target.isPromotion) {
          setPendingPromotion(target);
        } else {
          setSelectedSq(null);
          setLegalMoves([]);
          sendAction("make_move", { move: { from: target.from, to: target.to } });
        }
        return;
      }
    }
    const piece = game.board[r][c];
    if (piece && piece.color === game.turn) {
      if (selectedSq && selectedSq.r === r && selectedSq.c === c) {
        setSelectedSq(null);
        setLegalMoves([]);
      } else {
        setSelectedSq({ r, c });
        setLegalMoves(getLegalMovesForSquare(game, r, c));
      }
    } else {
      setSelectedSq(null);
      setLegalMoves([]);
    }
  };

  if (!room) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-obsidian text-slate-400 text-sm font-mono">
        Connecting to Night Chess room...
      </div>
    );
  }

  const inMatch = room.phase === "match" && !!room.game;
  const game = room.game;
  const defaultFlipped = myActiveColor === "b";
  const flipped = manualFlip ? !defaultFlipped : defaultFlipped;

  return (
    <div className="min-h-dvh flex flex-col bg-obsidian text-slate-100">
      {/* Header */}
      <header className="w-full border-b border-hairline bg-surface/95 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-elevated border border-hairlineStrong flex items-center justify-center text-slate-200 shrink-0 font-mono text-xs font-bold">
              NC
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-sm sm:text-base font-semibold tracking-tight text-slate-100 truncate">
                Night Chess
              </h1>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-elevated border border-hairline text-[11px] font-mono text-slate-400">
                <Clock className="w-3.5 h-3.5" /> 10:00
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {inMatch && (
              <>
                <button
                  onClick={() => {
                    setSpectatorOverride((v) => !v);
                    setSelectedSq(null);
                    setLegalMoves([]);
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    isSpectating
                      ? "bg-slate-200 text-obsidian border-slate-200"
                      : "bg-elevated text-slate-300 border-hairline hover:border-hairlineStrong"
                  }`}
                >
                  <Eye className="w-4 h-4" />
                  <span className="hidden sm:inline">{isSpectating ? "Spectating" : "Spectate"}</span>
                </button>
                <button
                  onClick={() => setManualFlip((v) => !v)}
                  title="Flip Board"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-elevated border border-hairline text-slate-300 hover:border-hairlineStrong"
                >
                  <ArrowUpDown className="w-4 h-4" />
                </button>
              </>
            )}

            <button
              onClick={() => {
                const next = !soundOn;
                setSoundOn(next);
                sound.enabled = next;
                if (next) sound.selectSeat();
              }}
              title={soundOn ? "Mute" : "Unmute"}
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-elevated border border-hairline text-slate-300 hover:border-hairlineStrong"
            >
              {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            {inMatch && (
              <button
                onClick={() => {
                  setSpectatorOverride(false);
                  sendAction("rotate_players");
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-elevated border border-hairline text-slate-300 hover:border-hairlineStrong"
              >
                <RotateCcw className="w-4 h-4" />
                <span className="hidden sm:inline">Rotate</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      {!inMatch ? (
        <main className="flex-1 w-full max-w-5xl mx-auto px-3 sm:px-6 py-5 sm:py-8 flex flex-col gap-5">
          <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-widest text-slate-400 mb-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                Live Pre-Match Lobby
              </div>
              <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-100">
                Select Two Players
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-1">
                Mandatory <span className="text-slate-200 font-medium">10:00</span> clock per side. White and Black are randomized <span className="text-slate-200 font-medium">50/50</span> every game.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-400 bg-surface border border-hairline px-3 py-2 rounded-lg self-start sm:self-auto">
              <Shuffle className="w-4 h-4" />
              <span>Sides randomized every game</span>
            </div>
          </section>

          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {PLAYERS.map((p) => {
              const seatIdx = room.seats.findIndex((s) => s.playerId === p.id);
              const seat = seatIdx >= 0 ? room.seats[seatIdx] : null;
              const isMine = seat?.claimedByClientId === clientId;

              return (
                <div
                  key={p.id}
                  className={`group rounded-xl bg-surface border overflow-hidden transition-all flex flex-col ${
                    seat
                      ? isMine
                        ? "border-emerald-500/70 bg-elevated"
                        : "border-slate-500/80 bg-elevated"
                      : "border-hairline hover:border-hairlineStrong"
                  }`}
                >
                  <button
                    onClick={() => {
                      sound.selectSeat();
                      if (!seat && room.seats.length >= 2) {
                        setSpectatorOverride(true);
                        sendAction("join_spectator", { playerId: p.id });
                      } else {
                        setSpectatorOverride(false);
                        sendAction("claim_seat", { playerId: p.id });
                      }
                    }}
                    className="w-full text-left flex-1 flex flex-col focus:outline-none"
                  >
                    <div className="relative w-full aspect-[3/4] bg-obsidian overflow-hidden border-b border-hairline">
                      <img
                        src={p.avatar}
                        alt={p.name}
                        className={`w-full h-full object-cover ${p.focalClass}`}
                      />
                      <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-obsidian/90 via-obsidian/40 to-transparent" />
                      <div className="absolute top-2.5 left-2.5">
                        {seat ? (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold ${
                              isMine
                                ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/40"
                                : "bg-slate-700/70 text-slate-200 border border-slate-500/50"
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" /> Seat {seatIdx + 1}
                            {isMine ? " · You" : ""}
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-obsidian/80 text-slate-400 border border-hairline">
                            Available
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="p-3 sm:p-3.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm sm:text-base font-semibold text-slate-100 truncate">
                          {p.name}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                          {seat
                            ? isMine
                              ? "Active seat claimed"
                              : `Claimed · ${seat.claimedByClientId}`
                            : room.seats.length >= 2
                            ? "Tap to watch live"
                            : "Tap to claim seat"}
                        </div>
                      </div>
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                          seat
                            ? isMine
                              ? "bg-emerald-500"
                              : "bg-slate-300"
                            : "border border-hairlineStrong"
                        }`}
                      />
                    </div>
                  </button>
                  {seat && !isMine && (
                    <button
                      onClick={() => sendAction("release_seat", { playerId: p.id })}
                      className="w-full py-1.5 text-[11px] font-medium text-slate-400 hover:text-slate-200 bg-obsidian/70 border-t border-hairline"
                    >
                      Clear Seat
                    </button>
                  )}
                </div>
              );
            })}
          </section>

          <section className="rounded-xl bg-surface border border-hairline p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {mySeats.length > 0 && (
                <button
                  onClick={() => sendAction("leave_seat")}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-elevated border border-hairline text-slate-300 hover:border-hairlineStrong"
                >
                  <LogOut className="w-4 h-4" /> Leave Seat / Switch Character
                </button>
              )}
              <button
                onClick={() => {
                  setSpectatorOverride(true);
                  sendAction("join_spectator", { playerId: null });
                  showToast("Entered Spectator Mode.");
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-elevated border border-hairline text-slate-300 hover:border-hairlineStrong"
              >
                <Eye className="w-4 h-4" /> Enter Spectator Mode
              </button>
            </div>

            <button
              disabled={room.seats.length !== 2}
              onClick={() => sendAction("start_match")}
              className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold transition-all ${
                room.seats.length === 2
                  ? "bg-slate-100 text-obsidian hover:bg-white cursor-pointer"
                  : "bg-elevated text-slate-500 border border-hairline cursor-not-allowed"
              }`}
            >
              <Play className="w-4 h-4" /> Start Match
            </button>
          </section>
        </main>
      ) : (
        game && (
          <MatchView
            room={room}
            clocks={clocks}
            flipped={flipped}
            selectedSq={selectedSq}
            legalMoves={legalMoves}
            pendingPromotion={pendingPromotion}
            isSpectating={isSpectating}
            confirmResign={confirmResign}
            onSquareClick={handleSquareClick}
            onPromote={(type) => {
              if (pendingPromotion) {
                sendAction("make_move", {
                  move: { from: pendingPromotion.from, to: pendingPromotion.to, promotion: type },
                });
                setPendingPromotion(null);
                setSelectedSq(null);
                setLegalMoves([]);
              }
            }}
            onCancelPromo={() => setPendingPromotion(null)}
            onAction={sendAction}
            onSetConfirmResign={setConfirmResign}
          />
        )
      )}

      {toast && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-lg bg-elevated border border-hairlineStrong text-xs font-medium text-slate-100 shadow-xl flex items-center gap-2 max-w-[92vw]">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

function MatchView({
  room,
  clocks,
  flipped,
  selectedSq,
  legalMoves,
  pendingPromotion,
  isSpectating,
  confirmResign,
  onSquareClick,
  onPromote,
  onCancelPromo,
  onAction,
  onSetConfirmResign,
}: {
  room: RoomState;
  clocks: { w: number; b: number };
  flipped: boolean;
  selectedSq: Square | null;
  legalMoves: Move[];
  pendingPromotion: Move | null;
  isSpectating: boolean;
  confirmResign: boolean;
  onSquareClick: (r: number, c: number) => void;
  onPromote: (type: PieceType) => void;
  onCancelPromo: () => void;
  onAction: (action: string, extra?: Record<string, unknown>) => void;
  onSetConfirmResign: (val: boolean) => void;
}) {
  const game = room.game!;
  const whitePlayer = getPlayer(game.whitePlayerId)!;
  const blackPlayer = getPlayer(game.blackPlayerId)!;
  const topColor: Color = flipped ? "w" : "b";
  const bottomColor: Color = flipped ? "b" : "w";
  const inCheckNow = game.status === "playing" && isInCheck(game.board, game.turn);
  const checkedPos = inCheckNow ? findKing(game.board, game.turn) : null;
  const rows = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const cols = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const activeIds = new Set([game.whitePlayerId, game.blackPlayerId]);
  const spectators = PLAYERS.filter((p) => !activeIds.has(p.id));

  const wScore = game.capturedByWhite.reduce((s, t) => s + PIECE_VALUES[t], 0);
  const bScore = game.capturedByBlack.reduce((s, t) => s + PIECE_VALUES[t], 0);
  const mat = { w: Math.max(0, wScore - bScore), b: Math.max(0, bScore - wScore) };

  const renderHUD = (color: Color) => {
    const player = color === "w" ? whitePlayer : blackPlayer;
    const isTurn = game.status === "playing" && game.turn === color;
    const ms = clocks[color];
    const isLow = ms < LOW_TIME_THRESHOLD_MS;
    const captured = color === "w" ? game.capturedByWhite : game.capturedByBlack;
    const capColor: Color = color === "w" ? "b" : "w";

    return (
      <div
        className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-surface border ${
          isTurn ? "border-emerald-500/60" : "border-hairline"
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-10 h-10 sm:w-11 sm:h-11 rounded-lg overflow-hidden border bg-obsidian shrink-0 ${
              isTurn ? "border-emerald-500/80" : "border-hairlineStrong"
            }`}
          >
            <img
              src={player.avatar}
              alt={player.name}
              className={`w-full h-full object-cover ${player.focalClass}`}
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span
                className={`w-2.5 h-2.5 rounded-sm border shrink-0 ${
                  color === "w" ? "bg-slate-100 border-slate-400" : "bg-obsidian border-slate-500"
                }`}
              />
              <span className="text-sm font-semibold text-slate-100 truncate">{player.name}</span>
              <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-elevated text-slate-400 border border-hairline">
                {color === "w" ? "White" : "Black"}
              </span>
            </div>
            <div className="flex items-center min-h-[16px] mt-0.5">
              {captured.map((t, i) => (
                <span key={i} className="inline-block w-3.5 h-3.5 -ml-0.5 first:ml-0">
                  <ChessPieceSVG piece={{ type: t, color: capColor }} className="w-full h-full" />
                </span>
              ))}
              {mat[color] > 0 && (
                <span className="ml-1.5 text-[11px] font-mono font-semibold text-slate-400">
                  +{mat[color]}
                </span>
              )}
            </div>
          </div>
        </div>
        <div
          className={`px-3 py-1.5 rounded-lg border font-mono text-base sm:text-lg font-semibold tabular-nums shrink-0 ${
            isTurn
              ? isLow
                ? "bg-red-950/60 border-red-600/80 text-red-400"
                : "bg-elevated border-emerald-500/50 text-white"
              : isLow
              ? "bg-obsidian border-red-900/60 text-red-400/80"
              : "bg-obsidian border-hairline text-slate-400"
          }`}
        >
          {formatClock(ms)}
        </div>
      </div>
    );
  };

  const pairs = [];
  for (let i = 0; i < game.history.length; i += 2) {
    pairs.push({ num: Math.floor(i / 2) + 1, w: game.history[i], b: game.history[i + 1] ?? null });
  }

  return (
    <main className="flex-1 w-full max-w-6xl mx-auto px-2.5 sm:px-5 py-3 sm:py-5">
      {game.sideBannerVisible && game.history.length === 0 && (
        <div className="mb-3 rounded-xl bg-surface border border-hairlineStrong px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-200">
            <Shuffle className="w-4 h-4 shrink-0" />
            <span>
              <strong className="text-white">Sides Randomized (50/50):</strong> {whitePlayer.name} plays{" "}
              <strong className="text-white">White</strong> (moves first) · {blackPlayer.name} plays{" "}
              <strong className="text-slate-300">Black</strong>
            </span>
          </div>
          <span className="font-mono text-[11px] text-slate-400">Match #{room.matchCount}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start">
        <div className="flex flex-col items-center gap-2.5 w-full">
          <div className="w-full max-w-[560px]">{renderHUD(topColor)}</div>

          <div className="board-container relative rounded-lg overflow-hidden border border-hairlineStrong shadow-2xl grid grid-cols-8 grid-rows-8 mx-auto">
            {rows.map((r, ri) =>
              cols.map((c, ci) => {
                const isLight = (r + c) % 2 === 0;
                const piece = game.board[r][c];
                const isSel = selectedSq?.r === r && selectedSq?.c === c;
                const isLast =
                  game.lastMove &&
                  ((game.lastMove.from.r === r && game.lastMove.from.c === c) ||
                    (game.lastMove.to.r === r && game.lastMove.to.c === c));
                const legal = legalMoves.find((m) => m.to.r === r && m.to.c === c);
                const isCheckedSq = checkedPos?.r === r && checkedPos?.c === c;

                let bg = isLight ? "sq-light" : "sq-dark";
                if (isLast) bg = isLight ? "sq-last-light" : "sq-last-dark";
                if (isSel) bg = "sq-selected";
                if (isCheckedSq) bg += " sq-check";

                return (
                  <button
                    key={`${r}-${c}`}
                    type="button"
                    aria-label={toAlg(r, c)}
                    onClick={() => onSquareClick(r, c)}
                    className={`relative w-full h-full flex items-center justify-center ${bg} focus:outline-none`}
                  >
                    {ci === 0 && (
                      <span
                        className={`absolute top-0.5 left-1 text-[9px] sm:text-[10px] font-mono font-semibold leading-none pointer-events-none ${
                          isLight ? "text-slate-700/80" : "text-slate-300/75"
                        }`}
                      >
                        {8 - r}
                      </span>
                    )}
                    {ri === 7 && (
                      <span
                        className={`absolute bottom-0.5 right-1 text-[9px] sm:text-[10px] font-mono font-semibold leading-none pointer-events-none ${
                          isLight ? "text-slate-700/80" : "text-slate-300/75"
                        }`}
                      >
                        {FILES[c]}
                      </span>
                    )}
                    {piece && <ChessPieceSVG piece={piece} />}
                    {legal &&
                      (legal.capture || piece ? (
                        <span className="absolute inset-[5%] rounded-full border-4 border-obsidian/40 pointer-events-none" />
                      ) : (
                        <span className="w-[28%] h-[28%] rounded-full bg-obsidian/35 pointer-events-none" />
                      ))}
                  </button>
                );
              })
            )}

            {pendingPromotion && (
              <div className="absolute inset-0 bg-obsidian/80 backdrop-blur-[2px] z-20 flex items-center justify-center p-4">
                <div className="bg-surface border border-hairlineStrong rounded-xl p-4 w-full max-w-[260px] text-center">
                  <div className="text-xs font-mono uppercase tracking-wider text-slate-400 mb-3">
                    Promote Pawn
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {(["q", "r", "b", "n"] as PieceType[]).map((t) => (
                      <button
                        key={t}
                        onClick={() => onPromote(t)}
                        className="aspect-square rounded-lg bg-elevated border border-hairline hover:border-slate-300 flex items-center justify-center p-1.5"
                      >
                        <ChessPieceSVG piece={{ type: t, color: game.turn }} className="w-full h-full" />
                      </button>
                    ))}
                  </div>
                  <button onClick={onCancelPromo} className="mt-3 text-xs text-slate-400 hover:text-slate-200">
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {game.status === "finished" && game.result && (
              <div className="absolute inset-0 bg-obsidian/85 backdrop-blur-[2px] z-20 flex items-center justify-center p-4">
                <div className="bg-surface border border-hairlineStrong rounded-xl p-5 w-full max-w-xs text-center shadow-2xl">
                  <div className="w-10 h-10 rounded-full bg-elevated border border-hairlineStrong mx-auto flex items-center justify-center text-slate-200 mb-3">
                    <Trophy className="w-5 h-5" />
                  </div>
                  <div className="text-[11px] font-mono uppercase tracking-widest text-slate-400">
                    {game.result.reason}
                  </div>
                  <h3 className="text-lg font-semibold text-white mt-1">
                    {game.result.winner === "draw"
                      ? "Match Drawn"
                      : `${(game.result.winner === "w" ? whitePlayer : blackPlayer).name} Wins`}
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">{game.result.label}</p>
                  <div className="mt-4 flex flex-col gap-2">
                    <button
                      onClick={() => onAction("rematch")}
                      className="w-full py-2.5 px-4 rounded-lg bg-slate-100 text-obsidian text-xs font-semibold hover:bg-white inline-flex items-center justify-center gap-1.5"
                    >
                      <Shuffle className="w-4 h-4" /> Rematch (Randomize Sides)
                    </button>
                    <button
                      onClick={() => onAction("rotate_players")}
                      className="w-full py-2 px-4 rounded-lg bg-elevated border border-hairline text-slate-300 text-xs font-medium hover:border-hairlineStrong inline-flex items-center justify-center gap-1.5"
                    >
                      <RotateCcw className="w-4 h-4" /> New Match / Rotate Players
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="w-full max-w-[560px]">{renderHUD(bottomColor)}</div>
        </div>

        <aside className="w-full max-w-[560px] lg:max-w-none mx-auto flex flex-col gap-3">
          <div className="rounded-xl bg-surface border border-hairline p-3 flex flex-col gap-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono uppercase tracking-wider text-slate-400">Match Status</span>
              <span className={`font-medium ${inCheckNow ? "text-red-400" : "text-slate-200"}`}>
                {game.status === "finished"
                  ? game.result?.reason
                  : `${game.turn === "w" ? whitePlayer.shortName : blackPlayer.shortName} to move`}
              </span>
            </div>

            {game.drawOfferBy && game.status === "playing" && !isSpectating && (
              <div className="rounded-lg bg-elevated border border-hairlineStrong p-2.5 flex items-center justify-between gap-2 text-xs">
                <span>
                  {(game.drawOfferBy === "w" ? whitePlayer : blackPlayer).shortName} offered a draw
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => onAction("accept_draw")}
                    className="px-2.5 py-1 rounded bg-slate-100 text-obsidian font-semibold"
                  >
                    Accept
                  </button>
                  <button
                    onClick={() => onAction("decline_draw")}
                    className="px-2.5 py-1 rounded bg-obsidian border border-hairline text-slate-300"
                  >
                    Decline
                  </button>
                </div>
              </div>
            )}

            {!isSpectating && game.status === "playing" && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  onClick={() => onAction("offer_draw")}
                  className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium bg-elevated border border-hairline text-slate-300 hover:border-hairlineStrong"
                >
                  <Handshake className="w-4 h-4" /> Offer Draw
                </button>
                {confirmResign ? (
                  <button
                    onClick={() => {
                      onSetConfirmResign(false);
                      onAction("resign");
                    }}
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold bg-red-950/80 border border-red-600/80 text-red-200"
                  >
                    <Flag className="w-4 h-4" /> Confirm Resign
                  </button>
                ) : (
                  <button
                    onClick={() => onSetConfirmResign(true)}
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium bg-elevated border border-hairline text-slate-300 hover:border-red-800/80 hover:text-red-300"
                  >
                    <Flag className="w-4 h-4" /> Resign
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl bg-surface border border-hairline overflow-hidden">
            <div className="px-3 py-2 border-b border-hairline flex items-center justify-between">
              <span className="text-xs font-medium text-slate-300">Move History</span>
              <span className="text-[11px] font-mono text-slate-500">{game.history.length} ply</span>
            </div>
            <div className="max-h-44 lg:max-h-64 overflow-y-auto font-mono text-xs divide-y divide-hairline/60">
              {pairs.length === 0 ? (
                <div className="text-slate-500 py-4 text-center">Awaiting White&apos;s opening move</div>
              ) : (
                pairs.map((row) => (
                  <div
                    key={row.num}
                    className={`grid grid-cols-[2.2rem_1fr_1fr] py-1.5 px-2.5 ${
                      row.num % 2 === 0 ? "bg-obsidian/40" : ""
                    }`}
                  >
                    <span className="text-slate-500">{row.num}.</span>
                    <span className="text-slate-100 font-medium">{row.w?.san}</span>
                    <span className="text-slate-300">{row.b?.san ?? ""}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl bg-surface border border-hairline p-3">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                <Eye className="w-4 h-4" /> Spectators & Bench
              </div>
              {isSpectating && (
                <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-elevated border border-hairlineStrong text-slate-300">
                  <Lock className="w-3 h-3" /> View Locked
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {spectators.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center gap-2 p-1.5 rounded-lg bg-obsidian border border-hairline"
                >
                  <img
                    src={p.avatar}
                    alt={p.name}
                    className={`w-8 h-8 rounded-md object-cover ${p.focalClass} border border-hairline shrink-0`}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-200 truncate">{p.name}</div>
                    <div className="text-[10px] text-slate-500 font-mono">Spectator</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}
