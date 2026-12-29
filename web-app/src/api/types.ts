// The one contract between the UI and "a backend". The in-app mock (api/mock) implements it today;
// a real backend could replace it behind api/index.ts.

export type Role = 'CUSTOMER' | 'WORKER' | 'OWNER';
export type AppId = 'customer' | 'worker' | 'owner';

export interface GeoPoint {
  lat: number;
  lon: number;
}

export interface Session {
  token: string;
  /** Real backend only: rotating refresh token. */
  refreshToken?: string;
  userId: string;
  role: Role;
  phone?: string;
  email?: string;
}

export interface Category {
  id: string;
  slug: string;
  nameEn: string;
  nameBn: string;
  icon: string;
  active: boolean;
  sort: number;
}

export interface AddressSnapshot extends GeoPoint {
  line1: string;
  area: string;
  city: string;
}

export interface Address extends AddressSnapshot {
  id: string;
  label: string;
  isDefault: boolean;
}

export interface CustomerProfile {
  userId: string;
  phone: string;
  email?: string;
  fullName: string;
  addresses: Address[];
}

export type RequestStatus =
  | 'OPEN'
  | 'ACCEPTED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CLOSED'
  | 'UNMATCHED'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'DISPUTED';

export type Urgency = 'ASAP' | 'TODAY' | 'SCHEDULED';

export interface NewRequestInput {
  categoryId: string;
  description: string;
  /** Small data-URL thumbnails (optional). */
  photos: string[];
  urgency: Urgency;
  scheduledAt?: string;
  address: AddressSnapshot;
  radiusKm: number;
}

export interface WorkerCard {
  name: string;
  photo?: string;
  rating: number;
  ratingCount: number;
  completedJobs: number;
  phone: string;
  etaMin?: number;
}

export interface Review {
  rating: number;
  comment: string;
}

export interface CustomerRequest {
  id: string;
  status: RequestStatus;
  categoryId: string;
  description: string;
  photos: string[];
  urgency: Urgency;
  scheduledAt?: string;
  address: AddressSnapshot;
  radiusKm: number;
  createdAt: string;
  expiresAt: string;
  acceptedAt?: string;
  completedAt?: string;
  cancelReason?: string;
  notifiedCount: number;
  /** Only present once a worker has accepted. */
  worker?: WorkerCard;
  review?: Review;
  reported?: boolean;
}

/** Contract: GET /availability. Counts only, no personal data. `totalWorkers` is within `radiusKm`. */
export interface Availability {
  categoryId: string;
  radiusKm: number;
  totalWorkers: number;
  buckets: { upToKm: number; count: number }[];
}

// ---------- worker side ----------

export type WorkerStatus = 'DRAFT' | 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'REJECTED';

export interface WorkerService {
  categoryId: string;
  skills: string[];
  yearsExperience: number;
}

export interface WorkerDocument {
  id: string;
  type: 'NID' | 'CERT' | 'PHOTO';
  filename: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
}

export interface WorkerProfile {
  userId: string;
  phone: string;
  displayName: string;
  photo?: string;
  bio: string;
  yearsExperience: number;
  languages: string[];
  status: WorkerStatus;
  isAvailable: boolean;
  base?: GeoPoint;
  baseArea?: string;
  serviceRadiusKm: number;
  /** Private: shown to the owner only, never searchable and never sent to customers. */
  privateAddress: string;
  services: WorkerService[];
  documents: WorkerDocument[];
  ratingAvg: number;
  ratingCount: number;
  completedJobs: number;
  rejectionReason?: string;
  notifyPush: boolean;
  notifySms: boolean;
  hours: string;
}

export type DispatchStatus = 'NOTIFIED' | 'VIEWED' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'LOST' | 'CANCELLED';

/** What a worker may see BEFORE accepting: a distance band and a pin snapped to a ~500 m grid. */
export interface Offer {
  /** The worker's own dispatch row (contract `offerId`): accept and decline use this. */
  id: string;
  requestId: string;
  categoryId: string;
  description: string;
  photoCount: number;
  urgency: Urgency;
  scheduledAt?: string;
  distanceBand: string;
  blurred: GeoPoint;
  area: string;
  createdAt: string;
  expiresAt: string;
  status: DispatchStatus;
}

/** What a worker sees AFTER accepting: exact address and the customer's phone. */
export interface Job {
  id: string;
  status: RequestStatus;
  categoryId: string;
  description: string;
  photos: string[];
  urgency: Urgency;
  scheduledAt?: string;
  customerName: string;
  customerPhone: string;
  address: AddressSnapshot;
  distanceKm: number;
  acceptedAt: string;
  startedAt?: string;
  completedAt?: string;
  review?: Review;
}

