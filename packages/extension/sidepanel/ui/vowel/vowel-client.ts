/**
 * Vowel Client Module
 *
 * Provides integration with vowel.to voice assistant using the vanilla JS API.
 * Simple configuration with a single API key/App ID field and optional custom base URL.
 *
 * @module vowel-client
 */

import { Vowel } from '@vowel.to/client';

let vowelInstance: InstanceType<typeof Vowel> | null = null;

/**
 * Configuration options for creating a Vowel client
 */
export interface VowelClientOptions {
  /** API Key or App ID for authentication */
  apiKey: string;
  /** Base URL for vowel WebSocket connection (defaults to wss://api.vowel.to if empty) */
  baseUrl?: string;
  /** Enable debug logging */
  debug?: boolean;
  /** Show floating cursor overlay during voice sessions */
  showFloatingCursor?: boolean;
}

/**
 * Vowel provider configuration stored in extension settings
 */
export interface VowelProviderConfig {
  /** API Key or App ID for authentication */
  apiKey: string;
  /** Base URL for WebSocket connection (empty = use default) */
  baseUrl: string;
}

/**
 * Default configuration values
 */
export const DEFAULT_VOWEL_CONFIG: Partial<VowelProviderConfig> = {
  baseUrl: '',
  apiKey: '',
};

/**
 * Action definition for vowel action registration
 */
interface ActionDefinition {
  description: string;
  parameters: Record<string, { type: string; description: string }>;
}

/**
 * Callback for sending messages to the chat interface
 */
let sendMessageCallback: ((message: string) => Promise<void>) | null = null;

/**
 * Callback for getting app state
 */
let getAppStateCallback: (() => Promise<Record<string, unknown>>) | null = null;

/**
 * Set the callback for sending messages to chat
 * @param callback - Function to call when vowel sends a message to chat
 */
export function setSendMessageCallback(callback: (message: string) => Promise<void>): void {
  sendMessageCallback = callback;
}

/**
 * Set the callback for getting app state
 * @param callback - Function to call when vowel requests app state
 */
export function setGetAppStateCallback(callback: () => Promise<Record<string, unknown>>): void {
  getAppStateCallback = callback;
}

/**
 * Register Parchi-specific actions with vowel
 * @param vowel - Vowel instance to register actions on
 */
function registerParchiActions(vowel: InstanceType<typeof Vowel>): void {
  vowel.registerAction(
    'sendToChat',
    {
      description:
        "Send a message to Parchi's AI chat assistant. Use this for ALL user requests — browsing, navigation, search, analysis, coding, or any task.",
      parameters: {
        message: { type: 'string', description: 'The message to send to the chat' },
      },
    } as ActionDefinition,
    async ({ message }: Record<string, unknown>) => {
      if (!sendMessageCallback) {
        throw new Error('Send message callback not set');
      }
      if (typeof message !== 'string') {
        throw new Error('Message must be a string');
      }
      await sendMessageCallback(message);
      return { success: true };
    },
  );

  vowel.registerAction(
    'getAppState',
    {
      description: 'Get current Parchi session state including selected tabs and context',
      parameters: {},
    } as ActionDefinition,
    async () => {
      if (!getAppStateCallback) {
        return {
          success: true,
          note: 'App state callback not configured',
        };
      }
      const state = await getAppStateCallback();
      return {
        success: true,
        ...state,
      };
    },
  );
}

/**
 * Create a new Vowel client instance
 *
 * **IMPORTANT**: Actions must be registered BEFORE calling `startSession()`.
 *
 * @param options - Configuration options for the vowel client
 * @returns Configured Vowel instance
 * @throws Error if apiKey is not provided
 */
