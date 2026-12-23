const { runCli } = require('../utils/cliRunner');

let cachedCapabilities = null;

function parseTesseractLanguages(output) {
    const languages = new Set();
    const lines = String(output || '').split(/\r?\n/);

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.includes(' ') || line.includes(':')) {
            continue;
        }
        if (!/^[a-zA-Z0-9_-]+$/.test(line)) {
            continue;
        }
        if (line.toLowerCase() === 'osd') {
            continue;
        }
        languages.add(line);
    }

    return Array.from(languages).sort((a, b) => a.localeCompare(b));
}

async function detectCapabilities({ runner = runCli, forceRefresh = false } = {}) {
    const useCache = runner === runCli;
    if (useCache && !forceRefresh && cachedCapabilities) {
        return cachedCapabilities;
    }

    let result;
    try {
        await runner('ocrmypdf', ['--version'], { timeoutMs: 5000 });
        const langOutput = await runner('tesseract', ['--list-langs'], { timeoutMs: 5000 });
        const languages = parseTesseractLanguages(`${langOutput.stdout || ''}\n${langOutput.stderr || ''}`);
        result = {
            ocr: {
                enabled: languages.length > 0,
                languages
            }
        };
    } catch {
        result = {
            ocr: {
                enabled: false,
                languages: []
            }
        };
    }

    if (useCache) {
        cachedCapabilities = result;
    }

    return result;
}

function resetCapabilitiesCache() {
    cachedCapabilities = null;
}

module.exports = {
    detectCapabilities,
    parseTesseractLanguages,
    resetCapabilitiesCache
};
