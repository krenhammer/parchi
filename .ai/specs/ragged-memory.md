# vowel | ragged

vowel | ragged is a persistent memory system that captures AI agent interactions, compresses them into structured observations, and injects relevant context into future sessions.  ti uses the sql and vector abilities of [turso browser db](https://turso.tech/blog/introducing-turso-in-the-browser)  it is inspired by https://github.com/thedotmack/claude-mem

## How Memory Works

### 1. Capture Phase
The system uses **5 lifecycle hooks** to capture events:

- **SessionStart** - Initializes session and injects historical context
- **UserPromptSubmit** - Registers session and starts AI processing
- **PostToolUse** - Captures tool usage observations (file reads, writes, bash commands)
- **Summary** - Requests session summaries from AI agents
- **SessionEnd** - Completes session and processes remaining messages 

### 2. Processing Pipeline
When tools are used, the `PostToolUse` hook sends data to the worker service which queues it in SQLite's `pending_messages` table.   Background AI agents (SDKAgent, GeminiAgent, or OpenRouterAgent) then process these messages asynchronously to extract structured observations with titles, facts, concepts, and narratives. 

### 3. Storage Architecture
ragged uses a **dual-database type strategy** within one turso browser db : 

- **SQLite**  - Stores structured data: sessions, observations, summaries, and the processing queue
- **vectordb**  - Stores vector embeddings for semantic search 

### 4. Memory Retrieval
The system provides memory through multiple mechanisms:

- **Context Injection** - On session start, the `generateContext` function assembles a `MEMORY.md` file from recent observations and summaries 
- **MCP Search Tools** - Four tools (`search`, `timeline`, `get_observations`, `__IMPORTANT`) enable progressive disclosure memory retrieval with ~10x token efficiency 
- **ragged Web Viewer** - Real-time observation stream 

### 5. Worker Service
The central `WorkerService` runs on port 37777, managing the HTTP API, session lifecycle, AI agents, and subprocess supervision. 
It ensures reliable processing through message queuing and graceful shutdown procedures. 

## Notes

- Privacy is handled via `<private>` tags that strip sensitive content before storage 
- The system is non-invasive - it observes Claude Code from outside without modifying its behavior 
- Content deduplication prevents duplicate observations using content hashing 
- The worker can be controlled via `claude-mem start/stop/restart` commands 

Wiki pages you might want to explore:
- [Overview (thedotmack/claude-mem)](/wiki/thedotmack/claude-mem#1)
- [System Architecture (thedotmack/claude-mem)](/wiki/thedotmack/claude-mem#1.1)

### Citations

**File:** README.md (L122-124)
```markdown
<p align="center">
  Claude-Mem seamlessly preserves context across sessions by automatically capturing tool usage observations, generating semantic summaries, and making them available to future sessions. This enables Claude to maintain continuity of knowledge about projects even after sessions end or reconnect.
</p>
```

**File:** CLAUDE.md (L7-7)
```markdown
**5 Lifecycle Hooks**: SessionStart → UserPromptSubmit → PostToolUse → Summary → SessionEnd
```

**File:** CLAUDE.md (L11-11)
```markdown
**Worker Service** (`src/services/worker-service.ts`) - Express API on port 37777, Bun-managed, handles AI processing asynchronously
```

**File:** CLAUDE.md (L13-21)
```markdown
**Database** (`src/services/sqlite/`) - SQLite3 at `~/.claude-mem/claude-mem.db`

**Search Skill** (`plugin/skills/mem-search/SKILL.md`) - HTTP API for searching past work, auto-invoked when users ask about history

**Planning Skill** (`plugin/skills/make-plan/SKILL.md`) - Orchestrator instructions for creating phased implementation plans with documentation discovery

**Execution Skill** (`plugin/skills/do/SKILL.md`) - Orchestrator instructions for executing phased plans using subagents

**Chroma** (`src/services/sync/ChromaSync.ts`) - Vector embeddings for semantic search
```

**File:** CLAUDE.md (L25-28)
```markdown
## Privacy Tags
- `<private>content</private>` - User-level privacy control (manual, prevents storage)

**Implementation**: Tag stripping happens at hook layer (edge processing) before data reaches worker/database. See `src/utils/tag-stripping.ts` for shared utilities.
```

**File:** CLAUDE.md (L38-38)
```markdown
Settings are managed in `~/.claude-mem/settings.json`. The file is auto-created with defaults on first run.
```

**File:** docs/architecture-overview.md (L16-23)
```markdown
+-----------------------------------------------------------+
|  Worker Daemon (Express, port 37777)                      |
|  +-- SessionManager (session lifecycle)                   |
|  +-- SDKAgent (Claude Agent SDK)                          |
|  +-- SearchManager (search orchestration)                 |
|  +-- ProcessRegistry (subprocess management)              |
|  +-- ChromaSync (embedding synchronization)               |
+-----------------------------------------------------------+
```

**File:** docs/architecture-overview.md (L33-40)
```markdown
| Event | Handler | What it does | Timeout |
|-------|---------|-------------|---------|
| Setup | setup.sh | Install system dependencies | 300s |
| SessionStart | smart-install.js + context | Install deps + start worker + inject context | 60s |
| UserPromptSubmit | session-init | Register session + start SDK agent + semantic injection | 60s |
| PostToolUse | observation | Capture tool usage -> enqueue in worker | 120s |
| Summary | summarize | Request session summary from SDK agent | 120s |
| SessionEnd | session-complete | End session + drain pending messages | 30s |
```

**File:** docs/architecture-overview.md (L44-50)
```markdown
```text
User prompt -> session-init -> /api/sessions/init + /api/context/semantic
  |
Tool use -> observation -> /api/sessions/observations
  |                              |
  |                    PendingMessageStore.enqueue()
  |                              |
```

**File:** docs/public/introduction.mdx (L36-36)
```text
- 🌐 **Web Viewer UI** - Real-time memory stream visualization at http://localhost:37777
```

**File:** docs/public/introduction.mdx (L45-48)
```text
```
┌─────────────────────────────────────────────────────────────┐
│ Session Start → Inject context from last 10 sessions       │
└─────────────────────────────────────────────────────────────┘
```

**File:** docs/public/introduction.mdx (L58-60)
```text
┌─────────────────────────────────────────────────────────────┐
│ Worker Processes → Extract learnings via Claude Agent SDK   │
└─────────────────────────────────────────────────────────────┘
```

**File:** docs/public/introduction.mdx (L70-72)
```text
3. **Worker Service** - HTTP API on port 37777 managed by Bun
4. **SQLite Database** - Stores sessions, observations, summaries with FTS5 search
5. **MCP Search Tools** - Query historical context with natural language
```

**File:** docs/public/architecture/search-architecture.mdx (L8-23)
```text
Claude-mem uses an **MCP-based search architecture** that provides intelligent memory retrieval through 4 streamlined tools following a 3-layer workflow pattern.

## Overview

**Architecture**: MCP Tools → MCP Protocol → HTTP API → Worker Service

**Key Components**:
1. **MCP Tools** (4 tools) - `search`, `timeline`, `get_observations`, `__IMPORTANT`
2. **MCP Server** (`plugin/scripts/mcp-server.cjs`) - Thin wrapper over HTTP API
3. **HTTP API Endpoints** - Fast search operations on Worker Service (port 37777)
4. **Worker Service** - Express.js server with FTS5 full-text search
5. **Turso WASM  Database** - Persistent storage with FTS5 virtual tables AND Semantic search with hybrid retrieval

**Token Efficiency**: ~10x savings through 3-layer workflow pattern

