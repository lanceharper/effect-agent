import { Effect, Console, Config, Schedule } from "effect"
import { generateText, tool, streamText, stepCountIs } from "ai"
import { anthropic } from "@ai-sdk/anthropic"
import { openai } from "@ai-sdk/openai"
import { z } from "zod"
import * as readline from "node:readline"

// ============================================================================
// Configuration
// ============================================================================

type LLMProvider = "anthropic" | "openai"

const LLMProviderConfig = Config.literal("anthropic", "openai")("LLM_PROVIDER").pipe(
  Config.withDefault("openai" as LLMProvider)
)

const ModelConfig = Config.string("MODEL").pipe(
  Config.withDefault("")
)

// ============================================================================
// Error Types (typed errors - the Effect way)
// ============================================================================

class LLMError {
  readonly _tag = "LLMError"
  constructor(readonly message: string, readonly cause?: unknown) {}
}

class ToolExecutionError {
  readonly _tag = "ToolExecutionError"
  constructor(readonly toolName: string, readonly message: string) {}
}

class ToolDeniedError {
  readonly _tag = "ToolDeniedError"
  constructor(readonly toolName: string) {}
}

class ToolTimeoutError {
  readonly _tag = "ToolTimeoutError"
  constructor(readonly toolName: string) {}
}

// ============================================================================
// Permission System
// ============================================================================

type Permission = "auto" | "ask" | "deny"

const toolPermissions: Record<string, Permission> = {
  get_weather: "auto",
  search_web: "auto",
  run_query: "ask",
  send_email: "ask",
  delete_records: "deny",
}

const promptUser = (question: string): Effect.Effect<string> =>
  Effect.async((resume) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    })
    rl.question(question, (answer) => {
      rl.close()
      resume(Effect.succeed(answer.trim().toLowerCase()))
    })
  })

const requestApproval = (toolName: string, args: Record<string, unknown>) =>
  Effect.gen(function* () {
    yield* Console.log(`\n┌─ Approval Required ─────────────────`)
    yield* Console.log(`│ Tool: ${toolName}`)
    yield* Console.log(`│ Args: ${JSON.stringify(args, null, 2).split("\n").join("\n│       ")}`)
    yield* Console.log(`└────────────────────────────────────────`)

    const answer = yield* promptUser("Execute? [y/n]: ")
    return answer === "y" || answer === "yes"
  })

const checkPermission = (toolName: string, args: Record<string, unknown>) =>
  Effect.gen(function* () {
    const permission = toolPermissions[toolName] ?? "ask"

    switch (permission) {
      case "auto":
        return true
      case "deny":
        yield* Console.log(`\nTool "${toolName}" is denied by policy`)
        return false
      case "ask":
        return yield* requestApproval(toolName, args)
    }
  })

// ============================================================================
// Tool Implementations wrapped in Effect
// ============================================================================

const getWeatherImpl = (city: string) =>
  Effect.gen(function* () {
    yield* Effect.sleep("500 millis")
    const temps: Record<string, number> = {
      "new york": 45,
      "los angeles": 72,
      london: 52,
      tokyo: 58,
    }
    const temp = temps[city.toLowerCase()] ?? Math.floor(Math.random() * 40) + 40
    return { city, temperature: temp, conditions: "partly cloudy" }
  })

const searchWebImpl = (query: string) =>
  Effect.gen(function* () {
    yield* Effect.sleep("800 millis")
    return {
      results: [
        { title: `Result 1 for "${query}"`, url: "https://example.com/1" },
        { title: `Result 2 for "${query}"`, url: "https://example.com/2" },
      ],
    }
  })

const runQueryImpl = (sql: string) =>
  Effect.gen(function* () {
    yield* Effect.sleep("300 millis")
    if (sql.toLowerCase().includes("drop")) {
      return yield* Effect.fail(new ToolExecutionError("run_query", "DROP statements not allowed"))
    }
    return {
      rows: [
        { id: 1, name: "Alice", orders: 42 },
        { id: 2, name: "Bob", orders: 37 },
      ],
      rowCount: 2,
    }
  })

