const { CLI_TIMEOUT_MS } = require('../config');
const { runCli } = require('../utils/cliRunner');
const { cleanupFiles } = require('../utils/fileCleanup');

const ALLOWED_QUALITIES = ['screen', 'ebook', 'printer'];

exports.compressPdf = async (req, res) => {
    if (!req.file) {
        return res.status(400).send('No file received.');
    }

    const inputPath = req.file.path;
    const outputPath = `${inputPath}_compressed.pdf`;
    const gsQuality = ALLOWED_QUALITIES.includes(req.body.quality) ? req.body.quality : 'ebook';

    const gsArgs = [
        '-sDEVICE=pdfwrite',
        '-dSAFER',
        '-dCompatibilityLevel=1.4',
        `-dPDFSETTINGS=/${gsQuality}`,
        '-dNOPAUSE',
        '-dQUIET',
        '-dBATCH',
        `-sOutputFile=${outputPath}`,
        inputPath
    ];

    const abortController = new AbortController();
    const onClose = () => {
        if (!res.writableEnded) {
            abortController.abort();
        }
    };
    res.on('close', onClose);

    try {
        await runCli('gs', gsArgs, {
            timeoutMs: CLI_TIMEOUT_MS,
            signal: abortController.signal
        });

        res.off('close', onClose);

        if (res.headersSent || res.writableEnded) {
            await cleanupFiles([inputPath, outputPath]);
            return;
        }

        res.download(outputPath, 'Compressed_File.pdf', () => {
            cleanupFiles([inputPath, outputPath]);
        });
    } catch (error) {
        res.off('close', onClose);
        await cleanupFiles([inputPath, outputPath]);

        if (res.headersSent || res.writableEnded || error.aborted) {
            return;
        }

        if (error.timedOut) {
            return res.status(504).send('Compression timed out.');
        }

        console.error('Ghostscript error:', error.stderr || error.message);
        return res.status(500).send('Error during compression.');
    }
};
