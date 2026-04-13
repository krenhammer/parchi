/**
 * Vowel State Management Module
 *
 * Manages vowel UI state, provides subscription system for state changes,
 * and handles session toggle functionality.
 *
 * @module vowel-state
 */

import { DEFAULT_VOWEL_CONFIG, type VowelProviderConfig, getVowel } from './vowel-client.js';

export { type VowelProviderConfig, DEFAULT_VOWEL_CONFIG };

/**
 * UI state for vowel (derived from vowel's internal state)
 */
export interface VowelUIState {
  /** Whether vowel is connected to the server */
  isConnected: boolean;
  /** Whether the user is currently speaking */
  isUserSpeaking: boolean;
  /** Whether the AI is currently speaking (delivering audio) */
  isAISpeaking: boolean;
  /** Whether the AI is thinking/processing (tool calls, waiting for first response) */
  isAIThinking: boolean;
  /** Whether a tool is actively executing */
  isToolExecuting: boolean;
  /** Whether vowel is in the process of connecting */
  isConnecting: boolean;
  /** Error message if connection failed */
  error?: string;
}

/**
 * Default idle state
 */
export const DEFAULT_VOWEL_UI_STATE: VowelUIState = {
  isConnected: false,
  isUserSpeaking: false,
  isAISpeaking: false,
  isAIThinking: false,
  isToolExecuting: false,
  isConnecting: false,
};

// Internal state
let currentState: VowelUIState = { ...DEFAULT_VOWEL_UI_STATE };
const stateListeners: ((state: VowelUIState) => void)[] = [];
let isInitialized = false;

/**
 * Get the current vowel UI state
 * @returns Current state snapshot
 */
export function getVowelUIState(): VowelUIState {
  return { ...currentState };
}

/**
 * Notify all subscribers of state change
 * @param state - New state to broadcast
 */
function notifyStateChange(state: VowelUIState): void {
  currentState = state;
  for (const listener of stateListeners) {
    try {
      listener(state);
    } catch (error) {
      console.error('[VowelState] Error in state listener:', error);
    }
  }
}

/**
 * Subscribe to vowel state changes
 *
 * @param listener - Callback function that receives state updates
 * @returns Unsubscribe function to remove the listener
 *
 * @example
 * ```typescript
 * const unsubscribe = subscribeToVowelState((state) => {
 *   console.log('Vowel state:', state);
 * });
 *
 * // Later: unsubscribe();
 * ```
 */
export function subscribeToVowelState(listener: (state: VowelUIState) => void): () => void {
  stateListeners.push(listener);

  // Immediately notify with current state
  listener(getVowelUIState());

  // Return unsubscribe function
  return () => {
    const index = stateListeners.indexOf(listener);
    if (index > -1) {
      stateListeners.splice(index, 1);
    }
  };
}

/**
 * Get a human-readable label for the vowel button based on state
 *
 * @param state - Current vowel UI state
 * @returns Accessible label for the button
 */
export function getVowelButtonLabel(state: VowelUIState): string {
  if (state.error) {
    return `Voice error: ${state.error}. Click to retry.`;
  }
  if (state.isConnecting) {
    return 'Connecting...';
  }
  if (state.isUserSpeaking) {
    return 'Listening...';
  }
  if (state.isAISpeaking) {
    return 'Speaking...';
  }
  if (state.isToolExecuting) {
    return 'Running action...';
  }
  if (state.isAIThinking) {
    return 'Thinking...';
  }
  if (state.isConnected) {
    return 'Voice active';
  }
  return 'Start voice session';
}

/**
 * Toggle the vowel session on/off
 *
 * This must be called from a user gesture context (click handler).
 *
 * @returns Promise that resolves when toggle is complete
 * @throws Error if vowel is not initialized or if toggle fails
 */
export async function toggleVowelSession(): Promise<void> {
  const vowel = getVowel();

  if (!vowel) {
    throw new Error('Vowel is not initialized. Please configure vowel in settings first.');
  }

  // Get current state from vowel
  const state = vowel.state;

  if (state.isConnected) {
    // Stop existing session
    try {
      await vowel.stopSession();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error('[VowelState] Error stopping session:', error);
      notifyStateChange({
        ...DEFAULT_VOWEL_UI_STATE,
        error: errorMessage,
      });
      throw error;
    }
  } else {
    // Start new session
    try {
      notifyStateChange({
        ...getVowelUIState(),
        isConnecting: true,
        error: undefined,
      });

      await vowel.startSession();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error('[VowelState] Error starting session:', error);
      notifyStateChange({
        ...DEFAULT_VOWEL_UI_STATE,
        isConnecting: false,
        isConnected: false,
        error: errorMessage,
      });
      throw error;
    }
  }
}

