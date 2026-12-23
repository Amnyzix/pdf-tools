const { spawn } = require('child_process');
const { CLI_TIMEOUT_MS, CLI_MAX_BUFFER_BYTES } = require('../config');

function appendWithCap(current, chunk, maxBuffer) {
    if (Buffer.byteLength(current, 'utf8') >= maxBuffer) {
        return current;
    }
    const text = chunk.toString('utf8');
    const remaining = maxBuffer - Buffer.byteLength(current, 'utf8');
    if (Buffer.byteLength(text, 'utf8') <= remaining) {
        return current + text;
    }
    return current + text.slice(0, remaining);
}

function runCli(
    command,
    args,
    { stdinData, timeoutMs = CLI_TIMEOUT_MS, maxBuffer = CLI_MAX_BUFFER_BYTES, signal } = {}
) {
    return new Promise((resolve, reject) => {
        const child = spawn(command, args, {
            stdio: ['pipe', 'pipe', 'pipe']
        });

        let stdout = '';
        let stderr = '';
        let timedOut = false;
        let aborted = false;
        let settled = false;
        let forceKillTimer = null;

        const terminateChild = () => {
            if (child.killed || child.exitCode !== null) return;
            try {
                child.kill('SIGTERM');
            } catch {
                // Process may have already exited
            }
            if (!forceKillTimer) {
                forceKillTimer = setTimeout(() => {
                    if (child.exitCode === null) {
                        try {
                            child.kill('SIGKILL');
                        } catch {
                            // Ignore race on exit
                        }
                    }
                }, 2000);
                forceKillTimer.unref();
            }
        };

        const timeoutTimer = setTimeout(() => {
            timedOut = true;
            terminateChild();
        }, timeoutMs);
        timeoutTimer.unref();

        const onAbort = () => {
            aborted = true;
            terminateChild();
        };

        if (signal) {
            if (signal.aborted) {
                onAbort();
            } else {
                signal.addEventListener('abort', onAbort, { once: true });
            }
        }

        const cleanupListeners = () => {
            clearTimeout(timeoutTimer);
            if (forceKillTimer) {
                clearTimeout(forceKillTimer);
                forceKillTimer = null;
            }
            if (signal) {
                signal.removeEventListener('abort', onAbort);
            }
        };

        child.stdin.on('error', () => {});

        if (stdinData !== undefined) {
            child.stdin.write(stdinData);
        }
        child.stdin.end();

        child.stdout.on('data', (chunk) => {
            stdout = appendWithCap(stdout, chunk, maxBuffer);
        });

        child.stderr.on('data', (chunk) => {
            stderr = appendWithCap(stderr, chunk, maxBuffer);
        });

        child.on('error', (err) => {
            if (settled) return;
            settled = true;
            cleanupListeners();
            err.stdout = stdout;
            err.stderr = stderr;
            err.timedOut = timedOut;
            err.aborted = aborted;
            reject(err);
        });

        child.on('close', (code, termSignal) => {
            if (settled) return;
            settled = true;
            cleanupListeners();

            if (code === 0 && !timedOut && !aborted) {
                return resolve({ stdout, stderr });
            }

            const err = new Error(
                timedOut
                    ? `${command} timed out after ${timeoutMs}ms`
                    : aborted
                        ? `${command} was aborted`
                        : `${command} exited with code ${code}${termSignal ? ` (signal ${termSignal})` : ''}`
            );
            err.code = code;
            err.signal = termSignal;
            err.stdout = stdout;
            err.stderr = stderr;
            err.timedOut = timedOut;
            err.aborted = aborted;
            reject(err);
        });
    });
}

module.exports = { runCli };
