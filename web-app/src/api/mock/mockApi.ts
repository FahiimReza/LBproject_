import { distanceBand, haversineKm, snapToGrid } from '../../lib/geo';
import { guessCategoryId } from '../../lib/classify';
import { normalizeBdPhone } from '../../lib/phone';
import { msg, msgEnglish } from '../../lib/eventMsg';
import {
  ApiError,
  type Address,
  type AdminCustomerDetail,
  type AdminRequestDetail,
  type AdminRequestFilter,
  type AdminRequestRow,
  type AdminStats,
  type Api,
  type AppId,
  type CustomerProfile,
  type CustomerRequest,
  type EventMsg,
  type GeoPoint,
  type Job,
  type NewRequestInput,
  type Offer,
  type Role,
  type Session,
  type WorkerCard,
  type WorkerProfile,
} from '../types';
import { commit, loadDb, nextId, replaceDb, subscribeDb, type Db, type DispatchRec, type EventRec, type ReqRec, type UserRec, type WorkerRec } from './db';
import { buildSeed, CATEGORIES } from './seed';

const LATENCY = 180;
const OTP = '123456';
const OWNER = { email: 'owner@lbproject.demo', password: 'demo1234', totp: '123456' };
const HINTS = { customerPhone: '01811000001', workerPhone: '01711000001', otp: OTP, ownerEmail: OWNER.email, ownerPassword: OWNER.password, ownerTotp: OWNER.totp };