/**
 * Initialize vowel state tracking by subscribing to vowel's internal state changes
 *
 * This should be called once after the vowel instance is created.
 *
 * @returns boolean indicating if initialization was successful
 */
export function initVowelStateTracking(): boolean {
  if (isInitialized) {
    console.log('[VowelState] Already initialized');
    return true;
  }

  const vowel = getVowel();
  if (!vowel) {
    console.warn('[VowelState] Cannot initialize - vowel instance not found');
    return false;
  }

  try {
    // Subscribe to vowel's internal state changes
    vowel.onStateChange(
      (state: {
        isConnected?: boolean;
        isUserSpeaking?: boolean;
        isAISpeaking?: boolean;
        isAIThinking?: boolean;
        isToolExecuting?: boolean;
        isConnecting?: boolean;
      }) => {
        notifyStateChange({
          isConnected: state.isConnected ?? false,
          isUserSpeaking: state.isUserSpeaking ?? false,
          isAISpeaking: state.isAISpeaking ?? false,
          isAIThinking: state.isAIThinking ?? false,
          isToolExecuting: state.isToolExecuting ?? false,
          isConnecting: state.isConnecting ?? false,
          error: undefined,
        });
      },
    );

    isInitialized = true;
    console.log('[VowelState] State tracking initialized');
    return true;
  } catch (error) {
    console.error('[VowelState] Failed to initialize state tracking:', error);
    return false;
  }
}

/**
 * Reset vowel state to defaults (useful when vowel is disabled or reset)
 */
export function resetVowelState(): void {
  notifyStateChange({ ...DEFAULT_VOWEL_UI_STATE });
  isInitialized = false;
}

/**
 * Check if vowel has a valid API key configured
 *
 * @returns Promise resolving to boolean indicating if vowel has a valid API key
 */
export async function isVowelEnabled(): Promise<boolean> {
  try {
    const result = await chrome.storage.sync.get(['vowelProviderConfig']);
    const config = result.vowelProviderConfig as VowelProviderConfig | undefined;
    return !!config?.apiKey;
  } catch {
    return false;
  }
}

/**
 * Load vowel provider configuration from storage
 *
 * @returns Promise resolving to the stored config or default config
 */
export async function loadVowelConfig(): Promise<VowelProviderConfig> {
  try {
    const result = await chrome.storage.sync.get(['vowelProviderConfig']);
    const config = result.vowelProviderConfig as VowelProviderConfig | undefined;

    if (!config) {
      return {
        apiKey: '',
        baseUrl: '',
      };
    }

    return {
      ...config,
      baseUrl: config.baseUrl || '',
    };
  } catch (error) {
    console.error('[VowelState] Error loading config:', error);
    return {
      apiKey: '',
      baseUrl: '',
    };
  }
}

/**
 * Save vowel provider configuration to storage
 *
 * @param config - Partial config to save (merged with existing)
 */
export async function saveVowelConfig(config: Partial<VowelProviderConfig>): Promise<void> {
  try {
    const existing = await loadVowelConfig();
    const updated: VowelProviderConfig = {
      ...existing,
      ...config,
    };

    await chrome.storage.sync.set({ vowelProviderConfig: updated });
    console.log('[VowelState] Config saved successfully');
  } catch (error) {
    console.error('[VowelState] Error saving config:', error);
    throw new Error('Failed to save vowel configuration');
  }
}

/**
 * Get the number of active state listeners (for debugging)
 * @returns Number of subscribed listeners
 */
export function getStateListenerCount(): number {
  return stateListeners.length;
}

/**
 * Clean up vowel state management
 * Removes all listeners and resets state
 */
export function cleanupVowelState(): void {
  stateListeners.length = 0;
  resetVowelState();
  isInitialized = false;
  console.log('[VowelState] Cleaned up');
}
