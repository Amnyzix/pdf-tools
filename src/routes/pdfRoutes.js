const express = require('express');
const router = express.Router();
const { upload, validatePdfFile } = require('../middleware/upload');
const { compressPdf } = require('../controllers/compressController');
const { encryptPdf, decryptPdf } = require('../controllers/vaultController');

router.post('/compress', upload.single('pdf'), validatePdfFile, compressPdf);
router.post('/encrypt', upload.single('pdf'), validatePdfFile, encryptPdf);
router.post('/decrypt', upload.single('pdf'), validatePdfFile, decryptPdf);

module.exports = router;
