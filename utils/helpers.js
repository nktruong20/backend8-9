const axios = require('axios');
const vnstock = require('vnstock-js');
const TZ = 'Asia/Bangkok';

const fmtISO = (d) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

const fmtVI = (d) =>
  new Intl.DateTimeFormat('vi-VN', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

function ymd(date = new Date(), tz = TZ) {
  return fmtISO(new Date(date));
}
function dmy(date = new Date(), tz = TZ) {
  return fmtVI(new Date(date));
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

// ... (Các hàm fetchHistoryOneDayVPS, fetchHistoryRangeVPS, fetchRangeVNDirectDchart như trong code bạn)

module.exports = {
  TZ,
  ymd,
  dmy,
  addDays,
  normalizeDailyRecord,
  // ... export các hàm fetch khác nếu cần
};
