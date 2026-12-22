/** Kinds of work a mistri is saved under. */
export const TRADES = { tile_marble: 'Tile and marble mistri', mason: 'Raj mistri (mason)', plumber: 'Plumber', polish: 'Marble polishing', electrician: 'Electrician', carpenter: 'Carpenter', painter: 'Painter', helper: 'Helper', other: 'Other' } as const
export type Trade = keyof typeof TRADES
