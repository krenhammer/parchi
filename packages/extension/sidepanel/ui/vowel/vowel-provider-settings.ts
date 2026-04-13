/**
 * Vowel Provider Settings UI
 *
 * Manages the vowel provider card in Settings > Providers > API Keys.
 * Simple configuration with single API key/App ID field and optional base URL.
 *
 * @module vowel-provider-settings
 */

import { SidePanelUI } from '../core/panel-ui.js';
import type { VowelProviderConfig } from './vowel-client.js';
import { refreshVowelConfig } from './vowel-composer-integration.js';
import { loadVowelConfig, saveVowelConfig } from './vowel-state.js';

const sidePanelProto = SidePanelUI.prototype as SidePanelUI & Record<string, unknown>;

/**
 * Track if listeners have been initialized
 */
let listenersInitialized = false;

/**
 * Get the current vowel configuration status for display
 */
async function getVowelStatus(): Promise<string> {
  const config = await loadVowelConfig();
  if (!config.apiKey) return 'Not configured';
  return 'Configured';
}

/**
 * Update the vowel card status display
 */
async function updateVowelCardStatus(): Promise<void> {
  const card = document.getElementById('vowelProviderCard');
  if (!card) return;

  const statusEl = card.querySelector('.provider-meta');
  if (statusEl) {
    statusEl.textContent = await getVowelStatus();
  }

  // Update card appearance based on config state
  const config = await loadVowelConfig();
  if (config.apiKey) {
    card.classList.remove('dim');
    card.classList.add('connected');
  } else {
    card.classList.add('dim');
    card.classList.remove('connected');
  }
}

/**
 * Open the vowel provider editor
 */
async function openVowelEditor(): Promise<void> {
  const editor = document.getElementById('vowelProviderEditor');
  const card = document.getElementById('vowelProviderCard');
  if (!editor) return;

  // Load current values
  const config = await loadVowelConfig();
  const apiKeyInput = document.getElementById('vowelApiKey') as HTMLInputElement | null;
  const baseUrlInput = document.getElementById('vowelBaseUrl') as HTMLInputElement | null;

  if (apiKeyInput) apiKeyInput.value = config.apiKey || '';
  if (baseUrlInput) baseUrlInput.value = config.baseUrl || '';

  // Show editor, hide card
  editor.classList.remove('hidden');
  if (card) card.classList.add('hidden');
}

/**
 * Close the vowel provider editor
 */
function closeVowelEditor(): void {
  const editor = document.getElementById('vowelProviderEditor');
  const card = document.getElementById('vowelProviderCard');

  editor?.classList.add('hidden');
  if (card) {
    card.classList.remove('hidden');
    void updateVowelCardStatus();
  }
}

/**
 * Save vowel provider configuration
 */
async function saveVowelProvider(): Promise<void> {
  const apiKeyInput = document.getElementById('vowelApiKey') as HTMLInputElement | null;
  const baseUrlInput = document.getElementById('vowelBaseUrl') as HTMLInputElement | null;

  const apiKey = apiKeyInput?.value?.trim() || '';
  const baseUrl = baseUrlInput?.value?.trim() || '';

  const config: VowelProviderConfig = {
    apiKey,
    baseUrl,
  };

  await saveVowelConfig(config);
  console.log('[VowelSettings] Provider config saved');

  // Refresh the composer integration
  void refreshVowelConfig();

  // Close editor and update UI
  closeVowelEditor();
}

/**
 * Initialize vowel provider settings UI
 *
 * Should be called when the Providers tab is shown.
 *
 * @returns boolean indicating if initialization was successful
 */
export function initVowelProviderSettings(): boolean {
  // Update card status
  void updateVowelCardStatus();

  // Only set up listeners once
  if (listenersInitialized) {
    return true;
  }

  // Card click handler (open editor)
  const card = document.getElementById('vowelProviderCard');
  card?.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (target.closest('[data-action="configure"]') || target.closest('.provider-row')) {
      void openVowelEditor();
    }
  });

  // Editor buttons
  const saveBtn = document.getElementById('vowelProviderSaveBtn');
  const cancelBtn = document.getElementById('vowelProviderCancelBtn');

  saveBtn?.addEventListener('click', () => {
    void saveVowelProvider();
  });

  cancelBtn?.addEventListener('click', () => {
    closeVowelEditor();
  });

  listenersInitialized = true;
  console.log('[VowelSettings] Provider settings UI initialized');
  return true;
}

/**
 * Refresh vowel provider settings UI
 */
export async function refreshVowelProviderSettings(): Promise<void> {
  await updateVowelCardStatus();
}

/**
 * Clean up vowel provider settings
 */
export function cleanupVowelProviderSettings(): void {
  // Listeners remain for the session
  console.log('[VowelSettings] Provider settings cleaned up');
}

// Add methods to SidePanelUI prototype
declare module '../core/panel-ui.js' {
  interface SidePanelUI {
    initVowelProviderSettings(): boolean;
    refreshVowelProviderSettings(): Promise<void>;
    cleanupVowelProviderSettings(): void;
  }
}

sidePanelProto.initVowelProviderSettings = initVowelProviderSettings;
sidePanelProto.refreshVowelProviderSettings = refreshVowelProviderSettings;
sidePanelProto.cleanupVowelProviderSettings = cleanupVowelProviderSettings;
