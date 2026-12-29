# LBproject web app

Mobile-first installable web app (React + TypeScript + Vite) for the three roles of the LBproject
service marketplace. It builds to plain static files for Cloudflare Pages.

| App | Route | For | Screens |
|---|---|---|---|
| Customer PWA | `/c` | people who need a plumber, electrician… | C1 welcome, C2 sign-up, C3 home, C4 category, C5+C6 post a job (describe → check → confirm), C7 waiting, C8 accepted, C9 completed, C10 my requests, C11 profile |
| Worker PWA | `/w` | tradespeople | W1 onboarding wizard, W2 pending approval, W3 offers, W4 job details, W5 job actions, W6 home + availability, W7 history and ratings, W8 profile |
| Owner console | `/o` | the platform owner, desktop-first | O1 login, O2 live dashboard, O3 requests, O4 request detail, O5 workers, O6 customers, O7 categories and settings, O8 reports, O9 audit log |

`/` is a demo launcher that links to the three apps. In production each app can sit on its own domain.

## Run it

### Run it (in-app mock API)
```bash
npm install
npm run dev          # http://localhost:5173
npm test             # unit tests (geo maths, privacy rules, request/accept flow)
npm run build        # -> dist/ (static, with a service worker and web manifest)
npm run preview
```
Everything runs on an in-app mock API whose data lives in `localStorage` and is shared between tabs, so you
can play both sides: post a job as a customer in one tab and accept it as a worker in another.

| Role | Sign in with |
|---|---|
| Customer | `01811000001`, one-time code `123456` |
| Worker | `01711000001`, code `123456` |
| Owner | `owner@lbproject.demo` / `demo1234` / authenticator code `123456` |

The profile screens have **Reset demo data**. On the customer "waiting" screen and the worker offers screen
there are demo helpers (“A nearby worker accepts”, “Send me a job nearby”) that only exist in the mock.

## Deploy to Cloudflare Pages
Root directory `web-app`, build command `npm run build`, output directory `dist`. `public/_redirects`
handles client-side routes, `public/_headers` sets cache headers (the service worker is never cached).
No server is needed.

## How the pieces fit

```
src/api/types.ts      the one contract the UI depends on (Api interface + DTOs)
src/api/index.ts      the single place that chooses the implementation (today: the mock)
src/api/mock/         in-app backend: dispatch by radius, first-accept-wins, privacy by stage, scheduler, audit
src/ui/MapView.tsx    the one map component (placeholder today, Google Maps when a key exists)
src/i18n/             t() with typed keys; Bangla (default) and English
src/customer|worker|owner/   one folder per role, each lazy-loaded (code-split)
```

### No backend
There is no backend or real-backend mode in this repository. The UI runs only on the in-app mock API.

### Google Maps
`<MapView>` is the only map component. Without `VITE_GOOGLE_MAPS_KEY` it draws a schematic placeholder with the radius circle,
pins, a draggable pin, arrow buttons and a latitude/longitude fallback (`LocationPicker`). The area dropdown stands in for
Places Autocomplete. With the key set, `src/ui/GoogleMapView.tsx` is loaded lazily; it follows the Maps JavaScript API but
**has not been run against a real key yet**. "Navigate" in the worker app is the free `google.com/maps/dir/?api=1` deep link.
Use an HTTP-referrer-restricted browser key.

### Bangla
Bangla is the default language; every app has a visible **বাংলা / English** switch (sign-in and profile screens, the owner sidebar) and the
choice is kept in `localStorage` (`lb.lang`). All text goes through `t()`. `src/i18n/en/*.ts` holds the keys and the English wording,
`src/i18n/bn/*.ts` the Bangla; the Bangla files are typed `Record<keyof typeof en…, string>`, so a missing key fails `npm run typecheck`, and
`src/i18n/i18n.test.ts` fails on a missing or extra key, an empty text, or a `{placeholder}` that differs between the languages.
When you add an English key, add the Bangla one in the same change.
Category names carry `nameBn` from the API; area names and suggested skills have Bangla maps in `src/lib/areas.ts` and `src/lib/skills.ts`
(a skill a worker types is shown as typed). Dates use Bangla month names with Latin digits (`src/lib/format.ts`). Text the server writes itself
(owner timeline and live-feed sentences, audit-log details, owner notes) is data and is shown as stored. The Noto Sans Bengali font is
bundled (no Google Fonts request, so it works offline).

## Design
Carried over from the original LABOR-HUB prototype (`web/employer`, `web/worker`, the admin console):
teal `#0f766e` on slate `#f8fafc`, Noto Sans Bengali, teal header bar with role pills, 16 px white cards, bold 12 px
buttons, slate status boxes, green/amber/red badges, the **preview-then-confirm** job posting (step 1 describe →
“check details” → step 2 confirm) and **tap-to-clarify** chips when the job type is unclear. The owner console takes
the admin console's near-black panels, gold accent and mono uppercase panel labels.

## Not done / next
- Push notifications are simulated (in-app toast and badge). Real web push and SMS are not implemented.
- Photos and documents are stored as small thumbnails / file names in the mock; real uploads need signed URLs.
- Voice input is out of scope.
- The Google Maps branch needs a key to verify.

## Screenshots
`docs/screenshots/` holds phone (390×844) and desktop (1440×900) captures of every role, plus `compare-customer.png`,
`compare-worker.png` and `compare-owner.png`: the original LABOR-HUB screens next to this app's.
