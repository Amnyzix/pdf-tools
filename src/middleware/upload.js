const fs = require('fs');
const multer = require('multer');
const { TMP_DIR, MAX_FILE_SIZE_BYTES } = require('../config');
const { ensureTempDir, cleanupFiles } = require('../utils/fileCleanup');

ensureTempDir(TMP_DIR);

const upload = multer({
    dest: TMP_DIR,
    limits: {
        fileSize: MAX_FILE_SIZE_BYTES,
        files: 1
    },
    fileFilter(req, file, cb) {
        const mime = (file.mimetype || '').toLowerCase();
        const name = (file.originalname || '').toLowerCase();
        const isAllowedPdf =
            mime === 'application/pdf' ||
            ((mime === '' || mime === 'application/octet-stream') && name.endsWith('.pdf'));

        if (!isAllowedPdf) {
            const err = new Error('Only PDF files are allowed.');
            err.status = 400;
            return cb(err);
        }

        cb(null, true);
    }
});

async function validatePdfFile(req, res, next) {
    if (!req.file) {
        return res.status(400).send('No file received.');
    }

    let handle;
    try {
        handle = await fs.promises.open(req.file.path, 'r');
        const buffer = Buffer.alloc(1024);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
        const hasPdfHeader = buffer.subarray(0, bytesRead).includes('%PDF-');

        if (!hasPdfHeader) {
            await handle.close();
            handle = null;
            await cleanupFiles([req.file.path]);
            return res.status(400).send('Invalid PDF file.');
        }

        return next();
    } catch (err) {
        await cleanupFiles([req.file.path]);
        return next(err);
    } finally {
        if (handle) {
            await handle.close().catch(() => {});
        }
    }
}

module.exports = { upload, validatePdfFile };
