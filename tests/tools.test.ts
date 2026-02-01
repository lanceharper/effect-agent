import { describe, it, expect } from "bun:test"
import { Effect, Layer } from "effect"
import {
  WeatherService,
  WeatherServiceTest,
  SearchService,
  SearchServiceTest,
  DatabaseService,
  DatabaseServiceTest,
  EmailService,
  EmailServiceTest,
  ToolServicesTest,
} from "../src/tools/implementations.js"

describe("WeatherService", () => {
  describe("Test implementation", () => {
    it("should return default test data", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* WeatherService
          return yield* service.getWeather("Any City")
        }).pipe(Effect.provide(WeatherServiceTest()))
      )

      expect(result.city).toBe("Any City")
      expect(result.temperature).toBe(70)
      expect(result.conditions).toBe("sunny")
    })

    it("should use mock data when provided", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* WeatherService
          return yield* service.getWeather("custom")
        }).pipe(
          Effect.provide(
            WeatherServiceTest({
              custom: { city: "custom", temperature: 100, conditions: "hot" },
            })
          )
        )
      )

      expect(result.temperature).toBe(100)
      expect(result.conditions).toBe("hot")
    })
  })
})

describe("SearchService", () => {
  describe("Test implementation", () => {
    it("should return mock results", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* SearchService
          return yield* service.search("anything")
        }).pipe(Effect.provide(SearchServiceTest()))
      )

      expect(result.results).toHaveLength(1)
      expect(result.results[0].title).toBe("Mock result")
    })

    it("should use custom mock results when provided", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* SearchService
          return yield* service.search("query")
        }).pipe(
          Effect.provide(
            SearchServiceTest({
              results: [
                { title: "Custom 1", url: "https://custom.com/1" },
                { title: "Custom 2", url: "https://custom.com/2" },
                { title: "Custom 3", url: "https://custom.com/3" },
              ],
            })
          )
        )
      )

      expect(result.results).toHaveLength(3)
      expect(result.results[0].title).toBe("Custom 1")
    })
  })
})

describe("DatabaseService", () => {
  describe("Test implementation", () => {
    it("should return mock data", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* DatabaseService
          return yield* service.runQuery("SELECT 1")
        }).pipe(Effect.provide(DatabaseServiceTest()))
      )

      expect(result.rowCount).toBe(1)
    })

    it("should fail when configured to fail", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* DatabaseService
          return yield* service.runQuery("SELECT 1").pipe(
            Effect.map(() => "success"),
            Effect.catchTag("ToolExecutionError", (e) => Effect.succeed(`error: ${e.message}`))
          )
        }).pipe(Effect.provide(DatabaseServiceTest(undefined, true)))
      )

      expect(result).toBe("error: Mock database error")
    })

    it("should use custom mock result when provided", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* DatabaseService
          return yield* service.runQuery("SELECT 1")
        }).pipe(
          Effect.provide(
            DatabaseServiceTest({ rows: [{ custom: "data" }], rowCount: 5 })
          )
        )
      )

      expect(result.rowCount).toBe(5)
      expect(result.rows[0]).toHaveProperty("custom", "data")
    })
  })
})

describe("EmailService", () => {
  describe("Test implementation", () => {
    it("should return mock success", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* EmailService
          return yield* service.sendEmail("a@b.com", "Sub", "Body")
        }).pipe(Effect.provide(EmailServiceTest()))
      )

      expect(result.sent).toBe(true)
      expect(result.messageId).toBe("msg_test_123")
    })

    it("should use custom mock values when provided", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* EmailService
          return yield* service.sendEmail("a@b.com", "Sub", "Body")
        }).pipe(
          Effect.provide(
            EmailServiceTest({ sent: false, messageId: "custom_id" })
          )
        )
      )

      expect(result.sent).toBe(false)
      expect(result.messageId).toBe("custom_id")
    })
  })
})

describe("Combined Tool Services", () => {
  describe("ToolServicesTest", () => {
    it("should provide all test services", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const weather = yield* WeatherService
          const search = yield* SearchService
          const database = yield* DatabaseService
          const email = yield* EmailService

          const weatherResult = yield* weather.getWeather("Any")
          const searchResult = yield* search.search("test")
          const dbResult = yield* database.runQuery("SELECT 1")
          const emailResult = yield* email.sendEmail("a@b.com", "s", "b")

          return { weatherResult, searchResult, dbResult, emailResult }
        }).pipe(Effect.provide(ToolServicesTest))
      )

      expect(result.weatherResult.conditions).toBe("sunny")
      expect(result.searchResult.results[0].title).toBe("Mock result")
      expect(result.dbResult.rows[0]).toHaveProperty("data", "mock")
      expect(result.emailResult.messageId).toBe("msg_test_123")
    })
  })
})
