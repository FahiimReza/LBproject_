import { haversineKm as distanceBandless } from '../../lib/geo';
import { AREAS } from '../../lib/areas';
import { SKILLS } from '../../lib/skills';
import { msg, msgEnglish } from '../../lib/eventMsg';
import type { Address, Category, EventMsg } from '../types';
import { DB_VERSION, type Db, type DispatchRec, type EventRec, type ReqRec, type WorkerRec } from './db';

// Categories = the 10 trades of the existing prototype (trade_taxonomy.py).
export const CATEGORIES: Category[] = [
  { id: 'cat-plumbing', slug: 'plumbing', nameEn: 'Plumber', nameBn: 'প্লাম্বার', icon: '🚰', active: true, sort: 1 },
  { id: 'cat-electrical', slug: 'electrical', nameEn: 'Electrician', nameBn: 'ইলেকট্রিশিয়ান', icon: '💡', active: true, sort: 2 },
  { id: 'cat-appliance', slug: 'appliance_repair', nameEn: 'Appliance repair', nameBn: 'যন্ত্রপাতি মেরামত', icon: '🧊', active: true, sort: 3 },
  { id: 'cat-carpentry', slug: 'carpentry', nameEn: 'Carpenter', nameBn: 'কাঠমিস্ত্রি', icon: '🪚', active: true, sort: 4 },
  { id: 'cat-painting', slug: 'painting', nameEn: 'Painter', nameBn: 'রংমিস্ত্রি', icon: '🎨', active: true, sort: 5 },
  { id: 'cat-masonry', slug: 'masonry', nameEn: 'Mason', nameBn: 'রাজমিস্ত্রি', icon: '🧱', active: true, sort: 6 },
  { id: 'cat-welding', slug: 'welding_metalwork', nameEn: 'Welding & metalwork', nameBn: 'ওয়েল্ডিং ও গ্রিল', icon: '🔧', active: true, sort: 7 },
  { id: 'cat-cleaning', slug: 'cleaning_sanitation', nameEn: 'Cleaning', nameBn: 'পরিচ্ছন্নতা', icon: '🧹', active: true, sort: 8 },
  { id: 'cat-moving', slug: 'moving_shifting', nameEn: 'Moving & shifting', nameBn: 'বাসা বদল', icon: '📦', active: true, sort: 9 },
  { id: 'cat-labor', slug: 'general_labor', nameEn: 'General labour', nameBn: 'সাধারণ শ্রমিক', icon: '🧰', active: true, sort: 10 },
];

const area = (n: string) => AREAS.find((a) => a.name === n)!;

