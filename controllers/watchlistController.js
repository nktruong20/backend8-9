const Watchlist = require('../models/Watchlist');
const axios = require('axios');

// Helper fetch giá cổ phiếu
async function fetchPriceAxios(symbol) {
  const url = `https://api-finfo.vndirect.com.vn/v4/effective_secinfo?q=code:${symbol}`;
  const { data } = await axios.get(url, {
    timeout: 10000,
    headers: { Accept: 'application/json' }
  });
  if (!data?.data?.length) return null;
  const stock = data.data[0];
  return {
    symbol: stock.code,
    basicPrice: stock.basicPrice,
    ceilPrice: stock.ceilPrice,
    floorPrice: stock.floorPrice,
    matchPrice: stock.matchPrice,
    tradingDate: stock.tradingDate
  };
}

// Hàm update watchlist (nếu bạn dùng socket thì import io ở server.js sang đây bằng require hoặc truyền vào)
let updating = false;
async function updateWatchlist(io) {
  if (updating) return;
  updating = true;
  try {
    const users = await Watchlist.distinct('userId');
    for (const userId of users) {
      const items = await Watchlist.find({ userId });
      const enrichedItems = [];
      for (const item of items) {
        try {
          const data = await fetchPriceAxios(item.symbol);
          if (data) {
            const yesterdayPrice = Number((data.basicPrice || 0).toFixed(2));
            const currentPrice = Number((data.matchPrice || 0).toFixed(2));
            const buyPrice = Number((item.buyPrice || 0).toFixed(2));
            const buyPriceYesterdayDiff =
              yesterdayPrice !== 0 ? (((currentPrice - yesterdayPrice) / yesterdayPrice) * 100).toFixed(2) : '0';
            const buyPriceDiff = buyPrice !== 0 ? (((currentPrice - buyPrice) / buyPrice) * 100).toFixed(2) : '0';
            enrichedItems.push({
              _id: item._id,
              symbol: item.symbol,
              buyPrice,
              yesterdayPrice,
              currentPrice,
              buyPriceYesterdayDiff: `${buyPriceYesterdayDiff}%`,
              buyPriceDiff: `${buyPriceDiff}%`,
              note: item.note,
              tradingDate: data.tradingDate
            });
          } else {
            enrichedItems.push({
              _id: item._id,
              symbol: item.symbol,
              buyPrice: Number((item.buyPrice || 0).toFixed(2)),
              yesterdayPrice: 0,
              currentPrice: 0,
              buyPriceYesterdayDiff: '0%',
              buyPriceDiff: '0%',
              note: item.note,
              tradingDate: null
            });
          }
        } catch (_error) {
          enrichedItems.push({
            _id: item._id,
            symbol: item.symbol,
            buyPrice: Number((item.buyPrice || 0).toFixed(2)),
            yesterdayPrice: 0,
            currentPrice: 0,
            buyPriceYesterdayDiff: '0%',
            buyPriceDiff: '0%',
            note: item.note,
            tradingDate: null
          });
        }
      }
      // Nếu có io (socket.io), emit về client
      if (io) io.to(userId.toString()).emit('watchlistUpdate', { success: true, total: enrichedItems.length, data: enrichedItems });
    }
    console.log('Watchlist cập nhật:', new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Bangkok' }));
  } catch (err) {
    console.error('Lỗi cập nhật watchlist:', err.message);
  } finally {
    updating = false;
  }
}

exports.addStock = async (req, res) => {
  try {
    const { symbol, buyPrice, note } = req.body;
    if (!symbol) return res.status(400).json({ success: false, message: 'Vui lòng nhập mã cổ phiếu' });

    const existed = await Watchlist.findOne({ userId: req.user.id, symbol: symbol.toUpperCase() });
    if (existed) return res.status(400).json({ success: false, message: 'Mã cổ phiếu này đã có trong danh sách theo dõi' });

    const newItem = await Watchlist.create({
      userId: req.user.id,
      symbol: symbol.toUpperCase(),
      buyPrice: Number(buyPrice || 0),
      note
    });
    // Chú ý: nếu dùng socket phải truyền io vào, vd: await updateWatchlist(io)
    res.json({
      success: true,
      message: 'Thêm thành công',
      data: { ...newItem._doc, buyPrice: Number((newItem.buyPrice || 0).toFixed(2)) }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

exports.getWatchlist = async (req, res) => {
  try {
    const items = await Watchlist.find({ userId: req.user.id });
    const enrichedItems = [];
    for (const item of items) {
      try {
        const data = await fetchPriceAxios(item.symbol);
        if (data) {
          const yesterdayPrice = Number((data.basicPrice || 0).toFixed(2));
          const currentPrice = Number((data.matchPrice || 0).toFixed(2));
          const buyPrice = Number((item.buyPrice || 0).toFixed(2));
          const buyPriceYesterdayDiff =
            yesterdayPrice !== 0 ? (((currentPrice - yesterdayPrice) / yesterdayPrice) * 100).toFixed(2) : '0';
          const buyPriceDiff = buyPrice !== 0 ? (((currentPrice - buyPrice) / buyPrice) * 100).toFixed(2) : '0';
          enrichedItems.push({
            _id: item._id,
            symbol: item.symbol,
            buyPrice,
            yesterdayPrice,
            currentPrice,
            buyPriceYesterdayDiff: `${buyPriceYesterdayDiff}%`,
            buyPriceDiff: `${buyPriceDiff}%`,
            note: item.note,
            tradingDate: data.tradingDate
          });
        } else {
          enrichedItems.push({
            _id: item._id,
            symbol: item.symbol,
            buyPrice: Number((item.buyPrice || 0).toFixed(2)),
            yesterdayPrice: 0,
            currentPrice: 0,
            buyPriceYesterdayDiff: '0%',
            buyPriceDiff: '0%',
            note: item.note,
            tradingDate: null
          });
        }
      } catch (_error) {
        enrichedItems.push({
          _id: item._id,
          symbol: item.symbol,
          buyPrice: Number((item.buyPrice || 0).toFixed(2)),
          yesterdayPrice: 0,
          currentPrice: 0,
          buyPriceYesterdayDiff: '0%',
          buyPriceDiff: '0%',
          note: item.note,
          tradingDate: null
        });
      }
    }
    res.json({ success: true, total: enrichedItems.length, data: enrichedItems });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

exports.updateStock = async (req, res) => {
  try {
    const { id } = req.params;
    const { symbol, buyPrice, note } = req.body;
    const item = await Watchlist.findOneAndUpdate(
      { _id: id, userId: req.user.id },
      { symbol: symbol.toUpperCase(), buyPrice: Number(buyPrice || 0), note },
      { new: true }
    );
    if (!item) return res.status(404).json({ success: false, message: 'Không tìm thấy mục theo dõi' });
    res.json({ success: true, message: 'Cập nhật thành công', data: { ...item._doc, buyPrice: Number((item.buyPrice || 0).toFixed(2)) } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

exports.deleteStock = async (req, res) => {
  try {
    const { id } = req.params;
    const deleted = await Watchlist.findOneAndDelete({ _id: id, userId: req.user.id });
    if (!deleted) return res.status(404).json({ success: false, message: 'Không tìm thấy mục theo dõi' });
    res.json({ success: true, message: 'Xóa thành công' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
};

exports.updateWatchlist = updateWatchlist; 
