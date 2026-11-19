import {
  CastlingRights,
  Color,
  GameState,
  Move,
  Piece,
  PieceType,
  Square,
} from "@/types/chess";
import { INITIAL_TIME_MS } from "@/lib/players";

export const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;
export const PIECE_VALUES: Record<PieceType, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

export function createInitialBoard(): (Piece | null)[][] {
  const backRank: PieceType[] = ["r", "n", "b", "q", "k", "b", "n", "r"];
  const board: (Piece | null)[][] = Array.from({ length: 8 }, () =>
    Array<Piece | null>(8).fill(null)
  );
  for (let c = 0; c < 8; c++) {
    board[0][c] = { type: backRank[c], color: "b" };
    board[1][c] = { type: "p", color: "b" };
    board[6][c] = { type: "p", color: "w" };
    board[7][c] = { type: backRank[c], color: "w" };
  }
  return board;
}

export function cloneBoard(board: (Piece | null)[][]): (Piece | null)[][] {
  return board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

export function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

export function toAlg(r: number, c: number): string {
  return FILES[c] + String(8 - r);
}

export function boardPositionKey(
  board: (Piece | null)[][],
  turn: Color,
  castling: CastlingRights,
  enPassant: Square | null
): string {
  let s = "";
  for (let r = 0; r < 8; r++) {
    let empty = 0;
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) {
        empty++;
      } else {
        if (empty) {
          s += empty;
          empty = 0;
        }
        s += p.color === "w" ? p.type.toUpperCase() : p.type;
      }
    }
    if (empty) s += empty;
    if (r < 7) s += "/";
  }
  const cast =
    (castling.wK ? "K" : "") +
      (castling.wQ ? "Q" : "") +
      (castling.bK ? "k" : "") +
      (castling.bQ ? "q" : "") || "-";
  const ep = enPassant ? toAlg(enPassant.r, enPassant.c) : "-";
  return `${s} ${turn} ${cast} ${ep}`;
}

export function findKing(board: (Piece | null)[][], color: Color): Square | null {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.type === "k" && p.color === color) return { r, c };
    }
  }
  return null;
}

