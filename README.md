# Effect Agent

An AI agent built with Effect.js and the Vercel AI SDK, demonstrating idiomatic Effect patterns for building robust, testable applications.

## Refactoring Progress

| Task | Status |
|------|--------|
| Create src/ directory structure | Done |
| Error types with Data.TaggedError | Done |
| Services with Context.Tag | Done |
| Tool implementations as services | Done |
| Permission service with Layer | Done |
| Agent service with AI SDK integration | Done |
| Resource management (readline) | Done |
| Unit tests for errors | Done |
| Unit tests for permissions | Done |
| Unit tests for tools | Done |
| Integration tests for executor | Done |

**Tests: 58 passing** (bun test)

## Architecture

```
src/
├── config/
│   └── index.ts         # AppConfig service with Layer
├── errors/
│   └── index.ts         # Tagged errors + ToolResult union type
├── services/
│   ├── PermissionService.ts   # Permission checking
│   ├── UserPromptService.ts   # Readline with resource safety
│   ├── ToolExecutor.ts        # Tool execution with permissions/timeout
│   ├── AgentService.ts        # AI SDK integration
│   └── index.ts
├── tools/
│   ├── implementations.ts     # Weather, Search, Database, Email services
│   └── index.ts
├── main.ts                    # Entry point with Layer composition
└── index.ts                   # Public exports

tests/
├── errors.test.ts       # 24 tests
├── permission.test.ts   # 14 tests
├── tools.test.ts        # 10 tests
└── toolExecutor.test.ts # 10 tests
```

## Effect.js Patterns Used

### Before vs After

| Before | After |
|--------|-------|
| Plain error classes | `Data.TaggedError` for Effect integration |
| No dependency injection | `Context.Tag` + `Layer` for all services |
| `Effect.runPromise` in callbacks | `Runtime.runPromise(rt)` to maintain context |
| No resource management | `acquireUseRelease` for readline |
| Type assertions (`as unknown as T`) | `ToolResult<T>` discriminated union |
| Hardcoded implementations | Service interfaces with Live/Test layers |
| No tests | 58 tests with bun test |

### Key Patterns

1. **Data.TaggedError** - Typed errors with `_tag` for `catchTag`
2. **Context.Tag + Layer** - Dependency injection
3. **acquireUseRelease** - Safe resource management
4. **Runtime context passing** - Tools access services from async callbacks
5. **Discriminated unions** - Type-safe `ToolResult<T>`

## Running

```bash
# Install dependencies
bun install

# Run original agent
bun start

# Run refactored agent
bun run start:refactored

# Run tests
bun test

# Run tests in watch mode
bun test --watch

# Type check
bun run typecheck
```

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `LLM_PROVIDER` | `openai` | `openai` or `anthropic` |
| `MODEL` | auto | Model name (e.g., `gpt-4o`, `claude-sonnet-4-20250514`) |
| `STREAMING` | `false` | Enable streaming responses |
| `TOOL_TIMEOUT_MS` | `10000` | Tool execution timeout |

## Tool Permissions

| Tool | Permission | Description |
|------|------------|-------------|
| `get_weather` | auto | Always allowed |
| `search_web` | auto | Always allowed |
| `run_query` | ask | Requires user approval |
| `send_email` | ask | Requires user approval |
| `delete_records` | deny | Always blocked |

## Testing

Tests use bun's native test runner with `Effect.runPromise`:

```typescript
import { describe, it, expect } from "bun:test"
import { Effect } from "effect"

describe("WeatherService", () => {
  it("should return weather data", async () => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const service = yield* WeatherService
        return yield* service.getWeather("New York")
      }).pipe(Effect.provide(WeatherServiceTest()))
    )
    
    expect(result.temperature).toBe(70)
  })
})
```

## Why bun test over vitest?

While Effect provides `@effect/vitest` for ergonomic testing with `it.effect()`, we chose bun's native test runner because:

- Faster startup and execution
- No extra dependencies
- `Effect.runPromise` works perfectly for async tests
- Simpler setup

For complex scenarios requiring `TestClock`, you can still use Effect's test utilities directly.

## License

MIT
