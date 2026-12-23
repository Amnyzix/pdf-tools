const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PDFDocument } = require('pdf-lib');

const TEST_TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-ocr-test-'));
process.env.TMP_DIR = TEST_TMP_DIR;

const { createApp } = require('../server');
const { detectCapabilities, parseTesseractLanguages, resetCapabilitiesCache } = require('../src/services/capabilities');
const { createOcrJobManager } = require('../src/services/ocrJobManager');
const { createOcrController } = require('../src/controllers/ocrController');

let samplePdfBytes;

async function createSamplePdf() {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]).drawText('OCR test page', { x: 20, y: 100, size: 12 });
    return Buffer.from(await doc.save());
}

function makePdfFormData(buffer, filename = 'scan.pdf', extra = {}) {
    const form = new FormData();
    form.append('pdf', new Blob([buffer], { type: 'application/pdf' }), filename);
    for (const [k, v] of Object.entries(extra)) {
        form.append(k, v);
    }
    return form;
}

async function startTestServer(options) {
    const app = createApp(options);
    let server;
    await new Promise((resolve) => {
        server = app.listen(0, '127.0.0.1', resolve);
    });
    return {
        baseUrl: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((resolve) => server.close(resolve))
    };
}

async function assertTmpDirEmpty() {
    for (let i = 0; i < 30; i++) {
        const entries = await fs.promises.readdir(TEST_TMP_DIR);
        if (entries.length === 0) return;
        await new Promise((r) => setTimeout(r, 40));
    }
    const remaining = await fs.promises.readdir(TEST_TMP_DIR);
    assert.deepEqual(remaining, [], `Expected TMP_DIR empty, found: ${remaining.join(', ')}`);
}

test.before(async () => {
    resetCapabilitiesCache();
    samplePdfBytes = await createSamplePdf();
});

test.after(async () => {
    await fs.promises.rm(TEST_TMP_DIR, { recursive: true, force: true });
});

test('parseTesseractLanguages filters header lines and osd', () => {
    const sample = `
List of available languages in "/usr/share/tesseract-ocr/5/tessdata/" (3):
eng
fra
osd
`;
    assert.deepEqual(parseTesseractLanguages(sample), ['eng', 'fra']);
});

test('detectCapabilities returns enabled:false when ocrmypdf is missing', async () => {
    const caps = await detectCapabilities({
        runner: async () => {
            const err = new Error('ENOENT');
            err.code = 'ENOENT';
            throw err;
        }
    });
    assert.deepEqual(caps, { ocr: { enabled: false, languages: [] } });
});

test('detectCapabilities returns enabled:true with sorted languages without osd', async () => {
    const caps = await detectCapabilities({
        runner: async (cmd) => {
            if (cmd === 'ocrmypdf') return { stdout: '15.0.0', stderr: '' };
            if (cmd === 'tesseract') {
                return { stdout: 'List of available languages (3):\nfra\nosd\neng\n', stderr: '' };
            }
            throw new Error(`Unexpected command ${cmd}`);
        }
    });
    assert.deepEqual(caps, { ocr: { enabled: true, languages: ['eng', 'fra'] } });
});

test('GET / injects ocr-enabled class server-side only when OCR is enabled', async () => {
    const disabledSrv = await startTestServer({
        getCapabilities: async () => ({ ocr: { enabled: false, languages: [] } })
    });
    const enabledSrv = await startTestServer({
        getCapabilities: async () => ({ ocr: { enabled: true, languages: ['eng', 'fra'] } })
    });

    try {
        const disabledHtml = await (await fetch(`${disabledSrv.baseUrl}/`)).text();
        assert.match(disabledHtml, /<html lang="en">/);
        assert.doesNotMatch(disabledHtml, /class="ocr-enabled"/);

        const enabledHtml = await (await fetch(`${enabledSrv.baseUrl}/`)).text();
        assert.match(enabledHtml, /<html lang="en" class="ocr-enabled">/);
    } finally {
        await disabledSrv.close();
        await enabledSrv.close();
    }
});

test('Default server without ocrmypdf exposes ocr disabled and returns 503 on POST /api/ocr', async () => {
    const srv = await startTestServer();
    try {
        const capRes = await fetch(`${srv.baseUrl}/api/capabilities`);
        assert.equal(capRes.status, 200);
        assert.deepEqual(await capRes.json(), { ocr: { enabled: false, languages: [] } });

        const ocrRes = await fetch(`${srv.baseUrl}/api/ocr`, {
            method: 'POST',
            body: makePdfFormData(samplePdfBytes)
        });
        assert.equal(ocrRes.status, 503);
        await assertTmpDirEmpty();
    } finally {
        await srv.close();
    }
});

