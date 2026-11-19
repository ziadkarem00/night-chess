import crypto from "crypto";
import { RoomState, Move, PieceType, Color } from "@/types/chess";
import {
  applyMoveOnBoard,
  boardPositionKey,
  computeSAN,
  createFreshGameState,
  getAllLegalMoves,
  getLegalMovesForSquare,
  isInCheck,
  isInsufficientMaterial,
} from "@/lib/chessEngine";

const KV_KEY = "night_chess_room_v1";

function createDefaultRoom(): RoomState {
  return {
    version: 1,
    updatedAt: Date.now(),
    phase: "lobby",
    seats: [],
    spectators: [],
    matchCount: 0,
    game: null,
  };
}

// Global in-memory fallback for local dev / single-instance Vercel runtime
const globalForRoom = globalThis as unknown as { __nightChessRoom?: RoomState };

function getKvConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
}

export async function getRoom(): Promise<RoomState> {
  const kv = getKvConfig();
  if (kv) {
    try {
      const res = await fetch(`${kv.url}/get/${KV_KEY}`, {
        headers: { Authorization: `Bearer ${kv.token}` },
        cache: "no-store",
      });
      if (res.ok) {
        const data = (await res.json()) as { result?: string | null };
        if (data.result) {
          return JSON.parse(data.result) as RoomState;
        }
      }
    } catch {
      // Fall through to in-memory
    }
  }
  if (!globalForRoom.__nightChessRoom) {
    globalForRoom.__nightChessRoom = createDefaultRoom();
  }
  return globalForRoom.__nightChessRoom;
}

