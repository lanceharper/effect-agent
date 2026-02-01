import { Effect, Context, Layer, Console, Schedule, Runtime } from "effect"
import { generateText, streamText, tool, stepCountIs } from "ai"
import { anthropic } from "@ai-sdk/anthropic"
import { openai } from "@ai-sdk/openai"
import { z } from "zod"
import { LLMError, ToolResult } from "../errors/index.js"
import { AppConfigService, type LLMProvider } from "../config/index.js"
import { ToolExecutor } from "./ToolExecutor.js"
import {
  WeatherService,
  SearchService,
  DatabaseService,
  EmailService,
} from "../tools/implementations.js"
import { PermissionService, UserPrompt } from "./PermissionService.js"

// ============================================================================
// Agent Response Types
// ============================================================================

export interface AgentResponse {
  readonly text: string
  readonly toolCalls: ReadonlyArray<{
    readonly name: string
    readonly args: Record<string, unknown>
  }>
  readonly toolResults: ReadonlyArray<{
    readonly name: string
    readonly result: unknown
  }>
}

// ============================================================================
// AgentService
// ============================================================================

export interface AgentServiceImpl {
  /**
   * Run the agent with a user prompt (non-streaming)
   */
  readonly run: (
    input: string
  ) => Effect.Effect<
    AgentResponse,
    LLMError,
    | AppConfigService
    | ToolExecutor
    | WeatherService
    | SearchService
    | DatabaseService
    | EmailService
    | PermissionService
    | UserPrompt
  >

  /**
   * Run the agent with streaming output
   */
  readonly runStreaming: (
    input: string,
    onChunk: (chunk: string) => void
  ) => Effect.Effect<
    AgentResponse,
    LLMError,
    | AppConfigService
    | ToolExecutor
    | WeatherService
    | SearchService
    | DatabaseService
    | EmailService
    | PermissionService
    | UserPrompt
  >
}

export class AgentService extends Context.Tag("AgentService")<
  AgentService,
  AgentServiceImpl
>() {}

// ============================================================================
// Model Selection Helper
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
// Tool Creation - Creates AI SDK compatible tools that use Effect internally
// ============================================================================

type ToolDependencies =
  | ToolExecutor
  | WeatherService
  | SearchService
  | DatabaseService
  | EmailService
  | PermissionService
  | UserPrompt
  | AppConfigService

/**
 * Create tools that execute Effects and return results
 * Note: We use Runtime.runPromise here because AI SDK requires async functions,
 * but we maintain the Effect chain by passing through the runtime context
 */
const createTools = (
  runEffect: <A>(effect: Effect.Effect<A, never, ToolDependencies>) => Promise<A>
) => ({
  get_weather: tool({
    description: "Get the current weather for a city",
    inputSchema: z.object({
      city: z.string().describe("The city name"),
    }),
    execute: async ({ city }) => {
      const result = await runEffect(
        Effect.gen(function* () {
          const executor = yield* ToolExecutor
          return yield* executor.getWeather(city)
        })
      )
      return ToolResult.toDisplayString(result)
    },
  }),

  search_web: tool({
    description: "Search the web for information",
    inputSchema: z.object({
      query: z.string().describe("The search query"),
    }),
    execute: async ({ query }) => {
      const result = await runEffect(
        Effect.gen(function* () {
          const executor = yield* ToolExecutor
          return yield* executor.searchWeb(query)
        })
      )
      return ToolResult.toDisplayString(result)
    },
  }),

  run_query: tool({
    description: "Run a SQL query against the database",
    inputSchema: z.object({
      sql: z.string().describe("The SQL query to execute"),
    }),
    execute: async ({ sql }) => {
      const result = await runEffect(
        Effect.gen(function* () {
          const executor = yield* ToolExecutor
          return yield* executor.runQuery(sql)
        })
      )
      return ToolResult.toDisplayString(result)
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
      const result = await runEffect(
        Effect.gen(function* () {
          const executor = yield* ToolExecutor
          return yield* executor.sendEmail(to, subject, body)
        })
      )
      return ToolResult.toDisplayString(result)
    },
  }),

  delete_records: tool({
    description: "Delete records from a database table",
    inputSchema: z.object({
      table: z.string().describe("Table name"),
      where: z.string().describe("WHERE clause condition"),
    }),
    execute: async ({ table, where }) => {
      const result = await runEffect(
        Effect.gen(function* () {
          const executor = yield* ToolExecutor
          return yield* executor.deleteRecords(table, where)
        })
      )
      return ToolResult.toDisplayString(result)
    },
  }),
})

