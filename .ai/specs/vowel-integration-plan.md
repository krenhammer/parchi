# vowel.to Integration Plan for Parchi

> **Status**: Draft v1.0 - Ready for review  
> **Date**: 2026-04-13  
> **Skill Reviewed**: vowel-vanilla, vowel-webcomponent, vowel-react

---

## Executive Summary

Add real-time conversational voice using `@vowel.to/client` vanilla JS API. Since Parchi uses vanilla TypeScript (not React), we use the **module import pattern** with imperative session control. vowel handles the waveform visualization and captions internally; Parchi provides the toggle button integrated into the existing composer UI.

---

## Critical Design Decisions (from Skill Review)

| Aspect | Decision | Rationale |
|--------|----------|-----------|
| **Integration Pattern** | Vanilla JS module import | Parchi is vanilla TypeScript, not React |
| **vowel Package** | Button-linked local version | Has improvements not yet published to npm |
| **Voice Button** | Custom button (right of send) with speaking person icon | No default vowel UI; positioned next to send button; uses `FaUserFriends` or similar icon |
| **Waveform/Captions** | Handled by vowel internally | Enable via `_caption: { enabled: true }` config |
| **Session Control** | Imperative API | `vowel.startSession()` / `vowel.stopSession()` from user gesture |
| **State Updates** | `vowel.onStateChange()` | Drive Parchi's button UI from vowel state |
| **Automation** | Enabled via adapter | `createDirectAdapters({ enableAutomation: true })` |
| **Provider Config** | App ID OR API Key + Base URL | Supports both vowel.to SaaS and self-hosted instances |

---

## Phase 1: Prerequisites & Manifest Updates

### 1.1 Extension Manifest Changes

Update `packages/extension/manifest.json`:

```json
{
  "permissions": [
    "sidePanel",
    "activeTab",
    "scripting",
    "tabs",
    "tabGroups",
    "debugger",
    "identity",
    "storage",
    "declarativeNetRequest",
    "microphone"
  ],
  "host_permissions": [
    "<all_urls>",
    "https://*.convex.cloud/*",
    "https://*.convex.site/*",
    "https://*.vowel.to/*"
  ],
  "content_security_policy": {
    "extension_pages": "script-src 'self'; object-src 'self'; connect-src 'self' wss://*.vowel.to https://*.vowel.to"
  }
}
```

### 1.2 Package Installation

Use the **button-linked version** of the vowel package (local package with improvements not yet published to npm):

```bash
# Link local vowel package (located outside the repo)
bun link /path/to/vowel/client/packages/button-link-version

# Or if using relative path from workspace root
bun add file:../../vowel/client/packages/button-link-version

# Also install VAD dependency
bun add @ricky0123/vad-web
```

**Note**: The button-linked version provides enhanced session control APIs needed for the custom button integration. Do NOT use the npm-published version until these changes are upstreamed.

### 1.3 Configuration Setup

Add to extension settings schema:
- `vowel.appId`: vowel application ID
- `vowel.apiKey`: vowel API key (alternative to appId for direct auth)
- `vowel.baseUrl`: Base URL for self-hosted vowel instances (optional, defaults to `wss://api.vowel.to`)
- `vowel.enabled`: User preference toggle (default: false)

Store credentials securely using extension storage API.

**Authentication Options** (mutually exclusive):
1. **App ID Mode**: Provide `appId` for standard vowel.to authentication
2. **API Key Mode**: Provide `apiKey` for direct authentication (self-hosted or enterprise)

If both are provided, `apiKey` takes precedence.

---

## Phase 2: Core vowel Integration Layer

### 2.1 Create vowel Client Module

**File**: `packages/extension/sidepanel/ui/vowel/vowel-client.ts`