const sendEmailImpl = (to: string, subject: string, body: string) =>
  Effect.gen(function* () {
    yield* Effect.sleep("400 millis")
    return { sent: true, to, subject, messageId: `msg_${Date.now()}` }
  })

// ============================================================================
// Tool execution with permission checking
// ============================================================================

const executeToolWithPermission = <T>(
  toolName: string,
  args: Record<string, unknown>,
  execute: () => Effect.Effect<T, ToolExecutionError>
): Effect.Effect<T | string> =>
  Effect.gen(function* () {
    const allowed = yield* checkPermission(toolName, args)
    
    if (!allowed) {
      return "Tool execution denied by user" as T | string
    }

    yield* Console.log(`\nExecuting ${toolName}...`)
    
    const result = yield* execute().pipe(
      Effect.timeout("10 seconds"),
      Effect.catchTag("TimeoutException", () =>
        Effect.succeed("Tool timed out after 10 seconds" as unknown as T)
      ),
      Effect.catchTag("ToolExecutionError", (e) =>
        Effect.succeed(`Error: ${e.message}` as unknown as T)
      )
    )

    yield* Console.log(`Done: ${toolName}`)
    return result
  })

// ============================================================================
// AI SDK Tools with Effect-based execution (using inputSchema)
// ============================================================================

const createTools = () => ({
  get_weather: tool({
    description: "Get the current weather for a city",
    inputSchema: z.object({
      city: z.string().describe("The city name"),
    }),
    execute: async ({ city }) => {
      const result = await Effect.runPromise(
        executeToolWithPermission("get_weather", { city }, () => getWeatherImpl(city))
      )
      return result
    },
  }),

  search_web: tool({
    description: "Search the web for information",
    inputSchema: z.object({
      query: z.string().describe("The search query"),
    }),
    execute: async ({ query }) => {
      const result = await Effect.runPromise(
        executeToolWithPermission("search_web", { query }, () => searchWebImpl(query))
      )
      return result
    },
  }),

  run_query: tool({
    description: "Run a SQL query against the database",
    inputSchema: z.object({
      sql: z.string().describe("The SQL query to execute"),
    }),
    execute: async ({ sql }) => {
      const result = await Effect.runPromise(
        executeToolWithPermission("run_query", { sql }, () => runQueryImpl(sql))
      )
      return result
    },
  }),

  send_email: tool({
    description: "Send an email to a recipient",
    inputSchema: z.object({
      to: z.string().describe("Email recipient"),
      subject: z.string().describe("Email subject"),
      body: z.string().describe("Email body"),
    }),
    execute: async ({ to, subject, body }) => {
      const result = await Effect.runPromise(
        executeToolWithPermission("send_email", { to, subject, body }, () =>
          sendEmailImpl(to, subject, body)
        )
      )
      return result
    },
  }),

  delete_records: tool({
    description: "Delete records from a database table",
    inputSchema: z.object({
      table: z.string().describe("Table name"),
      where: z.string().describe("WHERE clause condition"),
    }),
    execute: async ({ table, where }) => {
      const result = await Effect.runPromise(
        executeToolWithPermission("delete_records", { table, where }, () =>
          Effect.fail(new ToolExecutionError("delete_records", "This tool is disabled"))
        )
      )
      return result
    },
  }),
})

// ============================================================================
// Model Selection
// ============================================================================

const getModel = (provider: LLMProvider, model: string) => {
  switch (provider) {
    case "anthropic":
      return anthropic(model || "claude-sonnet-4-20250514")
    case "openai":
      return openai(model || "gpt-4o")
  }
}

// ============================================================================
// Agent Loop using AI SDK
// ============================================================================