export function isSquareAttacked(
  board: (Piece | null)[][],
  targetR: number,
  targetC: number,
  byColor: Color
): boolean {
  const pawnDir = byColor === "w" ? 1 : -1;
  for (const dc of [-1, 1]) {
    const pr = targetR + pawnDir;
    const pc = targetC + dc;
    if (inBounds(pr, pc)) {
      const p = board[pr][pc];
      if (p && p.color === byColor && p.type === "p") return true;
    }
  }
  const kDeltas = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1],
  ];
  for (const [dr, dc] of kDeltas) {
    const nr = targetR + dr;
    const nc = targetC + dc;
    if (inBounds(nr, nc)) {
      const p = board[nr][nc];
      if (p && p.color === byColor && p.type === "n") return true;
    }
  }
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const nr = targetR + dr;
      const nc = targetC + dc;
      if (inBounds(nr, nc)) {
        const p = board[nr][nc];
        if (p && p.color === byColor && p.type === "k") return true;
      }
    }
  }
  for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    let nr = targetR + dr;
    let nc = targetC + dc;
    while (inBounds(nr, nc)) {
      const p = board[nr][nc];
      if (p) {
        if (p.color === byColor && (p.type === "r" || p.type === "q")) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }
  for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    let nr = targetR + dr;
    let nc = targetC + dc;
    while (inBounds(nr, nc)) {
      const p = board[nr][nc];
      if (p) {
        if (p.color === byColor && (p.type === "b" || p.type === "q")) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }
  return false;
}

export function isInCheck(board: (Piece | null)[][], color: Color): boolean {
  const king = findKing(board, color);
  if (!king) return false;
  return isSquareAttacked(board, king.r, king.c, color === "w" ? "b" : "w");
}

export function applyMoveOnBoard(board: (Piece | null)[][], move: Move): (Piece | null)[][] {
  const next = cloneBoard(board);
  const piece = next[move.from.r][move.from.c];
  if (!piece) return next;
  next[move.from.r][move.from.c] = null;

  if (move.enPassant) {
    const capR = piece.color === "w" ? move.to.r + 1 : move.to.r - 1;
    next[capR][move.to.c] = null;
  }
  if (move.castle === "K") {
    const row = piece.color === "w" ? 7 : 0;
    next[row][5] = next[row][7];
    next[row][7] = null;
  } else if (move.castle === "Q") {
    const row = piece.color === "w" ? 7 : 0;
    next[row][3] = next[row][0];
    next[row][0] = null;
  }
  next[move.to.r][move.to.c] = {
    type: move.promotion ?? piece.type,
    color: piece.color,
  };
  return next;
}

function generatePseudoLegalMoves(game: GameState, r: number, c: number): Move[] {
  const { board } = game;
  const piece = board[r][c];
  if (!piece) return [];
  const color = piece.color;
  const opp: Color = color === "w" ? "b" : "w";
  const moves: Move[] = [];

  if (piece.type === "p") {
    const dir = color === "w" ? -1 : 1;
    const startRow = color === "w" ? 6 : 1;
    const promoRow = color === "w" ? 0 : 7;
    const r1 = r + dir;
    if (inBounds(r1, c) && !board[r1][c]) {
      moves.push({ from: { r, c }, to: { r: r1, c }, isPromotion: r1 === promoRow });
      const r2 = r + dir * 2;
      if (r === startRow && !board[r2][c]) {
        moves.push({ from: { r, c }, to: { r: r2, c }, doublePush: true });
      }
    }
    for (const dc of [-1, 1]) {
      const nc = c + dc;
      if (!inBounds(r1, nc)) continue;
      const target = board[r1][nc];
      if (target && target.color === opp) {
        moves.push({
          from: { r, c },
          to: { r: r1, c: nc },
          capture: target.type,
          isPromotion: r1 === promoRow,
        });
      } else if (game.enPassant && game.enPassant.r === r1 && game.enPassant.c === nc) {
        moves.push({
          from: { r, c },
          to: { r: r1, c: nc },
          capture: "p",
          enPassant: true,
        });
      }
    }
  } else if (piece.type === "n") {
    for (const [dr, dc] of [
      [-2, -1], [-2, 1], [-1, -2], [-1, 2],
      [1, -2], [1, 2], [2, -1], [2, 1],
    ]) {
      const nr = r + dr;
      const nc = c + dc;
      if (!inBounds(nr, nc)) continue;
      const t = board[nr][nc];
      if (!t || t.color === opp) {
        moves.push({ from: { r, c }, to: { r: nr, c: nc }, capture: t ? t.type : null });
      }
    }
  } else if (piece.type === "b" || piece.type === "r" || piece.type === "q") {
    const dirs: [number, number][] = [];
    if (piece.type !== "r") dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
    if (piece.type !== "b") dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
    for (const [dr, dc] of dirs) {
      let nr = r + dr;
      let nc = c + dc;
      while (inBounds(nr, nc)) {
        const t = board[nr][nc];
        if (!t) {
          moves.push({ from: { r, c }, to: { r: nr, c: nc } });
        } else {
          if (t.color === opp) {
            moves.push({ from: { r, c }, to: { r: nr, c: nc }, capture: t.type });
          }
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
  } else if (piece.type === "k") {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (!inBounds(nr, nc)) continue;
        const t = board[nr][nc];
        if (!t || t.color === opp) {
          moves.push({ from: { r, c }, to: { r: nr, c: nc }, capture: t ? t.type : null });
        }
      }
    }
    const homeRow = color === "w" ? 7 : 0;
    if (r === homeRow && c === 4 && !isSquareAttacked(board, homeRow, 4, opp)) {
      const canK = color === "w" ? game.castling.wK : game.castling.bK;
      const canQ = color === "w" ? game.castling.wQ : game.castling.bQ;
      if (
        canK &&
        !board[homeRow][5] &&
        !board[homeRow][6] &&
        board[homeRow][7]?.type === "r" &&
        board[homeRow][7]?.color === color &&
        !isSquareAttacked(board, homeRow, 5, opp) &&
        !isSquareAttacked(board, homeRow, 6, opp)
      ) {
        moves.push({ from: { r, c }, to: { r: homeRow, c: 6 }, castle: "K" });
      }
      if (
        canQ &&
        !board[homeRow][3] &&
        !board[homeRow][2] &&
        !board[homeRow][1] &&
        board[homeRow][0]?.type === "r" &&
        board[homeRow][0]?.color === color &&
        !isSquareAttacked(board, homeRow, 3, opp) &&
        !isSquareAttacked(board, homeRow, 2, opp)
      ) {
        moves.push({ from: { r, c }, to: { r: homeRow, c: 2 }, castle: "Q" });
      }
    }
  }
  return moves;
}

export function getLegalMovesForSquare(game: GameState, r: number, c: number): Move[] {
  const piece = game.board[r][c];
  if (!piece || piece.color !== game.turn) return [];
  return generatePseudoLegalMoves(game, r, c).filter((m) => {
    const testBoard = applyMoveOnBoard(game.board, {
      ...m,
      promotion: m.isPromotion ? "q" : undefined,
    });
    return !isInCheck(testBoard, piece.color);
  });
}

export function getAllLegalMoves(game: GameState): Move[] {
  const all: Move[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = game.board[r][c];
      if (p && p.color === game.turn) {
        all.push(...getLegalMovesForSquare(game, r, c));
      }
    }
  }
  return all;
}

export function isInsufficientMaterial(board: (Piece | null)[][]): boolean {
  const pieces: (Piece & { sqColor: number })[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.type !== "k") pieces.push({ ...p, sqColor: (r + c) % 2 });
    }
  }
  if (pieces.length === 0) return true;
  if (pieces.length === 1 && (pieces[0].type === "b" || pieces[0].type === "n")) return true;
  if (
    pieces.length === 2 &&
    pieces[0].type === "b" &&
    pieces[1].type === "b" &&
    pieces[0].color !== pieces[1].color &&
    pieces[0].sqColor === pieces[1].sqColor
  ) {
    return true;
  }
  return false;
}

