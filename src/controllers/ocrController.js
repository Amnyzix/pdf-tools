const { detectCapabilities } = require('../services/capabilities');
const { createOcrJobManager } = require('../services/ocrJobManager');
const { cleanupFiles } = require('../utils/fileCleanup');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const defaultJobManager = createOcrJobManager();

function parseRequestedLanguages(rawLanguages, availableLanguages) {
    let requested = [];

    if (Array.isArray(rawLanguages)) {
        requested = rawLanguages.flatMap((item) => String(item).split(','));
    } else if (typeof rawLanguages === 'string' && rawLanguages.trim().length > 0) {
        requested = rawLanguages.split(',');
    }

    const normalized = Array.from(
        new Set(requested.map((lang) => lang.trim()).filter(Boolean))
    );

    if (normalized.length === 0) {
        const defaults = ['fra', 'eng'].filter((lang) => availableLanguages.includes(lang));
        return defaults.length > 0 ? defaults : [availableLanguages[0]];
    }

    return normalized;
}

function createOcrController({
    getCapabilities = detectCapabilities,
    jobManager = defaultJobManager
} = {}) {
    async function getCapabilitiesHandler(req, res) {
        const capabilities = await getCapabilities();
        return res.status(200).json(capabilities);
    }

    async function startOcrJob(req, res) {
        if (!req.file) {
            return res.status(400).send('No file received.');
        }

        const capabilities = await getCapabilities();
        const ocrCap = capabilities && capabilities.ocr;
        if (!ocrCap || !ocrCap.enabled || !Array.isArray(ocrCap.languages) || ocrCap.languages.length === 0) {
            await cleanupFiles([req.file.path]);
            return res.status(503).send('OCR is not enabled on this server.');
        }

        const languages = parseRequestedLanguages(req.body.languages, ocrCap.languages);
        const invalidLang = languages.find((lang) => !ocrCap.languages.includes(lang));
        if (invalidLang) {
            await cleanupFiles([req.file.path]);
            return res.status(400).send('Unsupported OCR language requested.');
        }

        const deskew = req.body.deskew === 'true';
        const rotatePages = req.body.rotatePages === 'true';

        try {
            const job = jobManager.submitJob({
                inputPath: req.file.path,
                originalName: req.file.originalname,
                languages,
                deskew,
                rotatePages
            });
            return res.status(202).json(job);
        } catch (err) {
            await cleanupFiles([req.file.path]);
            if (err && err.status === 429) {
                return res.status(429).send(err.message);
            }
            console.error('Failed to submit OCR job:', err);
            return res.status(500).send('Failed to queue OCR job.');
        }
    }

    function getOcrJobStatus(req, res) {
        const { jobId } = req.params;
        if (!UUID_REGEX.test(jobId)) {
            return res.status(404).send('OCR job not found.');
        }

        const job = jobManager.getJob(jobId);
        if (!job) {
            return res.status(404).send('OCR job not found.');
        }

        return res.status(200).json(job);
    }

    function downloadOcrResult(req, res) {
        const { jobId } = req.params;
        if (!UUID_REGEX.test(jobId)) {
            return res.status(404).send('OCR job not found.');
        }

        const info = jobManager.getDownloadInfo(jobId);
        if (!info) {
            return res.status(404).send('OCR job not found.');
        }

        if (info.status !== 'done') {
            return res.status(409).send(`OCR job is not ready (status: ${info.status}).`);
        }

        return res.download(info.outputPath, info.downloadName, () => {
            info.onFinished();
        });
    }

    function cancelOcrJob(req, res) {
        const { jobId } = req.params;
        if (!UUID_REGEX.test(jobId)) {
            return res.status(404).send('OCR job not found.');
        }

        const result = jobManager.cancelJob(jobId);
        if (!result) {
            return res.status(404).send('OCR job not found.');
        }

        return res.status(200).json(result);
    }

    return {
        getCapabilitiesHandler,
        startOcrJob,
        getOcrJobStatus,
        downloadOcrResult,
        cancelOcrJob
    };
}

const defaultController = createOcrController();

module.exports = {
    createOcrController,
    defaultJobManager,
    ...defaultController
};
