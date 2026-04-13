/**
 * Vowel Composer Integration
 *
 * Integrates the vowel voice button into the composer UI.
 * Handles button state updates, click events, and keyboard shortcuts.
 *
 * @module vowel-composer-integration
 */

import { SidePanelUI } from '../core/panel-ui.js';
import { createVowelClient, getVowel, setSendMessageCallback, setVowelInstance } from './vowel-client.js';
import {
  getVowelButtonLabel,
  getVowelUIState,
  initVowelStateTracking,
  loadVowelConfig,
  subscribeToVowelState,
  toggleVowelSession,
} from './vowel-state.js';

const sidePanelProto = SidePanelUI.prototype as SidePanelUI & Record<string, unknown>;

/**
 * Unsubscribe function for state listener
 */
let unsubscribeFromState: (() => void) | null = null;
let pendingMicrophonePermission: Promise<void> | null = null;
const MICROPHONE_PERMISSION_SETUP_PATH = 'sidepanel/microphone-permission.html';

/**
 * Initialize vowel integration for the composer
 *
 * This should be called once when the panel UI is initialized.
 *
 * @returns boolean indicating if vowel UI was initialized
 */
export async function initVowelComposerIntegration(): Promise<boolean> {
  const vowelButton = document.getElementById('vowelToggleBtn') as HTMLButtonElement | null;

  if (!vowelButton) {
    console.warn('[VowelComposer] Button not found in DOM');
    return false;
  }

  const config = await loadVowelConfig();
  if (!config.apiKey) {
    console.log('[VowelComposer] No API key configured - hiding button');
    vowelButton.classList.add('hidden');
    return false;
  }

  try {
    // Create vowel client
    const vowel = createVowelClient({
      apiKey: config.apiKey,
      baseUrl: config.baseUrl,
    });

    setVowelInstance(vowel);

    // Initialize state tracking
    initVowelStateTracking();

    // Set up send message callback
    setSendMessageCallback(async (message: string) => {
      await sendVowelMessageToChat(message);
    });

    // Wire up the button and get the live DOM reference
    const liveButton = setupVowelButton(vowelButton);

    // Subscribe to state changes — must use the live reference, not the original
    unsubscribeFromState = subscribeToVowelState((state) => {
      updateVowelButtonState(liveButton, state);
    });

    // Set up keyboard shortcut
    setupKeyboardShortcut();

    console.log('[VowelComposer] Integration initialized successfully');
    return true;
  } catch (error) {
    console.error('[VowelComposer] Failed to initialize:', error);
    vowelButton.classList.add('hidden');
    return false;
  }
}

/**
 * Set up the vowel button click handler
 *
 * @param button - The vowel toggle button element
 */
function setupVowelButton(button: HTMLButtonElement): HTMLButtonElement {
  // Remove any existing listeners by cloning
  const newButton = button.cloneNode(true) as HTMLButtonElement;
  button.parentNode?.replaceChild(newButton, button);

  // Add click handler (must be user gesture for microphone)
  newButton.addEventListener('click', async () => {
    try {
      await toggleVowelSessionWithMicrophonePermission();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to toggle voice session';
      console.error('[VowelComposer] Toggle error:', error);
      showVowelError(message);
    }
  });

  return newButton;
}

/**
 * Update the vowel button appearance based on state
 *
 * @param button - The vowel button element
 * @param state - Current vowel UI state
 */