export function computeSAN(
  game: GameState,
  move: Move,
  oppInCheck: boolean,
  oppHasNoMoves: boolean
): string {
  const piece = game.board[move.from.r][move.from.c];
  if (!piece) return "";
  let san = "";
  if (move.castle === "K") {
    san = "O-O";
  } else if (move.castle === "Q") {
    san = "O-O-O";
  } else {
    if (piece.type !== "p") {
      san += piece.type.toUpperCase();
      const others: Square[] = [];
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          if (r === move.from.r && c === move.from.c) continue;
          const p = game.board[r][c];
          if (p && p.color === piece.color && p.type === piece.type) {
            if (getLegalMovesForSquare(game, r, c).some((m) => m.to.r === move.to.r && m.to.c === move.to.c)) {
              others.push({ r, c });
            }
          }
        }
      }
      if (others.length > 0) {
        const sameFile = others.some((o) => o.c === move.from.c);
        const sameRank = others.some((o) => o.r === move.from.r);
        if (!sameFile) san += FILES[move.from.c];
        else if (!sameRank) san += String(8 - move.from.r);
        else san += toAlg(move.from.r, move.from.c);
      }
    } else if (move.capture) {
      san += FILES[move.from.c];
    }
    if (move.capture) san += "x";
    san += toAlg(move.to.r, move.to.c);
    if (move.promotion) san += "=" + move.promotion.toUpperCase();
  }
  if (oppInCheck) san += oppHasNoMoves ? "#" : "+";
  return san;
}

export function createFreshGameState(whitePlayerId: string, blackPlayerId: string): GameState {
  const board = createInitialBoard();
  const castling: CastlingRights = { wK: true, wQ: true, bK: true, bQ: true };
  const initKey = boardPositionKey(board, "w", castling, null);
  return {
    whitePlayerId,
    blackPlayerId,
    board,
    turn: "w",
    castling,
    enPassant: null,
    halfmoveClock: 0,
    fullmoveNumber: 1,
    positionCounts: { [initKey]: 1 },
    history: [],
    capturedByWhite: [],
    capturedByBlack: [],
    lastMove: null,
    whiteTimeMs: INITIAL_TIME_MS,
    blackTimeMs: INITIAL_TIME_MS,
    lastTickAt: Date.now(),
    status: "playing",
    result: null,
    drawOfferBy: null,
    sideBannerVisible: true,
  };
}

export function getLiveClocks(game: GameState | null): { w: number; b: number } {
  if (!game) return { w: INITIAL_TIME_MS, b: INITIAL_TIME_MS };
  if (game.status !== "playing") {
    return { w: Math.max(0, game.whiteTimeMs), b: Math.max(0, game.blackTimeMs) };
  }
  const elapsed = Math.max(0, Date.now() - game.lastTickAt);
  return {
    w: game.turn === "w" ? Math.max(0, game.whiteTimeMs - elapsed) : Math.max(0, game.whiteTimeMs),
    b: game.turn === "b" ? Math.max(0, game.blackTimeMs - elapsed) : Math.max(0, game.blackTimeMs),
  };
}

export function formatClock(ms: number): string {
  const clamped = Math.max(0, ms);
  if (clamped < 20000 && clamped > 0) {
    const sec = Math.floor(clamped / 1000);
    const tenths = Math.floor((clamped % 1000) / 100);
    return `00:${String(sec).padStart(2, "0")}.${tenths}`;
  }
  const totalSec = Math.ceil(clamped / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
