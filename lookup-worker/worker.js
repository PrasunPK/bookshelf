/* Bookshelf lookup helper — a Cloudflare Worker (free plan: 100,000 requests/day).
   GET /lookup?isbn=978...  -> { title, altTitle, authors, publisher, image, source }
   GET /img?u=<image url>   -> the image, with CORS headers so the app can keep a copy offline
   It searches the web (DuckDuckGo, then Bing) for the ISBN, prefers Indian bookshop pages,
   and reads their title / author / publisher / cover from the page's metadata. */

const ALLOWED_ORIGINS = ['https://prasunpk.github.io', 'http://localhost:8765'];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
// Bookshops whose pages describe books well, best first.
const SHOPS = ['baatighar.com', 'rokomari.com', 'boichitro.in', 'bookswagon.com', 'amazon.in', 'flipkart.com', 'sapnaonline.com',
  'kitabay.com', 'crossword.in', 'bookchor.com', 'goodreads.com', 'amazon.com', 'abebooks.com', 'bookfinder.com'];

export default {
  async fetch(req) {
    const url = new URL(req.url);
    const origin = req.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Methods': 'GET', 'Vary': 'Origin'
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    try {
      if (url.pathname === '/lookup') {
        const isbn = (url.searchParams.get('isbn') || '').replace(/[^0-9X]/gi, '');
        if (!/^(\d{9}[\dX]|\d{13})$/i.test(isbn)) return json({ error: 'bad isbn' }, 400, cors);
        const cache = caches.default, key = new Request('https://cache.bookshelf/lookup/' + isbn);
        const hit = await cache.match(key); if (hit) return withCors(hit, cors);
        const data = await lookup(isbn);
        const res = json(data, 200, { 'Cache-Control': `public, max-age=${data.title ? 2592000 : 3600}` });
        await cache.put(key, res.clone());
        return withCors(res, cors);
      }
      if (url.pathname === '/img') {
        const u = new URL(url.searchParams.get('u') || '');
        if (u.protocol !== 'https:' && u.protocol !== 'http:') return json({ error: 'bad url' }, 400, cors);
        const r = await fetch(u, { headers: { 'User-Agent': UA, 'Accept': 'image/*' }, cf: { cacheTtl: 2592000 } });
        const type = r.headers.get('content-type') || '';
        if (!r.ok || !type.startsWith('image/')) return json({ error: 'not an image' }, 404, cors);
        const len = +(r.headers.get('content-length') || 0); if (len > 5e6) return json({ error: 'too big' }, 413, cors);
        return new Response(r.body, { headers: { ...cors, 'Content-Type': type, 'Cache-Control': 'public, max-age=2592000' } });
      }
      return json({ ok: true, usage: '/lookup?isbn=...' }, 200, cors);
    } catch (e) {
      return json({ error: String(e && e.message || e) }, 500, cors);
    }
  }
};

const json = (d, s, h) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8', ...h } });
function withCors(res, cors) { const r = new Response(res.body, res); for (const [k, v] of Object.entries(cors)) r.headers.set(k, v); return r; }

async function get(u, ms = 7000) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(u, { signal: c.signal, redirect: 'follow', headers: { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml', 'Accept-Language': 'en-IN,en;q=0.9,bn;q=0.8' } });
    if (!r.ok) return '';
    return await r.text();
  } catch { return ''; } finally { clearTimeout(t); }
}

export async function lookup(isbn) {
  let results = parseDDG(await get('https://html.duckduckgo.com/html/?q=' + isbn));
  if (!results.length) results = parseBing(await get('https://www.bing.com/search?q=' + isbn + '&setlang=en-IN'));
  results = results.filter(r => (r.title + ' ' + r.snippet + ' ' + r.url).includes(isbn) || SHOPS.some(s => host(r.url).endsWith(s)));
  const rank = r => { const i = SHOPS.findIndex(s => host(r.url).endsWith(s)); return i < 0 ? 99 : i; };
  results.sort((a, b) => rank(a) - rank(b));
  const out = { isbn, title: '', altTitle: '', authors: [], publisher: '', image: '', source: '', candidates: results.slice(0, 5).map(r => r.url) };
  for (const r of results.slice(0, 4)) {
    const meta = parsePage(await get(r.url), r.url);
    const fromSnip = parseSnippet(r);
    merge(out, meta); merge(out, fromSnip);
    if (!out.source && (meta.title || fromSnip.title)) out.source = r.url;
    if (out.title && out.image && out.authors.length) break;
  }
  return out;
}
function merge(o, m) {
  if (!o.title && m.title) o.title = m.title;
  else if (m.title && m.title !== o.title && !o.altTitle) o.altTitle = m.title;
  if (!o.authors.length && m.authors?.length) o.authors = m.authors;
  if (!o.publisher && m.publisher) o.publisher = m.publisher;
  if (!o.image && m.image) o.image = m.image;
  if (!o.pages && m.pages) o.pages = m.pages;
}
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
export const decode = s => String(s || '').replace(/<[^>]+>/g, '').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

export function parseDDG(html) {
  const out = [];
  const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?/g;
  let m;
  while ((m = re.exec(html)) && out.length < 12) {
    let u = decode(m[1]);
    const q = u.match(/[?&]uddg=([^&]+)/); if (q) u = decodeURIComponent(q[1]);
    if (u.startsWith('//')) u = 'https:' + u;
    if (/duckduckgo\.com\/y\.js|ad_provider/.test(u)) continue;
    out.push({ url: u, title: decode(m[2]), snippet: decode(m[3] || '') });
  }
  return out;
}
export function parseBing(html) {
  const out = []; const re = /<li class="b_algo"[\s\S]*?<h2[^>]*><a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<p[^>]*>([\s\S]*?)<\/p>)?/g;
  let m; while ((m = re.exec(html)) && out.length < 12) out.push({ url: decode(m[1]), title: decode(m[2]), snippet: decode(m[3] || '') });
  return out;
}

