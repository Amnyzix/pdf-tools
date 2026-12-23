const os = require('os');
const path = require('path');

function parsePositiveInt(value, fallback) {
    if (value === undefined || value === null || value === '') {
        return fallback;
    }
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const PORT = parsePositiveInt(process.env.PORT, 3000);
const MAX_FILE_SIZE_MB = parsePositiveInt(process.env.MAX_FILE_SIZE_MB, 100);
const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;
const CLI_TIMEOUT_MS = parsePositiveInt(process.env.CLI_TIMEOUT_MS, 120_000);
const TMP_DIR = process.env.TMP_DIR || path.join(os.tmpdir(), 'pdf-local-suite');
const TMP_SWEEP_INTERVAL_MS = parsePositiveInt(process.env.TMP_SWEEP_INTERVAL_MS, 10 * 60 * 1000);
const TMP_MAX_AGE_MS = parsePositiveInt(process.env.TMP_MAX_AGE_MS, 15 * 60 * 1000);
const CLI_MAX_BUFFER_BYTES = 1024 * 1024;
const OCR_TIMEOUT_MS = parsePositiveInt(process.env.OCR_TIMEOUT_MS, 10 * 60 * 1000);
const OCR_JOBS = parsePositiveInt(process.env.OCR_JOBS, 2);
const OCR_RESULT_TTL_MS = parsePositiveInt(process.env.OCR_RESULT_TTL_MS, 10 * 60 * 1000);
const OCR_MAX_QUEUE = parsePositiveInt(process.env.OCR_MAX_QUEUE, 10);

module.exports = {
    PORT,
    MAX_FILE_SIZE_MB,
    MAX_FILE_SIZE_BYTES,
    CLI_TIMEOUT_MS,
    TMP_DIR,
    TMP_SWEEP_INTERVAL_MS,
    TMP_MAX_AGE_MS,
    CLI_MAX_BUFFER_BYTES,
    OCR_TIMEOUT_MS,
    OCR_JOBS,
    OCR_RESULT_TTL_MS,
    OCR_MAX_QUEUE
};
