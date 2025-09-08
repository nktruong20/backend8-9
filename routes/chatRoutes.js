const express = require('express');
const router = express.Router();
const chatController = require('../controllers/chatController');
const auth = require('../middleware/auth');

router.post('/query', auth, chatController.query);
router.get('/history', auth, chatController.history);

module.exports = router;
