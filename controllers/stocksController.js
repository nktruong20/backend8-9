const axios = require('axios');
const vnstock = require('vnstock-js');
const https = require('https');

exports.getStockTrades = (req, res) => {
  const symbol = req.params.symbol.toUpperCase();
  const url = `https://bgapidatafeed.vps.com.vn/getliststocktrade/${symbol}`;
  https
    .get(url, { family: 4, headers: { 'User-Agent': 'vn-stocks-chat-backend/1.0 (+node)' } }, (resp) => {
      let data = '';
      resp.on('data', (chunk) => (data += chunk));
      resp.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (!Array.isArray(json) || json.length === 0) {
            return res.status(404).json({ success: false, message: 'Không có dữ liệu giao dịch' });
          }
          res.json({
            success: true,
            symbol,
            trades: json.map((t) => ({
              time: t.time,
              lastPrice: t.lastPrice,
              lastVol: t.lastVol,
              totalVol: t.totalVol
            }))
          });
        } catch (e) {
          res.status(500).json({ success: false, error: 'Không parse được JSON', raw: data });
        }
      });
    })
    .on('error', (err) => {
      res.status(500).json({ success: false, error: err.message });
    });
};

exports.getStocksData = async (req, res) => {
  try {
    const codes = req.query.codes;
    if (!codes) return res.status(400).json({ success: false, message: 'Vui lòng nhập mã, ví dụ ?codes=FPT,ACB' });
    const codeList = codes.split(',').map((code) => code.trim().toUpperCase());
    const results = [];
    for (const code of codeList) {
      const url = `https://bgapidatafeed.vps.com.vn/getliststockdata/${code}`;
      const response = await axios.get(url, { timeout: 10000 });
      if (response.data && response.data.length > 0) results.push(response.data[0]);
    }
    res.json({ success: true, total: results.length, data: results });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.getStockHistory = async (req, res) => {
  const symbol = req.params.symbol.toUpperCase();
  try {
    const result = await vnstock.stock.quote({ ticker: symbol, start: '2025-01-01' });
    res.json({ success: true, symbol, quote: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

exports.getTopGainers = async (_req, res) => {
  try {
    const data = await vnstock.stock.topGainers();
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

exports.getTopLosers = async (_req, res) => {
  try {
    const data = await vnstock.stock.topLosers();
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

exports.searchStock = async (req, res) => {
  try {
    const symbol = (req.query.symbol || '').toUpperCase();
    if (!symbol) return res.status(400).json({ success: false, message: 'Vui lòng nhập mã chứng khoán' });

    const url = `https://bgapidatafeed.vps.com.vn/getliststockdata/${symbol}`;
    const response = await axios.get(url, { timeout: 10000 });
    if (!response.data || response.data.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy dữ liệu cho mã này' });
    }

    let yesterdayPrice = null;
    try {
      const history = await vnstock.stock.quote({ ticker: symbol, start: '2025-01-01', limit: 2 });
      yesterdayPrice = Array.isArray(history) && history.length >= 2 ? history[1]?.close ?? null : response.data[0].lastPrice ?? null;
    } catch {
      yesterdayPrice = response.data[0].lastPrice ?? null;
    }

    res.json({
      success: true,
      data: { symbol, currentPrice: response.data[0].lastPrice, yesterdayPrice, ...response.data[0] }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};
