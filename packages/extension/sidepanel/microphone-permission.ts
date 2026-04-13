const allowButton = document.getElementById('allowBtn') as HTMLButtonElement | null;
const closeButton = document.getElementById('closeBtn') as HTMLButtonElement | null;
const statusElement = document.getElementById('status');

function setStatus(message: string, type: 'info' | 'error' = 'info'): void {
  if (!statusElement) {
    return;
  }

  statusElement.textContent = message;
  statusElement.classList.toggle('error', type === 'error');
}

function notifyPermissionGranted(): void {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
    return;
  }

  chrome.runtime.sendMessage({ type: 'vowel:microphone-permission-granted' }).catch(() => {});
}

function describeMicrophoneError(error: unknown): string {
  if (!(error instanceof DOMException)) {
    return error instanceof Error ? error.message : 'Unable to check microphone access.';
  }

  if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
    return 'Microphone access was not allowed. Allow microphone access for Parchi, then try again.';
  }

  if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
    return 'No microphone was found. Connect a microphone, then try again.';
  }

  if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
    return 'The browser could not read from the microphone. Close other apps using it, then try again.';
  }

  return `Unable to access the microphone: ${error.message}`;
}

async function requestMicrophoneAccess(): Promise<void> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone capture is not available in this extension context.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  stream.getTracks().forEach((track) => track.stop());
}

allowButton?.addEventListener('click', () => {
  void (async () => {
    if (!allowButton) {
      return;
    }

    allowButton.disabled = true;
    allowButton.textContent = 'Checking...';
    setStatus('Waiting for microphone access...');

    try {
      await requestMicrophoneAccess();
      notifyPermissionGranted();
      setStatus('Microphone access is ready. Returning to Parchi...');
      window.setTimeout(() => window.close(), 700);
    } catch (error) {
      setStatus(describeMicrophoneError(error), 'error');
      allowButton.disabled = false;
      allowButton.textContent = 'Allow microphone';
    }
  })();
});

closeButton?.addEventListener('click', () => window.close());