/** Small deterministic PRNG so the demo data is the same every time it is seeded. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORKER_NAMES = [
  'Rahim Uddin', 'Karim Mia', 'Jahangir Alam', 'Sohel Rana', 'Abdul Malek', 'Nazrul Islam', 'Shafiqul Islam', 'Monir Hossain',
  'Habib Ullah', 'Alamgir Hossain', 'Faruk Ahmed', 'Mizanur Rahman', 'Delwar Hossain', 'Kamal Uddin', 'Rubel Mia', 'Salim Khan',
  'Anwar Hossain', 'Babul Chowdhury', 'Jamal Uddin', 'Liton Das', 'Mahbub Alam', 'Nurul Amin', 'Parvez Ahmed', 'Rafiq Islam',
  'Shahin Alam', 'Tarek Aziz', 'Yusuf Ali', 'Zakir Hossain', 'Imran Khan', 'Billal Hossain', 'Harun Rashid', 'Mostafa Kamal',
  'Sabbir Ahmed', 'Rasel Mahmud', 'Touhid Islam', 'Emon Sarker',
];
const CUSTOMER_NAMES = [
  'Nusrat Jahan', 'Tanvir Ahmed', 'Farhana Akter', 'Mahmudul Hasan', 'Sadia Rahman', 'Arif Chowdhury', 'Mou Sultana', 'Kawsar Ali',
  'Rumana Haque', 'Shakil Ahmed', 'Tasnim Khan', 'Ibrahim Khalil',
];
const DESCRIPTIONS: Record<string, string[]> = {
  'cat-plumbing': ['Kitchen sink is leaking under the cabinet.', 'Bathroom tap keeps dripping, needs a new washer.', 'Water tank overflow pipe is broken.'],
  'cat-electrical': ['Ceiling fan stopped working, may be the capacitor.', 'Need two new sockets in the bedroom.', 'Main switch keeps tripping.'],
  'cat-appliance': ['Fridge is not cooling properly.', 'Washing machine does not drain.', 'Split AC needs servicing before summer.'],
  'cat-carpentry': ['Wardrobe door is off its hinge.', 'Need a bed frame repaired.', 'Fit a new door lock on the main door.'],
  'cat-painting': ['Repaint one bedroom, about 12×14 ft.', 'Damp patches on the living room wall need fixing and painting.'],
  'cat-masonry': ['Small crack in the boundary wall needs plastering.', 'Replace broken bathroom floor tiles.'],
  'cat-welding': ['Window grill needs welding on one corner.', 'Make a small gate for the roof access.'],
  'cat-cleaning': ['Deep clean of a 3-bedroom flat before moving in.', 'Water tank cleaning.'],
  'cat-moving': ['Shift a 2-bedroom flat within the same area, pickup truck needed.', 'Move a sofa and a fridge to the 5th floor.'],
  'cat-labor': ['Need two helpers to carry building material.', 'Garden clearing, one day of work.'],
};

const iso = (ms: number) => new Date(ms).toISOString();

export function buildSeed(): Db {
  const rand = rng(20260101);
  const now = Date.now();
  const DAY = 86400000;

  const db: Db = {
    v: DB_VERSION,
    seq: 100,
    users: [],
    customers: [],
    workers: [],
    requests: [],
    dispatches: [],
    events: [],
    categories: CATEGORIES.map((c) => ({ ...c })),
    settings: { maxNotified: 15, windowAsapMinutes: 10, windowTodayMinutes: 60, windowScheduledMinutes: 240, radiusOptionsKm: [10, 15, 20], maxOpenPerCustomer: 3 },
    audit: [],
  };
  const id = (p: string) => `${p}-${(++db.seq).toString(36).padStart(4, '0')}`;
  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];

  // ---- customers ----
  CUSTOMER_NAMES.forEach((name, i) => {
    const a = i === 0 ? area('Gulshan 2') : pick(AREAS.slice(0, 16));
    const uid = i === 0 ? 'u-cust-demo' : id('u');
    const phone = i === 0 ? '+8801811000001' : `+88018111${String(i).padStart(5, '0')}`;
    db.users.push({ id: uid, phone, email: i % 3 === 0 ? `${name.split(' ')[0].toLowerCase()}@example.com` : undefined, roles: ['CUSTOMER'], createdAt: iso(now - (20 + i) * DAY) });
    const addr: Address = {
      id: id('adr'), label: 'Home', line1: i === 0 ? 'House 12, Road 41' : `House ${10 + i}, Road ${3 + i}`,
      area: a.name, city: 'Dhaka', lat: +(a.lat + (rand() - 0.5) * 0.006).toFixed(5), lon: +(a.lon + (rand() - 0.5) * 0.006).toFixed(5), isDefault: true,
    };
    if (i === 0) { addr.lat = 23.7925; addr.lon = 90.4143; }
    db.customers.push({ userId: uid, fullName: name, addresses: [addr] });
  });

  // ---- workers ----
  const central = AREAS.slice(0, 17);
  WORKER_NAMES.forEach((name, i) => {
    const cat1 = CATEGORIES[i % CATEGORIES.length].id;
    const cat2 = i % 2 === 0 ? CATEGORIES[(i + 3) % CATEGORIES.length].id : null;
    const a = i === 0 ? area('Banani') : i % 12 === 11 ? pick([area('Savar'), area('Narayanganj'), area('Tongi')]) : pick(central);
    const uid = i === 0 ? 'u-work-demo' : id('u');
    const phone = i === 0 ? '+8801711000001' : `+88017111${String(i).padStart(5, '0')}`;
    db.users.push({ id: uid, phone, roles: ['WORKER'], createdAt: iso(now - (60 - i) * DAY) });
    const status: WorkerRec['status'] = i >= 32 ? 'PENDING' : i === 31 ? 'SUSPENDED' : 'ACTIVE';
    const svc = (cat: string) => ({ categoryId: cat, skills: SKILLS[cat].slice(0, 2 + (i % 2)), yearsExperience: 2 + ((i * 7) % 12) });
    const rating = +(3.9 + rand() * 1.1).toFixed(1);
    db.workers.push({
      userId: uid, phone, displayName: name, bio: '', yearsExperience: 2 + ((i * 5) % 14), languages: ['Bangla', ...(i % 4 === 0 ? ['English'] : [])],
      status, isAvailable: status === 'ACTIVE' && (i === 0 || rand() > 0.2),
      base: { lat: +(a.lat + (rand() - 0.5) * 0.012).toFixed(5), lon: +(a.lon + (rand() - 0.5) * 0.012).toFixed(5) }, baseArea: a.name,
      serviceRadiusKm: i === 0 ? 15 : pick([10, 10, 15, 20]), privateAddress: `Flat ${2 + (i % 6)}B, ${a.name}, Dhaka`,
      services: cat2 ? [svc(cat1), svc(cat2)] : [svc(cat1)],
      documents: [
        { id: id('doc'), type: 'NID', filename: 'nid-front.jpg', status: status === 'PENDING' ? 'PENDING' : 'APPROVED' },
        ...(i % 2 ? [{ id: id('doc'), type: 'CERT' as const, filename: 'trade-certificate.pdf', status: status === 'PENDING' ? ('PENDING' as const) : ('APPROVED' as const) }] : []),
      ],
      ratingAvg: status === 'PENDING' ? 0 : rating, ratingCount: status === 'PENDING' ? 0 : 6 + ((i * 11) % 60), completedJobs: status === 'PENDING' ? 0 : 8 + ((i * 13) % 90),
      notifyPush: true, notifySms: i % 5 === 0, hours: 'Sat–Thu · 8:00–20:00', createdAt: iso(now - (60 - i) * DAY), strikes: i === 31 ? 3 : 0,
    });
  });
  db.workers[0].bio = 'Licensed plumber with 9 years of experience in Gulshan, Banani and Baridhara. Neat work, fair price.';
  db.workers[0].yearsExperience = 9;
  db.workers[0].completedJobs = 74;
  db.workers[0].ratingAvg = 4.8;
  db.workers[0].ratingCount = 52;
  db.workers[0].services = [
    { categoryId: 'cat-plumbing', skills: ['Pipe leak repair', 'Tap & mixer fitting', 'Water tank'], yearsExperience: 9 },
    { categoryId: 'cat-labor', skills: ['Loading'], yearsExperience: 3 },
  ];

  // ---- owner-visible history for the dashboard & reports ----
  const eligibleFor = (r: ReqRec, limit = 6): DispatchRec[] => {
    const out: DispatchRec[] = [];
    for (const w of db.workers) {
      if (w.status !== 'ACTIVE' || !w.base) continue;
      if (!w.services.some((s) => s.categoryId === r.categoryId)) continue;
      const d = distanceBandless(w.base, r.address);
      if (d <= r.radiusKm && d <= w.serviceRadiusKm) out.push({ requestId: r.id, workerId: w.userId, distanceKm: +d.toFixed(2), notifiedAt: r.createdAt, status: 'NOTIFIED' });
    }
    return out.sort((x, y) => x.distanceKm - y.distanceKm).slice(0, limit);
  };
  const ev = (r: ReqRec, at: number, kind: EventRec['kind'], m: EventMsg, from?: ReqRec['status'], to?: ReqRec['status'], actor = 'system') =>
    db.events.push({ id: id('ev'), requestId: r.id, at: iso(at), actor, kind, from, to, text: msgEnglish(m), msg: m });

  const hotAreas = ['Savar', 'Narayanganj', 'Tongi', 'Uttara Sector 1', 'Jatrabari'];
  for (let n = 0; n < 96; n++) {
    const cust = pick(db.customers);
    const cat = pick(CATEGORIES).id;
    const createdMs = now - Math.floor(rand() * 14 * DAY) - 20 * 60000;
    const roll = rand();
    const outcome = roll < 0.6 ? 'CLOSED' : roll < 0.68 ? 'COMPLETED' : roll < 0.76 ? 'CANCELLED' : roll < 0.86 ? 'UNMATCHED' : roll < 0.95 ? 'EXPIRED' : 'DISPUTED';
    const unmet = outcome === 'UNMATCHED' || outcome === 'EXPIRED';
    const a = unmet && rand() > 0.25 ? area(pick(hotAreas)) : area(cust.addresses[0].area);
    const r: ReqRec = {
      id: id('req'), customerId: cust.userId, categoryId: cat, description: pick(DESCRIPTIONS[cat]), photos: [], urgency: pick(['ASAP', 'ASAP', 'TODAY', 'SCHEDULED'] as const),
      address: { line1: `House ${3 + n % 40}, Road ${1 + n % 12}`, area: a.name, city: a.name === 'Savar' || a.name === 'Narayanganj' || a.name === 'Tongi' ? a.name : 'Dhaka', lat: +(a.lat + (rand() - 0.5) * 0.01).toFixed(5), lon: +(a.lon + (rand() - 0.5) * 0.01).toFixed(5) },
      radiusKm: pick([10, 10, 15, 20]), status: outcome, createdAt: iso(createdMs), expiresAt: iso(createdMs + 10 * 60000), notes: [],
    };
    if (unmet && a.name !== cust.addresses[0].area) r.radiusKm = 10;
    db.requests.push(r);
    const ds = unmet && rand() > 0.3 ? [] : eligibleFor(r);
    ev(r, createdMs, 'CREATED', msg('ev.created', undefined, { categoryEn: CATEGORIES.find((c) => c.id === cat)!.nameEn, categoryBn: CATEGORIES.find((c) => c.id === cat)!.nameBn, area: a.name }), undefined, 'OPEN', cust.fullName);
    const winner = ds[Math.floor(rand() * Math.min(3, ds.length))];
    if (['CLOSED', 'COMPLETED', 'DISPUTED'].includes(outcome) && !winner) { r.status = 'UNMATCHED'; }
    if (r.status === 'UNMATCHED' && !ds.length) { ev(r, createdMs + 1000, 'UNMATCHED', msg('ev.noneInRange'), 'OPEN', 'UNMATCHED'); }
    for (const d of ds) {
      d.status = r.status === 'EXPIRED' || r.status === 'UNMATCHED' ? (rand() > 0.5 ? 'DECLINED' : 'EXPIRED') : r.status === 'CANCELLED' ? 'EXPIRED' : d === winner ? 'ACCEPTED' : 'LOST';
      d.respondedAt = iso(createdMs + (30 + rand() * 240) * 1000);
      db.dispatches.push(d);
    }
    if (winner && ['CLOSED', 'COMPLETED', 'DISPUTED'].includes(r.status)) {
      const acc = createdMs + (40 + rand() * 300) * 1000;
      r.assignedWorkerId = winner.workerId;
      r.acceptedAt = iso(acc);
      r.completedAt = iso(acc + (1 + rand() * 4) * 3600000);
      ev(r, acc, 'ACCEPTED', msg('ev.accepted', { name: db.workers.find((w) => w.userId === winner.workerId)!.displayName }), 'OPEN', 'ACCEPTED', 'worker');
      ev(r, Date.parse(r.completedAt), 'COMPLETED', msg('ev.markedDone'), 'ACCEPTED', 'COMPLETED', 'worker');
      if (r.status === 'COMPLETED' && now - Date.parse(r.completedAt) > 48 * 3600000) r.status = 'CLOSED';
      if (r.status === 'CLOSED') r.review = { rating: 3 + Math.floor(rand() * 3), comment: pick(['Came on time, neat work.', 'Good job, fair price.', 'Fixed the problem quickly.', 'Okay, a bit late.', '']) };
      if (r.status === 'DISPUTED') { r.reported = true; ev(r, Date.parse(r.completedAt) + 60000, 'DISPUTED', msg('ev.reported'), 'COMPLETED', 'DISPUTED', cust.fullName); }
    } else if (r.status === 'CANCELLED') { ev(r, createdMs + 120000, 'CANCELLED', msg('ev.cancelledByCustomer'), 'OPEN', 'CANCELLED', cust.fullName); }
    else if (r.status === 'EXPIRED') ev(r, createdMs + 600000, 'EXPIRED', msg('ev.windowPassed'), 'OPEN', 'EXPIRED');
    else if (r.status === 'UNMATCHED' && ds.length) ev(r, createdMs + 300000, 'UNMATCHED', msg('ev.allDeclined'), 'OPEN', 'UNMATCHED');
  }

  // Pending workers are visible in the live feed
  db.workers.filter((w) => w.status === 'PENDING').forEach((w, i) => db.events.push({ id: id('ev'), at: iso(now - (i + 1) * 3600000), actor: w.displayName, kind: 'WORKER_PENDING', text: msgEnglish(msg('ev.applied', { name: w.displayName })), msg: msg('ev.applied', { name: w.displayName }) }));

  // A few seeded live requests so the owner dashboard has something to show on first load.
  const live: [number, string, string][] = [[0, 'cat-plumbing', 'Gulshan 2'], [1, 'cat-electrical', 'Banani'], [2, 'cat-appliance', 'Badda']];
  live.forEach(([ci, cat, an], k) => {
    const a = area(an); const cust = db.customers[ci + 1];
    const createdMs = now - (k + 1) * 90000;
    const r: ReqRec = { id: id('req'), customerId: cust.userId, categoryId: cat, description: pick(DESCRIPTIONS[cat]), photos: [], urgency: 'ASAP', address: { line1: 'House 9, Road 7', area: an, city: 'Dhaka', lat: a.lat, lon: a.lon }, radiusKm: 10, status: 'OPEN', createdAt: iso(createdMs), expiresAt: iso(createdMs + 10 * 60000), notes: [] };
    db.requests.push(r);
    eligibleFor(r, 8).forEach((d) => db.dispatches.push(d));
    ev(r, createdMs, 'CREATED', msg('ev.created', undefined, { categoryEn: CATEGORIES.find((c) => c.id === cat)!.nameEn, categoryBn: CATEGORIES.find((c) => c.id === cat)!.nameBn, area: an }), undefined, 'OPEN', cust.fullName);
  });

  db.events.sort((x, y) => Date.parse(x.at) - Date.parse(y.at));
  return db;
}
