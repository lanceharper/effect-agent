import { Effect, Context, Layer } from "effect"
import { ToolExecutionError } from "../errors/index.js"

// ============================================================================
// Tool Result Types
// ============================================================================

export interface WeatherResult {
  readonly city: string
  readonly temperature: number
  readonly conditions: string
}

export interface SearchResult {
  readonly results: ReadonlyArray<{
    readonly title: string
    readonly url: string
  }>
}

export interface QueryResult {
  readonly rows: ReadonlyArray<Record<string, unknown>>
  readonly rowCount: number
}

export interface EmailResult {
  readonly sent: boolean
  readonly to: string
  readonly subject: string
  readonly messageId: string
}

// ============================================================================
// WeatherService
// ============================================================================

export interface WeatherServiceImpl {
  readonly getWeather: (
    city: string
  ) => Effect.Effect<WeatherResult, ToolExecutionError>
}

export class WeatherService extends Context.Tag("WeatherService")<
  WeatherService,
  WeatherServiceImpl
>() {}

const weatherData: Record<string, number> = {
  "new york": 45,
  "los angeles": 72,
  london: 52,
  tokyo: 58,
}

export const WeatherServiceLive = Layer.succeed(WeatherService, {
  getWeather: (city) =>
    Effect.gen(function* () {
      yield* Effect.sleep("500 millis")
      const temp = weatherData[city.toLowerCase()] ?? Math.floor(Math.random() * 40) + 40
      return { city, temperature: temp, conditions: "partly cloudy" }
    }),
})

export const WeatherServiceTest = (
  mockData?: Record<string, WeatherResult>
) =>
  Layer.succeed(WeatherService, {
    getWeather: (city) =>
      Effect.gen(function* () {
        if (mockData && mockData[city.toLowerCase()]) {
          return mockData[city.toLowerCase()]
        }
        return { city, temperature: 70, conditions: "sunny" }
      }),
  })

// ============================================================================
// SearchService
// ============================================================================

export interface SearchServiceImpl {
  readonly search: (
    query: string
  ) => Effect.Effect<SearchResult, ToolExecutionError>
}

export class SearchService extends Context.Tag("SearchService")<
  SearchService,
  SearchServiceImpl
>() {}

export const SearchServiceLive = Layer.succeed(SearchService, {
  search: (query) =>
    Effect.gen(function* () {
      yield* Effect.sleep("800 millis")
      return {
        results: [
          { title: `Result 1 for "${query}"`, url: "https://example.com/1" },
          { title: `Result 2 for "${query}"`, url: "https://example.com/2" },
        ],
      }
    }),
})

export const SearchServiceTest = (mockResults?: SearchResult) =>
  Layer.succeed(SearchService, {
    search: (_query) =>
      Effect.succeed(
        mockResults ?? {
          results: [{ title: "Mock result", url: "https://mock.com" }],
        }
      ),
  })

// ============================================================================
// DatabaseService
// ============================================================================

export interface DatabaseServiceImpl {
  readonly runQuery: (
    sql: string
  ) => Effect.Effect<QueryResult, ToolExecutionError>
}

export class DatabaseService extends Context.Tag("DatabaseService")<
  DatabaseService,
  DatabaseServiceImpl
>() {}

export const DatabaseServiceLive = Layer.succeed(DatabaseService, {
  runQuery: (sql) =>
    Effect.gen(function* () {
      yield* Effect.sleep("300 millis")

      // Check for dangerous operations
      if (sql.toLowerCase().includes("drop")) {
        return yield* Effect.fail(
          new ToolExecutionError({
            toolName: "run_query",
            message: "DROP statements not allowed",
          })
        )
      }

      return {
        rows: [
          { id: 1, name: "Alice", orders: 42 },
          { id: 2, name: "Bob", orders: 37 },
        ],
        rowCount: 2,
      }
    }),
})

export const DatabaseServiceTest = (
  mockResult?: QueryResult,
  shouldFail?: boolean
) =>
  Layer.succeed(DatabaseService, {
    runQuery: (sql) =>
      shouldFail
        ? Effect.fail(
            new ToolExecutionError({
              toolName: "run_query",
              message: "Mock database error",
            })
          )
        : Effect.succeed(
            mockResult ?? { rows: [{ id: 1, data: "mock" }], rowCount: 1 }
          ),
  })

// ============================================================================
// EmailService
// ============================================================================

export interface EmailServiceImpl {
  readonly sendEmail: (
    to: string,
    subject: string,
    body: string
  ) => Effect.Effect<EmailResult, ToolExecutionError>
}

export class EmailService extends Context.Tag("EmailService")<
  EmailService,
  EmailServiceImpl
>() {}

export const EmailServiceLive = Layer.succeed(EmailService, {
  sendEmail: (to, subject, _body) =>
    Effect.gen(function* () {
      yield* Effect.sleep("400 millis")
      return {
        sent: true,
        to,
        subject,
        messageId: `msg_${Date.now()}`,
      }
    }),
})

export const EmailServiceTest = (mockResult?: Partial<EmailResult>) =>
  Layer.succeed(EmailService, {
    sendEmail: (to, subject, _body) =>
      Effect.succeed({
        sent: mockResult?.sent ?? true,
        to: mockResult?.to ?? to,
        subject: mockResult?.subject ?? subject,
        messageId: mockResult?.messageId ?? "msg_test_123",
      }),
  })

// ============================================================================
// Combined Services Layer
// ============================================================================

export const ToolServicesLive = Layer.mergeAll(
  WeatherServiceLive,
  SearchServiceLive,
  DatabaseServiceLive,
  EmailServiceLive
)

export const ToolServicesTest = Layer.mergeAll(
  WeatherServiceTest(),
  SearchServiceTest(),
  DatabaseServiceTest(),
  EmailServiceTest()
)
