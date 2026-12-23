const fs = require('fs');
const path = require('path');
const { TMP_DIR, TMP_SWEEP_INTERVAL_MS, TMP_MAX_AGE_MS } = require('../config');

function ensureTempDir(dir = TMP_DIR) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    return dir;
}

async function cleanupFiles(filePaths) {
    const tasks = filePaths
        .filter(Boolean)
        .map(async (filePath) => {
            try {
                await fs.promises.unlink(filePath);
            } catch (err) {
                if (err.code !== 'ENOENT') {
                    console.warn(`Failed to delete temp file ${filePath}:`, err.message);
                }
            }
        });

    await Promise.all(tasks);
}

async function purgeStaleTempFiles(maxAgeMs = TMP_MAX_AGE_MS, dir = TMP_DIR) {
    let entries;
    try {
        entries = await fs.promises.readdir(dir);
    } catch (err) {
        if (err.code !== 'ENOENT') {
            console.warn(`Failed to read temp directory ${dir}:`, err.message);
        }
        return;
    }

    const now = Date.now();
    await Promise.all(
        entries.map(async (entry) => {
            const fullPath = path.join(dir, entry);
            try {
                const stat = await fs.promises.stat(fullPath);
                if (!stat.isFile()) return;
                if (maxAgeMs === 0 || now - stat.mtimeMs > maxAgeMs) {
                    await fs.promises.unlink(fullPath);
                }
            } catch (err) {
                if (err.code !== 'ENOENT') {
                    console.warn(`Failed to purge temp file ${fullPath}:`, err.message);
                }
            }
        })
    );
}

function startTempCleanupScheduler(dir = TMP_DIR) {
    ensureTempDir(dir);
    purgeStaleTempFiles(0, dir).catch((err) => {
        console.warn('Initial temp cleanup failed:', err.message);
    });

    const interval = setInterval(() => {
        purgeStaleTempFiles(TMP_MAX_AGE_MS, dir).catch((err) => {
            console.warn('Scheduled temp cleanup failed:', err.message);
        });
    }, TMP_SWEEP_INTERVAL_MS);

    interval.unref();
    return interval;
}

module.exports = {
    ensureTempDir,
    cleanupFiles,
    purgeStaleTempFiles,
    startTempCleanupScheduler
};
