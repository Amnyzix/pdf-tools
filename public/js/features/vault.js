import { downloadBlob, ensurePdfFilename, formatBytes, renderChainBar } from '../core/utils.js';
import { showToast } from '../core/toast.js';

export function initVault() {
    const lockForm = document.getElementById('lockCard');
    const lockInput = document.getElementById('lockInput');
    const lockInputLabel = document.getElementById('lockInputLabel');
    const lockPassword = document.getElementById('lockPassword');
    const lockPasswordConfirm = document.getElementById('lockPasswordConfirm');
    const lockOutputName = document.getElementById('lockOutputName');
    const btnLockAction = document.getElementById('btnLockAction');
    const lockResultBar = document.getElementById('lockResultBar');

    const unlockForm = document.getElementById('unlockCard');
    const unlockInput = document.getElementById('unlockInput');
    const unlockInputLabel = document.getElementById('unlockInputLabel');
    const unlockPassword = document.getElementById('unlockPassword');
    const unlockOutputName = document.getElementById('unlockOutputName');
    const btnUnlockAction = document.getElementById('btnUnlockAction');
    const unlockResultBar = document.getElementById('unlockResultBar');

    const updateLabel = (input, label, outInput, prefix) => {
        if (input.files && input.files.length > 0) {
            const file = input.files[0];
            label.textContent = file.name;
            if (outInput) outInput.value = `${prefix}${file.name}`;
        } else {
            label.textContent = 'No file selected';
        }
    };

    lockInput.addEventListener('change', () => {
        lockResultBar.classList.add('hidden');
        updateLabel(lockInput, lockInputLabel, lockOutputName, 'Locked_');
    });

    unlockInput.addEventListener('change', () => {
        unlockResultBar.classList.add('hidden');
        updateLabel(unlockInput, unlockInputLabel, unlockOutputName, 'Unlocked_');
    });

    document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const target = document.getElementById(btn.dataset.togglePassword);
            if (!target) return;
            const reveal = target.type === 'password';
            target.type = reveal ? 'text' : 'password';
            btn.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
            btn.textContent = '';
            const icon = document.createElement('i');
            icon.setAttribute('data-lucide', reveal ? 'eye-off' : 'eye');
            icon.className = 'w-4 h-4';
            btn.appendChild(icon);
            lucide.createIcons();
        });
    });

    function setButtonState(button, iconName, text, disabled, spin = false) {
        button.textContent = '';
        const icon = document.createElement('i');
        icon.setAttribute('data-lucide', iconName);
        icon.className = spin ? 'w-5 h-5 animate-spin' : 'w-5 h-5';
        button.appendChild(icon);
        button.appendChild(document.createTextNode(` ${text}`));
        button.disabled = disabled;
        lucide.createIcons();
    }

    lockForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        if (lockInput.files.length === 0) {
            return showToast('Please choose a PDF file to lock.', 'warning');
        }
        if (!lockPassword.value) {
            return showToast('Please enter a password.', 'warning');
        }
        if (lockPassword.value !== lockPasswordConfirm.value) {
            return showToast('Passwords do not match.', 'error');
        }

        try {
            setButtonState(btnLockAction, 'loader-2', 'Locking...', true, true);

            const file = lockInput.files[0];
            const outputName = ensurePdfFilename(lockOutputName.value, `Locked_${file.name}`);
            const formData = new FormData();
            formData.append('pdf', file);
            formData.append('password', lockPassword.value);

            const response = await fetch('/api/encrypt', { method: 'POST', body: formData });
            if (!response.ok) {
                const errorText = (await response.text()).trim();
                throw new Error(errorText || 'Server error.');
            }

            const lockedBlob = await response.blob();
            downloadBlob(lockedBlob, outputName);
            showToast(`Encrypted PDF saved as ${outputName}.`, 'success');

            lockPassword.value = '';
            lockPasswordConfirm.value = '';
            lockPassword.type = 'password';
            lockPasswordConfirm.type = 'password';

            renderChainBar(lockResultBar, lockedBlob, outputName, {
                excludeView: 'vault',
                summaryText: `Locked with AES-256 (${formatBytes(lockedBlob.size)})`,
                summaryTone: 'success',
                onReset: () => {
                    lockInput.value = '';
                    lockOutputName.value = '';
                    lockResultBar.classList.add('hidden');
                    updateLabel(lockInput, lockInputLabel);
                }
            });
        } catch (err) {
            showToast(err.message || 'Error while locking the file.', 'error');
        } finally {
            setButtonState(btnLockAction, 'shield', 'Lock and Download', false);
        }
    });

    unlockForm.addEventListener('submit', async (e) => {
        e.preventDefault();

        if (unlockInput.files.length === 0 || !unlockPassword.value) {
            return showToast('Please choose a file and enter its password.', 'warning');
        }

        try {
            setButtonState(btnUnlockAction, 'loader-2', 'Unlocking...', true, true);

            const file = unlockInput.files[0];
            const outputName = ensurePdfFilename(unlockOutputName.value, `Unlocked_${file.name}`);
            const formData = new FormData();
            formData.append('pdf', file);
            formData.append('password', unlockPassword.value);

            const response = await fetch('/api/decrypt', { method: 'POST', body: formData });
            if (!response.ok) {
                const errorText = (await response.text()).trim();
                const fallback = response.status === 401
                    ? 'The entered password is incorrect.'
                    : 'Error while unlocking on the server.';
                throw new Error(errorText || fallback);
            }

            const unlockedBlob = await response.blob();
            downloadBlob(unlockedBlob, outputName);
            showToast(`Password removed: saved as ${outputName}.`, 'success');

            unlockPassword.value = '';
            unlockPassword.type = 'password';

            renderChainBar(unlockResultBar, unlockedBlob, outputName, {
                excludeView: 'vault',
                summaryText: `Password removed (${formatBytes(unlockedBlob.size)})`,
                summaryTone: 'success',
                onReset: () => {
                    unlockInput.value = '';
                    unlockOutputName.value = '';
                    unlockResultBar.classList.add('hidden');
                    updateLabel(unlockInput, unlockInputLabel);
                }
            });
        } catch (err) {
            showToast(err.message || 'Error while unlocking the file.', 'error');
        } finally {
            setButtonState(btnUnlockAction, 'key', 'Remove password', false);
        }
    });
}
