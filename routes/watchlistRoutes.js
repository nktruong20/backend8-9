const express = require('express');
const router = express.Router();
const watchlistController = require('../controllers/watchlistController');
const auth = require('../middleware/auth');

router.post('/', auth, watchlistController.addStock);
router.get('/', auth, watchlistController.getWatchlist);
router.put('/:id', auth, watchlistController.updateStock);
router.delete('/:id', auth, watchlistController.deleteStock);

module.exports = router;