// ---------- owner side ----------

export interface AdminRequestRow {
  id: string;
  createdAt: string;
  status: RequestStatus;
  categoryId: string;
  customerName: string;
  customerPhone: string;
  area: string;
  point: GeoPoint;
  radiusKm: number;
  urgency: Urgency;
  notified: number;
  workerName?: string;
}

export interface DispatchRow {
  workerId: string;
  workerName: string;
  workerPhone: string;
  distanceKm: number;
  notifiedAt: string;
  status: DispatchStatus;
  respondedAt?: string;
}

export interface TimelineEntry {
  id: string;
  at: string;
  actor: string;
  from?: RequestStatus;
  to?: RequestStatus;
  note?: string;
  /** What happened, as a translatable line (the mock fills it; a real backend would send its own text). */
  msg?: EventMsg;
}

export interface AdminRequestDetail extends AdminRequestRow {
  customerId: string;
  customerEmail?: string;
  description: string;
  photos: string[];
  address: AddressSnapshot;
  expiresAt: string;
  scheduledAt?: string;
  assignedWorkerId?: string;
  assignedWorkerPhone?: string;
  dispatches: DispatchRow[];
  timeline: TimelineEntry[];
  notes: { id: string; at: string; author: string; text: string }[];
  review?: Review;
  reported?: boolean;
}

export interface AdminWorkerRow extends WorkerProfile {
  jobsTotal: number;
  createdAt: string;
}

export interface AdminCustomerRow {
  id: string;
  fullName: string;
  phone: string;
  email?: string;
  createdAt: string;
  requestCount: number;
  blocked: boolean;
}

export interface AdminCustomerDetail extends AdminCustomerRow {
  addresses: Address[];
  requests: AdminRequestRow[];
}

export interface AdminStats {
  counts: { open: number; acceptedToday: number; unmatched: number; expiring: number };
  perDay: { date: string; count: number }[];
  perCategory: { categoryId: string; count: number }[];
  acceptanceRate: number;
  medianTimeToAcceptMin: number | null;
  expiryRate: number;
  unmet: { area: string; lat: number; lon: number; count: number }[];
  supply: { activeWorkers: number; availableNow: number; pendingApproval: number };
}

/** Contract: GET/PUT /admin/settings. */
export interface AdminSettings {
  maxNotified: number;
  windowAsapMinutes: number;
  windowTodayMinutes: number;
  windowScheduledMinutes: number;
  radiusOptionsKm: number[];
  maxOpenPerCustomer: number;
}

export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  action: string;
  target: string;
  detail?: string;
}

/**
 * What a feed line says, as a translation key plus its parts, so the owner console can show it in the language it is set to.
 * `key` is an `ev.*` key of src/i18n; `categoryEn`/`categoryBn` and `area` are looked up in the current language when drawn.
 */
export interface EventMsg {
  key: string;
  vars?: Record<string, string | number>;
  categoryEn?: string;
  categoryBn?: string;
  area?: string;
}

export interface LiveEvent {
  id: string;
  at: string;
  /** Present for events this client composed; `text` is the English line (what the server's own log says) and is the fallback. */
  msg?: EventMsg;
  kind: 'CREATED' | 'ACCEPTED' | 'UNMATCHED' | 'EXPIRED' | 'COMPLETED' | 'CANCELLED' | 'WORKER_PENDING' | 'DISPUTED' | 'OTHER';
  requestId?: string;
  text: string;
}

export interface AdminRequestFilter {
  status?: RequestStatus | '';
  categoryId?: string;
  from?: string;
  to?: string;
  q?: string;
}

// ---------- errors ----------