const metaTag = (html, name) => {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*>`, 'i');
  const tag = (html.match(re) || [])[0]; if (!tag) return '';
  return decode((tag.match(/content=["']([^"']*)["']/i) || [])[1] || '');
};
export function parsePage(html, url) {
  if (!html) return {};
  const r = { title: '', authors: [], publisher: '', image: '', pages: 0 };
  // JSON-LD Book / Product
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let d; try { d = JSON.parse(m[1].trim()); } catch { continue; }
    const items = [].concat(d['@graph'] || d).flat();
    for (const it of items) {
      const t = [].concat(it['@type'] || []);
      if (!t.some(x => /Book|Product/i.test(x))) continue;
      r.title ||= decode(it.name);
      const a = [].concat(it.author || []).map(x => decode(typeof x === 'string' ? x : x?.name)).filter(Boolean);
      if (a.length && !r.authors.length) r.authors = a;
      r.publisher ||= decode(typeof it.publisher === 'string' ? it.publisher : it.publisher?.name || '');
      const img = [].concat(it.image || [])[0]; r.image ||= typeof img === 'string' ? img : img?.url || '';
      r.pages ||= +it.numberOfPages || 0;
    }
  }
  const ogt = metaTag(html, 'og:title') || decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
  r.title ||= ogt;
  r.image ||= metaTag(html, 'og:image') || metaTag(html, 'twitter:image');
  const desc = metaTag(html, 'og:description') || metaTag(html, 'description');
  const s = parseSnippet({ url, title: r.title, snippet: desc });
  if (s.title) r.title = s.title;
  if (!r.authors.length && s.authors.length) r.authors = s.authors;
  r.publisher ||= s.publisher;
  if (r.image && r.image.startsWith('//')) r.image = 'https:' + r.image;
  if (r.image && r.image.startsWith('/')) r.image = new URL(r.image, url).href;
  return r;
}
// Shop-specific title/description patterns.
export function parseSnippet({ url, title, snippet }) {
  const h = host(url); title = decode(title); snippet = decode(snippet);
  const r = { title: '', authors: [], publisher: '' };
  let t = title.replace(/\s*[|–-]\s*(Baatighar|BoiChitro\.In|Rokomari\.com|Amazon\.in|Flipkart\.com|Bookswagon)\s*$/i, '').replace(/^Buy\s+/i, '').replace(/\s+online.*$/i, '');
  if (/\|\|/.test(t)) { // BoiChitro: "English Title || English Author || বাংলা নাম || লেখক"
    const p = t.split('||').map(x => x.trim()).filter(Boolean);
    r.title = p[0]; if (p[1] && !/\.\.\.$/.test(p[1])) r.authors = [p[1]];
  } else if (/rokomari/.test(h) && / - /.test(t)) { const i = t.lastIndexOf(' - '); r.title = t.slice(0, i); r.authors = [t.slice(i + 3)]; }
  else r.title = /^\d{10,13}\b/.test(t) ? '' : t;
  let m = snippet.match(/^(.+?), by (.+?), Published by (.+?),/); // Baatighar description
  if (m) { r.title ||= m[1]; if (!r.authors.length) r.authors = [m[2]]; r.publisher = m[3]; }
  m = snippet.match(/\(([^()]*(Prakashan|Publish|Publication|Books|Press|প্রকাশন)[^()]*)\)/i); if (m && !r.publisher) r.publisher = m[1].trim();
  m = snippet.match(/\bby ([A-Z][^,.;|]{2,60})/); if (m && !r.authors.length && !/\bat\b/.test(m[1])) r.authors = [m[1].trim()];
  r.title = r.title.replace(/\s+\.\.\.$/, '').trim();
  return r;
}
