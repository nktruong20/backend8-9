const axios = require('axios');
const vnstock = require('vnstock-js');

const TZ = 'Asia/Bangkok';

// ---- helpers cắt ngắn lại cho dễ đọc, bạn có thể tách sang utils/helpers.js cho tiện dùng chung ----
const fmtISO = (d) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

function ymd(date = new Date()) {
  return fmtISO(new Date(date));
}
function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}
function normalizeDailyRecord(d, code) {
  return {
    symbol: code,
    date: d?.tradingDate ?? d?.date ?? null,
    open: d?.openPrice ?? d?.open ?? null,
    close: d?.closePrice ?? d?.close ?? d?.lastPrice ?? null,
    high: d?.highestPrice ?? d?.highPrice ?? d?.high ?? null,
    low: d?.lowestPrice ?? d?.lowPrice ?? d?.low ?? null,
    change: d?.priceChange ?? d?.change ?? null,
    percentChange: d?.pctChange ?? d?.percentChange ?? null,
    volume: d?.totalMatchVolume ?? d?.volume ?? null,
    value: d?.totalMatchValue ?? d?.value ?? null
  };
}
async function fetchHistoryOneDayVPS(code, dateObj) {
  const d1 = ymd(dateObj, TZ);
  const d2 = d1.split('-').reverse().join('/');
  const tryUrls = [
    `https://bgapidatafeed.vps.com.vn/gethistoryprice/${code}?fromDate=${d1}&toDate=${d1}`,
    `https://bgapidatafeed.vps.com.vn/gethistoryprice/${code}?fromDate=${d2}&toDate=${d2}`
  ];
  for (const url of tryUrls) {
    try {
      const { data } = await axios.get(url, { timeout: 10000 });
      if (Array.isArray(data) && data.length > 0) return data;
    } catch {}
  }
  return [];
}
async function fetchRangeVNDirectDchart(code, startDate, endDate) {
  try {
    const from = Math.floor(new Date(startDate).getTime() / 1000);
    const to = Math.floor(new Date(endDate).getTime() / 1000);
    const url = `https://dchart-api.vndirect.com.vn/dchart/history?symbol=${encodeURIComponent(
      code
    )}&resolution=D&from=${from}&to=${to}`;
    const { data } = await axios.get(url, { timeout: 12000 });
    if (!data || data.s !== 'ok' || !Array.isArray(data.t) || !data.t.length) return [];
    const out = data.t.map((ts, i) => ({
      tradingDate: new Date(ts * 1000).toISOString().slice(0, 10),
      openPrice: data.o?.[i] ?? null,
      closePrice: data.c?.[i] ?? null,
      highestPrice: data.h?.[i] ?? null,
      lowestPrice: data.l?.[i] ?? null,
      totalMatchVolume: data.v?.[i] ?? null
    }));
    return out;
  } catch {
    return [];
  }
}

