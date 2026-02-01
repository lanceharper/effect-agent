import { describe, it, expect } from "bun:test"
import { Effect, Layer } from "effect"
import {
  ToolExecutor,
  ToolExecutorLive,
} from "../src/services/ToolExecutor.js"
import {
  PermissionService,
  PermissionServiceTest,
  PermissionServiceWithPolicy,
} from "../src/services/PermissionService.js"
import {
  UserPromptAutoApprove,
  UserPromptAutoDeny,
} from "../src/services/UserPromptService.js"
import {
  WeatherServiceTest,
  SearchServiceTest,
  DatabaseServiceTest,
  EmailServiceTest,
  ToolServicesTest,
} from "../src/tools/implementations.js"
import { AppConfigTest } from "../src/config/index.js"
import { ToolResult, ToolExecutionError } from "../src/errors/index.js"

// Base test layer with all dependencies
const baseTestLayer = Layer.mergeAll(
  AppConfigTest({ defaultTimeout: 10000 }),
  PermissionServiceTest(),
  UserPromptAutoApprove,
  ToolExecutorLive,
  ToolServicesTest
)

describe("ToolExecutor", () => {
  describe("execute", () => {
    it("should execute auto-approved tools successfully", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const executor = yield* ToolExecutor
          return yield* executor.execute(
            "get_weather",
            { city: "NYC" },
            () => Effect.succeed({ temp: 72 })
          )
        }).pipe(Effect.provide(baseTestLayer))
      )

      expect(ToolResult.isSuccess(result)).toBe(true)
      if (ToolResult.isSuccess(result)) {
        expect(result.value).toEqual({ temp: 72 })
      }
    })

    it("should return denied result for policy-denied tools", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const executor = yield* ToolExecutor
          return yield* executor.execute(
            "delete_records",
            { table: "users" },
            () => Effect.succeed({ deleted: 10 })
          )
        }).pipe(
          Effect.provide(
            Layer.mergeAll(
              AppConfigTest({}),
              PermissionServiceWithPolicy({ delete_records: "deny" }),
              UserPromptAutoApprove,
              ToolExecutorLive,
              ToolServicesTest
            )
          )
        )
      )

      expect(result._tag).toBe("Denied")
      if (result._tag === "Denied") {
        expect(result.toolName).toBe("delete_records")
        expect(result.reason).toBe("policy")
      }
    })

    it("should return denied result when user denies", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const executor = yield* ToolExecutor
          return yield* executor.execute(
            "send_email",
            { to: "test@example.com" },
            () => Effect.succeed({ sent: true })
          )
        }).pipe(
          Effect.provide(
            Layer.mergeAll(
              AppConfigTest({}),
              PermissionServiceWithPolicy({ send_email: "ask" }),
              UserPromptAutoDeny,
              ToolExecutorLive,
              ToolServicesTest
            )
          )
        )
      )

      expect(result._tag).toBe("Denied")
      if (result._tag === "Denied") {
        expect(result.reason).toBe("user")
      }
    })

    it("should return error result on tool execution failure", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const executor = yield* ToolExecutor
          return yield* executor.execute(
            "run_query",
            { sql: "DROP TABLE" },
            () =>
              Effect.fail(
                new ToolExecutionError({
                  toolName: "run_query",
                  message: "DROP statements not allowed",
                })
              )
          )
        }).pipe(Effect.provide(baseTestLayer))
      )

      expect(result._tag).toBe("Error")
      if (result._tag === "Error") {
        expect(result.toolName).toBe("run_query")
        expect(result.message).toBe("DROP statements not allowed")
      }
    })
  })

  describe("getWeather", () => {
    it("should return weather data", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const executor = yield* ToolExecutor
          return yield* executor.getWeather("New York")
        }).pipe(Effect.provide(baseTestLayer))
      )

      expect(ToolResult.isSuccess(result)).toBe(true)
      if (ToolResult.isSuccess(result)) {
        expect(result.value.city).toBe("New York")
        expect(result.value.conditions).toBe("sunny")
      }
    })
  })

  describe("searchWeb", () => {
    it("should return search results", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const executor = yield* ToolExecutor
          return yield* executor.searchWeb("effect typescript")
        }).pipe(Effect.provide(baseTestLayer))
      )

      expect(ToolResult.isSuccess(result)).toBe(true)
      if (ToolResult.isSuccess(result)) {
        expect(result.value.results).toBeDefined()
        expect(result.value.results.length).toBeGreaterThan(0)
      }
    })
  })

  describe("runQuery", () => {
    it("should return query results for valid SQL", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const executor = yield* ToolExecutor
          return yield* executor.runQuery("SELECT * FROM users")
        }).pipe(Effect.provide(baseTestLayer))
      )

      expect(ToolResult.isSuccess(result)).toBe(true)
      if (ToolResult.isSuccess(result)) {
        expect(result.value.rows).toBeDefined()
        expect(result.value.rowCount).toBeGreaterThan(0)
      }
    })
  })

  describe("sendEmail", () => {
    it("should send email successfully", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const executor = yield* ToolExecutor
          return yield* executor.sendEmail(
            "test@example.com",
            "Subject",
            "Body"
          )
        }).pipe(Effect.provide(baseTestLayer))
      )

      expect(ToolResult.isSuccess(result)).toBe(true)
      if (ToolResult.isSuccess(result)) {
        expect(result.value.sent).toBe(true)
        expect(result.value.to).toBe("test@example.com")
      }
    })
  })

  describe("deleteRecords", () => {
    it("should always fail because tool is disabled", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const executor = yield* ToolExecutor
          return yield* executor.deleteRecords("users", "id = 1")
        }).pipe(Effect.provide(baseTestLayer))
      )

      expect(result._tag).toBe("Error")
      if (result._tag === "Error") {
        expect(result.message).toContain("disabled")
      }
    })
  })

  describe("ToolResult utilities", () => {
    it("toDisplayString should format results correctly", () => {
      const success = ToolResult.success({ data: "test" })
      expect(ToolResult.toDisplayString(success)).toBe('{"data":"test"}')

      const denied = ToolResult.denied("tool", "policy")
      expect(ToolResult.toDisplayString(denied)).toContain("denied")
      expect(ToolResult.toDisplayString(denied)).toContain("blocked by policy")

      const timeout = ToolResult.timeout("tool", 5000)
      expect(ToolResult.toDisplayString(timeout)).toContain("timed out")

      const error = ToolResult.error("tool", "failed")
      expect(ToolResult.toDisplayString(error)).toContain("failed")
    })
  })
})