function updateVowelButtonState(button: HTMLButtonElement, state: ReturnType<typeof getVowelUIState>): void {
  // Remove all state classes
  button.classList.remove(
    'idle',
    'connecting',
    'listening',
    'thinking',
    'tool-executing',
    'speaking',
    'active',
    'error',
  );

  // Add appropriate state class
  if (state.error) {
    button.classList.add('error');
  } else if (state.isConnecting) {
    button.classList.add('connecting');
  } else if (state.isUserSpeaking) {
    button.classList.add('listening');
  } else if (state.isAISpeaking) {
    button.classList.add('speaking');
  } else if (state.isToolExecuting) {
    button.classList.add('tool-executing');
  } else if (state.isAIThinking) {
    button.classList.add('thinking');
  } else if (state.isConnected) {
    button.classList.add('active');
  } else {
    button.classList.add('idle');
  }

  // Update ARIA label for accessibility
  button.setAttribute('aria-label', getVowelButtonLabel(state));

  // Update title with keyboard shortcut
  const shortcutHint = 'Ctrl+Shift+V';
  if (state.isConnected) {
    button.title = `Stop voice session (${shortcutHint})`;
  } else {
    button.title = `Start voice session (${shortcutHint})`;
  }
}

/**
 * Send a vowel message to the chat interface
 *
 * @param message - The message to send
 */
async function sendVowelMessageToChat(message: string): Promise<void> {
  // Get the side panel UI instance
  const sidePanel = (window as unknown as { sidePanelUI?: SidePanelUI }).sidePanelUI;

  if (!sidePanel) {
    throw new Error('Side panel UI not available');
  }

  // Set the message in the input field
  if (sidePanel.elements.userInput) {
    sidePanel.elements.userInput.value = message;
  }

  // Call the existing send message flow
  // eslint-disable-next-line @typescript-eslint/no-unsafe-call
  await (sidePanel.sendMessage as () => Promise<void>)();
}

/**
 * Show an error message for vowel (could be a toast, banner, etc.)
 *
 * @param message - Error message to display
 */
function showVowelError(message: string): void {
  // Use the side panel's status update if available
  const sidePanel = (window as unknown as { sidePanelUI?: SidePanelUI }).sidePanelUI;

  if (sidePanel?.updateStatus) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    (sidePanel.updateStatus as (msg: string, type: string) => void)(`Voice: ${message}`, 'error');
  } else {
    console.error('[VowelComposer] Error:', message);
  }
}

/**
 * Set up keyboard shortcut for vowel toggle
 *
 * Shortcut: Ctrl+Shift+V (Cmd+Shift+V on Mac)
 */
function setupKeyboardShortcut(): void {
  document.addEventListener('keydown', (event: KeyboardEvent) => {
    // Check for Ctrl+Shift+V or Cmd+Shift+V
    const isShortcut = (event.ctrlKey || event.metaKey) && event.shiftKey && event.key === 'V';

    if (!isShortcut) return;

    // Prevent default to avoid any browser conflicts
    event.preventDefault();

    // Trigger vowel toggle
    void (async () => {
      try {
        await toggleVowelSessionWithMicrophonePermission();
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Keyboard shortcut failed';
        showVowelError(message);
      }
    })();
  });
}

async function toggleVowelSessionWithMicrophonePermission(): Promise<void> {
  const state = getVowelUIState();

  if (!state.isConnected) {
    await ensureMicrophonePermission();
  }

  await toggleVowelSession();
}

async function ensureMicrophonePermission(): Promise<void> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone capture is not available in this extension context.');
  }

  const permissionState = await queryMicrophonePermission();

  if (permissionState === 'granted') {
    return;
  }

  if (permissionState === 'denied') {
    if (shouldUseTopLevelMicrophonePermissionPage()) {
      pendingMicrophonePermission ??= requestMicrophonePermissionFromSetupPage().finally(() => {
        pendingMicrophonePermission = null;
      });

      await pendingMicrophonePermission;
      return;
    }

    throw new Error(
      'Microphone access is blocked for Parchi. Allow microphone access in your browser settings, then try again.',
    );
  }

  if (shouldUseTopLevelMicrophonePermissionPage()) {
    pendingMicrophonePermission ??= requestMicrophonePermissionFromSetupPage().finally(() => {
      pendingMicrophonePermission = null;
    });

    await pendingMicrophonePermission;
    return;
  }

  pendingMicrophonePermission ??= showMicrophonePermissionModal().finally(() => {
    pendingMicrophonePermission = null;
  });

  await pendingMicrophonePermission;
}