/** Error with a machine-readable `code`. */
export class ApiError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;
  constructor(status: number, code: string, message?: string, fields?: Record<string, string>) {
    super(message ?? code);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

/** Which optional features the active backend offers (the UI hides what is missing). */
export interface Capabilities {
  /** Owner can edit category names / visibility. */
  categoryAdmin: boolean;
  /** Owner can block customers. */
  customerBlocking: boolean;
  /** Audit log of owner actions. */
  audit: boolean;
  /** Worker can remove an uploaded document. */
  documentRemoval: boolean;
}

// ---------- the client ----------

export interface OtpVerifyResult {
  session: Session;
  isNewUser: boolean;
}

export interface Api {
  capabilities: Capabilities;
  /** Called whenever data may have changed (SSE / push / polling in the real client). Returns unsubscribe. */
  subscribe(listener: () => void): () => void;

  auth: {
    requestOtp(phone: string): Promise<{ sent: true; devHint?: string }>;
    verifyOtp(phone: string, code: string, app: 'customer' | 'worker'): Promise<OtpVerifyResult>;
    ownerLogin(email: string, password: string, totp: string): Promise<Session>;
    current(app: AppId): Session | null;
    logout(app: AppId): Promise<void>;
  };

  catalog: {
    categories(): Promise<Category[]>;
    availability(categoryId: string, point: GeoPoint, radiusKm: number): Promise<Availability>;
    /** Best-guess category for free text (a backend may use its own classifier). categoryId is null when unclear. */
    suggest(text: string): Promise<{ categoryId: string | null }>;
    /** The radius choices customers get (the owner's `requests.radiusOptionsKm` setting). */
    radiusOptions(): Promise<number[]>;
  };

  customer: {
    me(): Promise<CustomerProfile>;
    updateMe(patch: { fullName?: string; email?: string }): Promise<CustomerProfile>;
    saveAddress(address: Omit<Address, 'id'> & { id?: string }): Promise<Address>;
    deleteAddress(id: string): Promise<void>;
    createRequest(input: NewRequestInput, idempotencyKey: string): Promise<CustomerRequest>;
    requests(): Promise<CustomerRequest[]>;
    request(id: string): Promise<CustomerRequest>;
    cancel(id: string, reason?: string): Promise<CustomerRequest>;
    expandRadius(id: string, radiusKm: number): Promise<CustomerRequest>;
    confirmComplete(id: string): Promise<CustomerRequest>;
    review(id: string, review: Review): Promise<CustomerRequest>;
    report(id: string, text: string): Promise<CustomerRequest>;
  };

  worker: {
    profile(): Promise<WorkerProfile>;
    saveProfile(patch: Partial<Omit<WorkerProfile, 'userId' | 'phone' | 'status' | 'documents'>>): Promise<WorkerProfile>;
    addDocument(type: WorkerDocument['type'], file: File): Promise<WorkerProfile>;
    removeDocument(id: string): Promise<WorkerProfile>;
    submit(): Promise<WorkerProfile>;
    setAvailable(available: boolean): Promise<WorkerProfile>;
    offers(): Promise<Offer[]>;
    markViewed(id: string): Promise<void>;
    accept(id: string): Promise<Job>;
    decline(id: string): Promise<void>;
    jobs(): Promise<Job[]>;
    job(id: string): Promise<Job>;
    start(id: string): Promise<Job>;
    complete(id: string): Promise<Job>;
    cancelJob(id: string, reason: string): Promise<void>;
  };

  admin: {
    stats(): Promise<AdminStats>;
    liveFeed(): Promise<LiveEvent[]>;
    requests(filter: AdminRequestFilter): Promise<AdminRequestRow[]>;
    request(id: string): Promise<AdminRequestDetail>;
    assign(id: string, workerId: string): Promise<AdminRequestDetail>;
    redispatch(id: string, radiusKm: number): Promise<AdminRequestDetail>;
    cancel(id: string, reason: string): Promise<AdminRequestDetail>;
    addNote(id: string, text: string): Promise<AdminRequestDetail>;
    eligibleWorkers(id: string): Promise<{ workerId: string; name: string; distanceKm: number }[]>;
    workers(): Promise<AdminWorkerRow[]>;
    approveWorker(id: string): Promise<void>;
    rejectWorker(id: string, reason: string): Promise<void>;
    suspendWorker(id: string): Promise<void>;
    reinstateWorker(id: string): Promise<void>;
    customers(): Promise<AdminCustomerRow[]>;
    customer(id: string): Promise<AdminCustomerDetail>;
    setCustomerBlocked(id: string, blocked: boolean): Promise<void>;
    settings(): Promise<AdminSettings>;
    saveSettings(s: AdminSettings): Promise<AdminSettings>;
    /** All categories, including hidden ones. */
    categories(): Promise<Category[]>;
    saveCategory(c: Pick<Category, 'id' | 'nameEn' | 'nameBn' | 'active'>): Promise<Category>;
    audit(): Promise<AuditEntry[]>;
    exportCsv(filter: AdminRequestFilter): Promise<string>;
  };

  /** Present only on the mock: lets a reviewer drive the "other side" in a single browser. */
  demo?: {
    simulateAccept(requestId: string): Promise<void>;
    simulateDeclineAll(requestId: string): Promise<void>;
    simulateCustomerRequest(): Promise<string>;
    reset(): Promise<void>;
    hints: { customerPhone: string; workerPhone: string; otp: string; ownerEmail: string; ownerPassword: string; ownerTotp: string };
  };
}