// ---- Controllers ----
exports.getToday = async (req, res) => {
  try {
    const { symbol } = req.body;
    if (!symbol) return res.status(400).json({ success: false, message: 'Thiếu mã (symbol)' });
    const code = symbol.toUpperCase();
    const url = `https://bgapidatafeed.vps.com.vn/getliststockdata/${code}`;
    const { data } = await axios.get(url, { timeout: 10000 });
    const d = Array.isArray(data) ? data[0] : null;
    if (!d) return res.status(404).json({ success: false, message: `Không có dữ liệu cho ${code}` });
    const todayStr = ymd(new Date(), TZ);
    const out = {
      symbol: code,
      date: todayStr,
      open: d.openPrice ?? null,
      close: d.closePrice ?? d.lastPrice ?? null,
      high: d.highestPrice ?? null,
      low: d.lowestPrice ?? null,
      change: d.change ?? null,
      percentChange: d.percentChange ?? null,
      volume: d.totalMatchVolume ?? null,
      value: d.totalMatchValue ?? null,
      referencePrice: d.referencePrice ?? d.basicPrice ?? null
    };
    return res.json({ success: true, data: out });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.getYesterday = async (req, res) => {
  try {
    const { symbol } = req.body;
    if (!symbol) return res.status(400).json({ success: false, message: 'Thiếu mã (symbol)' });
    const code = symbol.toUpperCase();

    let d = addDays(new Date(), -1);
    let found = null;
    for (let i = 0; i < 7; i++) {
      const rows = await fetchHistoryOneDayVPS(code, d);
      if (rows.length) {
        found = normalizeDailyRecord(rows[0], code);
        break;
      }
      d = addDays(d, -1);
    }

    if (!found) {
      const start = addDays(new Date(), -14);
      const end = new Date();
      const rows = await fetchRangeVNDirectDchart(code, start, end);
      const todayStr = ymd(new Date(), TZ);
      const pick = [...rows].reverse().find((r) => (r.tradingDate || r.date || '').slice(0, 10) < todayStr);
      if (pick) found = normalizeDailyRecord(pick, code);
    }

    if (!found) {
      try {
        const start = ymd(addDays(new Date(), -14), TZ);
        const quotes = await vnstock.stock.quote({ ticker: code, start, limit: 20 });
        const todayStr = ymd(new Date(), TZ);
        const pick = quotes.find((q) => (q.tradingDate || q.date || q.time || '').slice(0, 10) < todayStr);
        if (pick) {
          found = normalizeDailyRecord(
            {
              tradingDate: pick.tradingDate || pick.date || pick.time,
              openPrice: pick.open,
              closePrice: pick.close,
              highestPrice: pick.high,
              lowestPrice: pick.low,
              totalMatchVolume: pick.volume,
              totalMatchValue: pick.value,
              priceChange: pick.change,
              pctChange: pick.percentChange
            },
            code
          );
        }
      } catch {}
    }

    if (!found) {
      return res.json({ success: true, data: null, message: `Không có phiên gần đây cho ${code}` });
    }
    return res.json({ success: true, data: found });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.getRange = async (req, res) => {
  try {
    const { symbol, days } = req.body;
    if (!symbol || !days) return res.status(400).json({ success: false, message: 'Thiếu symbol hoặc days' });

    const code = symbol.toUpperCase();
    const endDate = new Date();
    const startDate = addDays(new Date(), -(Number(days) - 1));

    let data = await fetchHistoryOneDayVPS(code, startDate, endDate);

    if (!Array.isArray(data) || data.length === 0) {
      data = await fetchRangeVNDirectDchart(code, startDate, endDate);
    }

    if (!Array.isArray(data) || data.length === 0) {
      try {
        const start = ymd(startDate, TZ);
        const quotes = await vnstock.stock.quote({ ticker: code, start, limit: days + 10 });
        data = (quotes || []).map((q) => ({
          tradingDate: q.tradingDate || q.date || q.time,
          openPrice: q.open,
          closePrice: q.close,
          highestPrice: q.high,
          lowestPrice: q.low,
          totalMatchVolume: q.volume,
          totalMatchValue: q.value,
          priceChange: q.change,
          pctChange: q.percentChange
        }));
      } catch {
        data = [];
      }
    }

    const rows = (data || [])
      .map((d) => normalizeDailyRecord(d, code))
      .filter((r) => !!r.date)
      .sort((a, b) => new Date(a.date) - new Date(b.date));

    return res.json({ success: true, data: rows });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.getByDate = async (req, res) => {
  try {
    const { symbol, date } = req.body;
    if (!symbol || !date) return res.status(400).json({ success: false, message: 'Thiếu symbol hoặc date (YYYY-MM-DD)' });
    const code = symbol.toUpperCase();

    let url = `https://bgapidatafeed.vps.com.vn/gethistoryprice/${code}?fromDate=${date}&toDate=${date}`;
    let outRows = [];
    try {
      const { data } = await axios.get(url, { timeout: 10000 });
      if (Array.isArray(data) && data.length > 0) outRows = data;
    } catch {}

    if (!outRows.length) {
      const parts = date.split('-');
      const ddmmyyyy = `${parts[2]}/${parts[1]}/${parts[0]}`;
      url = `https://bgapidatafeed.vps.com.vn/gethistoryprice/${code}?fromDate=${ddmmyyyy}&toDate=${ddmmyyyy}`;
      try {
        const { data } = await axios.get(url, { timeout: 10000 });
        if (Array.isArray(data) && data.length > 0) outRows = data;
      } catch {}
    }

    if (!outRows.length) {
      const d = new Date(date);
      const rows = await fetchRangeVNDirectDchart(code, addDays(d, -1), addDays(d, 1));
      const pick = rows.find((r) => (r.tradingDate || r.date || '').slice(0, 10) === date);
      if (pick) outRows = [pick];
    }

    if (!outRows.length) return res.status(404).json({ success: false, message: `Không có dữ liệu ${code} ngày ${date}` });

    const out = normalizeDailyRecord(outRows[0], code);
    return res.json({ success: true, data: out });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};
