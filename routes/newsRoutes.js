const express = require('express');
const router = express.Router();
const newsController = require('../controllers/newsController');
const auth = require('../middleware/auth');

router.get('/json', auth, newsController.parsedJson);
router.get('/json/:symbol', auth, newsController.parsedJson);
router.get('/', auth, newsController.proxyXml);
router.get('/:symbol', auth, newsController.proxyXml);

module.exports = router;
