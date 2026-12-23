const fs = require('fs');
const { CLI_TIMEOUT_MS } = require('../config');
const { runCli } = require('../utils/cliRunner');
const { cleanupFiles } = require('../utils/fileCleanup');

function isValidPassword(password) {
    return (
        typeof password === 'string' &&
        password.length > 0 &&
        !password.includes('\r') &&
        !password.includes('\n') &&
        !password.includes('\0')
    );
}

function sanitizeErrorMessage(text, password) {
    const raw = typeof text === 'string' ? text : String(text || '');
    if (!password) return raw;
    return raw.split(password).join('[REDACTED]');
}

function createAbortOnClose(res) {
    const abortController = new AbortController();
    const onClose = () => {
        if (!res.writableEnded) {
            abortController.abort();
        }
    };
    res.on('close', onClose);
    return { abortController, detach: () => res.off('close', onClose) };
}

async function runQpdfJob(jobPath, jobConfig, abortController) {
    await fs.promises.writeFile(jobPath, JSON.stringify(jobConfig), { mode: 0o600 });
    try {
        await runCli('qpdf', [`--job-json-file=${jobPath}`], {
            timeoutMs: CLI_TIMEOUT_MS,
            signal: abortController.signal
        });
    } finally {
        await cleanupFiles([jobPath]);
    }
}

exports.encryptPdf = async (req, res) => {
    const password = req.body.password;
    if (!req.file || !isValidPassword(password)) {
        if (req.file) await cleanupFiles([req.file.path]);
        return res.status(400).send('File or valid password missing.');
    }

    const inputPath = req.file.path;
    const outputPath = `${inputPath}_locked.pdf`;
    const jobPath = `${inputPath}_job.json`;

    const jobConfig = {
        inputFile: inputPath,
        outputFile: outputPath,
        warningExit0: '',
        encrypt: {
            userPassword: password,
            ownerPassword: password,
            '256bit': {}
        }
    };

    const { abortController, detach } = createAbortOnClose(res);

    try {
        await runQpdfJob(jobPath, jobConfig, abortController);
        detach();

        if (res.headersSent || res.writableEnded) {
            await cleanupFiles([inputPath, outputPath]);
            return;
        }

        res.download(outputPath, 'Locked_File.pdf', () => {
            cleanupFiles([inputPath, outputPath]);
        });
    } catch (error) {
        detach();
        await cleanupFiles([inputPath, outputPath, jobPath]);

        if (res.headersSent || res.writableEnded || error.aborted) {
            return;
        }

        if (error.timedOut) {
            return res.status(504).send('Encryption timed out.');
        }

        console.error('QPDF encrypt error:', sanitizeErrorMessage(error.stderr || error.message, password));
        return res.status(500).send('Error while locking the file.');
    }
};

exports.decryptPdf = async (req, res) => {
    const password = req.body.password;
    if (!req.file || !isValidPassword(password)) {
        if (req.file) await cleanupFiles([req.file.path]);
        return res.status(400).send('File or valid password missing.');
    }

    const inputPath = req.file.path;
    const outputPath = `${inputPath}_unlocked.pdf`;
    const jobPath = `${inputPath}_job.json`;

    const jobConfig = {
        inputFile: inputPath,
        outputFile: outputPath,
        password,
        decrypt: '',
        warningExit0: ''
    };

    const { abortController, detach } = createAbortOnClose(res);

    try {
        await runQpdfJob(jobPath, jobConfig, abortController);
        detach();

        if (res.headersSent || res.writableEnded) {
            await cleanupFiles([inputPath, outputPath]);
            return;
        }

        res.download(outputPath, 'Unlocked_File.pdf', () => {
            cleanupFiles([inputPath, outputPath]);
        });
    } catch (error) {
        detach();
        await cleanupFiles([inputPath, outputPath, jobPath]);

        if (res.headersSent || res.writableEnded || error.aborted) {
            return;
        }

        if (error.timedOut) {
            return res.status(504).send('Decryption timed out.');
        }

        if (error.stderr && /invalid password/i.test(error.stderr)) {
            return res.status(401).send('Incorrect password.');
        }

        console.error('QPDF decrypt error:', sanitizeErrorMessage(error.stderr || error.message, password));
        return res.status(500).send('Error while unlocking the file.');
    }
};