async function queryMicrophonePermission(): Promise<PermissionState | null> {
  if (!navigator.permissions?.query) {
    return null;
  }

  try {
    const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    return status.state;
  } catch {
    return null;
  }
}

function shouldUseTopLevelMicrophonePermissionPage(): boolean {
  return typeof chrome !== 'undefined' && !!chrome.runtime?.getURL && !navigator.userAgent.includes('Firefox');
}

function requestMicrophonePermissionFromSetupPage(): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.runtime?.getURL || !chrome.tabs?.create) {
    return showMicrophonePermissionModal();
  }

  const setupUrl = chrome.runtime.getURL(MICROPHONE_PERMISSION_SETUP_PATH);

  return new Promise<void>((resolve, reject) => {
    let setupTabId: number | undefined;
    const timeoutId = window.setTimeout(() => {
      cleanup();
      reject(new Error('Microphone permission timed out. Try again and allow microphone access in the setup tab.'));
    }, 120_000);

    const cleanup = () => {
      window.clearTimeout(timeoutId);
      chrome.runtime.onMessage.removeListener(onMessage);
      if (chrome.tabs?.onRemoved) {
        chrome.tabs.onRemoved.removeListener(onRemoved);
      }
    };

    const onMessage = (message: { type?: string }) => {
      if (message?.type !== 'vowel:microphone-permission-granted') {
        return;
      }

      cleanup();
      resolve();
    };

    const onRemoved = (tabId: number) => {
      if (setupTabId !== undefined && tabId === setupTabId) {
        cleanup();
        reject(new Error('Microphone permission is required to start a voice session.'));
      }
    };

    chrome.runtime.onMessage.addListener(onMessage);

    void chrome.tabs
      .create({ url: setupUrl, active: true })
      .then((tab) => {
        setupTabId = tab.id;
        if (chrome.tabs?.onRemoved) {
          chrome.tabs.onRemoved.addListener(onRemoved);
        }
      })
      .catch((error) => {
        cleanup();
        reject(error instanceof Error ? error : new Error('Unable to open microphone permission setup.'));
      });
  });
}

function showMicrophonePermissionModal(): Promise<void> {
  const modal = getOrCreateMicrophonePermissionModal();
  const allowButton = modal.querySelector<HTMLButtonElement>('[data-vowel-microphone-allow]');
  const cancelButton = modal.querySelector<HTMLButtonElement>('[data-vowel-microphone-cancel]');
  const backdrop = modal.querySelector<HTMLElement>('[data-vowel-microphone-backdrop]');

  if (!allowButton || !cancelButton || !backdrop) {
    return Promise.reject(new Error('Microphone permission controls are unavailable.'));
  }

  modal.classList.remove('hidden');
  allowButton.focus();

  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      allowButton.removeEventListener('click', onAllow);
      cancelButton.removeEventListener('click', onCancel);
      backdrop.removeEventListener('click', onCancel);
      modal.classList.add('hidden');
    };

    const onCancel = () => {
      cleanup();
      reject(new Error('Microphone permission is required to start a voice session.'));
    };

    const onAllow = () => {
      void (async () => {
        allowButton.disabled = true;
        allowButton.textContent = 'Checking...';

        try {
          await probeMicrophoneAccess();
          cleanup();
          resolve();
        } catch (error) {
          cleanup();
          reject(createMicrophonePermissionError(error));
        } finally {
          allowButton.disabled = false;
          allowButton.textContent = 'Allow microphone';
        }
      })();
    };

    allowButton.addEventListener('click', onAllow);
    cancelButton.addEventListener('click', onCancel);
    backdrop.addEventListener('click', onCancel);
  });
}

