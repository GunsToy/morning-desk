import express from 'express';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as store from './store.mjs';
import * as auth from './auth.mjs';
import * as sso from './sso.mjs';
import crypto from 'node:crypto';
import * as providers from './providers/index.mjs';
import { describeSettings, keepPreviousFlow, publicSchema, USER_AGENT, FETCH_TIMEOUT_MS } from './providers/common.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// One solar cache per provider account, so different accounts never share readings and the same account is polled once.
const solarCaches = new Map();
const SOLAR_TTL = 15 * 60 * 1000;

async function getText(url) {
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Source returned ${response.status}`);
  return response.text();
}

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body) => {
    if (body[0] === '#') {
      const code = body[1].toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

// Feed text comes back as plain text: tags are stripped first, then entities are decoded once.
// The browser escapes it again before display, so nothing in a feed can become markup.
function decode(value = '') {
  return decodeEntities(value.replace(/<!\[CDATA\[([\s\S]*?)]]>/g, '$1').replace(/<[^>]+>/g, '')).trim();
}

function tag(block, name) {
  const result = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, 'i'));
  return result ? decode(result[1]) : '';
}

const app = express();
app.disable('x-powered-by');
// Trust X-Forwarded-* only from a proxy on this machine, so req.secure and req.ip are correct behind nginx.
// Trusting every private address would let any device on the LAN fake its address and dodge the login lockout.
// nginx on another host: set TRUST_PROXY to its address.
app.set('trust proxy', process.env.TRUST_PROXY || 'loopback');

app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self'", // Marcellus and Figtree are served from public/fonts
      "img-src 'self' data:",
      'frame-src https://www.youtube.com https://www.youtube-nocookie.com',
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'"
    ].join('; ')
  });
  next();
});

app.use(express.json({ limit: '32kb' }));

app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  // Belt and braces on top of the SameSite=Strict cookie: refuse writes that come from another site.
  const origin = req.get('origin');
  if (origin) {
    let host = null;
    try { host = new URL(origin).host; } catch { /* treated as a mismatch below */ }
    const allowed = [req.get('host'), req.get('x-forwarded-host')?.split(',')[0].trim()].filter(Boolean);
    if (!allowed.includes(host)) return res.status(403).json({ error: 'Cross-origin request blocked.' });
  }
  next();
});

const publicDir = path.join(__dirname, 'public');
app.use(express.static(publicDir, { index: false }));

// Explicit pages so a missing file never returns bare "Cannot GET /". Signed out, the dashboard sends you to /login.
// The app version is added to the page's own CSS and JS links: Cloudflare tells browsers to keep those
// files for hours, and a new version must not be drawn with the old stylesheet.
const VERSION = JSON.parse(await fs.readFile(path.join(__dirname, 'package.json'), 'utf8')).version;
async function sendPage(res, name) {
  const file = path.join(publicDir, name);
  try {
    const html = await fs.readFile(file, 'utf8');
    res.set('Cache-Control', 'no-cache').type('html')
      .send(html.replace(/(href|src)="(styles\.css|app\.js|login\.js)"/g, `$1="$2?v=${VERSION}"`));
  } catch {
    res.status(500).send(`Morning Desk page missing at ${file}`);
  }
}
app.get('/', (req, res) => auth.sessionFromReq(req) ? sendPage(res, 'index.html') : res.redirect('/login'));
app.get('/login', (req, res) => auth.sessionFromReq(req) ? res.redirect('/') : sendPage(res, 'login.html'));

// ---- Sign in with Poodle House (sso.mjs) --------------------------------------------------
// start: remember the request in a short cookie, then off to the provider. callback: check it came back
// from that same request, ask the provider who it is, and sign in as the house admin or the linked profile.
const SSO_COOKIE = 'md_sso';
app.get('/auth/sso/start', async (req, res) => {
  if (!sso.enabled) return res.redirect('/login');
  // The provider only returns to the public address, so the whole sign-in happens there (not on a LAN address).
  const home = new URL(sso.publicUrl);
  if (req.get('host') !== home.host) return res.redirect(new URL(req.originalUrl, home).href);
  const state = crypto.randomBytes(24).toString('hex');
  try {
    const url = await sso.authorizeUrl(state);
    res.cookie(SSO_COOKIE, `${state}.${req.query.remember === '1' ? 1 : 0}`, {
      httpOnly: true, sameSite: 'lax', secure: home.protocol === 'https:', maxAge: 10 * 60 * 1000, path: '/auth/sso'
    });
    res.redirect(url);
  } catch (error) {
    console.error('Sign-in with the provider could not start:', error);
    res.redirect('/login?error=sso-failed');
  }
});

app.get('/auth/sso/callback', async (req, res) => {
  const [state, remember] = String(auth.readCookie(req, SSO_COOKIE) ?? '').split('.');
  res.clearCookie(SSO_COOKIE, { path: '/auth/sso' });
  if (!sso.enabled) return res.redirect('/login');
  if (!state || state !== req.query.state) return res.redirect('/login?error=sso-expired');
  if (req.query.error || !req.query.code) return res.redirect('/login?error=sso-failed');
  try {
    const person = await sso.identify(String(req.query.code));
    // A profile link is pinned to the provider account on first use (store.claimSsoUser), so this saves config.json.
    const who = person.groups.includes(sso.adminGroup)
      ? store.ADMIN_USERNAME
      : await store.update(config => store.claimSsoUser(config, person.username, person.subject));
    if (!who) {
      console.warn(`Sign-in with the provider refused for "${person.username}": not linked, or linked to another provider account.`);
      return res.redirect('/login?error=sso-not-linked');
    }
    // An admin by provider group gets a 12-hour session, never "Remember me": the group is only checked at sign-in,
    // so someone removed from it upstream must not stay the house admin here for 90 days.
    // The link may be removed between the claim and the sign-in.
    const stillLinked = config => who === store.ADMIN_USERNAME
      || config.profiles.find(item => item.id === who)?.ssoSubjects[person.username] === person.subject;
    await signIn(req, res, who, remember === '1' && who !== store.ADMIN_USERNAME, stillLinked);
    res.redirect('/');
  } catch (error) {
    console.error('Sign-in with the provider failed:', error);
    res.redirect('/login?error=sso-failed');
  }
});

// Everything else under /api needs a signed-in session: the dashboard shows the home's location and power.
const OPEN_API = new Set(['/session', '/auth/login', '/auth/setup', '/auth/logout', '/ha/solar']); // /ha/solar checks its own key
app.use('/api', (req, res, next) => {
  if (OPEN_API.has(req.path)) return next();
  req.user = auth.sessionFromReq(req);
  if (!req.user) return res.status(401).json({ error: 'Please sign in.' });
  next();
});

const NEWS_FEEDS = [
  // South Africa
  { id: 'daily-maverick', name: 'Daily Maverick', region: 'South Africa', url: 'https://www.dailymaverick.co.za/dmrss/', site: 'https://www.dailymaverick.co.za' },
  { id: 'mail-guardian', name: 'Mail & Guardian', region: 'South Africa', url: 'https://mg.co.za/rss', site: 'https://mg.co.za' },
  { id: 'news24', name: 'News24', region: 'South Africa', url: 'https://news.google.com/rss/search?q=when:24h+site:news24.com&hl=en-ZA&gl=ZA&ceid=ZA:en', site: 'https://www.news24.com' },
  { id: 'iol', name: 'IOL', region: 'South Africa', url: 'https://iol.co.za/rss/', site: 'https://iol.co.za' },
  { id: 'timeslive', name: 'TimesLIVE', region: 'South Africa', url: 'https://www.timeslive.co.za/arc/outboundfeeds/rss/', site: 'https://www.timeslive.co.za' },
  { id: 'moneyweb', name: 'Moneyweb', region: 'South Africa', url: 'https://www.moneyweb.co.za/feed/', site: 'https://www.moneyweb.co.za' },
  { id: 'techcentral', name: 'TechCentral', region: 'South Africa', url: 'https://techcentral.co.za/feed/', site: 'https://techcentral.co.za' },
  { id: 'citizen', name: 'The Citizen', region: 'South Africa', url: 'https://www.citizen.co.za/feed/', site: 'https://www.citizen.co.za' },
  { id: 'ewn', name: 'Eyewitness News', region: 'South Africa', url: 'https://news.google.com/rss/search?q=when:24h+site:ewn.co.za&hl=en-ZA&gl=ZA&ceid=ZA:en', site: 'https://ewn.co.za' },
  // Id kept from when the site was BusinessLIVE, so saved profiles keep their choice.
  { id: 'businesslive', name: 'Business Day', region: 'South Africa', url: 'https://www.businessday.co.za/arc/outboundfeeds/rss/', site: 'https://www.businessday.co.za' },

  // World
  { id: 'bbc', name: 'BBC News', region: 'World', url: 'https://feeds.bbci.co.uk/news/rss.xml', site: 'https://www.bbc.com/news' },
  { id: 'bbc-world', name: 'BBC World', region: 'World', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', site: 'https://www.bbc.com/news/world' },
  { id: 'bbc-africa', name: 'BBC Africa', region: 'World', url: 'https://feeds.bbci.co.uk/news/world/africa/rss.xml', site: 'https://www.bbc.com/news/world/africa' },
  { id: 'guardian', name: 'The Guardian', region: 'World', url: 'https://www.theguardian.com/world/rss', site: 'https://www.theguardian.com' },
  { id: 'nyt', name: 'New York Times', region: 'World', url: 'https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml', site: 'https://www.nytimes.com' },
  { id: 'nyt-world', name: 'NYT World', region: 'World', url: 'https://rss.nytimes.com/services/xml/rss/nyt/World.xml', site: 'https://www.nytimes.com/section/world' },
  { id: 'npr', name: 'NPR', region: 'World', url: 'https://feeds.npr.org/1001/rss.xml', site: 'https://www.npr.org' },
  { id: 'aljazeera', name: 'Al Jazeera', region: 'World', url: 'https://www.aljazeera.com/xml/rss/all.xml', site: 'https://www.aljazeera.com' },
  { id: 'sky', name: 'Sky News', region: 'World', url: 'https://feeds.skynews.com/feeds/rss/home.xml', site: 'https://news.sky.com' },
  { id: 'nbc', name: 'NBC News', region: 'World', url: 'https://feeds.nbcnews.com/feeds/topstories', site: 'https://www.nbcnews.com' },
  { id: 'pbs', name: 'PBS NewsHour', region: 'World', url: 'https://www.pbs.org/newshour/feeds/rss/headlines', site: 'https://www.pbs.org/newshour' },
  { id: 'washingtonpost', name: 'Washington Post', region: 'World', url: 'https://news.google.com/rss/search?q=when:24h+site:washingtonpost.com&hl=en-ZA&gl=ZA&ceid=ZA:en', site: 'https://www.washingtonpost.com' },
  { id: 'dw', name: 'Deutsche Welle', region: 'World', url: 'https://rss.dw.com/rdf/rss-en-all', site: 'https://www.dw.com' },
  { id: 'france24', name: 'France 24', region: 'World', url: 'https://www.france24.com/en/rss', site: 'https://www.france24.com' },
  { id: 'economist', name: 'The Economist', region: 'World', url: 'https://www.economist.com/the-world-this-week/rss.xml', site: 'https://www.economist.com' },
  { id: 'reuters', name: 'Reuters', region: 'World', url: 'https://news.google.com/rss/search?q=when:24h+site:reuters.com&hl=en-ZA&gl=ZA&ceid=ZA:en', site: 'https://www.reuters.com' },
  { id: 'cnn', name: 'CNN', region: 'World', url: 'https://news.google.com/rss/search?q=when:24h+site:cnn.com&hl=en-ZA&gl=ZA&ceid=ZA:en', site: 'https://www.cnn.com' },
  { id: 'ap', name: 'Associated Press', region: 'World', url: 'https://news.google.com/rss/search?q=when:24h+site:apnews.com&hl=en-ZA&gl=ZA&ceid=ZA:en', site: 'https://apnews.com' },

  // Tech
  { id: 'techcrunch', name: 'TechCrunch', region: 'Tech', url: 'https://techcrunch.com/feed/', site: 'https://techcrunch.com' },
  { id: 'theverge', name: 'The Verge', region: 'Tech', url: 'https://www.theverge.com/rss/index.xml', site: 'https://www.theverge.com' },
  { id: 'wired', name: 'Wired', region: 'Tech', url: 'https://www.wired.com/feed/rss', site: 'https://www.wired.com' },
  { id: 'arstechnica', name: 'Ars Technica', region: 'Tech', url: 'https://feeds.arstechnica.com/arstechnica/index', site: 'https://arstechnica.com' },
  { id: 'techpowerup', name: 'TechPowerUp', region: 'Tech', url: 'https://www.techpowerup.com/rss/news', site: 'https://www.techpowerup.com' },
  { id: 'pcgamer', name: 'PC Gamer', region: 'Tech', url: 'https://www.pcgamer.com/rss/', site: 'https://www.pcgamer.com' },
  { id: 'hackernews', name: 'Hacker News', region: 'Tech', url: 'https://news.ycombinator.com/rss', site: 'https://news.ycombinator.com' }
];
const NEWS_IDS = new Set(NEWS_FEEDS.map(feed => feed.id));

app.get('/api/feeds', (_req, res) => {
  res.json({ feeds: NEWS_FEEDS.map(({ id, name, region, site }) => ({ id, name, region, site })) });
});

// ---- Helpers ---------------------------------------------------------------------------
const httpError = (status, message) => Object.assign(new Error(message), { status });

const handle = fn => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error(`${req.method} ${req.path} failed:`, error);
    res.status(500).json({ error: 'Something went wrong on the server.' });
  }
};

const isAdmin = req => req.user?.who === store.ADMIN_USERNAME;
const requireAdmin = (req, res, next) => {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Only the house admin can do that.' });
  next();
};

// Sessions live in memory and are mirrored into config.json, so restarts keep everyone signed in.
const saveSessions = () => store.update(config => { config.sessions = auth.sessionList(); });

// stillValid(config) is checked inside the write queue that revocations also go through, so a password reset,
// removed sign-in or deleted profile that lands while a sign-in is being checked cannot leave a session behind.
async function signIn(req, res, who, remember, stillValid = () => true) {
  const token = await store.update(config => {
    if (!stillValid(config)) throw httpError(401, 'Username or password is incorrect.');
    const created = auth.createSession(who, remember);
    config.sessions = auth.sessionList();
    return created;
  });
  res.cookie(auth.COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'strict',
    // A tunnel that is not the trusted proxy still says https here. Faking it only breaks the faker's own login.
    secure: req.secure || req.get('x-forwarded-proto') === 'https',
    ...(remember ? { maxAge: auth.REMEMBER_TTL } : {}), // without "Remember me" the cookie ends with the browser
    path: '/'
  });
}

const passwordProblem = value =>
  typeof value !== 'string' || value.length < 8 || value.length > 200 ? 'Password must be 8 to 200 characters.' : null;

// Checks the lockout and counts this attempt in one synchronous step, before any await. Counting only after the
// slow password check let a burst of parallel requests all pass the check before any of them was counted.
// Counted per address and account, and a correct password clears only that account's count: otherwise signing in
// to your own profile now and then would wipe the count of wrong guesses at the admin password.
const lockoutKey = (req, username) => `${req.ip}|${String(username).slice(0, 64)}`;
function throwIfLockedOut(res, key) {
  const retry = auth.loginRetryAfter(key);
  if (retry) {
    res.set('Retry-After', String(retry));
    throw httpError(429, `Too many wrong passwords. Try again in ${Math.ceil(retry / 60)} minute(s).`);
  }
  auth.recordFailure(key);
}
const sameRecord = (a, b) => Boolean(a && b && a.salt === b.salt && a.hash === b.hash);

// ---- Auth ------------------------------------------------------------------------------
// Who is signed in. role: 'admin' (the house admin, every profile) or 'profile' (that profile only).
app.get('/api/session', handle(async (req, res) => {
  const config = await store.read();
  const user = auth.sessionFromReq(req);
  const profile = user && user.who !== store.ADMIN_USERNAME ? config.profiles.find(item => item.id === user.who) : null;
  res.json({
    authenticated: Boolean(user),
    role: user ? (profile ? 'profile' : 'admin') : null,
    profile: profile?.id ?? null,
    name: profile?.name ?? (user ? 'House admin' : null),
    setupRequired: !auth.effectiveRecord(config),
    passwordManagedByEnv: auth.envManaged(),
    // Whether there is a Morning Desk password to change (someone who only signs in with Poodle House has none).
    localPassword: user ? Boolean(profile ? profile.login : auth.effectiveRecord(config)) : false,
    sso: sso.enabled ? { name: sso.name } : null
  });
}));

// First run only: whoever opens the dashboard first picks the admin password.
// Set ADMIN_PASSWORD in the environment to skip this and avoid that window.
app.post('/api/auth/setup', handle(async (req, res) => {
  // Refused before the slow hash, so anonymous requests to a set-up server cost nothing.
  if (auth.effectiveRecord(await store.read())) throw httpError(409, 'An admin password is already set.');
  const problem = passwordProblem(req.body?.password);
  if (problem) throw httpError(400, problem);
  const record = await auth.hashPassword(req.body.password);
  await store.update(config => {
    if (auth.effectiveRecord(config)) throw httpError(409, 'An admin password is already set.');
    config.admin = record;
  });
  auth.destroySessionsFor(store.ADMIN_USERNAME); // after a reset (README), sessions from the old password end here
  await signIn(req, res, store.ADMIN_USERNAME, req.body.remember === true);
  res.json({ ok: true });
}));

app.post('/api/auth/login', handle(async (req, res) => {
  const username = String(req.body?.username ?? '').trim().toLowerCase();
  const key = lockoutKey(req, username);
  throwIfLockedOut(res, key);
  const config = await store.read();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const profile = username === store.ADMIN_USERNAME ? null : store.findByUsername(config, username);
  const record = username === store.ADMIN_USERNAME ? auth.effectiveRecord(config) : profile?.login;
  if (username === store.ADMIN_USERNAME && !record) throw httpError(409, 'No admin password is set yet.');
  const ok = await auth.verifyPassword(password, record ?? auth.DUMMY_RECORD) && Boolean(record);
  if (!ok) throw httpError(401, 'Username or password is incorrect.'); // already counted by throwIfLockedOut
  auth.clearFailures(key);
  const current = latest => profile ? latest.profiles.find(item => item.id === profile.id)?.login : auth.effectiveRecord(latest);
  await signIn(req, res, profile ? profile.id : store.ADMIN_USERNAME, req.body.remember === true, latest => sameRecord(current(latest), record));
  res.json({ ok: true });
}));

app.post('/api/auth/logout', handle(async (req, res) => {
  const user = auth.sessionFromReq(req);
  if (user) {
    auth.destroySession(user.token);
    await saveSessions();
  }
  res.clearCookie(auth.COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
}));

// Changes the signed-in person's own password: the admin's, or their profile's.
app.post('/api/auth/password', handle(async (req, res) => {
  const admin = isAdmin(req);
  if (admin && auth.envManaged()) throw httpError(409, 'The admin password is set by the ADMIN_PASSWORD environment variable.');
  const key = lockoutKey(req, req.user.who);
  throwIfLockedOut(res, key);
  const config = await store.read();
  const record = admin ? auth.effectiveRecord(config) : config.profiles.find(item => item.id === req.user.who)?.login;
  const knowsCurrent = typeof req.body?.current === 'string' && await auth.verifyPassword(req.body.current, record);
  if (!knowsCurrent) throw httpError(401, 'The current password is incorrect.'); // already counted by throwIfLockedOut
  auth.clearFailures(key);
  const problem = passwordProblem(req.body.next);
  if (problem) throw httpError(400, problem);
  const next = await auth.hashPassword(req.body.next);
  await store.update(latest => {
    if (admin) latest.admin = next;
    else store.setLogin(latest, latest.profiles.find(item => item.id === req.user.who), undefined, next);
  });
  auth.destroySessionsFor(req.user.who); // signs out every other browser
  await signIn(req, res, req.user.who, req.user.remember);
  res.json({ ok: true });
}));

// ---- Profiles --------------------------------------------------------------------------
function pickProfile(config, id) {
  return config.profiles.find(profile => profile.id === id)
    ?? config.profiles.find(profile => profile.id === config.defaultProfile)
    ?? config.profiles[0];
}

// The admin may look at any profile (?profile=<id>); a profile's own sign-in only ever sees that profile.
function profileFor(req, config) {
  if (isAdmin(req)) return pickProfile(config, req.query.profile);
  const own = config.profiles.find(profile => profile.id === req.user.who);
  if (!own) throw httpError(401, 'Please sign in.');
  return own;
}

const canEdit = (req, id) => isAdmin(req) || req.user.who === id;

// What the browser may see. Secrets (API tokens, passwords) never leave the server: the browser is only told which are saved.
const publicProfile = (profile, config) => ({
  id: profile.id,
  name: profile.name,
  location: profile.location,
  solar: {
    provider: profile.solar.provider,
    byProvider: Object.fromEntries(providers.list().map(provider => [provider.id, describeSettings(provider, profile.solar.settings[provider.id] ?? provider.defaults())]))
  },
  batteryKwh: profile.batteryKwh,
  news: profile.news,
  username: profile.login?.username ?? '',
  ssoUsers: profile.sso,
  isDefault: profile.id === config.defaultProfile
});

// The admin sets a profile's sign-in in the profile form: { login: { username, password } }. A blank password keeps the saved one.
async function loginInput(req) {
  const login = req.body?.login;
  if (login === undefined || !isAdmin(req)) return null;
  if (login === null || typeof login !== 'object') throw httpError(400, 'Sign-in details are invalid.');
  const password = typeof login.password === 'string' && login.password !== '' ? login.password : null;
  if (password) {
    const problem = passwordProblem(password);
    if (problem) throw httpError(400, problem);
  }
  return {
    username: login.username === undefined ? undefined : String(login.username),
    record: password ? await auth.hashPassword(password) : null,
    ssoUsers: login.ssoUsers
  };
}

function applyLogin(config, profile, login) {
  if (!login) return;
  const problem = store.setLogin(config, profile, login.username, login.record)
    ?? (login.ssoUsers === undefined ? null : store.setSsoUsers(config, profile, login.ssoUsers));
  if (problem) throw httpError(400, problem);
}

app.get('/api/solar-providers', (_req, res) => {
  res.json({ defaultProvider: providers.DEFAULT_PROVIDER, providers: providers.list().map(publicSchema) });
});

app.get('/api/profiles', handle(async (req, res) => {
  const config = await store.read();
  const visible = isAdmin(req) ? config.profiles : [profileFor(req, config)];
  res.json({
    defaultProfile: isAdmin(req) ? config.defaultProfile : visible[0].id,
    profiles: visible.map(({ id, name, location }) => ({ id, name, locationName: location.name }))
  });
}));

app.get('/api/config', handle(async (req, res) => {
  const config = await store.read();
  res.json(publicProfile(profileFor(req, config), config));
}));

app.post('/api/profiles', requireAdmin, handle(async (req, res) => {
  const login = await loginInput(req);
  const profile = await store.update(config => {
    if (!req.body?.name) throw httpError(400, 'Profile name is required.');
    const created = store.blankProfile();
    const problem = store.applyProfileInput(created, req.body, NEWS_IDS);
    if (problem) throw httpError(400, problem);
    created.id = store.uniqueId(new Set(config.profiles.map(item => item.id)), created.name);
    applyLogin(config, created, login);
    config.profiles.push(created);
    if (req.body.makeDefault === true) config.defaultProfile = created.id;
    return publicProfile(created, config);
  });
  // A deleted profile's id can be given out again. A sign-in that was mid-way when it was deleted could have left a
  // session for that id behind, and it must not open the new profile.
  auth.destroySessionsFor(profile.id);
  await saveSessions();
  res.status(201).json({ profile });
}));

app.put('/api/profiles/:id', handle(async (req, res) => {
  if (!canEdit(req, req.params.id)) throw httpError(403, 'You can only change your own profile.');
  const login = await loginInput(req);
  let unlinked = false;
  const profile = await store.update(config => {
    const existing = config.profiles.find(item => item.id === req.params.id);
    if (!existing) throw httpError(404, 'Profile not found.');
    const problem = store.applyProfileInput(existing, req.body, NEWS_IDS);
    if (problem) throw httpError(400, problem);
    const linkedBefore = existing.sso;
    applyLogin(config, existing, login);
    unlinked = linkedBefore.some(name => !existing.sso.includes(name));
    if (req.body?.makeDefault === true && isAdmin(req)) config.defaultProfile = existing.id;
    return publicProfile(existing, config);
  });
  // A new password, a removed sign-in or an unlinked Poodle House user signs that profile out everywhere.
  if (login?.record || login?.username === '' || unlinked) {
    auth.destroySessionsFor(req.params.id);
    await saveSessions();
  }
  res.json({ profile });
}));

app.delete('/api/profiles/:id', requireAdmin, handle(async (req, res) => {
  await store.update(config => {
    const index = config.profiles.findIndex(item => item.id === req.params.id);
    if (index === -1) throw httpError(404, 'Profile not found.');
    if (config.profiles.length === 1) throw httpError(400, 'You cannot delete the only profile.');
    config.profiles.splice(index, 1);
    if (config.defaultProfile === req.params.id) config.defaultProfile = config.profiles[0].id;
  });
  auth.destroySessionsFor(req.params.id);
  await saveSessions();
  res.json({ ok: true });
}));

app.get('/api/weather', async (req, res) => {
  try {
    const { location } = profileFor(req, await store.read());
    const params = new URLSearchParams({
      latitude: location.latitude, longitude: location.longitude, timezone: location.timezone,
      current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset', forecast_days: '5'
    });
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`Open-Meteo returned ${response.status}`);
    const data = await response.json();
    res.json({ location: location.name, ...data });
  } catch (error) { res.status(502).json({ error: error.message }); }
});

app.get('/api/news', async (req, res) => {
  try {
    const feed = NEWS_FEEDS.find(item => item.id === req.query.id);
    if (!feed) return res.status(404).json({ error: 'Unknown news channel' });
    const xml = await getText(feed.url);
    // RSS 2.0 <item>, RSS 1.0 <item rdf:about="…"> and Atom <entry> (whose link is <link href="…"/>).
    const items = [...xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)].slice(0, 7).map(([, , block]) => ({
      title: tag(block, 'title'),
      link: tag(block, 'link') || decode(block.match(/<link\b[^>]*\bhref="([^"]*)"/i)?.[1] ?? '') || tag(block, 'guid'),
      published: tag(block, 'pubDate')
    })).filter(item => item.title);
    res.json({ id: feed.id, name: feed.name, site: feed.site, items });
  } catch (error) { res.status(502).json({ error: error.message }); }
});

// Every consumer (dashboard, any profile with the same account, Home Assistant) shares one Growatt call: the cache holds
// the request itself, so callers arriving while it is still in flight wait for it instead of calling again.
function solarReading(profile) {
  const provider = providers.get(profile.solar.provider);
  const settings = profile.solar.settings[provider.id] ?? provider.defaults();
  if (!provider.isConfigured(settings)) return { status: 200, value: { configured: false } };
  const key = JSON.stringify([provider.id, settings]);
  const cache = solarCaches.get(key);
  if (cache && cache.until > Date.now()) return cache.result.then(r => ({ ...r, status: r.value.error ? 429 : 200 }));
  const ttl = Math.max(provider.refreshMs ?? SOLAR_TTL, provider.minIntervalMs ?? 0);
  const previous = cache?.result;
  const entry = { until: Infinity };
  entry.result = (async () => {
    const last = (await previous)?.value ?? {};
    try {
      return { status: 200, value: keepPreviousFlow(await provider.fetchReadings(settings), last) };
    } catch (error) {
      return { status: 502, value: { configured: true, error: provider.explainError ? provider.explainError(error) : error.message } };
    } finally {
      entry.until = Date.now() + ttl;
    }
  })();
  solarCaches.set(key, entry);
  return entry.result;
}

app.get('/api/solar', async (req, res) => {
  let profile;
  try { profile = profileFor(req, await store.read()); } catch (error) { return res.status(error.status ?? 500).json({ error: error.message }); }
  const { status, value } = await solarReading(profile);
  res.status(status).json(value);
});

// Read-only feed for Home Assistant, which has no sign-in: the default profile's readings, behind HA_KEY. Off while unset.
// Always 200 once authorised, so a Growatt refusal reaches HA as readings without "device" and it keeps its last values.
app.get('/api/ha/solar', handle(async (req, res) => {
  const key = process.env.HA_KEY;
  const digest = value => crypto.createHash('sha256').update(value).digest();
  if (!key || !crypto.timingSafeEqual(digest(req.get('x-ha-key') ?? ''), digest(key))) return res.status(401).json({ error: 'Wrong or missing key.' });
  res.json((await solarReading(pickProfile(await store.read()))).value);
}));

app.get('/api/sky', async (_req, res) => {
  try {
    const html = await getText('https://www.youtube.com/@SkyNews/live');
    const match = html.match(/"videoId":"([^"\\]+)"/);
    if (!match) throw new Error('Sky News does not have an active YouTube stream right now.');
    res.json({ videoId: match[1] });
  } catch (error) { res.status(502).json({ error: error.message }); }
});

// Admin sessions belong to the admin password they were signed in with. ADMIN_PASSWORD is changed by editing .env and
// restarting, and the README's reset deletes the admin block: either way, end the old admin sessions here.
const startup = await store.read();
auth.restoreSessions(startup.sessions);
const envPassword = process.env.ADMIN_PASSWORD || '';
const envChanged = envPassword ? !(await auth.verifyPassword(envPassword, startup.envAdmin)) : Boolean(startup.envAdmin);
if (envChanged || (!auth.effectiveRecord(startup) && startup.sessions.some(session => session.who === store.ADMIN_USERNAME))) {
  auth.destroySessionsFor(store.ADMIN_USERNAME);
  const envAdmin = envPassword ? await auth.hashPassword(envPassword) : null;
  await store.update(config => { config.envAdmin = envAdmin; config.sessions = auth.sessionList(); })
    .catch(error => console.error('Could not save the admin sign-out:', error.message)); // config.json unreadable: start anyway
}

const PORT = Number(process.env.PORT) || 4123;
const HOST = process.env.HOST || '0.0.0.0'; // reachable on the local network, not only localhost

function lanAddresses() {
  try {
    const nets = os.networkInterfaces();
    const out = [];
    for (const list of Object.values(nets)) {
      for (const net of list || []) {
        if (net.family === 'IPv4' && !net.internal) out.push(net.address);
      }
    }
    return out;
  } catch {
    return [];
  }
}

app.listen(PORT, HOST, () => {
  console.log(`Morning Desk listening on http://${HOST}:${PORT}`);
  console.log(`  Public:  ${publicDir}`);
  console.log(`  Local:   http://127.0.0.1:${PORT}`);
  for (const ip of lanAddresses()) console.log(`  Network: http://${ip}:${PORT}`);
});
