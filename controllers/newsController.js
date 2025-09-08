const axios = require('axios');
const cheerio = require('cheerio');

function stripHtml(html = '') {
  try {
    return html.replace(/<\/?[^>]+(>|$)/g, '').replace(/\s+/g, ' ').trim();
  } catch {
    return html;
  }
}

function normalizeNewsLink(link = '') {
  try {
    const url = new URL(link);
    const orig = url.searchParams.get('url');
    return orig || link;
  } catch {
    return link;
  }
}

function buildGoogleNewsUrl(q, { hl = 'vi', gl = 'VN', range } = {}) {
  const ceid = `${gl}:${hl}`;
  const qs = range ? `${q} when:${range}` : q;
  return `https://news.google.com/rss/search?q=${encodeURIComponent(qs)}&hl=${hl}&gl=${gl}&ceid=${ceid}`;
}

async function fetchRssXml(q, opts = {}) {
  const url = buildGoogleNewsUrl(q, opts);
  const { data: xml } = await axios.get(url, { headers: { Accept: 'application/rss+xml' }, timeout: 10000 });
  return xml;
}

function parseGoogleNewsRss(xml) {
  const items = [];
  const itemRe = /<item>([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = itemRe.exec(xml)) !== null) {
    const block = m[1];
    const get = (tag) => {
      const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\/${tag}>`, 'i');
      const mm = block.match(re);
      return mm ? stripHtml(mm[1].replace(/<!\[CDATA\[|\]\]>/g, '')) : '';
    };
    const title = get('title');
    const linkRaw = get('link');
    const link = normalizeNewsLink(linkRaw);
    const pubDate = get('pubDate');
    const description = get('description');
    const srcName = get('source');
    const srcUrlMatch = block.match(/<source[^>]*url="([^"]+)"/i);
    const sourceUrl = srcUrlMatch ? srcUrlMatch[1] : '';
    let imageUrl = '';
    const mediaContent = block.match(/<media:content[^>]*url="([^"]+)"/i);
    const mediaThumb = block.match(/<media:thumbnail[^>]*url="([^"]+)"/i);
    const enclosure = block.match(/<enclosure[^>]*url="([^"]+)"/i);
    imageUrl = (mediaContent && mediaContent[1]) || (mediaThumb && mediaThumb[1]) || (enclosure && enclosure[1]) || '';
    items.push({ title, link, pubDate, description, source: { name: srcName, url: sourceUrl }, imageUrl });
  }
  return items;
}

async function fetchArticleImage(url) {
  try {
    const { data: html } = await axios.get(url, {
      headers: { 'User-Agent': 'vn-stocks-chat-backend/1.0 (+node)' },
      timeout: 8000,
      maxRedirects: 5,
      validateStatus: (s) => s >= 200 && s < 400
    });
    const $ = cheerio.load(html);
    return (
      $('meta[property="og:image"]').attr('content') ||
      $('meta[name="twitter:image"]').attr('content') ||
      $('img').first().attr('src') ||
      null
    );
  } catch {
    return null;
  }
}

async function enrichImages(items, concurrency = 5) {
  const out = [...items];
  let i = 0;
  async function worker() {
    while (i < out.length) {
      const idx = i++;
      const it = out[idx];
      if (!it?.link) continue;
      if (!it.imageUrl) {
        const img = await fetchArticleImage(it.link);
        if (img) out[idx].imageUrl = img;
      }
    }
  }
  const workers = Array.from({ length: concurrency }, () => worker());
  await Promise.all(workers);
  return out;
}

exports.proxyXml = async (req, res) => {
  try {
    const symbol = req.params.symbol;
    const q = symbol ? `${symbol} chứng khoán` : req.query.q || '';
    if (!q) return res.status(400).send('<error>Thiếu tham số q hoặc symbol</error>');
    const hl = req.query.hl || 'vi';
    const gl = req.query.gl || 'VN';
    const range = req.query.range;
    const xml = await fetchRssXml(q, { hl, gl, range });
    res.set('Content-Type', 'application/xml; charset=utf-8');
    res.send(xml);
  } catch (err) {
    res.status(500).send(`<error>${stripHtml(err.message)}</error>`);
  }
};

exports.parsedJson = async (req, res) => {
  try {
    const symbol = req.params.symbol;
    const q = symbol ? `${symbol} chứng khoán` : req.query.q || '';
    if (!q) return res.status(400).json({ success: false, message: 'Thiếu tham số q hoặc symbol' });
    const hl = req.query.hl || 'vi';
    const gl = req.query.gl || 'VN';
    const range = req.query.range;
    const limit = Math.max(1, Math.min(Number(req.query.limit) || 30, 50));

    const xml = await fetchRssXml(q, { hl, gl, range });
    let items = parseGoogleNewsRss(xml);

    const map = new Map();
    for (const it of items) {
      if (!it?.link) continue;
      const key = it.link;
      if (!map.has(key)) map.set(key, it);
    }
    items = Array.from(map.values());

    items = await enrichImages(items, 5);
    items = items.slice(0, limit);

    res.json({ success: true, query: q, params: { hl, gl, range, limit }, total: items.length, items });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};
