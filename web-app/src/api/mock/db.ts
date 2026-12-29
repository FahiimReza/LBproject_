import type {
  Address,
  AddressSnapshot,
  AdminSettings,
  Category,
  DispatchStatus,
  RequestStatus,
  Review,
  Role,
  Urgency,
  WorkerProfile,
  EventMsg,
} from '../types';

export interface UserRec {
  id: string;
  phone: string;
  email?: string;
  roles: Role[];
  createdAt: string;
  blocked?: boolean;
}
export interface CustomerRec {
  userId: string;
  fullName: string;
  addresses: Address[];
}
export interface WorkerRec extends WorkerProfile {
  createdAt: string;
  strikes: number;
}
export interface NoteRec {
  id: string;
  at: string;
  author: string;
  text: string;
}
export interface ReqRec {
  id: string;
  customerId: string;
  categoryId: string;
  description: string;
  photos: string[];
  urgency: Urgency;
  scheduledAt?: string;
  address: AddressSnapshot;
  radiusKm: number;
  status: RequestStatus;
  assignedWorkerId?: string;
  createdAt: string;
  acceptedAt?: string;
  startedAt?: string;
  completedAt?: string;
  expiresAt: string;
  cancelReason?: string;
  idempotencyKey?: string;
  review?: Review;
  reported?: boolean;
  etaMin?: number;
  notes: NoteRec[];
}
export interface DispatchRec {
  requestId: string;
  workerId: string;
  distanceKm: number;
  notifiedAt: string;
  status: DispatchStatus;
  respondedAt?: string;
}
export interface EventRec {
  id: string;
  requestId?: string;
  at: string;
  actor: string;
  kind: 'CREATED' | 'ACCEPTED' | 'UNMATCHED' | 'EXPIRED' | 'COMPLETED' | 'CANCELLED' | 'WORKER_PENDING' | 'DISPUTED' | 'OTHER';
  from?: RequestStatus;
  to?: RequestStatus;
  note?: string;
  /** English line (also what older saved demo data has). */
  text: string;
  msg?: EventMsg;
}
export interface AuditRec {
  id: string;
  at: string;
  actor: string;
  action: string;
  target: string;
  detail?: string;
}

export interface Db {
  v: number;
  seq: number;
  users: UserRec[];
  customers: CustomerRec[];
  workers: WorkerRec[];
  requests: ReqRec[];
  dispatches: DispatchRec[];
  events: EventRec[];
  categories: Category[];
  settings: AdminSettings;
  audit: AuditRec[];
}

export const DB_VERSION = 6;
const KEY = 'lb.mock.db';
const CHANNEL = 'lb.mock.changes';

let cache: Db | null = null;
const listeners = new Set<() => void>();
let channel: BroadcastChannel | null = null;

function ensureChannel() {
  if (channel || typeof BroadcastChannel === 'undefined') return;
  channel = new BroadcastChannel(CHANNEL);
  // Another tab (e.g. the worker app) changed the shared mock database: reload and tell our UI.
  channel.onmessage = () => {
    cache = null;
    listeners.forEach((l) => l());
  };
}

export function loadDb(seed: () => Db): Db {
  if (cache) return cache;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as Db;
      if (parsed.v === DB_VERSION) {
        cache = parsed;
        return cache;
      }
    }
  } catch {
    /* fall through to a fresh seed */
  }
  cache = seed();
  persist(cache);
  return cache;
}

function persist(db: Db) {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    // Quota exceeded (large photos): drop photo payloads and retry once.
    for (const r of db.requests) r.photos = [];
    for (const w of db.workers) if (w.photo && w.photo.length > 20000) w.photo = undefined;
    try {
      localStorage.setItem(KEY, JSON.stringify(db));
    } catch {
      /* give up silently; the in-memory copy still works for this tab */
    }
  }
}

/** Persist, notify this tab and the other tabs. */
export function commit(db: Db) {
  persist(db);
  ensureChannel();
  channel?.postMessage('changed');
  listeners.forEach((l) => l());
}

export function replaceDb(db: Db) {
  cache = db;
  commit(db);
}

export function subscribeDb(l: () => void): () => void {
  ensureChannel();
  listeners.add(l);
  return () => listeners.delete(l);
}

export function nextId(db: Db, prefix: string): string {
  db.seq += 1;
  return `${prefix}-${db.seq.toString(36).padStart(4, '0')}`;
}
