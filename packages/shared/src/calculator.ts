import { mm2ToSqft, round, safeCeil, sqftToSqm, toMm, type LengthUnit } from './units.ts'

export type TileCalcInput = {
  roomLength: number; roomWidth: number; roomUnit: LengthUnit; rooms: number
  tileLength: number; tileWidth: number; tileUnit: LengthUnit
  wastagePercent: number
  tilesPerBox?: number
  /** Price of one box, if known. */
  pricePerBox?: number
}
export type TileCalcResult = {
  roomAreaSqft: number; roomAreaSqm: number; tileAreaSqft: number
  tilesWithoutWastage: number; tilesRequired: number; extraTiles: number
  boxesRequired: number | null; coverageSqft: number; estimatedCost: number | null
}

export function calculateTiles(i: TileCalcInput): TileCalcResult | null {
  const positive = [i.roomLength, i.roomWidth, i.rooms, i.tileLength, i.tileWidth]
  if (positive.some((n) => !Number.isFinite(n) || n <= 0)) return null
  if (!Number.isFinite(i.wastagePercent) || i.wastagePercent < 0) return null
  const room = toMm(i.roomLength, i.roomUnit) * toMm(i.roomWidth, i.roomUnit) * i.rooms
  const tile = toMm(i.tileLength, i.tileUnit) * toMm(i.tileWidth, i.tileUnit)
  // Round up once, at the end: rounding both steps would over-order.
  const base = safeCeil(room / tile)
  const tiles = safeCeil((room / tile) * (1 + i.wastagePercent / 100))
  const boxes = i.tilesPerBox && i.tilesPerBox > 0 ? Math.ceil(tiles / i.tilesPerBox) : null
  const supplied = boxes !== null ? boxes * i.tilesPerBox! : tiles
  const roomSqft = mm2ToSqft(room)
  return {
    roomAreaSqft: round(roomSqft), roomAreaSqm: round(sqftToSqm(roomSqft)),
    tileAreaSqft: round(mm2ToSqft(tile), 3),
    tilesWithoutWastage: base, tilesRequired: tiles, extraTiles: tiles - base,
    boxesRequired: boxes, coverageSqft: round(mm2ToSqft(tile * supplied)),
    estimatedCost: boxes !== null && i.pricePerBox ? round(boxes * i.pricePerBox) : null,
  }
}
