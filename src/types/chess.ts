export type Color = "w" | "b";
export type PieceType = "p" | "n" | "b" | "r" | "q" | "k";

export interface Piece {
  type: PieceType;
  color: Color;
}

export interface Square {
  r: number;
  c: number;
}

export interface Move {
  from: Square;
  to: Square;
  capture?: PieceType | null;
  doublePush?: boolean;
  enPassant?: boolean;
  castle?: "K" | "Q";
  isPromotion?: boolean;
  promotion?: PieceType;
}

export interface CastlingRights {
  wK: boolean;
  wQ: boolean;
  bK: boolean;
  bQ: boolean;
}

export interface HistoryEntry {
  san: string;
  color: Color;
  moveNumber: number;
}

export interface MatchResult {
  winner: Color | "draw";
  reason: string;
  label: string;
}

export interface GameState {
  whitePlayerId: string;
  blackPlayerId: string;
  board: (Piece | null)[][];
  turn: Color;
  castling: CastlingRights;
  enPassant: Square | null;
  halfmoveClock: number;
  fullmoveNumber: number;
  positionCounts: Record<string, number>;
  history: HistoryEntry[];
  capturedByWhite: PieceType[];
  capturedByBlack: PieceType[];
  lastMove: { from: Square; to: Square } | null;
  whiteTimeMs: number;
  blackTimeMs: number;
  lastTickAt: number;
  status: "playing" | "finished";
  result: MatchResult | null;
  drawOfferBy: Color | null;
  sideBannerVisible: boolean;
}

export interface SeatClaim {
  playerId: string;
  claimedByClientId: string;
  claimedAt: number;
}

export interface SpectatorEntry {
  clientId: string;
  playerId: string | null;
  joinedAt: number;
}

export interface RoomState {
  version: number;
  updatedAt: number;
  phase: "lobby" | "match";
  seats: SeatClaim[];
  spectators: SpectatorEntry[];
  matchCount: number;
  game: GameState | null;
}

export interface PlayerProfile {
  id: string;
  name: string;
  shortName: string;
  avatar: string;
  focalClass: string;
}
