/**
 * FR-064 / FR-066: spectators' messages (text only for now). SCHEDULED: written before the race for a km, a
 * checkpoint or a running time; the phone downloads them and shows them itself. INSTANT: sent during the run,
 * fetched by the phone when it has a network.
 */
export type MessageTrigger = { kind: 'KM'; meters: number } | { kind: 'CHECKPOINT'; checkpointId: string } | { kind: 'ELAPSED'; ms: number };

export type MessageKind = 'SCHEDULED' | 'INSTANT';

export interface MessageRecord {
  id: string;
  runnerId: string;
  kind: MessageKind;
  /** SCHEDULED: the race it is for. */
  raceId?: string;
  /** INSTANT: the run it was sent to. */
  sessionId?: string;
  text: string;
  /** Optional name the spectator typed ("Mẹ", "Lan"). */
  authorName?: string;
  /** SCHEDULED only. */
  trigger?: MessageTrigger;
  /** A voice recording (WAV) in the private bucket. `text` may then be empty. */
  audio?: { key: string; durationMs: number };
  /**
   * Hash of a random key kept in the spectator's browser. Lets that browser edit or delete its own messages and
   * counts the per-browser limits, without any sign-in. Never sent back.
   */
  authorKeyHash: string;
  /** Hidden by the Runner: never shown on the phone (FR-064). */
  hidden: boolean;
  createdAt: number;
  updatedAt: number;
}

/** What a spectator sees of a message they wrote. */
export interface SpectatorMessage {
  id: string;
  kind: MessageKind;
  text: string;
  authorName?: string;
  trigger?: MessageTrigger;
  audio?: MessageAudio;
  createdAt: number;
  /** Scheduled messages can change until the race starts. */
  editable: boolean;
}

/** What the Runner (the phone, or the web) sees. */
export interface RunnerMessage {
  id: string;
  kind: MessageKind;
  text: string;
  authorName?: string;
  trigger?: MessageTrigger;
  audio?: MessageAudio;
  hidden: boolean;
  createdAt: number;
}

/** A voice recording as the phone or a browser gets it: a signed address that expires (`url` missing if signing failed). */
export interface MessageAudio {
  durationMs: number;
  url?: string;
  /** Epoch ms after which `url` no longer works: ask the list again. */
  urlExpiresAt?: number;
}

export interface MessageRepository {
  insert(m: MessageRecord): Promise<void>;
  update(m: MessageRecord): Promise<void>;
  findById(id: string): Promise<MessageRecord | undefined>;
  /** Oldest first. */
  listByRace(raceId: string): Promise<MessageRecord[]>;
  /** Oldest first; only those created after `after` when given. */
  listBySession(sessionId: string, after?: number): Promise<MessageRecord[]>;
  delete(id: string): Promise<void>;
  deleteByRace(raceId: string): Promise<void>;
  deleteBySession(sessionId: string): Promise<void>;
  deleteByRunner(runnerId: string): Promise<void>;
}

/** Proposed limits from the SRS, waiting for the owner's approval. */
export interface MessagesLimits {
  /** Characters of text (proposed 200). */
  maxTextLength: number;
  /** Characters of the author's name. */
  maxAuthorNameLength: number;
  /** Scheduled messages per browser per race (proposed 10). */
  maxScheduledPerBrowser: number;
  /** One instant message per this many ms per browser (FR-053: 30 s). */
  instantIntervalMs: number;
  /** Instant messages kept per run, so one link cannot fill the database. */
  maxInstantPerSession: number;
  /** Farthest km mark accepted (the web checks against the route length itself). */
  maxKmMeters: number;
  /** Longest running-time mark. */
  maxElapsedMs: number;
  /** Longest voice recording (proposed 20 s). */
  maxVoiceMs: number;
  /** Largest voice file accepted (bytes). */
  maxVoiceBytes: number;
  /** How long a signed voice address works (seconds). */
  voiceUrlTtlSec: number;
}