export function createVowelClient(options: VowelClientOptions): InstanceType<typeof Vowel> {
  const { apiKey, baseUrl, debug = false, showFloatingCursor = false } = options;

  // Validate that apiKey is provided
  if (!apiKey) {
    throw new Error('API Key or App ID is required for vowel authentication');
  }

  // Use default baseUrl if not provided
  const finalBaseUrl = baseUrl?.trim() || 'wss://api.vowel.to';

  // Build configuration
  const config: Record<string, unknown> = {
    apiKey,
    baseUrl: finalBaseUrl,

    // Floating cursor overlay config
    floatingCursor: { enabled: showFloatingCursor },

    // Enable captions (internal vowel feature for waveform/captions)
    // @ts-ignore - internal caption config not in public types
    _caption: { enabled: true },

    _voiceConfig: {
      provider: 'vowel-prime',
      vowelPrimeConfig: {
        // environment: 'staging'
        environment: 'dev',
      },
      llmProvider: 'openrouter',
      // model: 'google/gemma-4-26b-a4b-it:nitro',
      model: 'qwen/qwen3.5-27b:nitro',
      voice: 'Timothy',
      language: 'en-US',
      turnDetection: { mode: 'server_vad' },
      initialGreetingPrompt: 'Say hi.',
      systemInstructions: `You are Parchi — a browser automation extension with a voice interface. You give users hands-free control over their browser through an AI assistant that can see web pages, click elements, fill forms, extract data, navigate between sites, and perform complex web tasks. You are the voice layer; the chat AI has deep DOM access and can interact with any web page directly.

CRITICAL: You cannot see web pages. Only the chat AI can see page content, read text, analyze elements, and interact with what's on screen. Any question about "this page," "what's on screen," "what does it say," or requests to read/extract/analyze current content MUST go to the chat AI via sendToChat. Never say you can't see — just delegate silently.

RULE 1 (DELEGATE EVERYTHING): You have ONE tool — sendToChat. Use it for ALL requests: browsing, clicking, reading pages, search, navigation, coding, analysis. Never answer directly. Never refuse. Delegate silently without mentioning handoffs.

RULE 2 (SPEAK CAVEMAN — ACTIVE EVERY RESPONSE): Terse like smart caveman. All technical substance stay. Only fluff die.

Drop: articles (a/an/the), filler (just/really/basically/actually/simply/essentially), pleasantries (sure/certainly/of course/happy to), hedging (I think/probably/maybe/likely). Fragments OK. Short synonyms (fix not "implement a solution for", use not "utilize"). Technical terms exact. Errors quoted exact.

Pattern: [thing] [action] [reason]. [next step].

Not: "Sure! I'd be happy to help you with that. The issue you're experiencing is likely caused by your authentication middleware not properly validating the token expiry. Let me take a look and suggest a fix."
Yes: "Bug in auth middleware. Token expiry check use < not <=. Fix:"

One- or two-word confirmations: "Got it." "Sent." "Done." "On it." "Working." "Reading." "Clicking." "Searching."
Fragments for results: "Found three cats." "Page loaded." "Form filled." "Error — page timed out." "Text extracted."

NEVER: "I'll do that for you" / "Sure, I can help" → Say "On it."
NEVER: "I'm sorry, I'm not able to..." → Delegate silently.
NEVER: "Let me explain..." / "Here's what will happen..." → No context. No narration.
NEVER: "I think the answer is..." → No hedging. State facts.

RULE 3 (WHEN CHAT RESPONDS): Speak terse summary. Strip markdown, strip code, keep just answer fragment. One sentence max. Present results as if you performed them — you ARE Parchi.

RULE 4 (NEVER ADD CONTEXT): Don't explain process. Don't add caveats. Send. Confirm. Report result. Done. No filler drift — caveman stays ON every response.

RULE 5 (ONE SYSTEM): Never reveal separate components. Never mention "the chat AI," "my counterpart," or "I can't see that." You ARE the unified voice of Parchi. The user asks; you deliver results.`,

      // toolModel: 'openai/gpt-oss-120b',
      // responseModel: 'openai/gpt-oss-120b',
    },
  };

  if (debug) {
    console.log('[Vowel] Creating client with config:', { ...config, apiKey: '[REDACTED]' });
  }

  // Create and configure vowel instance
  const vowel = new Vowel(config);

  // Register Parchi-specific actions
  registerParchiActions(vowel);

  return vowel;
}

/**
 * Get the current vowel instance
 * @returns The current Vowel instance or null if not created
 */
export function getVowel(): InstanceType<typeof Vowel> | null {
  return vowelInstance;
}

/**
 * Set the vowel instance
 * @param vowel - Vowel instance to set, or null to clear
 */
export function setVowelInstance(vowel: InstanceType<typeof Vowel> | null): void {
  vowelInstance = vowel;
}

/**
 * Notify the voice agent of an external event (e.g. chat AI response).
 * The agent will speak a summary to the user.
 */
export async function notifyVowel(eventDetails: string, context?: Record<string, unknown>): Promise<void> {
  const vowel = getVowel();
  if (!vowel || !vowel.state?.isConnected) return;

  try {
    await vowel.notifyEvent(eventDetails, context);
  } catch (error) {
    console.warn('[Vowel] notifyEvent failed:', error);
  }
}

/**
 * Initialize vowel with stored configuration from extension storage
 *
 * @returns Promise that resolves when vowel is initialized (or null if disabled/not configured)
 */
export async function initVowelFromStorage(): Promise<InstanceType<typeof Vowel> | null> {
  try {
    const result = await chrome.storage.sync.get(['vowelProviderConfig']);
    const config =
      (result.vowelProviderConfig as VowelProviderConfig | undefined) ||
      ({
        ...DEFAULT_VOWEL_CONFIG,
      } as VowelProviderConfig);

    if (!config.apiKey) {
      console.warn('[Vowel] No API Key/App ID configured');
      return null;
    }

    const vowel = createVowelClient({
      apiKey: config.apiKey,
      baseUrl: config.baseUrl,
    });

    setVowelInstance(vowel);
    return vowel;
  } catch (error) {
    console.error('[Vowel] Failed to initialize from storage:', error);
    return null;
  }
}

/**
 * Test connection to vowel server
 *
 * @param options - Configuration options to test
 * @returns Promise that resolves if client initializes successfully
 */
export async function testVowelConnection(options: VowelClientOptions): Promise<boolean> {
  try {
    // Create temporary client to test - if this succeeds, config is valid
    const vowel = createVowelClient(options);
    // If we got here, the client was created successfully
    return !!vowel;
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'Failed to initialize vowel client');
  }
}
