const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { PDFDocument } = require('pdf-lib');

const TEST_TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-local-suite-test-'));
process.env.TMP_DIR = TEST_TMP_DIR;

const { createApp } = require('../server');
const { purgeStaleTempFiles } = require('../src/utils/fileCleanup');

let server;
let baseUrl;
let samplePdfBytes;

async function createSamplePdf() {
    const doc = await PDFDocument.create();
    const page = doc.addPage([300, 300]);
    page.drawText('Hello PDF Local Suite', { x: 40, y: 150, size: 16 });
    return Buffer.from(await doc.save());
}

function makePdfFormData(buffer, filename = 'sample.pdf', mime = 'application/pdf', extra = {}) {
    const form = new FormData();
    form.append('pdf', new Blob([buffer], { type: mime }), filename);
    for (const [k, v] of Object.entries(extra)) {
        form.append(k, v);
    }
    return form;
}

async function assertTmpDirEmpty() {
    // Allow brief async unlink callbacks from res.download to finish
    for (let i = 0; i < 20; i++) {
        const entries = await fs.promises.readdir(TEST_TMP_DIR);
        if (entries.length === 0) return;
        await new Promise((r) => setTimeout(r, 50));
    }
    const remaining = await fs.promises.readdir(TEST_TMP_DIR);
    assert.deepEqual(remaining, [], `Expected TMP_DIR to be empty, found: ${remaining.join(', ')}`);
}

test.before(async () => {
    samplePdfBytes = await createSamplePdf();
    const app = createApp();
    await new Promise((resolve) => {
        server = app.listen(0, '127.0.0.1', () => {
            const addr = server.address();
            baseUrl = `http://127.0.0.1:${addr.port}`;
            resolve();
        });
    });
});

test.after(async () => {
    if (server) {
        await new Promise((resolve) => server.close(resolve));
    }
    await fs.promises.rm(TEST_TMP_DIR, { recursive: true, force: true });
});

test('GET /health returns ok and security headers', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(typeof body.uptime, 'number');

    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(res.headers.get('x-powered-by'), null);
    const csp = res.headers.get('content-security-policy');
    assert.ok(csp && csp.includes("script-src 'self'"), `Unexpected CSP: ${csp}`);
});

