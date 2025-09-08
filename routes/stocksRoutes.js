const express = require('express');
const router = express.Router();
const stocksController = require('../controllers/stocksController');
const auth = require('../middleware/auth');

router.get('/', auth, stocksController.getStocksData);
router.get('/trades/:symbol', auth, stocksController.getStockTrades);
router.get('/search', auth, stocksController.searchStock);
router.get('/history/:symbol', auth, stocksController.getStockHistory);
router.get('/top-gainers', auth, stocksController.getTopGainers);
router.get('/top-losers', auth, stocksController.getTopLosers);

module.exports = router;
