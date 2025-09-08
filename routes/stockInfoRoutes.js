const express = require('express');
const router = express.Router();
const stockInfoController = require('../controllers/stockInfoController');
const auth = require('../middleware/auth');

router.post('/', auth, stockInfoController.getToday);
router.post('/yesterday', auth, stockInfoController.getYesterday);
router.post('/by-date', auth, stockInfoController.getByDate);
router.post('/range', auth, stockInfoController.getRange);

module.exports = router;