```typescript
import { Vowel, createDirectAdapters } from '@vowel.to/client';

let vowelInstance: Vowel | null = null;

export function createVowelClient(appId: string): Vowel {
  const { navigationAdapter, automationAdapter } = createDirectAdapters({
    navigate: (path) => {
      // Bridge to Parchi's tab navigation system
      navigateToPath(path);
    },
    getCurrentPath: () => getActiveTabUrl(),
    routes: [
      { path: '/', description: 'Home page' },
      { path: '/search', description: 'Search results' },
      // Add other routes as needed
    ],
    enableAutomation: true, // Enable for browser tool integration
  });

  const vowel = new Vowel({
    appId,
    navigationAdapter,
    automationAdapter,
    
    // Enable captions (internal vowel feature)
    // @ts-ignore - internal caption config
    _caption: { enabled: true },
    
    voiceConfig: {
      provider: 'vowel-prime',
      vowelPrimeConfig: { environment: 'production' },
      llmProvider: 'groq',
      model: 'openai/gpt-oss-120b',
      voice: 'Timothy',
      language: 'en-US',
      initialGreetingPrompt: `Welcome to Parchi. I'm your voice assistant for browser automation. You can ask me to navigate, search, click elements, or send messages to the AI chat. How can I help you?`
    },
  });

  registerParchiActions(vowel);
  return vowel;
}

export function getVowel(): Vowel | null {
  return vowelInstance;
}

export function setVowelInstance(vowel: Vowel | null): void {
  vowelInstance = vowel;
}
```

### 2.2 Custom Actions for Parchi

**CRITICAL**: All actions must be registered **BEFORE** `startSession()` is called.

```typescript
function registerParchiActions(vowel: Vowel) {
  // Action: Send message to Parchi chat
  vowel.registerAction(
    'sendToChat',
    {
      description: 'Send a message to the Parchi AI chat interface',
      parameters: {
        message: { type: 'string', description: 'The message to send to the chat' },
      },
    },
    async ({ message }) => {
      // Call existing Parchi message flow
      await sendVowelMessage(message);
      return { success: true };
    }
  );

  // Action: Get current app state for context
  vowel.registerAction(
    'getAppState',
    {
      description: 'Get current Parchi session state including selected tabs and context',
      parameters: {},
    },
    async () => {
      return {
        success: true,
        sessionId: getCurrentSessionId(),
        selectedTabs: getSelectedTabs(),
        currentUrl: getActiveTabUrl(),
      };
    }
  );

  // Action: Execute browser tool
  vowel.registerAction(
    'runBrowserTool',
    {
      description: 'Execute a browser automation tool',
      parameters: {
        toolName: { type: 'string', description: 'Name of the tool (click, type, scroll, etc.)' },
        params: { type: 'object', description: 'Tool parameters' },
      },
    },
    async ({ toolName, params }) => {
      const result = await executeTool(toolName, params);
      return { success: true, result };
    }
  );
}
```

### 2.3 vowel State Management

**File**: `packages/extension/sidepanel/ui/vowel/vowel-state.ts`

```typescript
import { getVowel } from './vowel-client';

export interface VowelUIState {
  isConnected: boolean;
  isUserSpeaking: boolean;
  isAISpeaking: boolean;
  isConnecting: boolean;
}

let stateListeners: ((state: VowelUIState) => void)[] = [];

export function subscribeToVowelState(listener: (state: VowelUIState) => void): () => void {
  stateListeners.push(listener);
  return () => {
    stateListeners = stateListeners.filter(l => l !== listener);
  };
}

export function notifyStateChange(state: VowelUIState): void {
  stateListeners.forEach(listener => listener(state));
}

export async function toggleVowelSession(): Promise<void> {
  const vowel = getVowel();
  if (!vowel) return;

  if (vowel.state.isConnected) {
    await vowel.stopSession();
  } else {
    await vowel.startSession(); // Must be from user gesture
  }
}

export function initVowelStateTracking(): void {
  const vowel = getVowel();
  if (!vowel) return;

  vowel.onStateChange((state) => {
    notifyStateChange({
      isConnected: state.isConnected,
      isUserSpeaking: state.isUserSpeaking,
      isAISpeaking: state.isAISpeaking,
      isConnecting: state.isConnecting,
    });
  });
}
```

---

## Phase 3: UI Integration (Custom Mic Button)

### 3.1 Composer Enhancement - Custom Vowel Button

**Design**: Custom vowel button positioned to the **right of the send button** in the main chat composer. Uses a **speaking person icon** from React Icons (e.g., `FaUserFriends`, `BsFillPeopleFill`, or similar) to signify voice interaction.

**Key Requirements**:
- **Custom button**: Do NOT use default vowel UI components
- **Position**: To the right of the send button in the composer toolbar
- **Icon**: Speaking person icon (voice/chat metaphor)
- **Function**: Starts and controls the vowel session (toggle on/off)
- **Visual states**: Reflects connection status (idle, connecting, listening, speaking, active)

**Modify**: `packages/extension/sidepanel/ui/core/event-handlers/composer.ts`

```typescript
import { toggleVowelSession, subscribeToVowelState } from '../vowel/vowel-state';
import { FaUserFriends } from 'react-icons/fa'; // or BsFillPeopleFill from react-icons/bs