const agentLoop = (input: string, provider: LLMProvider, modelName: string) =>
  Effect.gen(function* () {
    yield* Console.log(`\n${"─".repeat(50)}`)
    yield* Console.log(`User: ${input}`)
    yield* Console.log(`${"─".repeat(50)}`)

    const model = getModel(provider, modelName)
    const tools = createTools()

    const result = yield* Effect.tryPromise({
      try: async () => {
        const response = await generateText({
          model,
          tools,
          stopWhen: stepCountIs(5),
          system: "You are a helpful assistant with access to tools. Use tools when appropriate to help the user. Be concise in your responses.",
          prompt: input,
          onStepFinish: async ({ toolResults }) => {
            if (toolResults && toolResults.length > 0) {
              for (const tr of toolResults) {
                console.log(`\nTool result:`, JSON.stringify(tr, null, 2))
              }
            }
          },
        })
        return response
      },
      catch: (error) => {
        console.error("LLM Error:", error)
        return new LLMError("Failed to generate response", error)
      },
    }).pipe(
      Effect.retry(Schedule.exponential("100 millis").pipe(Schedule.compose(Schedule.recurs(2)))),
      Effect.catchTag("LLMError", (e) => {
        return Effect.succeed({ text: `Error: ${e.message}`, toolCalls: [], toolResults: [] })
      })
    )

    yield* Console.log(`\nAssistant: ${result.text}`)
    return result.text
  })

// ============================================================================
// Streaming Agent Loop (alternative)
// ============================================================================

const agentLoopStreaming = (input: string, provider: LLMProvider, modelName: string) =>
  Effect.gen(function* () {
    yield* Console.log(`\n${"─".repeat(50)}`)
    yield* Console.log(`User: ${input}`)
    yield* Console.log(`${"─".repeat(50)}`)
    yield* Console.log(`\nAssistant: `)

    const model = getModel(provider, modelName)
    const tools = createTools()

    const result = yield* Effect.tryPromise({
      try: async () => {
        const response = streamText({
          model,
          tools,
          stopWhen: stepCountIs(5),
          system: "You are a helpful assistant with access to tools. Use tools when appropriate to help the user. Be concise in your responses.",
          prompt: input,
        })

        let fullText = ""
        for await (const chunk of response.textStream) {
          process.stdout.write(chunk)
          fullText += chunk
        }
        process.stdout.write("\n")
        
        return { text: fullText }
      },
      catch: (error) => new LLMError("Failed to generate response", error),
    }).pipe(
      Effect.catchTag("LLMError", (e) =>
        Effect.succeed({ text: `Error: ${e.message}` })
      )
    )

    return result.text
  })

// ============================================================================
// CLI Interface
// ============================================================================

const repl = (provider: LLMProvider, modelName: string, streaming: boolean) =>
  Effect.gen(function* () {
    const displayModel = modelName || (provider === "openai" ? "gpt-4o" : "claude-sonnet-4-20250514")
    
    yield* Console.log("\nEffect Agent with AI SDK")
    yield* Console.log("========================")
    yield* Console.log(`Provider: ${provider.toUpperCase()}`)
    yield* Console.log(`Model: ${displayModel}`)
    yield* Console.log(`Mode: ${streaming ? "Streaming" : "Non-streaming"}`)
    yield* Console.log("")
    yield* Console.log("Try these commands:")
    yield* Console.log("  - 'weather in New York' (auto-approved)")
    yield* Console.log("  - 'run a database query' (requires approval)")
    yield* Console.log("  - 'send email to bob@example.com' (requires approval)")
    yield* Console.log("  - 'delete old records' (denied by policy)")
    yield* Console.log("  - 'search for effect typescript'")
    yield* Console.log("  - 'quit' to exit")
    yield* Console.log("")

    let running = true

    while (running) {
      const input = yield* promptUser("\n> ")

      if (input === "quit" || input === "exit") {
        running = false
        yield* Console.log("Goodbye!")
      } else if (input.length > 0) {
        if (streaming) {
          yield* agentLoopStreaming(input, provider, modelName)
        } else {
          yield* agentLoop(input, provider, modelName)
        }
      }
    }
  })

// ============================================================================
// Main
// ============================================================================

const program = Effect.gen(function* () {
  const provider = yield* LLMProviderConfig
  const modelName = yield* ModelConfig
  const streamingConfig = Config.boolean("STREAMING").pipe(Config.withDefault(false))
  const streaming = yield* streamingConfig

  yield* repl(provider, modelName, streaming)
})

Effect.runPromise(program).catch(console.error)