test('GET / has no external CDN references and serves all local assets', async () => {
    const res = await fetch(`${baseUrl}/`);
    assert.equal(res.status, 200);
    const html = await res.text();

    const scriptOrLinkTags = html.match(/<(script|link)\b[^>]*>/gi) || [];
    for (const tag of scriptOrLinkTags) {
        assert.doesNotMatch(tag, /https?:\/\//i, `Found external URL in tag: ${tag}`);
        if (/^<script\b/i.test(tag)) {
            assert.match(tag, /\bsrc=/i, `Inline <script> violates strict CSP: ${tag}`);
        }
    }

    const localAssets = [
        '/css/tailwind.css',
        '/css/styles.css',
        '/manifest.json',
        '/icons/icon.svg',
        '/js/core/theme-init.js',
        '/vendor/pdf-lib.min.js',
        '/vendor/Sortable.min.js',
        '/vendor/lucide.min.js',
        '/vendor/pdf.min.js',
        '/vendor/pdf.worker.min.js'
    ];

    for (const asset of localAssets) {
        const assetRes = await fetch(`${baseUrl}${asset}`);
        assert.equal(assetRes.status, 200, `Asset failed: ${asset}`);
        const buf = await assetRes.arrayBuffer();
        assert.ok(buf.byteLength > 0, `Asset is empty: ${asset}`);
    }

    const legacyRes = await fetch(`${baseUrl}/app.js`);
    assert.equal(legacyRes.status, 404, 'Legacy public/app.js should no longer be served');

    const mainScriptMatch = html.match(/src="(\/assets\/[0-9a-f]{10}\/js\/main\.js)"/);
    assert.ok(mainScriptMatch, `Expected versioned main.js URL in HTML`);
    const versionedMainRes = await fetch(`${baseUrl}${mainScriptMatch[1]}`);
    assert.equal(versionedMainRes.status, 200);
    assert.match(versionedMainRes.headers.get('cache-control') || '', /immutable/i);

    const cssMatch = html.match(/href="(\/assets\/[0-9a-f]{10}\/css\/tailwind\.css)"/);
    assert.ok(cssMatch, `Expected versioned tailwind.css URL in HTML`);
    const versionedCssRes = await fetch(`${baseUrl}${cssMatch[1]}`);
    assert.equal(versionedCssRes.status, 200);
    assert.match(versionedCssRes.headers.get('cache-control') || '', /immutable/i);

    const unversionedMainRes = await fetch(`${baseUrl}/js/main.js`);
    assert.equal(unversionedMainRes.status, 200);
    assert.match(unversionedMainRes.headers.get('cache-control') || '', /no-cache/i);
});

test('POST /api/compress succeeds with valid PDF and cleans temp files', async () => {
    const res = await fetch(`${baseUrl}/api/compress`, {
        method: 'POST',
        body: makePdfFormData(samplePdfBytes, 'sample.pdf', 'application/pdf', { quality: 'ebook' })
    });

    assert.equal(res.status, 200);
    const buf = Buffer.from(await res.arrayBuffer());
    assert.ok(buf.subarray(0, 5).equals(Buffer.from('%PDF-')), 'Compressed output must be a PDF');
    await assertTmpDirEmpty();
});

test('POST /api/compress rejects non-PDF and fake PDF files', async () => {
    const txtRes = await fetch(`${baseUrl}/api/compress`, {
        method: 'POST',
        body: makePdfFormData(Buffer.from('not a pdf'), 'notes.txt', 'text/plain')
    });
    assert.equal(txtRes.status, 400);
    await assertTmpDirEmpty();

    const fakePdfRes = await fetch(`${baseUrl}/api/compress`, {
        method: 'POST',
        body: makePdfFormData(Buffer.from('fake pdf bytes'), 'fake.pdf', 'application/pdf')
    });
    assert.equal(fakePdfRes.status, 400);
    await assertTmpDirEmpty();
});

test('Vault encrypt/decrypt round-trip works for standard, spaced, dash-prefixed, and @-prefixed passwords', async () => {
    const passwords = ['MySecret123!', 'my secret pass', '-dash-secret', '@at-secret'];

    for (const password of passwords) {
        const encRes = await fetch(`${baseUrl}/api/encrypt`, {
            method: 'POST',
            body: makePdfFormData(samplePdfBytes, 'sample.pdf', 'application/pdf', { password })
        });
        assert.equal(encRes.status, 200, `Encrypt failed for password "${password}"`);
        const encryptedBytes = Buffer.from(await encRes.arrayBuffer());
        assert.ok(encryptedBytes.subarray(0, 5).equals(Buffer.from('%PDF-')));
        await assertTmpDirEmpty();

        const badDecRes = await fetch(`${baseUrl}/api/decrypt`, {
            method: 'POST',
            body: makePdfFormData(encryptedBytes, 'locked.pdf', 'application/pdf', {
                password: 'wrong-password'
            })
        });
        assert.equal(badDecRes.status, 401, `Wrong password should return 401 for "${password}"`);
        await assertTmpDirEmpty();

        const decRes = await fetch(`${baseUrl}/api/decrypt`, {
            method: 'POST',
            body: makePdfFormData(encryptedBytes, 'locked.pdf', 'application/pdf', { password })
        });
        assert.equal(decRes.status, 200, `Decrypt failed for password "${password}"`);
        const decryptedBytes = Buffer.from(await decRes.arrayBuffer());
        assert.ok(decryptedBytes.subarray(0, 5).equals(Buffer.from('%PDF-')));
        await assertTmpDirEmpty();
    }
});

test('Upload exceeding MAX_FILE_SIZE_MB returns 413 cleanly', async () => {
    const limitTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-limit-test-'));
    const child = spawn(
        process.execPath,
        [
            '-e',
            `
            const { createApp } = require('./server');
            const app = createApp();
            const s = app.listen(0, '127.0.0.1', () => {
                console.log(JSON.stringify({ port: s.address().port }));
            });
            process.on('SIGTERM', () => s.close(() => process.exit(0)));
            `
        ],
        {
            env: {
                ...process.env,
                MAX_FILE_SIZE_MB: '1',
                TMP_DIR: limitTmpDir
            },
            stdio: ['ignore', 'pipe', 'pipe']
        }
    );

    try {
        const port = await new Promise((resolve, reject) => {
            let out = '';
            child.stdout.on('data', (chunk) => {
                out += chunk.toString();
                const line = out.split('\n').find((l) => l.trim().startsWith('{'));
                if (line) {
                    resolve(JSON.parse(line).port);
                }
            });
            child.on('error', reject);
            child.on('exit', (code) => reject(new Error(`Subprocess exited early with ${code}`)));
        });

        const bigPayload = Buffer.concat([
            Buffer.from('%PDF-1.4\n'),
            Buffer.alloc(1.5 * 1024 * 1024, 'A')
        ]);

        const res = await fetch(`http://127.0.0.1:${port}/api/compress`, {
            method: 'POST',
            body: makePdfFormData(bigPayload, 'big.pdf', 'application/pdf')
        });

        assert.equal(res.status, 413);
        const text = await res.text();
        assert.match(text, /too large/i);
    } finally {
        child.kill('SIGTERM');
        await new Promise((resolve) => child.on('exit', resolve));
        await fs.promises.rm(limitTmpDir, { recursive: true, force: true });
    }
});

test('purgeStaleTempFiles deletes only files older than maxAgeMs', async () => {
    const sweepDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-sweep-test-'));
    try {
        const oldFile = path.join(sweepDir, 'old.pdf');
        const newFile = path.join(sweepDir, 'new.pdf');

        await fs.promises.writeFile(oldFile, 'old');
        await fs.promises.writeFile(newFile, 'new');

        const oldTime = new Date(Date.now() - 60_000);
        await fs.promises.utimes(oldFile, oldTime, oldTime);

        await purgeStaleTempFiles(10_000, sweepDir);

        const entries = await fs.promises.readdir(sweepDir);
        assert.deepEqual(entries, ['new.pdf']);
    } finally {
        await fs.promises.rm(sweepDir, { recursive: true, force: true });
    }
});
