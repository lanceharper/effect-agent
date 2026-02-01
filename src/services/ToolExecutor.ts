import { Effect, Context, Layer, Console, Duration } from "effect"
import {
  ToolResult,
  ToolExecutionError,
  ToolDeniedError,
  ToolTimeoutError,
} from "../errors/index.js"
import {
  PermissionService,
  UserPrompt,
} from "./PermissionService.js"
import {
  WeatherService,
  SearchService,
  DatabaseService,
  EmailService,
} from "../tools/implementations.js"
import { AppConfigService } from "../config/index.js"

// ============================================================================
// ToolExecutor Service
// ============================================================================

export interface ToolExecutorImpl {
  /**
   * Execute a tool with permission checking, timeout, and error handling
   * Returns a ToolResult which is a discriminated union for type-safe handling
   */
  readonly execute: <T>(
    toolName: string,
    args: Record<string, unknown>,
    fn: () => Effect.Effect<T, ToolExecutionError>
  ) => Effect.Effect<
    ToolResult<T>,
    never,
    PermissionService | UserPrompt | AppConfigService
  >

  /**
   * Execute get_weather tool
   */
  readonly getWeather: (
    city: string
  ) => Effect.Effect<
    ToolResult<{ city: string; temperature: number; conditions: string }>,
    never,
    PermissionService | UserPrompt | AppConfigService | WeatherService
  >

  /**
   * Execute search_web tool
   */
  readonly searchWeb: (
    query: string
  ) => Effect.Effect<
    ToolResult<{ results: ReadonlyArray<{ title: string; url: string }> }>,
    never,
    PermissionService | UserPrompt | AppConfigService | SearchService
  >

  /**
   * Execute run_query tool
   */
  readonly runQuery: (
    sql: string
  ) => Effect.Effect<
    ToolResult<{ rows: ReadonlyArray<Record<string, unknown>>; rowCount: number }>,
    never,
    PermissionService | UserPrompt | AppConfigService | DatabaseService
  >

  /**
   * Execute send_email tool
   */
  readonly sendEmail: (
    to: string,
    subject: string,
    body: string
  ) => Effect.Effect<
    ToolResult<{ sent: boolean; to: string; subject: string; messageId: string }>,
    never,
    PermissionService | UserPrompt | AppConfigService | EmailService
  >

  /**
   * Execute delete_records tool (always fails - disabled)
   */
  readonly deleteRecords: (
    table: string,
    where: string
  ) => Effect.Effect<
    ToolResult<never>,
    never,
    PermissionService | UserPrompt | AppConfigService
  >
}

export class ToolExecutor extends Context.Tag("ToolExecutor")<
  ToolExecutor,
  ToolExecutorImpl
>() {}

// ============================================================================
// Implementation
// ============================================================================

const makeToolExecutor = (): ToolExecutorImpl => {
  const execute = <T>(
    toolName: string,
    args: Record<string, unknown>,
    fn: () => Effect.Effect<T, ToolExecutionError>
  ): Effect.Effect<
    ToolResult<T>,
    never,
    PermissionService | UserPrompt | AppConfigService
  > =>
    Effect.gen(function* () {
      const permissionService = yield* PermissionService
      const config = yield* AppConfigService

      // Check permission
      const permissionResult = yield* permissionService
        .checkPermission(toolName, args)
        .pipe(
          Effect.map(() => ({ allowed: true as const })),
          Effect.catchTag("ToolDeniedError", (e) =>
            Effect.succeed({ allowed: false as const, error: e })
          )
        )

      if (!permissionResult.allowed) {
        return ToolResult.denied(toolName, permissionResult.error.reason)
      }

      yield* Console.log(`\nExecuting ${toolName}...`)

      // Execute with timeout
      const timeoutDuration = Duration.millis(config.defaultTimeout)

      const result = yield* fn().pipe(
        Effect.timeout(timeoutDuration),
        Effect.map((value) => ToolResult.success(value)),
        Effect.catchTag("TimeoutException", () =>
          Effect.succeed(ToolResult.timeout(toolName, config.defaultTimeout))
        ),
        Effect.catchTag("ToolExecutionError", (e) =>
          Effect.succeed(ToolResult.error(toolName, e.message))
        )
      )

      yield* Console.log(`Done: ${toolName}`)
      return result
    })

  return {
    execute,

    getWeather: (city) =>
      Effect.gen(function* () {
        const weatherService = yield* WeatherService
        return yield* execute("get_weather", { city }, () =>
          weatherService.getWeather(city)
        )
      }),

    searchWeb: (query) =>
      Effect.gen(function* () {
        const searchService = yield* SearchService
        return yield* execute("search_web", { query }, () =>
          searchService.search(query)
        )
      }),

    runQuery: (sql) =>
      Effect.gen(function* () {
        const databaseService = yield* DatabaseService
        return yield* execute("run_query", { sql }, () =>
          databaseService.runQuery(sql)
        )
      }),

    sendEmail: (to, subject, body) =>
      Effect.gen(function* () {
        const emailService = yield* EmailService
        return yield* execute("send_email", { to, subject, body }, () =>
          emailService.sendEmail(to, subject, body)
        )
      }),

    deleteRecords: (table, where) =>
      execute("delete_records", { table, where }, () =>
        Effect.fail(
          new ToolExecutionError({
            toolName: "delete_records",
            message: "This tool is disabled",
          })
        )
      ),
  }
}

// ============================================================================
// Layers
// ============================================================================

export const ToolExecutorLive = Layer.succeed(ToolExecutor, makeToolExecutor())

export const ToolExecutorTest = (
  overrides: Partial<ToolExecutorImpl> = {}
): Layer.Layer<ToolExecutor> =>
  Layer.succeed(ToolExecutor, {
    ...makeToolExecutor(),
    ...overrides,
  })