export async function saveRoom(room: RoomState): Promise<RoomState> {
  room.version += 1;
  room.updatedAt = Date.now();
  globalForRoom.__nightChessRoom = room;

  const kv = getKvConfig();
  if (kv) {
    try {
      await fetch(`${kv.url}/set/${KV_KEY}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${kv.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(JSON.stringify(room)),
        cache: "no-store",
      });
    } catch {
      // Keep in-memory state intact
    }
  }
  return room;
}

function randomCoinFlip(): boolean {
  return crypto.randomInt(0, 2) === 0;
}

function commitClockAndCheckTimeout(room: RoomState): boolean {
  const game = room.game;
  if (!game || game.status !== "playing") return false;
  const now = Date.now();
  const elapsed = Math.max(0, now - game.lastTickAt);
  if (game.turn === "w") {
    game.whiteTimeMs = Math.max(0, game.whiteTimeMs - elapsed);
  } else {
    game.blackTimeMs = Math.max(0, game.blackTimeMs - elapsed);
  }
  game.lastTickAt = now;

  if (game.whiteTimeMs <= 0 || game.blackTimeMs <= 0) {
    const flagged: Color = game.whiteTimeMs <= 0 ? "w" : "b";
    const winner: Color = flagged === "w" ? "b" : "w";
    game.status = "finished";
    game.result = {
      winner,
      reason: "Timeout — Win on Time",
      label: `${winner === "w" ? "White" : "Black"} wins on Time`,
    };
    return true;
  }
  return false;
}

export interface RoomActionPayload {
  action:
    | "claim_seat"
    | "leave_seat"
    | "release_seat"
    | "join_spectator"
    | "start_match"
    | "make_move"
    | "resign"
    | "offer_draw"
    | "accept_draw"
    | "decline_draw"
    | "rematch"
    | "rotate_players"
    | "sync_timeout";
  clientId: string;
  playerId?: string | null;
  move?: { from: { r: number; c: number }; to: { r: number; c: number }; promotion?: PieceType };
}

export async function applyRoomAction(payload: RoomActionPayload): Promise<{ room: RoomState; error?: string }> {
  const room = await getRoom();
  const { action, clientId } = payload;

  if (action === "sync_timeout") {
    if (commitClockAndCheckTimeout(room)) {
      await saveRoom(room);
    }
    return { room };
  }

  if (action === "claim_seat" && payload.playerId) {
    if (room.phase === "match") return { room, error: "Match already in progress." };
    const existing = room.seats.find((s) => s.playerId === payload.playerId);
    if (existing) {
      if (existing.claimedByClientId === clientId) {
        room.seats = room.seats.filter((s) => s.playerId !== payload.playerId);
        return { room: await saveRoom(room) };
      }
      return { room, error: "Seat is already claimed by another player." };
    }
    if (room.seats.length >= 2) {
      return { room, error: "Both seats are filled. Enter Spectator Mode to watch." };
    }
    room.spectators = room.spectators.filter((s) => s.clientId !== clientId);
    room.seats.push({
      playerId: payload.playerId,
      claimedByClientId: clientId,
      claimedAt: Date.now(),
    });
    return { room: await saveRoom(room) };
  }

  if (action === "leave_seat") {
    room.seats = room.seats.filter((s) => s.claimedByClientId !== clientId);
    room.spectators = room.spectators.filter((s) => s.clientId !== clientId);
    return { room: await saveRoom(room) };
  }

  if (action === "release_seat" && payload.playerId && room.phase === "lobby") {
    room.seats = room.seats.filter((s) => s.playerId !== payload.playerId);
    return { room: await saveRoom(room) };
  }

  if (action === "join_spectator") {
    if (room.phase === "lobby") {
      room.seats = room.seats.filter((s) => s.claimedByClientId !== clientId);
    }
    const existing = room.spectators.find((s) => s.clientId === clientId);
    if (existing) {
      existing.playerId = payload.playerId ?? existing.playerId;
    } else {
      room.spectators.push({
        clientId,
        playerId: payload.playerId ?? null,
        joinedAt: Date.now(),
      });
    }
    return { room: await saveRoom(room) };
  }

  if (action === "start_match") {
    if (room.seats.length !== 2) return { room, error: "Two players are required to start." };
    const flip = randomCoinFlip();
    const whiteId = flip ? room.seats[0].playerId : room.seats[1].playerId;
    const blackId = flip ? room.seats[1].playerId : room.seats[0].playerId;
    room.phase = "match";
    room.matchCount += 1;
    room.game = createFreshGameState(whiteId, blackId);
    return { room: await saveRoom(room) };
  }

  if (action === "rematch" && room.game) {
    const flip = randomCoinFlip();
    const whiteId = flip ? room.game.whitePlayerId : room.game.blackPlayerId;
    const blackId = flip ? room.game.blackPlayerId : room.game.whitePlayerId;
    room.matchCount += 1;
    room.game = createFreshGameState(whiteId, blackId);
    return { room: await saveRoom(room) };
  }

  if (action === "rotate_players") {
    room.phase = "lobby";
    room.game = null;
    room.seats = [];
    room.spectators = [];
    return { room: await saveRoom(room) };
  }

  if (room.phase !== "match" || !room.game || room.game.status !== "playing") {
    return { room };
  }

  if (commitClockAndCheckTimeout(room)) {
    return { room: await saveRoom(room) };
  }

  const game = room.game;
  const mySeats = room.seats.filter((s) => s.claimedByClientId === clientId);
  if (mySeats.length === 0) {
    return { room, error: "Spectators cannot modify the active match." };
  }

  const activePlayerId = game.turn === "w" ? game.whitePlayerId : game.blackPlayerId;

  if (action === "make_move" && payload.move) {
    const controlsActive = mySeats.some((s) => s.playerId === activePlayerId);
    if (!controlsActive) {
      return { room, error: "It is not your turn." };
    }
    const legals = getLegalMovesForSquare(game, payload.move.from.r, payload.move.from.c);
    const matched = legals.find(
      (m) => m.to.r === payload.move!.to.r && m.to.c === payload.move!.to.c
    );
    if (!matched) {
      return { room, error: "Illegal move." };
    }

    const movingPiece = game.board[matched.from.r][matched.from.c]!;
    const finalized: Move = {
      ...matched,
      promotion: matched.isPromotion ? payload.move.promotion ?? "q" : undefined,
    };

    const nextBoard = applyMoveOnBoard(game.board, finalized);
    const nextCastling = { ...game.castling };
    if (movingPiece.type === "k") {
      if (movingPiece.color === "w") {
        nextCastling.wK = false;
        nextCastling.wQ = false;
      } else {
        nextCastling.bK = false;
        nextCastling.bQ = false;
      }
    }
    if (movingPiece.type === "r") {
      if (matched.from.r === 7 && matched.from.c === 0) nextCastling.wQ = false;
      if (matched.from.r === 7 && matched.from.c === 7) nextCastling.wK = false;
      if (matched.from.r === 0 && matched.from.c === 0) nextCastling.bQ = false;
      if (matched.from.r === 0 && matched.from.c === 7) nextCastling.bK = false;
    }
    if (matched.to.r === 7 && matched.to.c === 0) nextCastling.wQ = false;
    if (matched.to.r === 7 && matched.to.c === 7) nextCastling.wK = false;
    if (matched.to.r === 0 && matched.to.c === 0) nextCastling.bQ = false;
    if (matched.to.r === 0 && matched.to.c === 7) nextCastling.bK = false;

    const nextEP =
      movingPiece.type === "p" && matched.doublePush
        ? { r: (matched.from.r + matched.to.r) / 2, c: matched.from.c }
        : null;
    const nextTurn: Color = game.turn === "w" ? "b" : "w";
    const nextHalfmove = movingPiece.type === "p" || matched.capture ? 0 : game.halfmoveClock + 1;
    const nextFullmove = game.turn === "b" ? game.fullmoveNumber + 1 : game.fullmoveNumber;

    const tempNext = {
      ...game,
      board: nextBoard,
      turn: nextTurn,
      castling: nextCastling,
      enPassant: nextEP,
    };
    const oppInCheck = isInCheck(nextBoard, nextTurn);
    const oppHasNoMoves = getAllLegalMoves(tempNext).length === 0;
    const san = computeSAN(game, finalized, oppInCheck, oppHasNoMoves);

    if (matched.capture) {
      if (movingPiece.color === "w") game.capturedByWhite.push(matched.capture);
      else game.capturedByBlack.push(matched.capture);
    }

    game.board = nextBoard;
    game.turn = nextTurn;
    game.castling = nextCastling;
    game.enPassant = nextEP;
    game.halfmoveClock = nextHalfmove;
    game.fullmoveNumber = nextFullmove;
    game.lastMove = { from: matched.from, to: matched.to };
    game.drawOfferBy = null;
    game.sideBannerVisible = false;
    game.history.push({
      san,
      color: movingPiece.color,
      moveNumber: movingPiece.color === "w" ? game.fullmoveNumber : game.fullmoveNumber - 1,
    });

    const posKey = boardPositionKey(nextBoard, nextTurn, nextCastling, nextEP);
    game.positionCounts[posKey] = (game.positionCounts[posKey] || 0) + 1;

    if (oppHasNoMoves) {
      game.status = "finished";
      game.result = oppInCheck
        ? {
            winner: movingPiece.color,
            reason: "Checkmate",
            label: `${movingPiece.color === "w" ? "White" : "Black"} wins by Checkmate`,
          }
        : { winner: "draw", reason: "Stalemate", label: "Draw by Stalemate" };
    } else if (isInsufficientMaterial(nextBoard)) {
      game.status = "finished";
      game.result = { winner: "draw", reason: "Insufficient Material", label: "Draw — Insufficient Material" };
    } else if (game.positionCounts[posKey] >= 3) {
      game.status = "finished";
      game.result = { winner: "draw", reason: "Threefold Repetition", label: "Draw by Threefold Repetition" };
    } else if (game.halfmoveClock >= 100) {
      game.status = "finished";
      game.result = { winner: "draw", reason: "50-Move Rule", label: "Draw by 50-Move Rule" };
    }

    return { room: await saveRoom(room) };
  }

  const myColor: Color =
    mySeats.length === 1
      ? mySeats[0].playerId === game.whitePlayerId
        ? "w"
        : "b"
      : game.turn;

  if (action === "resign") {
    const winner: Color = myColor === "w" ? "b" : "w";
    game.status = "finished";
    game.result = {
      winner,
      reason: "Resignation",
      label: `${winner === "w" ? "White" : "Black"} wins by Resignation`,
    };
    return { room: await saveRoom(room) };
  }

  if (action === "offer_draw") {
    game.drawOfferBy = myColor;
    return { room: await saveRoom(room) };
  }

  if (action === "accept_draw" && game.drawOfferBy) {
    game.status = "finished";
    game.result = { winner: "draw", reason: "Mutual Agreement", label: "Draw by Agreement" };
    game.drawOfferBy = null;
    return { room: await saveRoom(room) };
  }

  if (action === "decline_draw") {
    game.drawOfferBy = null;
    return { room: await saveRoom(room) };
  }

  return { room };
}
