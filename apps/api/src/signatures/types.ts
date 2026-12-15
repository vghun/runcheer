/** A pen stroke: points [x, y], 0..1 inside the signing box (x across, y down). Same shape as geo-core `Stroke`. */
export type Stroke = Array<[number, number]>;

/**
 * A supporter's handwritten wish + signature for a race's award (owner's decision 14/12/2026). No name is stored:
 * the drawing is all there is. One per browser per race; signing again replaces it.
 */
export interface SignatureRecord {
  id: string;
  raceId: string;
  /** Owner of the race (for deleting an account). */
  runnerId: string;
  /** sha256 of the browser's random key; the key itself is never kept. */
  authorKeyHash: string;
  strokes: Stroke[];
  /** Hidden by the Runner: not on the award. */
  hidden: boolean;
  /** Order on the award, set by the Runner (0 first). */
  position: number;
  createdAt: number;
  updatedAt: number;
}

/** What the Runner sees. */
export interface RunnerSignature {
  id: string;
  strokes: Stroke[];
  hidden: boolean;
  position: number;
  createdAt: number;
  updatedAt: number;
}

export interface SignatureRepository {
  insert(record: SignatureRecord): Promise<void>;
  update(record: SignatureRecord): Promise<void>;
  findById(id: string): Promise<SignatureRecord | undefined>;
  /** In award order (position, then oldest first). */
  listByRace(raceId: string): Promise<SignatureRecord[]>;
  delete(id: string): Promise<void>;
  deleteByRace(raceId: string): Promise<void>;
  deleteByRunner(runnerId: string): Promise<void>;
}

/** Proposed limits, not approved by the owner. */
export interface SignaturesLimits {
  maxStrokes: number;
  maxPoints: number;
  /** Size of the strokes as JSON. */
  maxBytes: number;
  /** Signing (or redrawing) at most this often per browser per hour. */
  maxPerHour: number;
  /** Signatures one race can hold. */
  maxPerRace: number;
}