export function initVowelComposerIntegration(): void {
  const vowelButton = document.getElementById('vowel-toggle') as HTMLButtonElement;
  if (!vowelButton) return;

  // Wire click handler (user gesture required for microphone)
  vowelButton.addEventListener('click', async () => {
    await toggleVowelSession();
  });

  // Update button appearance based on vowel state
  subscribeToVowelState((state) => {
    vowelButton.classList.remove('idle', 'connecting', 'listening', 'speaking', 'active');
    
    if (state.isConnecting) {
      vowelButton.classList.add('connecting');
    } else if (state.isUserSpeaking) {
      vowelButton.classList.add('listening');
    } else if (state.isAISpeaking) {
      vowelButton.classList.add('speaking');
    } else if (state.isConnected) {
      vowelButton.classList.add('active');
    } else {
      vowelButton.classList.add('idle');
    }

    // Update aria-label for accessibility
    vowelButton.setAttribute('aria-label', getVowelButtonLabel(state));
  });
}

function getVowelButtonLabel(state: VowelUIState): string {
  if (state.isConnecting) return 'Connecting voice session...';
  if (state.isUserSpeaking) return 'Listening - speak now';
  if (state.isAISpeaking) return 'Assistant speaking';
  if (state.isConnected) return 'Voice session active - click to stop';
  return 'Start voice session';
}
```

### 3.2 Template Updates

**Modify**: `sidepanel/templates/main.html` (or relevant composer template)

Add vowel button to the RIGHT of the send button in the composer toolbar:

```html
<div id="composer" class="composer">
  <!-- Existing composer elements -->
  <textarea id="user-input" placeholder="Ask Parchi to do something..."></textarea>
  
  <div class="composer-actions">
    <!-- Send button comes first -->
    <button id="send-message" class="send-button">Send</button>
    
    <!-- Vowel button positioned to the right of send -->
    <button 
      id="vowel-toggle" 
      class="vowel-voice-button idle" 
      title="Voice assistant (Ctrl+Shift+V)"
      aria-label="Start voice session"
    >
      <!-- Speaking person icon (voice/chat metaphor) -->
      <svg class="vowel-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <!-- Person silhouette with speech indicator -->
        <circle cx="12" cy="8" r="3" />
        <path d="M12 11v2" />
        <path d="M12 14c-3 0-5.5 2-6 5h12c-.5-3-3-5-6-5z" />
        <!-- Sound wave indicator -->
        <path d="M16 7c1.5 1 2 2.5 2 4s-.5 3-2 4" />
        <path d="M19 5c2 2 3 4.5 3 7s-1 5-3 7" />
      </svg>
      <span class="vowel-status-indicator"></span>
    </button>
  </div>
</div>
```

**Note**: The button uses a custom SVG icon representing a speaking person. Alternative: use React Icons component (FaUserFriends or BsFillPeopleFill) if the project supports React Icons in templates.

### 3.3 CSS Styling

**File**: `sidepanel/styles/vowel.css`

```css
/* vowel Voice Button - Speaking Person Icon */
.vowel-voice-button {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 1px solid var(--border-color);
  background: var(--bg-secondary);
  cursor: pointer;
  transition: all 0.2s ease;
  position: relative;
  margin-left: 8px; /* Space between send button and vowel button */
}

.vowel-voice-button:hover {
  background: var(--bg-tertiary);
}

.vowel-voice-button svg {
  width: 20px;
  height: 20px;
  color: var(--text-secondary);
}

/* State: Idle */
.vowel-voice-button.idle svg {
  color: var(--text-secondary);
}

