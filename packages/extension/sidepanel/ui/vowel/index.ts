/**
 * Vowel Integration Module
 *
 * Main entry point for vowel.to voice assistant integration.
 * Exports all vowel-related functionality for use in the sidepanel.
 *
 * @module vowel
 */

// Core client and state management
export {
  createVowelClient,
  getVowel,
  setVowelInstance,
  initVowelFromStorage,
  testVowelConnection,
  setSendMessageCallback,
  setGetAppStateCallback,
  notifyVowel,
  type VowelClientOptions,
  type VowelProviderConfig,
  DEFAULT_VOWEL_CONFIG,
} from './vowel-client.js';

// State management
export {
  getVowelUIState,
  subscribeToVowelState,
  getVowelButtonLabel,
  toggleVowelSession,
  initVowelStateTracking,
  resetVowelState,
  isVowelEnabled,
  loadVowelConfig,
  saveVowelConfig,
  cleanupVowelState,
  type VowelUIState,
  DEFAULT_VOWEL_UI_STATE,
} from './vowel-state.js';

// Composer integration
export {
  initVowelComposerIntegration,
  refreshVowelConfig,
  cleanupVowelComposer,
  isVowelActive,
  getVowelStatusText,
} from './vowel-composer-integration.js';

// Provider settings UI
export {
  initVowelProviderSettings,
  refreshVowelProviderSettings,
  cleanupVowelProviderSettings,
} from './vowel-provider-settings.js';