const db = (): Db => loadDb(buildSeed);
const delay = <T,>(v: T): Promise<T> => new Promise((r) => setTimeout(() => r(structuredClone(v)), LATENCY));
const iso = (ms = Date.now()) => new Date(ms).toISOString();
const ms = (s: string) => Date.parse(s);
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const sessionKey = (app: AppId) => `lb.session.${app}`;
function readSession(app: AppId): Session | null {
  try {
    const raw = localStorage.getItem(sessionKey(app));
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}
function need(app: AppId, role: Role): Session {
  const s = readSession(app);
  if (!s || s.role !== role) throw new ApiError(401, 'UNAUTHORIZED', 'Please sign in again');
  return s;
}

// ------------------------------------------------------------------ helpers

function ev(d: Db, r: ReqRec | undefined, kind: EventRec['kind'], m: EventMsg, actor: string, from?: ReqRec['status'], to?: ReqRec['status'], note?: string) {
  d.events.push({ id: nextId(d, 'ev'), requestId: r?.id, at: iso(), actor, kind, from, to, note, text: msgEnglish(m), msg: m });
}
function audit(d: Db, action: string, target: string, detail?: string) {
  d.audit.push({ id: nextId(d, 'aud'), at: iso(), actor: OWNER.email, action, target, detail });
}
const catName = (d: Db, id: string) => d.categories.find((c) => c.id === id)?.nameEn ?? id;
const catNames = (d: Db, id: string) => { const c = d.categories.find((x) => x.id === id); return { categoryEn: c?.nameEn ?? id, categoryBn: c?.nameBn }; };
const workerOf = (d: Db, id?: string) => (id ? d.workers.find((w) => w.userId === id) : undefined);
const customerOf = (d: Db, id: string) => d.customers.find((c) => c.userId === id)!;
const userOf = (d: Db, id: string) => d.users.find((u) => u.id === id)!;
const hasActiveJob = (d: Db, workerId: string) => d.requests.some((r) => r.assignedWorkerId === workerId && (r.status === 'ACCEPTED' || r.status === 'IN_PROGRESS'));
const windowMs = (d: Db, u: ReqRec['urgency']) => (u === 'ASAP' ? d.settings.windowAsapMinutes : u === 'TODAY' ? d.settings.windowTodayMinutes : d.settings.windowScheduledMinutes) * 60000;

/** The geo query: both radii must hold; nearest first; capped. */
function eligibleWorkers(d: Db, r: ReqRec, excludeIds: Set<string> = new Set()) {
  const out: { w: WorkerRec; km: number }[] = [];
  for (const w of d.workers) {
    if (w.status !== 'ACTIVE' || !w.isAvailable || !w.base || excludeIds.has(w.userId)) continue;
    if (!w.services.some((s) => s.categoryId === r.categoryId)) continue;
    if (hasActiveJob(d, w.userId)) continue; // one active job at a time (Q13)
    if (w.userId === r.customerId) continue; // a person who is both customer and worker is never offered their own job
    const km = haversineKm(w.base, r.address);
    if (km <= r.radiusKm && km <= w.serviceRadiusKm) out.push({ w, km });
  }
  return out.sort((a, b) => a.km - b.km);
}

function dispatch(d: Db, r: ReqRec): number {
  const already = new Set(d.dispatches.filter((x) => x.requestId === r.id).map((x) => x.workerId));
  const room = Math.max(0, d.settings.maxNotified - already.size);
  const found = eligibleWorkers(d, r, already).slice(0, room);
  for (const { w, km } of found) d.dispatches.push({ requestId: r.id, workerId: w.userId, distanceKm: +km.toFixed(2), notifiedAt: iso(), status: 'NOTIFIED' });
  return found.length;
}

/** The "scheduler": expiry and auto-close. Runs before every read and on a timer. */
function tick(d: Db): boolean {
  let changed = false;
  const t = Date.now();
  for (const r of d.requests) {
    if (r.status === 'OPEN' && ms(r.expiresAt) <= t) {
      const mine = d.dispatches.filter((x) => x.requestId === r.id);
      const live = mine.filter((x) => x.status === 'NOTIFIED' || x.status === 'VIEWED');
      live.forEach((x) => (x.status = 'EXPIRED'));
      r.status = mine.length ? 'EXPIRED' : 'UNMATCHED';
      ev(d, r, r.status === 'EXPIRED' ? 'EXPIRED' : 'UNMATCHED', msg(r.status === 'EXPIRED' ? 'ev.windowPassed' : 'ev.noneInRange'), 'system', 'OPEN', r.status);
      changed = true;
    }
    if (r.status === 'COMPLETED' && r.completedAt && t - ms(r.completedAt) > 48 * 3600000) {
      r.status = 'CLOSED';
      ev(d, r, 'OTHER', msg('ev.autoClosed'), 'system', 'COMPLETED', 'CLOSED');
      changed = true;
    }
  }
  return changed;
}
const live = (): Db => {
  const d = db();
  if (tick(d)) commit(d);
  return d;
};

function workerCard(d: Db, r: ReqRec): WorkerCard | undefined {
  const w = workerOf(d, r.assignedWorkerId);
  if (!w) return undefined;
  return { name: w.displayName, photo: w.photo, rating: w.ratingAvg, ratingCount: w.ratingCount, completedJobs: w.completedJobs, phone: w.phone, etaMin: r.etaMin };
}
function customerView(d: Db, r: ReqRec): CustomerRequest {
  const showWorker = ['ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'DISPUTED'].includes(r.status);
  return {
    id: r.id, status: r.status, categoryId: r.categoryId, description: r.description, photos: r.photos, urgency: r.urgency, scheduledAt: r.scheduledAt, address: r.address,
    radiusKm: r.radiusKm, createdAt: r.createdAt, expiresAt: r.expiresAt, acceptedAt: r.acceptedAt, completedAt: r.completedAt, cancelReason: r.cancelReason,
    notifiedCount: d.dispatches.filter((x) => x.requestId === r.id).length, worker: showWorker ? workerCard(d, r) : undefined, review: r.review, reported: r.reported,
  };
}
function jobView(d: Db, r: ReqRec, w: WorkerRec): Job {
  const c = customerOf(d, r.customerId);
  return {
    id: r.id, status: r.status, categoryId: r.categoryId, description: r.description, photos: r.photos, urgency: r.urgency, scheduledAt: r.scheduledAt,
    customerName: c.fullName, customerPhone: userOf(d, r.customerId).phone, address: r.address, distanceKm: w.base ? +haversineKm(w.base, r.address).toFixed(1) : 0,
    acceptedAt: r.acceptedAt ?? r.createdAt, startedAt: r.startedAt, completedAt: r.completedAt, review: r.review,
  };
}
function rowView(d: Db, r: ReqRec): AdminRequestRow {
  const c = customerOf(d, r.customerId);
  return {
    id: r.id, createdAt: r.createdAt, status: r.status, categoryId: r.categoryId, customerName: c.fullName, customerPhone: userOf(d, r.customerId).phone, area: r.address.area, point: { lat: r.address.lat, lon: r.address.lon },
    radiusKm: r.radiusKm, urgency: r.urgency, notified: d.dispatches.filter((x) => x.requestId === r.id).length, workerName: workerOf(d, r.assignedWorkerId)?.displayName,
  };
}
function detailView(d: Db, r: ReqRec): AdminRequestDetail {
  const w = workerOf(d, r.assignedWorkerId);
  const u = userOf(d, r.customerId);
  return {
    ...rowView(d, r), customerId: r.customerId, customerEmail: u.email, description: r.description, photos: r.photos, address: r.address, expiresAt: r.expiresAt, scheduledAt: r.scheduledAt,
    assignedWorkerId: r.assignedWorkerId, assignedWorkerPhone: w?.phone,
    dispatches: d.dispatches.filter((x) => x.requestId === r.id).sort((a, b) => a.distanceKm - b.distanceKm).map((x) => ({
      workerId: x.workerId, workerName: workerOf(d, x.workerId)?.displayName ?? '?', workerPhone: workerOf(d, x.workerId)?.phone ?? '', distanceKm: x.distanceKm, notifiedAt: x.notifiedAt, status: x.status, respondedAt: x.respondedAt,
    })),
    timeline: d.events.filter((e) => e.requestId === r.id).map((e) => ({ id: e.id, at: e.at, actor: e.actor, from: e.from, to: e.to, note: e.note ?? (e.msg ? undefined : e.text), msg: e.msg })),
    notes: r.notes, review: r.review, reported: r.reported,
  };
}
function workerProfileView(w: WorkerRec): WorkerProfile {
  const { createdAt: _c, strikes: _s, ...p } = w;
  void _c; void _s;
  return p;
}

function own(d: Db, s: Session, id: string): ReqRec {
  const r = d.requests.find((x) => x.id === id);
  if (!r || r.customerId !== s.userId) throw new ApiError(404, 'NOT_FOUND'); // never leak whether the id exists
  return r;
}
function accepted(d: Db, r: ReqRec, workerId: string, actor: string) {
  const from = r.status;
  r.status = 'ACCEPTED';
  r.assignedWorkerId = workerId;
  r.acceptedAt = iso();
  const wr = d.dispatches.find((x) => x.requestId === r.id && x.workerId === workerId);
  r.etaMin = Math.max(8, Math.round(((wr?.distanceKm ?? 5) / 18) * 60) + 4);
  for (const x of d.dispatches.filter((x) => x.requestId === r.id)) {
    if (x.workerId === workerId) { x.status = 'ACCEPTED'; x.respondedAt = iso(); }
    else if (x.status === 'NOTIFIED' || x.status === 'VIEWED') { x.status = 'LOST'; x.respondedAt = iso(); }
  }
  ev(d, r, 'ACCEPTED', msg('ev.accepted', { name: workerOf(d, workerId)!.displayName }), actor, from, 'ACCEPTED');
}

// ------------------------------------------------------------------ the client

const otpAttempts = new Map<string, number>();


export const mockApi: Api = {
  capabilities: { categoryAdmin: true, customerBlocking: true, audit: true, documentRemoval: true },
  subscribe: (l) => subscribeDb(l),

  auth: {
    async requestOtp(phone) {
      if (!normalizeBdPhone(phone)) throw new ApiError(400, 'INVALID_PHONE');
      return delay({ sent: true as const, devHint: `Demo mode: the code is ${OTP}` });
    },
    async verifyOtp(phone, code, app) {
      const p = normalizeBdPhone(phone);
      if (!p) throw new ApiError(400, 'INVALID_PHONE');
      const n = (otpAttempts.get(p) ?? 0) + 1;
      otpAttempts.set(p, n);
      if (n > 5) throw new ApiError(429, 'RATE_LIMITED');
      if (code !== OTP) throw new ApiError(401, 'UNAUTHORIZED');
      otpAttempts.delete(p);
      const d = db();
      let u: UserRec | undefined = d.users.find((x) => x.phone === p);
      if (!u) {
        u = { id: nextId(d, 'u'), phone: p, roles: [], createdAt: iso() };
        d.users.push(u);
      }
      if (u.blocked) throw new ApiError(403, 'ACCOUNT_BLOCKED');
      const role: Role = app === 'customer' ? 'CUSTOMER' : 'WORKER';
      if (!u.roles.includes(role)) u.roles.push(role);
      let isNew = false;
      if (role === 'CUSTOMER') {
        let c = d.customers.find((x) => x.userId === u!.id);
        if (!c) { c = { userId: u.id, fullName: '', addresses: [] }; d.customers.push(c); }
        isNew = !c.fullName;
      } else {
        let w = d.workers.find((x) => x.userId === u!.id);
        if (!w) {
          w = {
            userId: u.id, phone: p, displayName: '', bio: '', yearsExperience: 0, languages: ['Bangla'], status: 'DRAFT', isAvailable: false, serviceRadiusKm: 10, privateAddress: '',
            services: [], documents: [], ratingAvg: 0, ratingCount: 0, completedJobs: 0, notifyPush: true, notifySms: false, hours: 'Sat–Thu · 8:00–20:00', createdAt: iso(), strikes: 0,
          };
          d.workers.push(w);
        }
        isNew = w.status === 'DRAFT';
      }
      commit(d);
      const session: Session = { token: `mock.${u.id}.${Date.now()}`, userId: u.id, role, phone: p, email: u.email };
      localStorage.setItem(sessionKey(app), JSON.stringify(session));
      return delay({ session, isNewUser: isNew });
    },
    async ownerLogin(email, password, totp) {
      if (email.trim().toLowerCase() !== OWNER.email || password !== OWNER.password) throw new ApiError(401, 'UNAUTHORIZED');
      if (totp !== OWNER.totp) throw new ApiError(401, 'UNAUTHORIZED');
      const session: Session = { token: `mock.owner.${Date.now()}`, userId: 'u-owner', role: 'OWNER', email: OWNER.email };
      localStorage.setItem(sessionKey('owner'), JSON.stringify(session));
      return delay(session);
    },
    current: (app) => readSession(app),
    async logout(app) {
      localStorage.removeItem(sessionKey(app));
    },
  },

  catalog: {
    async categories() {
      return delay(live().categories.filter((c) => c.active).sort((a, b) => a.sort - b.sort));
    },
    async availability(categoryId, point, radiusKm) {
      need('customer', 'CUSTOMER');
      const d = live();
      const probe = { categoryId, address: { ...point }, radiusKm: 20 } as ReqRec;
      const within = eligibleWorkers(d, probe); // within the 20 km maximum; each worker's own limit already applied
      const count = (km: number) => within.filter((x) => x.km <= km).length;
      return delay({ categoryId, radiusKm, totalWorkers: count(radiusKm), buckets: [2, 5, 10, 20].map((upToKm) => ({ upToKm, count: count(upToKm) })) });
    },
    async radiusOptions() {
      return delay([...live().settings.radiusOptionsKm]);
    },
    async suggest(text) {
      return delay({ categoryId: guessCategoryId(text, CATEGORIES) });
    },
  },

  customer: {
    async me() {
      const s = need('customer', 'CUSTOMER');
      const d = live();
      const c = customerOf(d, s.userId);
      const u = userOf(d, s.userId);
      const out: CustomerProfile = { userId: s.userId, phone: u.phone, email: u.email, fullName: c.fullName, addresses: c.addresses };
      return delay(out);
    },
    async updateMe(patch) {
      const s = need('customer', 'CUSTOMER');
      const d = db();
      if (patch.fullName !== undefined) {
        if (patch.fullName.trim().length < 2) throw new ApiError(400, 'VALIDATION_FAILED');
        customerOf(d, s.userId).fullName = patch.fullName.trim();
      }
      if (patch.email !== undefined) {
        const e = patch.email.trim();
        if (e && !/^\S+@\S+\.\S+$/.test(e)) throw new ApiError(400, 'VALIDATION_FAILED');
        if (e && d.users.some((u) => u.id !== s.userId && u.email?.toLowerCase() === e.toLowerCase())) throw new ApiError(409, 'EMAIL_TAKEN');
        userOf(d, s.userId).email = e || undefined;
      }
      commit(d);
      return mockApi.customer.me();
    },
    async saveAddress(a) {
      const s = need('customer', 'CUSTOMER');
      const d = db();
      const c = customerOf(d, s.userId);
      if (!a.line1.trim()) throw new ApiError(400, 'VALIDATION_FAILED');
      let rec: Address;
      const existing = a.id ? c.addresses.find((x) => x.id === a.id) : undefined;
      if (existing) { Object.assign(existing, a); rec = existing; }
      else { rec = { ...a, id: nextId(d, 'adr') }; c.addresses.push(rec); }
      if (rec.isDefault || c.addresses.length === 1) { c.addresses.forEach((x) => (x.isDefault = x.id === rec.id)); }
      commit(d);
      return delay(rec);
    },
    async deleteAddress(id) {
      const s = need('customer', 'CUSTOMER');
      const d = db();
      const c = customerOf(d, s.userId);
      c.addresses = c.addresses.filter((x) => x.id !== id);
      if (c.addresses.length && !c.addresses.some((x) => x.isDefault)) c.addresses[0].isDefault = true;
      commit(d);
      return delay(undefined);
    },
    async createRequest(input: NewRequestInput, key) {
      const s = need('customer', 'CUSTOMER');
      const d = live();
      const prior = d.requests.find((r) => r.customerId === s.userId && r.idempotencyKey === key);
      if (prior) return delay(customerView(d, prior));
      if (userOf(d, s.userId).blocked) throw new ApiError(403, 'ACCOUNT_BLOCKED');
      if (input.description.trim().length < 8) throw new ApiError(400, 'VALIDATION_FAILED');
      if (!d.settings.radiusOptionsKm.includes(input.radiusKm)) throw new ApiError(400, 'VALIDATION_FAILED');
      if (d.requests.filter((r) => r.customerId === s.userId && ['OPEN', 'UNMATCHED', 'ACCEPTED', 'IN_PROGRESS'].includes(r.status)).length >= d.settings.maxOpenPerCustomer) throw new ApiError(429, 'TOO_MANY_OPEN_REQUESTS');
      const r: ReqRec = {
        id: nextId(d, 'req'), customerId: s.userId, categoryId: input.categoryId, description: input.description.trim(), photos: input.photos, urgency: input.urgency, scheduledAt: input.scheduledAt,
        address: input.address, radiusKm: input.radiusKm, status: 'OPEN', createdAt: iso(), expiresAt: iso(Date.now() + windowMs(d, input.urgency)), idempotencyKey: key, notes: [],
      };
      d.requests.push(r);
      ev(d, r, 'CREATED', msg('ev.created', undefined, { ...catNames(d, r.categoryId), area: r.address.area }), customerOf(d, s.userId).fullName, undefined, 'OPEN');
      const n = dispatch(d, r);
      if (n === 0) {
        r.status = 'UNMATCHED';
        ev(d, r, 'UNMATCHED', msg('ev.noneInRange'), 'system', 'OPEN', 'UNMATCHED');
      }
      commit(d);
      return delay(customerView(d, r));
    },
    async requests() {
      const s = need('customer', 'CUSTOMER');
      const d = live();
      return delay(d.requests.filter((r) => r.customerId === s.userId).sort((a, b) => ms(b.createdAt) - ms(a.createdAt)).map((r) => customerView(d, r)));
    },
    async request(id) {
      const s = need('customer', 'CUSTOMER');
      const d = live();
      return delay(customerView(d, own(d, s, id)));
    },
    async cancel(id, reason) {
      const s = need('customer', 'CUSTOMER');
      const d = live();
      const r = own(d, s, id);
      if (!['OPEN', 'ACCEPTED', 'UNMATCHED'].includes(r.status)) throw new ApiError(409, 'INVALID_STATE');
      const from = r.status;
      r.status = 'CANCELLED';
      r.cancelReason = reason || undefined;
      d.dispatches.filter((x) => x.requestId === r.id && (x.status === 'NOTIFIED' || x.status === 'VIEWED')).forEach((x) => (x.status = 'EXPIRED'));
      ev(d, r, 'CANCELLED', msg('ev.cancelledByCustomer'), customerOf(d, s.userId).fullName, from, 'CANCELLED');
      commit(d);
      return delay(customerView(d, r));
    },
    async expandRadius(id, radiusKm) {
      const s = need('customer', 'CUSTOMER');
      const d = live();
      const r = own(d, s, id);
      if (!['UNMATCHED', 'OPEN'].includes(r.status)) throw new ApiError(409, 'INVALID_STATE');
      if (!d.settings.radiusOptionsKm.includes(radiusKm) || radiusKm <= r.radiusKm) throw new ApiError(400, 'VALIDATION_FAILED');
      const from = r.status;
      r.radiusKm = radiusKm;
      r.status = 'OPEN';
      r.expiresAt = iso(Date.now() + windowMs(d, r.urgency));
      const n = dispatch(d, r);
      ev(d, r, 'OTHER', msg('ev.widened', { km: radiusKm, n }), customerOf(d, s.userId).fullName, from, 'OPEN');
      if (n === 0 && !d.dispatches.some((x) => x.requestId === r.id && (x.status === 'NOTIFIED' || x.status === 'VIEWED'))) {
        r.status = 'UNMATCHED';
        ev(d, r, 'UNMATCHED', msg('ev.stillNone'), 'system', 'OPEN', 'UNMATCHED');
      }
      commit(d);
      return delay(customerView(d, r));
    },
    async confirmComplete(id) {
      const s = need('customer', 'CUSTOMER');
      const d = live();
      const r = own(d, s, id);
      if (r.status !== 'COMPLETED') throw new ApiError(409, 'INVALID_STATE');
      r.status = 'CLOSED';
      ev(d, r, 'OTHER', msg('ev.confirmed'), customerOf(d, s.userId).fullName, 'COMPLETED', 'CLOSED');
      commit(d);
      return delay(customerView(d, r));
    },
    async review(id, review) {
      const s = need('customer', 'CUSTOMER');
      const d = live();
      const r = own(d, s, id);
      if (!['COMPLETED', 'CLOSED'].includes(r.status) || r.review) throw new ApiError(409, 'INVALID_STATE');
      if (review.rating < 1 || review.rating > 5) throw new ApiError(400, 'VALIDATION_FAILED');
      r.review = { rating: Math.round(review.rating), comment: review.comment.trim() };
      const w = workerOf(d, r.assignedWorkerId);
      if (w) {
        w.ratingAvg = +((w.ratingAvg * w.ratingCount + r.review.rating) / (w.ratingCount + 1)).toFixed(2);
        w.ratingCount += 1;
      }
      commit(d);
      return delay(customerView(d, r));
    },
    async report(id, text) {
      const s = need('customer', 'CUSTOMER');
      const d = live();
      const r = own(d, s, id);
      if (!['ACCEPTED', 'IN_PROGRESS', 'COMPLETED'].includes(r.status)) throw new ApiError(409, 'INVALID_STATE');
      const from = r.status;
      r.status = 'DISPUTED';
      r.reported = true;
      ev(d, r, 'DISPUTED', msg('ev.reported'), customerOf(d, s.userId).fullName, from, 'DISPUTED', text);
      commit(d);
      return delay(customerView(d, r));
    },
  },

  worker: {
    async profile() {
      const s = need('worker', 'WORKER');
      return delay(workerProfileView(workerOf(live(), s.userId)!));
    },
    async saveProfile(patch) {
      const s = need('worker', 'WORKER');
      const d = db();
      const w = workerOf(d, s.userId)!;
      if (patch.serviceRadiusKm !== undefined && (patch.serviceRadiusKm < 1 || patch.serviceRadiusKm > 20)) throw new ApiError(400, 'VALIDATION_FAILED');
      Object.assign(w, patch);
      commit(d);
      return delay(workerProfileView(w));
    },
    async addDocument(type, file) {
      const filename = file.name;
      const s = need('worker', 'WORKER');
      const d = db();
      const w = workerOf(d, s.userId)!;
      if (type !== 'CERT') w.documents = w.documents.filter((x) => x.type !== type);
      w.documents.push({ id: nextId(d, 'doc'), type, filename, status: 'PENDING' });
      commit(d);
      return delay(workerProfileView(w));
    },
    async removeDocument(id) {
      const s = need('worker', 'WORKER');
      const d = db();
      const w = workerOf(d, s.userId)!;
      w.documents = w.documents.filter((x) => x.id !== id);
      commit(d);
      return delay(workerProfileView(w));
    },
    async submit() {
      const s = need('worker', 'WORKER');
      const d = db();
      const w = workerOf(d, s.userId)!;
      if (!w.displayName.trim() || !w.services.length || !w.base || !w.privateAddress.trim()) throw new ApiError(400, 'VALIDATION_FAILED');
      w.status = 'PENDING';
      w.rejectionReason = undefined;
      ev(d, undefined, 'WORKER_PENDING', msg('ev.applied', { name: w.displayName }), w.displayName);
      commit(d);
      return delay(workerProfileView(w));
    },
    async setAvailable(available) {
      const s = need('worker', 'WORKER');
      const d = db();
      const w = workerOf(d, s.userId)!;
      if (w.status !== 'ACTIVE') throw new ApiError(403, 'WORKER_NOT_ACTIVE');
      w.isAvailable = available;
      commit(d);
      return delay(workerProfileView(w));
    },
    async offers() {
      const s = need('worker', 'WORKER');
      const d = live();
      const out: Offer[] = [];
      for (const x of d.dispatches.filter((x) => x.workerId === s.userId)) {
        const r = d.requests.find((q) => q.id === x.requestId)!;
        if (!['NOTIFIED', 'VIEWED', 'LOST'].includes(x.status) && !(x.status === 'EXPIRED' && Date.now() - ms(r.expiresAt) < 3600000)) continue;
        out.push({
          id: `${r.id}.${x.workerId}`, requestId: r.id, categoryId: r.categoryId, description: r.description, photoCount: r.photos.length, urgency: r.urgency, scheduledAt: r.scheduledAt,
          distanceBand: distanceBand(x.distanceKm), blurred: snapToGrid(r.address), area: r.address.area, createdAt: r.createdAt, expiresAt: r.expiresAt, status: x.status,
        });
      }
      return delay(out.sort((a, b) => ms(b.createdAt) - ms(a.createdAt)));
    },
    async markViewed(id) {
      const s = need('worker', 'WORKER');
      const d = db();
      id = id.split('.')[0];
      const x = d.dispatches.find((q) => q.requestId === id && q.workerId === s.userId);
      if (x && x.status === 'NOTIFIED') { x.status = 'VIEWED'; commit(d); }
    },
    async accept(id) {
      const s = need('worker', 'WORKER');
      const d = live();
      id = id.split('.')[0]; // an offer id is "<requestId>.<workerId>"; the worker part is always taken from the session
      const x = d.dispatches.find((q) => q.requestId === id && q.workerId === s.userId);
      const r = d.requests.find((q) => q.id === id);
      if (!x || !r) throw new ApiError(404, 'NOT_FOUND');
      if (workerOf(d, s.userId)?.status !== 'ACTIVE') throw new ApiError(409, 'WORKER_NOT_ACTIVE');
      if (hasActiveJob(d, s.userId)) throw new ApiError(409, 'WORKER_BUSY');
      // "First accept wins": succeeds only while the request is still OPEN and unexpired.
      if (x.status === 'DECLINED') throw new ApiError(409, 'OFFER_DECLINED');
      if (r.status === 'CANCELLED') throw new ApiError(409, 'REQUEST_CANCELLED');
      if (r.status === 'EXPIRED' || (r.status === 'OPEN' && ms(r.expiresAt) <= Date.now())) throw new ApiError(410, 'OFFER_EXPIRED');
      if (r.status !== 'OPEN' || x.status === 'LOST') throw new ApiError(409, 'OFFER_TAKEN');
      accepted(d, r, s.userId, workerOf(d, s.userId)!.displayName);
      commit(d);
      return delay(jobView(d, r, workerOf(d, s.userId)!));
    },
    async decline(id) {
      const s = need('worker', 'WORKER');
      const d = live();
      id = id.split('.')[0];
      const x = d.dispatches.find((q) => q.requestId === id && q.workerId === s.userId);
      if (!x) throw new ApiError(404, 'NOT_FOUND');
      if (x.status === 'NOTIFIED' || x.status === 'VIEWED') { x.status = 'DECLINED'; x.respondedAt = iso(); }
      const r = d.requests.find((q) => q.id === id)!;
      if (r.status === 'OPEN' && !d.dispatches.some((q) => q.requestId === id && (q.status === 'NOTIFIED' || q.status === 'VIEWED'))) {
        r.status = 'UNMATCHED';
        ev(d, r, 'UNMATCHED', msg('ev.allDeclined'), 'system', 'OPEN', 'UNMATCHED');
      }
      commit(d);
      return delay(undefined);
    },
    async jobs() {
      const s = need('worker', 'WORKER');
      const d = live();
      const w = workerOf(d, s.userId)!;
      return delay(d.requests.filter((r) => r.assignedWorkerId === s.userId).sort((a, b) => ms(b.acceptedAt ?? b.createdAt) - ms(a.acceptedAt ?? a.createdAt)).map((r) => jobView(d, r, w)));
    },
    async job(id) {
      const s = need('worker', 'WORKER');
      const d = live();
      const r = d.requests.find((q) => q.id === id && q.assignedWorkerId === s.userId);
      if (!r) throw new ApiError(404, 'NOT_FOUND');
      return delay(jobView(d, r, workerOf(d, s.userId)!));
    },
    async start(id) {
      const s = need('worker', 'WORKER');
      const d = live();
      const r = d.requests.find((q) => q.id === id && q.assignedWorkerId === s.userId);
      if (!r || r.status !== 'ACCEPTED') throw new ApiError(409, 'INVALID_STATE');
      r.status = 'IN_PROGRESS';
      r.startedAt = iso();
      ev(d, r, 'OTHER', msg('ev.started'), workerOf(d, s.userId)!.displayName, 'ACCEPTED', 'IN_PROGRESS');
      commit(d);
      return delay(jobView(d, r, workerOf(d, s.userId)!));
    },
    async complete(id) {
      const s = need('worker', 'WORKER');
      const d = live();
      const r = d.requests.find((q) => q.id === id && q.assignedWorkerId === s.userId);
      if (!r || !['ACCEPTED', 'IN_PROGRESS'].includes(r.status)) throw new ApiError(409, 'INVALID_STATE');
      const from = r.status;
      r.status = 'COMPLETED';
      r.completedAt = iso();
      const w = workerOf(d, s.userId)!;
      w.completedJobs += 1;
      ev(d, r, 'COMPLETED', msg('ev.markedDone'), w.displayName, from, 'COMPLETED');
      commit(d);
      return delay(jobView(d, r, w));
    },
    async cancelJob(id, reason) {
      const s = need('worker', 'WORKER');
      const d = live();
      const r = d.requests.find((q) => q.id === id && q.assignedWorkerId === s.userId);
      if (!r || !['ACCEPTED', 'IN_PROGRESS'].includes(r.status)) throw new ApiError(409, 'INVALID_STATE');
      const w = workerOf(d, s.userId)!;
      w.strikes += 1; // recorded for the owner; no automatic penalty
      const from = r.status;
      r.status = 'OPEN';
      r.assignedWorkerId = undefined;
      r.acceptedAt = undefined;
      r.startedAt = undefined;
      r.expiresAt = iso(Date.now() + windowMs(d, r.urgency));
      const x = d.dispatches.find((q) => q.requestId === id && q.workerId === s.userId);
      if (x) x.status = 'DECLINED';
      const n = dispatch(d, r);
      ev(d, r, 'OTHER', msg('ev.workerCancelled', { reason, n }), w.displayName, from, 'OPEN');
      if (n === 0) {
        r.status = 'UNMATCHED';
        ev(d, r, 'UNMATCHED', msg('ev.noOthers'), 'system', 'OPEN', 'UNMATCHED');
      }
      commit(d);
      return delay(undefined);
    },
  },

  admin: {
    async stats() {
      need('owner', 'OWNER');
      const d = live();
      const t = Date.now();
      const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
      const perDayMap = new Map<string, number>();
      for (let i = 13; i >= 0; i--) perDayMap.set(dayKey(new Date(startOfDay.getTime() - i * 86400000)), 0);
      const perCat = new Map<string, number>();
      for (const r of d.requests) {
        const local = new Date(ms(r.createdAt));
        local.setHours(0, 0, 0, 0);
        const lk = dayKey(local);
        if (perDayMap.has(lk)) perDayMap.set(lk, (perDayMap.get(lk) ?? 0) + 1);
        perCat.set(r.categoryId, (perCat.get(r.categoryId) ?? 0) + 1);
      }
      const decided = d.requests.filter((r) => !['OPEN'].includes(r.status));
      const acceptedReqs = d.requests.filter((r) => r.acceptedAt);
      const times = acceptedReqs.map((r) => (ms(r.acceptedAt!) - ms(r.createdAt)) / 60000).sort((a, b) => a - b);
      const unmet = new Map<string, { area: string; lat: number; lon: number; count: number }>();
      for (const r of d.requests.filter((q) => q.status === 'UNMATCHED' || q.status === 'EXPIRED')) {
        const u = unmet.get(r.address.area) ?? { area: r.address.area, lat: 0, lon: 0, count: 0 };
        u.lat = (u.lat * u.count + r.address.lat) / (u.count + 1);
        u.lon = (u.lon * u.count + r.address.lon) / (u.count + 1);
        u.count += 1;
        unmet.set(r.address.area, u);
      }
      const stats: AdminStats = {
        counts: {
          open: d.requests.filter((r) => r.status === 'OPEN').length,
          acceptedToday: d.requests.filter((r) => r.acceptedAt && ms(r.acceptedAt) >= startOfDay.getTime()).length,
          unmatched: d.requests.filter((r) => r.status === 'UNMATCHED').length,
          expiring: d.requests.filter((r) => r.status === 'OPEN' && ms(r.expiresAt) - t < 3 * 60000).length,
        },
        perDay: [...perDayMap].map(([date, count]) => ({ date, count })),
        perCategory: [...perCat].map(([categoryId, count]) => ({ categoryId, count })).sort((a, b) => b.count - a.count),
        acceptanceRate: decided.length ? acceptedReqs.length / decided.length : 0,
        medianTimeToAcceptMin: times.length ? +times[Math.floor(times.length / 2)].toFixed(1) : null,
        expiryRate: decided.length ? decided.filter((r) => r.status === 'EXPIRED' || r.status === 'UNMATCHED').length / decided.length : 0,
        unmet: [...unmet.values()].map((u) => ({ ...u, lat: +u.lat.toFixed(5), lon: +u.lon.toFixed(5) })).sort((a, b) => b.count - a.count),
        supply: {
          activeWorkers: d.workers.filter((w) => w.status === 'ACTIVE').length,
          availableNow: d.workers.filter((w) => w.status === 'ACTIVE' && w.isAvailable).length,
          pendingApproval: d.workers.filter((w) => w.status === 'PENDING').length,
        },
      };
      return delay(stats);
    },
    async liveFeed() {
      need('owner', 'OWNER');
      return delay(live().events.slice(-60).reverse().map((e) => ({ id: e.id, at: e.at, kind: e.kind, requestId: e.requestId, text: e.text, msg: e.msg })));
    },
    async requests(f: AdminRequestFilter) {
      need('owner', 'OWNER');
      const d = live();
      return delay(filterRequests(d, f).map((r) => rowView(d, r)));
    },
    async request(id) {
      need('owner', 'OWNER');
      const d = live();
      const r = d.requests.find((q) => q.id === id);
      if (!r) throw new ApiError(404, 'NOT_FOUND');
      return delay(detailView(d, r));
    },
    async eligibleWorkers(id) {
      need('owner', 'OWNER');
      const d = live();
      const r = d.requests.find((q) => q.id === id);
      if (!r) throw new ApiError(404, 'NOT_FOUND');
      // The owner may hand a request to any approved worker of the category within 20 km, available or not.
      const out = d.workers
        .filter((w) => w.status === 'ACTIVE' && w.base && w.services.some((s) => s.categoryId === r.categoryId))
        .map((w) => ({ workerId: w.userId, name: w.displayName, distanceKm: +haversineKm(w.base!, r.address).toFixed(1) }))
        .filter((x) => x.distanceKm <= 20)
        .sort((a, b) => a.distanceKm - b.distanceKm);
      return delay(out);
    },
    async assign(id, workerId) {
      need('owner', 'OWNER');
      const d = live();
      const r = d.requests.find((q) => q.id === id);
      const w = workerOf(d, workerId);
      if (!r || !w) throw new ApiError(404, 'NOT_FOUND');
      if (['CLOSED', 'COMPLETED', 'CANCELLED'].includes(r.status)) throw new ApiError(409, 'INVALID_STATE');
      if (!d.dispatches.some((x) => x.requestId === id && x.workerId === workerId)) {
        d.dispatches.push({ requestId: id, workerId, distanceKm: w.base ? +haversineKm(w.base, r.address).toFixed(2) : 0, notifiedAt: iso(), status: 'NOTIFIED' });
      }
      accepted(d, r, workerId, 'owner');
      audit(d, 'ASSIGN', id, `Assigned to ${w.displayName}`);
      commit(d);
      return delay(detailView(d, r));
    },
    async redispatch(id, radiusKm) {
      need('owner', 'OWNER');
      const d = live();
      const r = d.requests.find((q) => q.id === id);
      if (!r) throw new ApiError(404, 'NOT_FOUND');
      if (!['OPEN', 'UNMATCHED', 'EXPIRED'].includes(r.status)) throw new ApiError(409, 'INVALID_STATE');
      const from = r.status;
      r.radiusKm = radiusKm;
      r.status = 'OPEN';
      r.expiresAt = iso(Date.now() + windowMs(d, r.urgency));
      const n = dispatch(d, r);
      ev(d, r, 'OTHER', msg('ev.redispatched', { km: radiusKm, n }), 'owner', from, 'OPEN');
      if (!d.dispatches.some((x) => x.requestId === r.id && (x.status === 'NOTIFIED' || x.status === 'VIEWED'))) {
        r.status = 'UNMATCHED';
        ev(d, r, 'UNMATCHED', msg('ev.noneInRange'), 'system', 'OPEN', 'UNMATCHED');
      }
      audit(d, 'REDISPATCH', id, `Radius ${radiusKm} km, ${n} new`);
      commit(d);
      return delay(detailView(d, r));
    },
    async cancel(id, reason) {
      need('owner', 'OWNER');
      const d = live();
      const r = d.requests.find((q) => q.id === id);
      if (!r) throw new ApiError(404, 'NOT_FOUND');
      if (['CLOSED', 'CANCELLED'].includes(r.status)) throw new ApiError(409, 'INVALID_STATE');
      const from = r.status;
      r.status = 'CANCELLED';
      r.cancelReason = reason;
      d.dispatches.filter((x) => x.requestId === id && (x.status === 'NOTIFIED' || x.status === 'VIEWED')).forEach((x) => (x.status = 'EXPIRED'));
      ev(d, r, 'CANCELLED', msg('ev.cancelledByOwner', { reason }), 'owner', from, 'CANCELLED');
      audit(d, 'CANCEL', id, reason);
      commit(d);
      return delay(detailView(d, r));
    },
    async addNote(id, text) {
      need('owner', 'OWNER');
      const d = live();
      const r = d.requests.find((q) => q.id === id);
      if (!r) throw new ApiError(404, 'NOT_FOUND');
      r.notes.push({ id: nextId(d, 'note'), at: iso(), author: OWNER.email, text });
      audit(d, 'NOTE', id, text);
      commit(d);
      return delay(detailView(d, r));
    },
    async workers() {
      need('owner', 'OWNER');
      const d = live();
      return delay(d.workers.filter((w) => w.status !== 'DRAFT').map((w) => ({ ...workerProfileView(w), createdAt: w.createdAt, jobsTotal: d.requests.filter((r) => r.assignedWorkerId === w.userId).length })));
    },
    async approveWorker(id) {
      need('owner', 'OWNER');
      const d = db();
      const w = workerOf(d, id);
      if (!w) throw new ApiError(404, 'NOT_FOUND');
      w.status = 'ACTIVE';
      w.documents.forEach((x) => (x.status = 'APPROVED'));
      audit(d, 'APPROVE_WORKER', w.displayName);
      commit(d);
      return delay(undefined);
    },
    async rejectWorker(id, reason) {
      need('owner', 'OWNER');
      const d = db();
      const w = workerOf(d, id);
      if (!w) throw new ApiError(404, 'NOT_FOUND');
      w.status = 'REJECTED';
      w.rejectionReason = reason;
      w.isAvailable = false;
      audit(d, 'REJECT_WORKER', w.displayName, reason);
      commit(d);
      return delay(undefined);
    },
    async suspendWorker(id) {
      need('owner', 'OWNER');
      const d = db();
      const w = workerOf(d, id);
      if (!w) throw new ApiError(404, 'NOT_FOUND');
      w.status = 'SUSPENDED';
      w.isAvailable = false;
      audit(d, 'SUSPEND_WORKER', w.displayName);
      commit(d);
      return delay(undefined);
    },
    async reinstateWorker(id) {
      need('owner', 'OWNER');
      const d = db();
      const w = workerOf(d, id);
      if (!w) throw new ApiError(404, 'NOT_FOUND');
      w.status = 'ACTIVE';
      audit(d, 'REINSTATE_WORKER', w.displayName);
      commit(d);
      return delay(undefined);
    },
    async customers() {
      need('owner', 'OWNER');
      const d = live();
      return delay(
        d.customers.filter((c) => c.fullName).map((c) => ({
          id: c.userId, fullName: c.fullName, phone: userOf(d, c.userId).phone, email: userOf(d, c.userId).email, createdAt: userOf(d, c.userId).createdAt,
          requestCount: d.requests.filter((r) => r.customerId === c.userId).length, blocked: !!userOf(d, c.userId).blocked,
        })),
      );
    },
    async customer(id): Promise<AdminCustomerDetail> {
      need('owner', 'OWNER');
      const d = live();
      const c = d.customers.find((x) => x.userId === id);
      if (!c) throw new ApiError(404, 'NOT_FOUND');
      const u = userOf(d, id);
      const reqs = d.requests.filter((r) => r.customerId === id).sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
      return delay({ id, fullName: c.fullName, phone: u.phone, email: u.email, createdAt: u.createdAt, requestCount: reqs.length, blocked: !!u.blocked, addresses: c.addresses, requests: reqs.map((r) => rowView(d, r)) });
    },
    async setCustomerBlocked(id, blocked) {
      need('owner', 'OWNER');
      const d = db();
      const u = userOf(d, id);
      u.blocked = blocked;
      audit(d, blocked ? 'BLOCK_CUSTOMER' : 'UNBLOCK_CUSTOMER', customerOf(d, id).fullName);
      commit(d);
      return delay(undefined);
    },
    async settings() {
      need('owner', 'OWNER');
      return delay(live().settings);
    },
    async saveSettings(s) {
      need('owner', 'OWNER');
      const d = db();
      if ([s.windowAsapMinutes, s.windowTodayMinutes, s.windowScheduledMinutes, s.maxNotified, s.maxOpenPerCustomer].some((x) => !(x >= 1)) || !s.radiusOptionsKm.length || s.radiusOptionsKm.some((x) => x < 1 || x > 20)) throw new ApiError(400, 'VALIDATION_FAILED');
      d.settings = { ...s, radiusOptionsKm: [...new Set(s.radiusOptionsKm)].sort((a, b) => a - b) };
      audit(d, 'SETTINGS', 'app_setting', `windows ${s.windowAsapMinutes}/${s.windowTodayMinutes}/${s.windowScheduledMinutes} min · max ${s.maxNotified} · radii ${d.settings.radiusOptionsKm.join('/')}`);
      commit(d);
      return delay(d.settings);
    },
    async categories() {
      need('owner', 'OWNER');
      return delay([...live().categories].sort((a, b) => a.sort - b.sort));
    },
    async saveCategory(c) {
      need('owner', 'OWNER');
      const d = db();
      const cat = d.categories.find((x) => x.id === c.id);
      if (!cat) throw new ApiError(404, 'NOT_FOUND');
      Object.assign(cat, { nameEn: c.nameEn.trim() || cat.nameEn, nameBn: c.nameBn.trim(), active: c.active });
      audit(d, 'CATEGORY', cat.nameEn, c.active ? 'active' : 'hidden');
      commit(d);
      return delay(cat);
    },
    async audit() {
      need('owner', 'OWNER');
      return delay([...live().audit].reverse());
    },
    async exportCsv(f) {
      need('owner', 'OWNER');
      const d = live();
      const rows = filterRequests(d, f).map((r) => rowView(d, r));
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const head = ['id', 'created_at', 'status', 'category', 'customer', 'phone', 'area', 'radius_km', 'urgency', 'notified', 'worker'];
      const lines = rows.map((r) => [r.id, r.createdAt, r.status, catName(d, r.categoryId), r.customerName, r.customerPhone, r.area, r.radiusKm, r.urgency, r.notified, r.workerName].map(esc).join(','));
      return delay([head.join(','), ...lines].join('\n'));
    },
  },

  demo: {
    hints: HINTS,
    async simulateAccept(requestId) {
      const d = live();
      const r = d.requests.find((q) => q.id === requestId);
      if (!r || r.status !== 'OPEN') throw new ApiError(409, 'OFFER_TAKEN');
      const best = d.dispatches.filter((x) => x.requestId === requestId && (x.status === 'NOTIFIED' || x.status === 'VIEWED') && x.workerId !== readSession('worker')?.userId).sort((a, b) => a.distanceKm - b.distanceKm)[0];
      const pick = best ?? d.dispatches.find((x) => x.requestId === requestId && (x.status === 'NOTIFIED' || x.status === 'VIEWED'));
      if (!pick) throw new ApiError(409, 'NO_WORKERS');
      accepted(d, r, pick.workerId, workerOf(d, pick.workerId)!.displayName);
      commit(d);
      return delay(undefined);
    },
    async simulateDeclineAll(requestId) {
      const d = live();
      const r = d.requests.find((q) => q.id === requestId);
      if (!r || r.status !== 'OPEN') return delay(undefined);
      d.dispatches.filter((x) => x.requestId === requestId && (x.status === 'NOTIFIED' || x.status === 'VIEWED')).forEach((x) => { x.status = 'DECLINED'; x.respondedAt = iso(); });
      r.status = 'UNMATCHED';
      ev(d, r, 'UNMATCHED', msg('ev.allDeclined'), 'system', 'OPEN', 'UNMATCHED');
      commit(d);
      return delay(undefined);
    },
    async simulateCustomerRequest() {
      const d = live();
      const cust = d.customers[1 + Math.floor(Math.random() * 6)];
      const r: ReqRec = {
        id: nextId(d, 'req'), customerId: cust.userId, categoryId: 'cat-plumbing', description: 'Kitchen sink is blocked and water is not draining.', photos: [], urgency: 'ASAP',
        address: { line1: 'House 21, Road 8', area: 'Gulshan 2', city: 'Dhaka', lat: 23.7931, lon: 90.4129 }, radiusKm: 10, status: 'OPEN', createdAt: iso(), expiresAt: iso(Date.now() + windowMs(d, 'ASAP')), notes: [],
      };
      d.requests.push(r);
      ev(d, r, 'CREATED', msg('ev.created', undefined, { categoryEn: 'Plumber', categoryBn: 'প্লাম্বার', area: 'Gulshan 2' }), cust.fullName, undefined, 'OPEN');
      dispatch(d, r);
      commit(d);
      return delay(r.id);
    },
    async reset() {
      replaceDb(buildSeed());
      return delay(undefined);
    },
  },
};

function filterRequests(d: Db, f: AdminRequestFilter): ReqRec[] {
  const q = f.q?.trim().toLowerCase();
  return d.requests
    .filter((r) => {
      if (f.status && r.status !== f.status) return false;
      if (f.categoryId && r.categoryId !== f.categoryId) return false;
      if (f.from && ms(r.createdAt) < Date.parse(f.from)) return false;
      if (f.to && ms(r.createdAt) > Date.parse(f.to) + 86400000) return false;
      if (q) {
        const c = customerOf(d, r.customerId);
        const hay = `${r.id} ${c.fullName} ${userOf(d, r.customerId).phone} ${r.address.area} ${r.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
}

// Stand-in for the server-side scheduler (dispatch window expiry).
if (typeof window !== 'undefined') {
  setInterval(() => {
    try {
      const d = db();
      if (tick(d)) commit(d);
    } catch {
      /* ignore */
    }
  }, 3000);
}

export type { DispatchRec, GeoPoint };