/* State: Connecting */
.vowel-voice-button.connecting {
  border-color: var(--warning-color);
  animation: vowel-pulse 1.5s infinite;
}

.vowel-voice-button.connecting svg {
  color: var(--warning-color);
}

/* State: Listening (user speaking) */
.vowel-voice-button.listening {
  border-color: var(--success-color);
  background: rgba(var(--success-rgb), 0.1);
}

.vowel-voice-button.listening svg {
  color: var(--success-color);
}

/* State: Speaking (AI responding) */
.vowel-voice-button.speaking {
  border-color: var(--primary-color);
  background: rgba(var(--primary-rgb), 0.1);
}

.vowel-voice-button.speaking svg {
  color: var(--primary-color);
}

/* State: Active (connected, waiting) */
.vowel-voice-button.active {
  border-color: var(--primary-color);
}

.vowel-voice-button.active svg {
  color: var(--primary-color);
}

@keyframes vowel-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}

/* Status indicator dot */
.vowel-status-indicator {
  position: absolute;
  bottom: 2px;
  right: 2px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--success-color);
  display: none;
}

.vowel-voice-button.active .vowel-status-indicator,
.vowel-voice-button.listening .vowel-status-indicator,
.vowel-voice-button.speaking .vowel-status-indicator {
  display: block;
}
```

---

## Phase 4: Provider Configuration UI

### 4.1 Vowel Provider Settings Tab

Add a **"Vowel Provider"** section to the existing Providers tab in settings:

**File**: `packages/extension/sidepanel/ui/settings/providers-tab.ts` (or equivalent)

**UI Layout**:
```
┌─────────────────────────────────────────┐
│  Vowel Provider Configuration           │
├─────────────────────────────────────────┤
│                                         │
│  Authentication Mode                    │
│  ○ App ID Mode    ○ API Key Mode        │
│                                         │
│  ─────────────────────────────────────  │
│                                         │
│  App ID (if App ID Mode selected)       │
│  [________________________]             │
│                                         │
│  ─────────────────────────────────────  │
│                                         │
│  API Key (if API Key Mode selected)     │
│  [________________________]             │
│                                         │
│  ─────────────────────────────────────  │
│                                         │
│  Base URL (optional)                    │
│  [wss://api.vowel.to________]           │
│  For self-hosted vowel instances        │
│                                         │
│  ─────────────────────────────────────  │
│                                         │
│  [Enable vowel]  [Test Connection]      │
│                                         │
└─────────────────────────────────────────┘
```

**TypeScript Implementation**:

```typescript
// packages/extension/sidepanel/ui/settings/vowel-provider-config.ts

export interface VowelProviderConfig {
  authMode: 'appId' | 'apiKey';
  appId?: string;
  apiKey?: string;
  baseUrl: string; // defaults to 'wss://api.vowel.to'
  enabled: boolean;
}

export function initVowelProviderSettings(): void {
  const container = document.getElementById('vowel-provider-settings');
  if (!container) return;

  // Load saved config
  const config = loadVowelConfig();

  // Render auth mode toggle
  const authModeGroup = container.querySelector('[name="vowel-auth-mode"]');
  authModeGroup?.addEventListener('change', (e) => {
    const mode = (e.target as HTMLInputElement).value as 'appId' | 'apiKey';
    toggleAuthFields(mode);
    updateVowelConfig({ authMode: mode });
  });

  // App ID field
  const appIdInput = container.querySelector('#vowel-app-id') as HTMLInputElement;
  appIdInput?.addEventListener('blur', () => {
    if (appIdInput.value) {
      updateVowelConfig({ appId: appIdInput.value, apiKey: undefined });
    }
  });

  // API Key field (masked)
  const apiKeyInput = container.querySelector('#vowel-api-key') as HTMLInputElement;
  apiKeyInput?.addEventListener('blur', () => {
    if (apiKeyInput.value) {
      updateVowelConfig({ apiKey: apiKeyInput.value, appId: undefined });
    }
  });

  // Base URL field
  const baseUrlInput = container.querySelector('#vowel-base-url') as HTMLInputElement;
  baseUrlInput.value = config.baseUrl || 'wss://api.vowel.to';
  baseUrlInput?.addEventListener('blur', () => {
    updateVowelConfig({ baseUrl: baseUrlInput.value || 'wss://api.vowel.to' });
  });

  // Test connection button
  const testBtn = container.querySelector('#vowel-test-connection');
  testBtn?.addEventListener('click', testVowelConnection);

  // Enable toggle
  const enableToggle = container.querySelector('#vowel-enabled') as HTMLInputElement;
  enableToggle.checked = config.enabled;
  enableToggle?.addEventListener('change', () => {
    updateVowelConfig({ enabled: enableToggle.checked });
  });
}

function toggleAuthFields(mode: 'appId' | 'apiKey'): void {
  const appIdGroup = document.getElementById('vowel-app-id-group');
  const apiKeyGroup = document.getElementById('vowel-api-key-group');
  
  if (mode === 'appId') {
    appIdGroup?.classList.remove('disabled');
    apiKeyGroup?.classList.add('disabled');
  } else {
    appIdGroup?.classList.add('disabled');
    apiKeyGroup?.classList.remove('disabled');
  }
}

async function testVowelConnection(): Promise<void> {
  const config = loadVowelConfig();
  
  try {
    // Create temporary client to test connection
    const testClient = createVowelClient({
      appId: config.authMode === 'appId' ? config.appId : undefined,
      apiKey: config.authMode === 'apiKey' ? config.apiKey : undefined,
      baseUrl: config.baseUrl,
      // Don't start session, just test auth handshake
    });
    
    // Attempt a lightweight connection test
    await testClient.testConnection();
    
    showNotification('Vowel connection successful', 'success');
  } catch (error) {
    showNotification(`Connection failed: ${error.message}`, 'error');
  }
}
```

**Template Snippet** (for providers tab):

```html
<section id="vowel-provider-settings" class="provider-section">
  <h3>Vowel Voice Provider</h3>
  <p class="provider-description">
    Configure voice assistant integration using vowel.to
  </p>
  
  <div class="form-group">
    <label>Authentication Mode</label>
    <div class="radio-group" name="vowel-auth-mode">
      <label>
        <input type="radio" name="vowel-auth-mode" value="appId" checked>
        App ID
      </label>
      <label>
        <input type="radio" name="vowel-auth-mode" value="apiKey">
        API Key
      </label>
    </div>
  </div>
  
  <div id="vowel-app-id-group" class="form-group">
    <label for="vowel-app-id">App ID</label>
    <input type="text" id="vowel-app-id" placeholder="e.g., app_xxxxxxxxxxxx">
    <span class="help-text">Your vowel.to application identifier</span>
  </div>
  
  <div id="vowel-api-key-group" class="form-group disabled">
    <label for="vowel-api-key">API Key</label>
    <input type="password" id="vowel-api-key" placeholder="sk-xxxxxxxxxxxx">
    <span class="help-text">For self-hosted or enterprise instances</span>
  </div>
  
  <div class="form-group">
    <label for="vowel-base-url">Base URL</label>
    <input type="text" id="vowel-base-url" placeholder="wss://api.vowel.to" value="wss://api.vowel.to">
    <span class="help-text">WebSocket endpoint for self-hosted instances</span>
  </div>
  
  <div class="form-actions">
    <label class="toggle">
      <input type="checkbox" id="vowel-enabled">
      Enable vowel voice assistant
    </label>
    <button id="vowel-test-connection" class="secondary">Test Connection</button>
  </div>
</section>
```

### 4.2 Client Configuration Updates

**Update** `vowel-client.ts` to support both auth modes:

```typescript
import { Vowel, createDirectAdapters } from '@vowel.to/client';

interface VowelClientOptions {
  appId?: string;
  apiKey?: string;
  baseUrl?: string;
}

export function createVowelClient(options: VowelClientOptions): Vowel {
  const { appId, apiKey, baseUrl = 'wss://api.vowel.to' } = options;
  
  // Validate that at least one auth method is provided
  if (!appId && !apiKey) {
    throw new Error('Either appId or apiKey must be provided');
  }

  const { navigationAdapter, automationAdapter } = createDirectAdapters({
    navigate: (path) => navigateToPath(path),
    getCurrentPath: () => getActiveTabUrl(),
    routes: [/* ... */],
    enableAutomation: true,
  });

  const vowel = new Vowel({
    // Use apiKey if provided, otherwise fall back to appId
    ...(apiKey ? { apiKey } : { appId }),
    baseUrl,
    navigationAdapter,
    automationAdapter,
    _caption: { enabled: true },
    voiceConfig: {
      provider: 'vowel-prime',
      vowelPrimeConfig: { environment: 'production' },
      llmProvider: 'groq',
      model: 'openai/gpt-oss-120b',
      voice: 'Timothy',
      language: 'en-US',
      initialGreetingPrompt: `Welcome to Parchi. I'm your voice assistant for browser automation. You can ask me to navigate, search, click elements, or send messages to the AI chat. How can I help you?`
    },
  });

  registerParchiActions(vowel);
  return vowel;
}
```

---

## Phase 5: Integration with Chat System

### 4.1 Message Flow Bridging

**Modify**: `packages/extension/sidepanel/ui/chat/chat-messaging.ts`

```typescript
export async function sendVowelMessage(message: string): Promise<void> {
  // Bypass the input field and directly use existing send logic
  const sidePanel = getSidePanelUI();
  
  // Set the message as if user typed it
  sidePanel.elements.userInput.value = message;
  
  // Call existing send flow
  await sidePanel.sendMessage();
}
```

### 4.2 Sub-Agent Pattern

vowel acts as **orchestrator/controller** for Parchi's chat:

1. **User speaks to vowel**
2. **vowel calls `sendToChat` action** → Sends transcript to Parchi
3. **Parchi's existing LLM pipeline processes** → Generates response
4. **Response returned to vowel** → vowel speaks via TTS

This pattern (per skill) allows vowel to control Parchi's chat programmatically.

### 4.3 Context Preservation

- vowel messages appear in `displayHistory` via standard `sendMessage()` flow
- Session continuity maintained (same `sessionId`)
- Tool permissions respected through existing pipeline
- `contextHistory` updated normally

---

## Phase 5: Browser Automation Integration

### 5.1 Navigation Adapter

```typescript
const { navigationAdapter, automationAdapter } = createDirectAdapters({
  navigate: async (path) => {
    // Handle different path types
    if (path.startsWith('http')) {
      // External URL - open in new tab
      await chrome.tabs.create({ url: path });
    } else {
      // Internal route - use existing Parchi navigation
      await navigateToInternalRoute(path);
    }
  },
  getCurrentPath: () => {
    const activeTab = getActiveTabSync();
    return activeTab?.url || '/';
  },
  routes: [
    { path: '/', description: 'Home page' },
    { path: '/settings', description: 'Settings page' },
    { path: '/history', description: 'Chat history' },
    // Dynamic routes from Parchi's actual routes
  ],
  enableAutomation: true,
});
```

### 5.2 Tool Execution via Actions

Map vowel commands to Parchi's existing browser tools:

| vowel Command | Parchi Tool | Action Handler |
|---------------|-------------|----------------|
| "click the search button" | `browser_click` | `runBrowserTool({ toolName: 'click', params: { selector } })` |
| "type 'hello' in the search box" | `browser_type` | `runBrowserTool({ toolName: 'type', params: { selector, text } })` |
| "scroll down" | `browser_scroll` | `runBrowserTool({ toolName: 'scroll', params: { direction } })` |
| "take a screenshot" | `browser_screenshot` | `runBrowserTool({ toolName: 'screenshot', params: {} })` |

---

## Phase 6: Build & Configuration

### 6.1 esbuild Updates

Verify `scripts/build.mjs` handles:
- `@vowel.to/client` bundling
- `@ricky0123/vad-web` WASM loading
- WebSocket support in extension context

### 6.2 Firefox Compatibility

Update `packages/extension/manifest.firefox.json`:
- Add `microphone` permission
- Update CSP for vowel WebSocket

### 6.3 Version Synchronization

```bash
npm run verify:version-sync
```

---

## Phase 7: Testing Strategy

### 7.1 Unit Tests

- vowel client initialization
- Action registration
- State management

### 7.2 E2E Tests

**File**: `e2e/vowel-integration.spec.ts`

Scenarios:
1. Toggle vowel via mic button
2. Send message via voice (mocked)
3. Execute navigation via voice command
4. Handle microphone permission denial
5. vowel-state sync with UI

### 7.3 Manual Testing Checklist

- [ ] Mic button appears in composer
- [ ] Click starts vowel session (waveform/captions appear)
- [ ] Speaking adds message to chat
- [ ] Assistant responds via Parchi's LLM + vowel TTS
- [ ] "Go to [page]" navigates correctly
- [ ] "Click [element]" executes browser tool
- [ ] Stop button ends session
- [ ] Permission denial shows graceful error

---

## Phase 8: Rollout & Documentation

### 8.1 Feature Flag

Add `vowelEnabled` to config schema (default: false).

### 8.2 Settings Panel

Add vowel section explaining:
- Microphone permission requirements
- How to use voice commands
- Privacy notice (audio processing via vowel.to)
- Enable/disable toggle

### 8.3 Developer Documentation

**File**: `docs/vowel-integration.md`

Topics:
- Imperative API usage (vanilla JS)
- Action registration timing (before `startSession()`)
- Sub-agent pattern for chat control
- State management via `onStateChange()`

---

## Implementation Checklist

### Pre-implementation
- [ ] Review and approve plan
- [ ] Obtain vowel.to App ID
- [ ] Verify esbuild configuration

### Phase 1
- [ ] Update manifest.json with permissions and CSP
- [ ] Update manifest.firefox.json
- [ ] Install button-linked vowel package (local version)
- [ ] Add configuration schema with auth mode (App ID / API Key) + Base URL

### Phase 2
- [ ] Create `vowel-client.ts`
- [ ] Implement `registerParchiActions()`
- [ ] Create `vowel-state.ts`
- [ ] Test client initialization

### Phase 3
- [ ] Add vowel button (speaking person icon) to composer template - position right of send button
- [ ] Implement `initVowelComposerIntegration()` with custom button logic
- [ ] Create `vowel.css` styles for the voice button
- [ ] Test state transitions (idle → connecting → listening → speaking → active)

### Phase 4
- [ ] Implement `sendVowelMessage()`
- [ ] Wire `sendToChat` action
- [ ] Test message flow end-to-end

### Phase 5
- [ ] Configure navigation adapter
- [ ] Implement `runBrowserTool` action
- [ ] Test voice-driven navigation

### Phase 6
- [ ] Verify esbuild bundling
- [ ] Run version sync
- [ ] Test Firefox build

### Phase 7
- [ ] Write E2E tests
- [ ] Execute manual testing checklist
- [ ] Fix any issues

### Phase 4
- [ ] Add Vowel Provider configuration section to Providers tab
- [ ] Implement App ID / API Key authentication toggle
- [ ] Add Base URL field for self-hosted instances
- [ ] Implement Test Connection functionality
- [ ] Persist provider configuration to extension storage

### Phase 9
- [ ] Add settings UI
- [ ] Write user documentation
- [ ] Write developer documentation

### Final
- [ ] Run `npm run check:repo-standards`
- [ ] Final review and merge

---

## Appendix: Key vowel API Reference

### Session Control
```typescript
vowel.startSession()     // Must be from user gesture
vowel.stopSession()      // End active session
vowel.state.isConnected  // Check connection status
```

### State Tracking
```typescript
vowel.onStateChange((state) => {
  state.isConnected      // Boolean
  state.isUserSpeaking   // Boolean
  state.isAISpeaking     // Boolean
  state.isConnecting     // Boolean
});
```

### Action Registration
```typescript
vowel.registerAction(
  name: string,
  definition: ActionDefinition,
  handler: (params: any) => Promise<any>
);
```

### Configuration
```typescript
new Vowel({
  // Authentication (one required)
  appId?: string,      // For vowel.to SaaS
  apiKey?: string,     // For self-hosted or enterprise
  
  // Connection
  baseUrl?: string,    // defaults to 'wss://api.vowel.to'
  
  // Adapters
  navigationAdapter: NavigationAdapter,
  automationAdapter?: AutomationAdapter,
  
  // Features
  voiceConfig: VoiceConfig,
  _caption?: { enabled: boolean },
});
```

---

*End of Plan*
