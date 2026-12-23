const express = require('express');
const { upload, validatePdfFile } = require('../middleware/upload');
const { compressPdf } = require('../controllers/compressController');
const { encryptPdf, decryptPdf } = require('../controllers/vaultController');
const defaultOcrController = require('../controllers/ocrController');

function createPdfRoutes({ ocrController = defaultOcrController } = {}) {
    const router = express.Router();

    router.get('/capabilities', ocrController.getCapabilitiesHandler);
    router.post('/compress', upload.single('pdf'), validatePdfFile, compressPdf);
    router.post('/encrypt', upload.single('pdf'), validatePdfFile, encryptPdf);
    router.post('/decrypt', upload.single('pdf'), validatePdfFile, decryptPdf);

    router.post('/ocr', upload.single('pdf'), validatePdfFile, ocrController.startOcrJob);
    router.get('/ocr/:jobId', ocrController.getOcrJobStatus);
    router.get('/ocr/:jobId/download', ocrController.downloadOcrResult);
    router.delete('/ocr/:jobId', ocrController.cancelOcrJob);

    return router;
}

module.exports = createPdfRoutes;
