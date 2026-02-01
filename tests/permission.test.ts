import { describe, it, expect } from "bun:test"
import { Effect, Layer } from "effect"
import {
  PermissionService,
  PermissionServiceLive,
  PermissionServiceWithPolicy,
  PermissionServiceTest,
  UserPrompt,
  defaultPermissionPolicy,
} from "../src/services/PermissionService.js"
import {
  UserPromptAutoApprove,
  UserPromptAutoDeny,
  UserPromptRecording,
} from "../src/services/UserPromptService.js"

describe("PermissionService", () => {
  describe("getPermission", () => {
    it("should return auto for auto-approved tools", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* PermissionService
          return {
            weather: service.getPermission("get_weather"),
            search: service.getPermission("search_web"),
          }
        }).pipe(Effect.provide(PermissionServiceLive))
      )
      expect(result.weather).toBe("auto")
      expect(result.search).toBe("auto")
    })

    it("should return ask for tools requiring approval", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* PermissionService
          return {
            query: service.getPermission("run_query"),
            email: service.getPermission("send_email"),
          }
        }).pipe(Effect.provide(PermissionServiceLive))
      )
      expect(result.query).toBe("ask")
      expect(result.email).toBe("ask")
    })

    it("should return deny for denied tools", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* PermissionService
          return service.getPermission("delete_records")
        }).pipe(Effect.provide(PermissionServiceLive))
      )
      expect(result).toBe("deny")
    })

    it("should default to ask for unknown tools", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* PermissionService
          return service.getPermission("unknown_tool")
        }).pipe(Effect.provide(PermissionServiceLive))
      )
      expect(result).toBe("ask")
    })
  })

  describe("checkPermission", () => {
    it("should allow auto-approved tools without prompting", async () => {
      const recorder = UserPromptRecording()

      await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* PermissionService
          yield* service.checkPermission("get_weather", { city: "NYC" })
        }).pipe(
          Effect.provide(Layer.merge(PermissionServiceLive, recorder.layer))
        )
      )

      expect(recorder.getApprovalRequests()).toHaveLength(0)
    })

    it("should fail for denied tools", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* PermissionService
          return yield* service
            .checkPermission("delete_records", { table: "users" })
            .pipe(
              Effect.map(() => "allowed"),
              Effect.catchTag("ToolDeniedError", (e) => Effect.succeed(`denied: ${e.reason}`))
            )
        }).pipe(Effect.provide(Layer.merge(PermissionServiceLive, UserPromptAutoApprove)))
      )
      expect(result).toBe("denied: policy")
    })

    it("should allow when user approves", async () => {
      await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* PermissionService
          yield* service.checkPermission("run_query", { sql: "SELECT *" })
        }).pipe(Effect.provide(Layer.merge(PermissionServiceLive, UserPromptAutoApprove)))
      )
      // No error means it passed
    })

    it("should fail when user denies", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* PermissionService
          return yield* service
            .checkPermission("run_query", { sql: "SELECT *" })
            .pipe(
              Effect.map(() => "allowed"),
              Effect.catchTag("ToolDeniedError", (e) => Effect.succeed(`denied: ${e.reason}`))
            )
        }).pipe(Effect.provide(Layer.merge(PermissionServiceLive, UserPromptAutoDeny)))
      )
      expect(result).toBe("denied: user")
    })

    it("should pass tool name and args to user prompt", async () => {
      const recorder = UserPromptRecording()
      recorder.setNextApproval(true)

      await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* PermissionService
          yield* service.checkPermission("send_email", {
            to: "test@example.com",
            subject: "Hello",
          })
        }).pipe(
          Effect.provide(Layer.merge(PermissionServiceLive, recorder.layer))
        )
      )

      const requests = recorder.getApprovalRequests()
      expect(requests).toHaveLength(1)
      expect(requests[0].toolName).toBe("send_email")
      expect(requests[0].args).toEqual({
        to: "test@example.com",
        subject: "Hello",
      })
    })
  })

  describe("setPermission", () => {
    it("should allow updating permissions at runtime", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* PermissionService

          const initial = service.getPermission("get_weather")
          service.setPermission("get_weather", "deny")
          const afterDeny = service.getPermission("get_weather")
          service.setPermission("get_weather", "auto")
          const afterAuto = service.getPermission("get_weather")

          return { initial, afterDeny, afterAuto }
        }).pipe(Effect.provide(PermissionServiceLive))
      )

      expect(result.initial).toBe("auto")
      expect(result.afterDeny).toBe("deny")
      expect(result.afterAuto).toBe("auto")
    })
  })

  describe("PermissionServiceWithPolicy", () => {
    it("should use custom policy", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* PermissionService
          return {
            custom: service.getPermission("custom_tool"),
            weather: service.getPermission("get_weather"),
          }
        }).pipe(
          Effect.provide(
            PermissionServiceWithPolicy({
              custom_tool: "auto",
              get_weather: "deny",
            })
          )
        )
      )

      expect(result.custom).toBe("auto")
      expect(result.weather).toBe("deny")
    })
  })

  describe("PermissionServiceTest", () => {
    it("should use test overrides", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* PermissionService
          return {
            any: service.getPermission("any_tool"),
            delete: service.getPermission("delete_records"),
          }
        }).pipe(Effect.provide(PermissionServiceTest()))
      )

      expect(result.any).toBe("auto")
      expect(result.delete).toBe("auto")
    })

    it("should allow custom override for checkPermission", async () => {
      const result = await Effect.runPromise(
        Effect.gen(function* () {
          const service = yield* PermissionService
          return yield* service
            .checkPermission("any_tool", {})
            .pipe(
              Effect.map(() => "allowed"),
              Effect.catchTag("ToolDeniedError", () => Effect.succeed("denied"))
            )
        }).pipe(
          Effect.provide(Layer.merge(PermissionServiceTest(), UserPromptAutoApprove))
        )
      )

      expect(result).toBe("allowed")
    })
  })
})

describe("defaultPermissionPolicy", () => {
  it("should have expected tool permissions", () => {
    expect(defaultPermissionPolicy.get_weather).toBe("auto")
    expect(defaultPermissionPolicy.search_web).toBe("auto")
    expect(defaultPermissionPolicy.run_query).toBe("ask")
    expect(defaultPermissionPolicy.send_email).toBe("ask")
    expect(defaultPermissionPolicy.delete_records).toBe("deny")
  })
})
