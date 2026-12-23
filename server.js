const express = require('express');
const fs = require('fs');
const multer = require('multer');
const path = require('path');
const { PORT, MAX_FILE_SIZE_MB } = require('./src/config');
const createPdfRoutes = require('./src/routes/pdfRoutes');
const { detectCapabilities } = require('./src/services/capabilities');
const { defaultJobManager } = require('./src/controllers/ocrController');
const {
    cleanupFiles,
    purgeStaleTempFiles,
    startTempCleanupScheduler
} = require('./src/utils/fileCleanup');

const PUBLIC_DIR = path.join(__dirname, 'public');
const INDEX_HTML_PATH = path.join(PUBLIC_DIR, 'index.html');

const CSP_POLICY = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "connect-src 'self' blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'"
].join('; ');

function createApp({ ocrController, getCapabilities = detectCapabilities } = {}) {
    const app = express();
    const indexTemplate = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
    app.disable('x-powered-by');

    app.use((req, res, next) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('Content-Security-Policy', CSP_POLICY);
        next();
    });

    app.get('/health', (req, res) => {
        res.status(200).json({
            status: 'ok',
            uptime: Math.floor(process.uptime())
        });
    });

    app.get(['/', '/index.html'], async (req, res) => {
        let ocrEnabled = false;
        try {
            const caps = await getCapabilities();
            ocrEnabled = Boolean(caps && caps.ocr && caps.ocr.enabled);
        } catch {
            ocrEnabled = false;
        }

        const html = ocrEnabled
            ? indexTemplate.replace('<html lang="en">', '<html lang="en" class="ocr-enabled">')
            : indexTemplate;

        res.setHeader('Cache-Control', 'no-cache');
        res.type('html').send(html);
    });

    app.use(express.static(PUBLIC_DIR, { index: false }));
    app.use('/api', createPdfRoutes(ocrController ? { ocrController } : undefined));

    app.use(async (err, req, res, next) => {
        if (req.file && req.file.path) {
            await cleanupFiles([req.file.path]);
        }

        if (res.headersSent) {
            return next(err);
        }

        if (err instanceof multer.MulterError) {
            if (err.code === 'LIMIT_FILE_SIZE') {
                return res
                    .status(413)
                    .send(`File too large. Maximum allowed size is ${MAX_FILE_SIZE_MB} MB.`);
            }
            return res.status(400).send(`Upload error: ${err.message}`);
        }

        if (err && Number.isInteger(err.status) && err.status >= 400 && err.status < 500) {
            return res.status(err.status).send(err.message);
        }

        console.error('Unhandled server error:', err);
        return res.status(500).send('Internal server error.');
    });

    return app;
}

if (require.main === module) {
    const app = createApp();
    const sweepInterval = startTempCleanupScheduler();
    detectCapabilities().catch(() => {});
    const server = app.listen(PORT, () => {
        console.log(`Server running at http://localhost:${PORT}`);
    });

    let shuttingDown = false;
    const shutdown = (signal) => {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log(`Received ${signal}, shutting down gracefully...`);
        clearInterval(sweepInterval);

        server.close(async () => {
            await defaultJobManager.shutdown();
            await purgeStaleTempFiles(0);
            process.exit(0);
        });

        setTimeout(() => {
            process.exit(1);
        }, 10_000).unref();
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
}

module.exports = { createApp };