test('Async OCR lifecycle enforces concurrency=1, args, download cleanup, and language validation', async () => {
    const calls = [];
    let active = 0;
    let maxActive = 0;
    const resolvers = [];

    const mockRunner = (cmd, args, opts) => {
        calls.push({ cmd, args, opts });
        active++;
        maxActive = Math.max(maxActive, active);
        const outputPath = args[args.length - 1];

        return new Promise((resolve, reject) => {
            const onAbort = () => {
                active--;
                const err = new Error('aborted');
                err.aborted = true;
                reject(err);
            };
            opts.signal.addEventListener('abort', onAbort, { once: true });

            resolvers.push(async () => {
                opts.signal.removeEventListener('abort', onAbort);
                await fs.promises.writeFile(outputPath, samplePdfBytes);
                active--;
                resolve({ stdout: '', stderr: '' });
            });
        });
    };

    const jobManager = createOcrJobManager({ runner: mockRunner, ocrJobs: 2, resultTtlMs: 5000 });
    const ocrController = createOcrController({
        getCapabilities: async () => ({ ocr: { enabled: true, languages: ['eng', 'fra'] } }),
        jobManager
    });

    const srv = await startTestServer({ ocrController });
    try {
        // Unsupported language rejected and cleaned up
        const badRes = await fetch(`${srv.baseUrl}/api/ocr`, {
            method: 'POST',
            body: makePdfFormData(samplePdfBytes, 'scan.pdf', { languages: 'jpn' })
        });
        assert.equal(badRes.status, 400);
        await assertTmpDirEmpty();

        // Submit job 1
        const res1 = await fetch(`${srv.baseUrl}/api/ocr`, {
            method: 'POST',
            body: makePdfFormData(samplePdfBytes, 'doc1.pdf', {
                languages: 'fra,eng',
                deskew: 'true',
                rotatePages: 'true'
            })
        });
        assert.equal(res1.status, 202);
        const job1 = await res1.json();

        // Submit job 2 while job 1 is running
        const res2 = await fetch(`${srv.baseUrl}/api/ocr`, {
            method: 'POST',
            body: makePdfFormData(samplePdfBytes, 'doc2.pdf', {
                languages: 'eng',
                deskew: 'false',
                rotatePages: 'false'
            })
        });
        assert.equal(res2.status, 202);
        const job2 = await res2.json();

        // Wait until job 1 actually calls mockRunner
        for (let i = 0; i < 20 && resolvers.length < 1; i++) {
            await new Promise((r) => setTimeout(r, 20));
        }
        assert.equal(resolvers.length, 1, 'Only job 1 should be running');
        assert.equal(maxActive, 1);

        const status1 = await (await fetch(`${srv.baseUrl}/api/ocr/${job1.jobId}`)).json();
        const status2 = await (await fetch(`${srv.baseUrl}/api/ocr/${job2.jobId}`)).json();
        assert.equal(status1.status, 'running');
        assert.equal(status2.status, 'queued');
        assert.equal(status2.queuePosition, 1);

        // Verify exact CLI args for job 1
        assert.equal(calls[0].cmd, 'ocrmypdf');
        assert.deepEqual(calls[0].args.slice(0, 7), [
            '--skip-text',
            '--jobs',
            '2',
            '-l',
            'fra+eng',
            '--deskew',
            '--rotate-pages'
        ]);
        assert.ok(calls[0].args[7].endsWith('.pdf'), 'Input path passed to ocrmypdf should end with .pdf');

        // Downloading before done returns 409
        const earlyDl = await fetch(`${srv.baseUrl}/api/ocr/${job1.jobId}/download`);
        assert.equal(earlyDl.status, 409);

        // Finish job 1 -> job 2 should start automatically
        await resolvers[0]();
        for (let i = 0; i < 20 && resolvers.length < 2; i++) {
            await new Promise((r) => setTimeout(r, 20));
        }
        assert.equal(resolvers.length, 2, 'Job 2 should start after job 1 finishes');
        assert.equal(maxActive, 1, 'Concurrency must remain strictly 1');

        // Download job 1 result
        const dl1 = await fetch(`${srv.baseUrl}/api/ocr/${job1.jobId}/download`);
        assert.equal(dl1.status, 200);
        const dlBuf = Buffer.from(await dl1.arrayBuffer());
        assert.ok(dlBuf.subarray(0, 5).equals(Buffer.from('%PDF-')));

        // Second download should 404 (already deleted & evicted)
        const dl1Again = await fetch(`${srv.baseUrl}/api/ocr/${job1.jobId}/download`);
        assert.equal(dl1Again.status, 404);

        // Cancel running job 2
        const cancelRes = await fetch(`${srv.baseUrl}/api/ocr/${job2.jobId}`, { method: 'DELETE' });
        assert.equal(cancelRes.status, 200);
        const cancelBody = await cancelRes.json();
        assert.equal(cancelBody.status, 'cancelled');
        assert.equal(calls[1].opts.signal.aborted, true);

        await assertTmpDirEmpty();
    } finally {
        await jobManager.shutdown();
        await srv.close();
    }
});

test('Undownloaded OCR result is auto-deleted when TTL expires', async () => {
    const jobManager = createOcrJobManager({
        runner: async (cmd, args) => {
            await fs.promises.writeFile(args[args.length - 1], samplePdfBytes);
            return { stdout: '', stderr: '' };
        },
        resultTtlMs: 120
    });

    const inputPath = path.join(TEST_TMP_DIR, 'ttl-input');
    await fs.promises.writeFile(inputPath, samplePdfBytes);

    try {
        const job = jobManager.submitJob({
            inputPath,
            originalName: 'ttl.pdf',
            languages: ['eng'],
            deskew: false,
            rotatePages: false
        });

        for (let i = 0; i < 20; i++) {
            const st = jobManager.getJob(job.jobId);
            if (st && st.status === 'done') break;
            await new Promise((r) => setTimeout(r, 20));
        }
        assert.equal(jobManager.getJob(job.jobId).status, 'done');

        await new Promise((r) => setTimeout(r, 220));
        assert.equal(jobManager.getJob(job.jobId), null);
        await assertTmpDirEmpty();
    } finally {
        await jobManager.shutdown();
    }
});