// ============================================================================
// Implementation
// ============================================================================

const makeAgentService = (): AgentServiceImpl => ({
  run: (input) =>
    Effect.gen(function* () {
      const config = yield* AppConfigService

      yield* Console.log(`\n${"─".repeat(50)}`)
      yield* Console.log(`User: ${input}`)
      yield* Console.log(`${"─".repeat(50)}`)

      const model = getModel(config.provider, config.model)

      // Create a runtime to pass to tool executions
      // This allows tools to access services while being called from async callbacks
      const rt = yield* Effect.runtime<ToolDependencies>()
      const runEffect = <A>(
        effect: Effect.Effect<A, never, ToolDependencies>
      ): Promise<A> => Runtime.runPromise(rt)(effect)

      const tools = createTools(runEffect)

      const result = yield* Effect.tryPromise({
        try: async () => {
          const response = await generateText({
            model,
            tools,
            stopWhen: stepCountIs(5),
            system:
              "You are a helpful assistant with access to tools. Use tools when appropriate to help the user. Be concise in your responses.",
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
          return new LLMError({ message: "Failed to generate response", cause: error })
        },
      }).pipe(
        Effect.retry(
          Schedule.exponential("100 millis").pipe(Schedule.compose(Schedule.recurs(2)))
        ),
        Effect.catchTag("LLMError", (e) =>
          Effect.succeed({
            text: `Error: ${e.message}`,
            toolCalls: [] as Array<{ toolName: string; args: Record<string, unknown> }>,
            toolResults: [] as Array<{ toolName: string; result: unknown }>,
          })
        )
      )

      yield* Console.log(`\nAssistant: ${result.text}`)

      return {
        text: result.text,
        toolCalls: (result.toolCalls ?? []).map((tc) => ({
          name: tc.toolName,
          args: "args" in tc ? (tc.args as Record<string, unknown>) : {},
        })),
        toolResults: (result.toolResults ?? []).map((tr) => ({
          name: tr.toolName,
          result: "result" in tr ? tr.result : undefined,
        })),
      }
    }),

  runStreaming: (input, onChunk) =>
    Effect.gen(function* () {
      const config = yield* AppConfigService

      yield* Console.log(`\n${"─".repeat(50)}`)
      yield* Console.log(`User: ${input}`)
      yield* Console.log(`${"─".repeat(50)}`)
      yield* Console.log(`\nAssistant: `)

      const model = getModel(config.provider, config.model)

      const rt = yield* Effect.runtime<ToolDependencies>()
      const runEffect = <A>(
        effect: Effect.Effect<A, never, ToolDependencies>
      ): Promise<A> => Runtime.runPromise(rt)(effect)

      const tools = createTools(runEffect)

      const result = yield* Effect.tryPromise({
        try: async () => {
          const response = streamText({
            model,
            tools,
            stopWhen: stepCountIs(5),
            system:
              "You are a helpful assistant with access to tools. Use tools when appropriate to help the user. Be concise in your responses.",
            prompt: input,
          })

          let fullText = ""
          for await (const chunk of response.textStream) {
            onChunk(chunk)
            fullText += chunk
          }

          return { text: fullText, toolCalls: [], toolResults: [] }
        },
        catch: (error) =>
          new LLMError({ message: "Failed to generate response", cause: error }),
      }).pipe(
        Effect.catchTag("LLMError", (e) =>
          Effect.succeed({ text: `Error: ${e.message}`, toolCalls: [], toolResults: [] })
        )
      )

      return {
        text: result.text,
        toolCalls: [],
        toolResults: [],
      }
    }),
})

// ============================================================================
// Layers
// ============================================================================

export const AgentServiceLive = Layer.succeed(AgentService, makeAgentService())
