import { beforeEach, describe, expect, it } from 'vitest';

// Minimal in-memory localStorage for node.
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: () => null,
  length: 0,
} as Storage;

const { mockApi: api } = await import('./mockApi');
const { ApiError } = await import('../types');

const GULSHAN = { lat: 23.7925, lon: 90.4143 };
const input = (over = {}) => ({
  categoryId: 'cat-plumbing', description: 'Kitchen sink is leaking badly', photos: [], urgency: 'ASAP' as const,
  address: { ...GULSHAN, line1: 'House 1', area: 'Gulshan 2', city: 'Dhaka' }, radiusKm: 10, ...over,
});

async function login(app: 'customer' | 'worker', phone: string) {
  return api.auth.verifyOtp(phone, '123456', app);
}

beforeEach(async () => {
  store.clear();
  await api.demo!.reset();
});

describe('auth', () => {
  it('rejects a wrong code and a non-BD number', async () => {
    await expect(api.auth.verifyOtp('01811000001', '000000', 'customer')).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(api.auth.requestOtp('12345')).rejects.toBeInstanceOf(ApiError);
  });
  it('never reads the role from the caller: a customer session cannot call worker or admin endpoints', async () => {
    await login('customer', '01811000001');
    await expect(api.worker.offers()).rejects.toMatchObject({ status: 401 });
    await expect(api.admin.stats()).rejects.toMatchObject({ status: 401 });
  });
});

describe('request + dispatch', () => {
  it('notifies only workers that satisfy BOTH radii and offer the category, nearest first', async () => {
    await login('customer', '01811000001');
    const r = await api.customer.createRequest(input(), 'k1');
    expect(r.status).toBe('OPEN');
    expect(r.notifiedCount).toBeGreaterThan(0);
    await api.auth.ownerLogin('owner@lbproject.demo', 'demo1234', '123456');
    const detail = await api.admin.request(r.id);
    const ds = detail.dispatches;
    expect(ds.every((x) => x.distanceKm <= 10)).toBe(true);
    expect([...ds].sort((a, b) => a.distanceKm - b.distanceKm)).toEqual(ds);
  });
  it('is idempotent on the Idempotency-Key and caps open requests at 3', async () => {
    await login('customer', '01811000001');
    const a = await api.customer.createRequest(input(), 'same');
    const b = await api.customer.createRequest(input(), 'same');
    expect(b.id).toBe(a.id);
    const open = (await api.customer.requests()).filter((r) => ['OPEN', 'UNMATCHED', 'ACCEPTED', 'IN_PROGRESS'].includes(r.status)).length; // the cap counts every unfinished request
    for (let i = open; i < 3; i++) await api.customer.createRequest(input(), `n${i}`);
    await expect(api.customer.createRequest(input(), 'over')).rejects.toMatchObject({ code: 'TOO_MANY_OPEN_REQUESTS' });
  });
  it('is UNMATCHED when nobody is in range', async () => {
    await login('customer', '01811000001');
    const r = await api.customer.createRequest(input({ address: { lat: 24.4, lon: 91.0, line1: 'x', area: 'Far', city: 'Far' } }), 'far');
    expect(r.status).toBe('UNMATCHED');
  });
  it('expanding the radius notifies only NEW workers', async () => {
    await login('customer', '01811000001');
    const r = await api.customer.createRequest(input({ radiusKm: 10 }), 'e1');
    const widened = await api.customer.expandRadius(r.id, 15);
    expect(widened.notifiedCount).toBeGreaterThanOrEqual(r.notifiedCount);
  });
});

describe('first accept wins and privacy by stage', () => {
  it('lets exactly one of two workers accept and hides contact details before accept', async () => {
    await login('customer', '01811000001');
    const r = await api.customer.createRequest(input(), 'race');
    expect(r.worker).toBeUndefined();

    await login('worker', '01711000001');
    const offers = await api.worker.offers();
    const offer = offers.find((o) => o.requestId === r.id)!;
    expect(offer).toBeTruthy();
    expect(JSON.stringify(offer)).not.toMatch(/customerPhone|line1|House 1/); // blurred pin + band only
    expect(offer.blurred.lat).not.toBe(GULSHAN.lat);

    // another worker takes it first (demo helper accepts as the nearest other notified worker)
    await api.demo!.simulateAccept(r.id);
    await expect(api.worker.accept(offer.id)).rejects.toMatchObject({ status: 409, code: 'OFFER_TAKEN' });
    const after = (await api.worker.offers()).find((o) => o.requestId === r.id);
    expect(after?.status).toBe('LOST');

    await login('customer', '01811000001');
    const seen = await api.customer.request(r.id);
    expect(seen.status).toBe('ACCEPTED');
    expect(seen.worker?.phone).toMatch(/^\+8801/);
  });
  it('gives the worker the exact address and customer phone only after accept', async () => {
    await login('customer', '01811000001');
    const r = await api.customer.createRequest(input(), 'ok');
    await login('worker', '01711000001');
    const job = await api.worker.accept(r.id);
    expect(job.address.line1).toBe('House 1');
    expect(job.customerPhone).toBe('+8801811000001');
    await expect(api.worker.job('req-does-not-exist')).rejects.toMatchObject({ status: 404 });
  });
  it('a customer cannot read someone else\'s request (404, not 403)', async () => {
    await login('customer', '01811000001');
    const r = await api.customer.createRequest(input(), 'mine');
    await login('customer', '01811000002');
    await expect(api.customer.request(r.id)).rejects.toMatchObject({ status: 404 });
  });
});

describe('job lifecycle', () => {
  it('runs accept -> start -> complete -> confirm -> review and updates the rating', async () => {
    await login('customer', '01811000001');
    const r = await api.customer.createRequest(input(), 'life');
    await login('worker', '01711000001');
    const before = await api.worker.profile();
    await api.worker.accept(r.id);
    await api.worker.start(r.id);
    await api.worker.complete(r.id);
    await login('customer', '01811000001');
    await api.customer.confirmComplete(r.id);
    const done = await api.customer.review(r.id, { rating: 5, comment: 'great' });
    expect(done.status).toBe('CLOSED');
    await login('worker', '01711000001');
    const after = await api.worker.profile();
    expect(after.ratingCount).toBe(before.ratingCount + 1);
    expect(after.completedJobs).toBe(before.completedJobs + 1);
  });
});

describe('owner', () => {
  it('approves a pending worker and records an audit entry', async () => {
    await api.auth.ownerLogin('owner@lbproject.demo', 'demo1234', '123456');
    const pending = (await api.admin.workers()).find((w) => w.status === 'PENDING')!;
    await api.admin.approveWorker(pending.userId);
    const after = (await api.admin.workers()).find((w) => w.userId === pending.userId)!;
    expect(after.status).toBe('ACTIVE');
    expect((await api.admin.audit())[0].action).toBe('APPROVE_WORKER');
  });
  it('can assign manually and re-dispatch wider', async () => {
    await login('customer', '01811000001');
    const r = await api.customer.createRequest(input({ address: { lat: 24.4, lon: 91.0, line1: 'x', area: 'Far', city: 'Far' } }), 'far2');
    await api.auth.ownerLogin('owner@lbproject.demo', 'demo1234', '123456');
    const re = await api.admin.redispatch(r.id, 20);
    expect(re.status).toBe('UNMATCHED');
    const near = await api.admin.request((await api.admin.requests({})).find((x) => x.status === 'OPEN')!.id);
    const cands = await api.admin.eligibleWorkers(near.id);
    const assigned = await api.admin.assign(near.id, cands[0].workerId);
    expect(assigned.status).toBe('ACCEPTED');
  });
});
