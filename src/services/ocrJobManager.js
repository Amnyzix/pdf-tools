const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {
    OCR_TIMEOUT_MS,
    OCR_JOBS,
    OCR_RESULT_TTL_MS,
    OCR_MAX_QUEUE
} = require('../config');
const { runCli } = require('../utils/cliRunner');
const { cleanupFiles } = require('../utils/fileCleanup');

function sanitizeDownloadBaseName(originalName) {
    const base = path.basename(String(originalName || 'document.pdf')).replace(/[\r\n"]/g, '_');
    return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
}

function mapOcrError(err) {
    if (err && err.timedOut) {
        return 'OCR processing timed out.';
    }
    const stderr = String((err && err.stderr) || '');
    if (/encrypted|password/i.test(stderr)) {
        return 'Encrypted PDFs cannot be OCRed. Unlock the file in Vault first.';
    }
    return 'Error during OCR processing.';
}

function createOcrJobManager({
    runner = runCli,
    timeoutMs = OCR_TIMEOUT_MS,
    ocrJobs = OCR_JOBS,
    resultTtlMs = OCR_RESULT_TTL_MS,
    maxQueue = OCR_MAX_QUEUE
} = {}) {
    const jobs = new Map();
    const queue = [];
    let activeJobId = null;

    function getQueuePosition(jobId) {
        const idx = queue.indexOf(jobId);
        return idx === -1 ? 0 : idx + 1;
    }

    function clearJobTimer(job) {
        if (job && job.ttlTimer) {
            clearTimeout(job.ttlTimer);
            job.ttlTimer = null;
        }
    }

    function scheduleJobEviction(job, delayMs, filesToDelete = []) {
        clearJobTimer(job);
        job.ttlTimer = setTimeout(() => {
            job.ttlTimer = null;
            jobs.delete(job.id);
            if (filesToDelete.length > 0) {
                cleanupFiles(filesToDelete);
            }
        }, delayMs);
        job.ttlTimer.unref();
    }

    async function processNext() {
        if (activeJobId || queue.length === 0) {
            return;
        }

        const nextId = queue.shift();
        const job = jobs.get(nextId);
        if (!job || job.status === 'cancelled') {
            setImmediate(processNext);
            return;
        }

        activeJobId = job.id;
        job.status = 'running';
        job.startedAt = Date.now();
        job.abortController = new AbortController();

        let effectiveInputPath = job.inputPath;

        try {
            if (!job.inputPath.toLowerCase().endsWith('.pdf')) {
                try {
                    await fs.promises.access(job.inputPath);
                    await fs.promises.rename(job.inputPath, job.pdfInputPath);
                    effectiveInputPath = job.pdfInputPath;
                } catch (renameErr) {
                    if (renameErr.code !== 'ENOENT') {
                        throw renameErr;
                    }
                }
            }

            const args = [
                '--skip-text',
                '--jobs', String(ocrJobs),
                '-l', job.options.languages.join('+')
            ];
            if (job.options.deskew) {
                args.push('--deskew');
            }
            if (job.options.rotatePages) {
                args.push('--rotate-pages');
            }
            args.push(effectiveInputPath, job.outputPath);

            await runner('ocrmypdf', args, {
                timeoutMs,
                signal: job.abortController.signal
            });

            await cleanupFiles([effectiveInputPath, job.inputPath]);

            if (job.status === 'cancelled') {
                await cleanupFiles([job.outputPath]);
                job.finishedAt = Date.now();
                scheduleJobEviction(job, Math.min(resultTtlMs, 120_000));
                return;
            }

            job.status = 'done';
            job.finishedAt = Date.now();
            scheduleJobEviction(job, resultTtlMs, [job.outputPath]);
        } catch (err) {
            await cleanupFiles([effectiveInputPath, job.inputPath, job.outputPath]);
            job.finishedAt = Date.now();

            if (job.status === 'cancelled' || (err && err.aborted)) {
                job.status = 'cancelled';
            } else {
                job.status = 'error';
                job.error = mapOcrError(err);
                console.error('OCR error:', (err && (err.stderr || err.message)) || err);
            }

            scheduleJobEviction(job, Math.min(resultTtlMs, 120_000));
        } finally {
            job.abortController = null;
            activeJobId = null;
            if (queue.length > 0) {
                setImmediate(processNext);
            }
        }
    }

    function submitJob({ inputPath, originalName, languages, deskew = false, rotatePages = false }) {
        const pendingCount = (activeJobId ? 1 : 0) + queue.length;
        if (pendingCount >= maxQueue) {
            const err = new Error('OCR queue is full. Please try again shortly.');
            err.status = 429;
            throw err;
        }

        const id = crypto.randomUUID();
        const job = {
            id,
            status: 'queued',
            originalName: originalName || 'document.pdf',
            inputPath,
            pdfInputPath: `${inputPath}.pdf`,
            outputPath: `${inputPath}_ocr.pdf`,
            options: {
                languages: [...languages],
                deskew: Boolean(deskew),
                rotatePages: Boolean(rotatePages)
            },
            createdAt: Date.now(),
            startedAt: null,
            finishedAt: null,
            error: null,
            abortController: null,
            ttlTimer: null
        };

        jobs.set(id, job);
        queue.push(id);
        const snapshot = {
            jobId: job.id,
            status: job.status,
            queuePosition: getQueuePosition(job.id)
        };

        setImmediate(processNext);
        return snapshot;
    }

    function getJob(jobId) {
        const job = jobs.get(jobId);
        if (!job) return null;

        return {
            jobId: job.id,
            status: job.status,
            queuePosition: getQueuePosition(job.id),
            error: job.error,
            elapsedMs: job.startedAt ? (job.finishedAt || Date.now()) - job.startedAt : 0
        };
    }

    function getDownloadInfo(jobId) {
        const job = jobs.get(jobId);
        if (!job) return null;
        if (job.status !== 'done') {
            return { status: job.status };
        }

        const safeName = sanitizeDownloadBaseName(job.originalName);
        return {
            status: 'done',
            outputPath: job.outputPath,
            downloadName: `OCR_${safeName}`,
            onFinished: () => {
                clearJobTimer(job);
                jobs.delete(job.id);
                cleanupFiles([job.outputPath]);
            }
        };
    }

    function cancelJob(jobId) {
        const job = jobs.get(jobId);
        if (!job) return null;

        clearJobTimer(job);

        if (job.status === 'queued') {
            const idx = queue.indexOf(jobId);
            if (idx !== -1) queue.splice(idx, 1);
            job.status = 'cancelled';
            job.finishedAt = Date.now();
            cleanupFiles([job.inputPath, job.pdfInputPath]);
            scheduleJobEviction(job, Math.min(resultTtlMs, 120_000));
            return { jobId: job.id, status: 'cancelled' };
        }

        if (job.status === 'running') {
            job.status = 'cancelled';
            if (job.abortController) {
                job.abortController.abort();
            }
            return { jobId: job.id, status: 'cancelled' };
        }

        if (job.status === 'done') {
            job.status = 'cancelled';
            cleanupFiles([job.outputPath]);
            jobs.delete(job.id);
            return { jobId: job.id, status: 'cancelled' };
        }

        return { jobId: job.id, status: job.status };
    }

    async function shutdown() {
        const filesToClean = [];
        queue.length = 0;

        for (const job of jobs.values()) {
            clearJobTimer(job);
            if (job.status === 'running' || job.status === 'queued') {
                job.status = 'cancelled';
                if (job.abortController) {
                    job.abortController.abort();
                }
            }
            filesToClean.push(job.inputPath, job.pdfInputPath, job.outputPath);
        }

        jobs.clear();
        activeJobId = null;
        await cleanupFiles(filesToClean);
    }

    return {
        submitJob,
        getJob,
        getDownloadInfo,
        cancelJob,
        shutdown
    };
}

module.exports = { createOcrJobManager };