function getOrCreateMicrophonePermissionModal(): HTMLElement {
  const existing = document.getElementById('vowelMicrophonePermissionModal');
  if (existing) {
    return existing;
  }

  const modal = document.createElement('div');
  modal.id = 'vowelMicrophonePermissionModal';
  modal.className = 'modal vowel-permission-modal hidden';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'vowelMicrophonePermissionTitle');
  modal.innerHTML = `
    <div class="modal-backdrop" data-vowel-microphone-backdrop></div>
    <div class="modal-content vowel-permission-content">
      <div class="modal-header">
        <div class="modal-title-block">
          <div class="modal-title-row">
            <span id="vowelMicrophonePermissionTitle" class="modal-title">Use voice with Parchi</span>
          </div>
          <div class="modal-subtitle">Parchi needs microphone access before starting a voice session.</div>
        </div>
      </div>
      <div class="vowel-permission-body">
        Audio is used while voice is active. Your browser will ask you to allow microphone access for this extension.
      </div>
      <div class="vowel-permission-actions">
        <button type="button" class="btn btn-secondary" data-vowel-microphone-cancel>Not now</button>
        <button type="button" class="btn btn-primary" data-vowel-microphone-allow>Allow microphone</button>
      </div>
    </div>
  `;

  const modalRoot = document.getElementById('modalRoot') ?? document.body;
  modalRoot.appendChild(modal);
  return modal;
}

async function probeMicrophoneAccess(): Promise<void> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  stream.getTracks().forEach((track) => track.stop());
}

function createMicrophonePermissionError(error: unknown): Error {
  if (!(error instanceof DOMException)) {
    return error instanceof Error ? error : new Error('Unable to check microphone access.');
  }

  if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
    return new Error('Microphone access was not allowed. Allow microphone access for Parchi, then try again.');
  }

  if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
    return new Error('No microphone was found. Connect a microphone, then try again.');
  }

  if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
    return new Error('The browser could not read from the microphone. Close other apps using it, then try again.');
  }

  return new Error(`Unable to access the microphone: ${error.message}`);
}

/**
 * Refresh vowel configuration (call when settings change)
 *
 * This re-initializes vowel with the new configuration.
 *
 * @returns Promise resolving to boolean indicating success
 */
export async function refreshVowelConfig(): Promise<boolean> {
  // Clean up existing state
  cleanupVowelComposer();

  // Re-initialize
  return await initVowelComposerIntegration();
}

/**
 * Clean up vowel composer integration
 *
 * Removes event listeners and resets state.
 */
export function cleanupVowelComposer(): void {
  if (unsubscribeFromState) {
    unsubscribeFromState();
    unsubscribeFromState = null;
  }

  const vowel = getVowel();
  if (vowel) {
    // Stop any active session
    try {
      void vowel.stopSession();
    } catch {
      // Ignore errors during cleanup
    }
  }

  setVowelInstance(null);
  console.log('[VowelComposer] Cleaned up');
}

/**
 * Check if vowel is currently active
 *
 * @returns boolean indicating if vowel is connected
 */
export function isVowelActive(): boolean {
  const vowel = getVowel();
  return vowel?.state?.isConnected ?? false;
}

/**
 * Get the current vowel status for display
 *
 * @returns Human-readable status string
 */
export function getVowelStatusText(): string {
  const state = getVowelUIState();

  if (state.error) return `Error: ${state.error}`;
  if (state.isConnecting) return 'Connecting...';
  if (state.isUserSpeaking) return 'Listening...';
  if (state.isAISpeaking) return 'Speaking...';
  if (state.isToolExecuting) return 'Running action...';
  if (state.isAIThinking) return 'Thinking...';
  if (state.isConnected) return 'Voice active';
  return 'Voice idle';
}

// Add init method to SidePanelUI prototype for initialization
declare module '../core/panel-ui.js' {
  interface SidePanelUI {
    initVowelComposer(): Promise<boolean>;
    cleanupVowelComposer(): void;
  }
}

sidePanelProto.initVowelComposer = initVowelComposerIntegration;
sidePanelProto.cleanupVowelComposer = cleanupVowelComposer;
