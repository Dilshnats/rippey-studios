// Famous sacrifice games (19th and early 20th century, public domain scores).

export type PlayerPhotoId = 'morphy' | 'duke' | 'reti' | 'tartakower' | 'lasker' | 'thomas';

export interface PlayerPhoto {
  name: string;
  /** File in public/chess/players: a cut-out made from the source below. */
  file: string;
  /** Where the original came from (all public domain or CC0, see CREDITS.md there). */
  source: string;
}

/** Cut-out portraits of the players, made from public-domain pictures on Wikimedia Commons. */
export const PLAYER_PHOTOS: Record<PlayerPhotoId, PlayerPhoto> = {
  morphy: { name: 'Paul Morphy', file: 'morphy.webp', source: 'Commons: Paul Morphy.jpg (public domain)' },
  duke: { name: 'Karl II, Duke of Brunswick', file: 'duke.webp', source: 'Commons: Rijksmuseum print RP-P-1911-4355, 1829 (CC0)' },
  reti: { name: 'Richard Réti', file: 'reti.webp', source: 'Commons: Richard Réti, Austrian National Library 9471305, 1920s (public domain), mirrored' },
  tartakower: { name: 'Savielly Tartakower', file: 'tartakower.webp', source: 'Commons: Dr. S. Tartakower & Ed. Lasker, Bain News Service 1924, LOC 2014716859 (public domain), mirrored' },
  lasker: { name: 'Edward Lasker', file: 'lasker.webp', source: 'Commons: Dr. S. Tartakower & Ed. Lasker, Bain News Service 1924, LOC 2014716859 (public domain)' },
  thomas: { name: 'George Thomas', file: 'thomas.webp', source: 'Commons: GeorgeThomas1947.jpg, Polygoon newsreel still 1947 (public domain)' },
};

export interface ChessGameDef {
  id: string;
  /** Big title shown at the top while the game plays. */
  title: string;
  /** Where and when, shown under the title. */
  place: string;
  white: string;
  black: string;
  /** Moves in SAN, separated by spaces, no move numbers. */
  moves: string;
  /** 0-based plies that get the brilliant (!!) treatment. */
  brilliant: number[];
  /** Quiet moves before this ply play twice as fast. */
  fastUntil: number;
  /** Cut-out portraits that hover beside the board (no picture of Count Isouard is known). */
  whitePhoto?: PlayerPhotoId;
  blackPhoto?: PlayerPhotoId;
}

export const CHESS_GAMES: ChessGameDef[] = [
  {
    id: 'opera',
    title: 'THE OPERA GAME',
    place: 'Paris, 1858',
    white: 'Paul Morphy',
    black: 'Duke Karl & Count Isouard',
    moves:
      'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#',
    brilliant: [30],
    fastUntil: 10,
    whitePhoto: 'morphy',
    blackPhoto: 'duke',
  },
  {
    id: 'reti',
    title: 'MATE IN 11 MOVES',
    place: 'Vienna, 1910',
    white: 'Richard Réti',
    black: 'Savielly Tartakower',
    moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Qd3 e5 dxe5 Qa5+ Bd2 Qxe5 O-O-O Nxe4 Qd8+ Kxd8 Bg5+ Kc7 Bd8#',
    brilliant: [16],
    fastUntil: 8,
    whitePhoto: 'reti',
    blackPhoto: 'tartakower',
  },
  {
    id: 'lasker',
    title: 'THE KING HUNT',
    place: 'London, 1912',
    white: 'Edward Lasker',
    black: 'George Thomas',
    moves:
      'd4 e6 Nf3 f5 Nc3 Nf6 Bg5 Be7 Bxf6 Bxf6 e4 fxe4 Nxe4 b6 Ne5 O-O Bd3 Bb7 Qh5 Qe7 Qxh7+ Kxh7 Nxf6+ Kh6 Neg4+ Kg5 h4+ Kf4 g3+ Kf3 Be2+ Kg2 Rh2+ Kg1 Kd2#',
    brilliant: [20],
    fastUntil: 10,
    whitePhoto: 'lasker',
    blackPhoto: 'thomas',
  },
];
