import { describe, it, expect } from "bun:test"
import { Effect } from "effect"
import {
  LLMError,
  ToolExecutionError,
  ToolDeniedError,
  ToolTimeoutError,
  ConfigError,
  UserInputError,
  ToolResult,
} from "../src/errors/index.js"

describe("Error Types", () => {
  describe("LLMError", () => {
    it("should have correct tag", () => {
      const error = new LLMError({ message: "test error" })
      expect(error._tag).toBe("LLMError")
      expect(error.message).toBe("test error")
    })

    it("should include cause when provided", () => {
      const cause = new Error("underlying error")
      const error = new LLMError({ message: "test", cause })
      expect(error.cause).toBe(cause)
    })

    it("should be catchable by tag", async () => {
      const result = await Effect.runPromise(
        Effect.fail(new LLMError({ message: "fail" })).pipe(
          Effect.catchTag("LLMError", (e) => Effect.succeed(`caught: ${e.message}`))
        )
      )
      expect(result).toBe("caught: fail")
    })
  })

  describe("ToolExecutionError", () => {
    it("should have correct properties", () => {
      const error = new ToolExecutionError({
        toolName: "test_tool",
        message: "execution failed",
      })
      expect(error._tag).toBe("ToolExecutionError")
      expect(error.toolName).toBe("test_tool")
      expect(error.message).toBe("execution failed")
    })
  })

  describe("ToolDeniedError", () => {
    it("should have policy reason", () => {
      const error = new ToolDeniedError({
        toolName: "delete_records",
        reason: "policy",
      })
      expect(error._tag).toBe("ToolDeniedError")
      expect(error.toolName).toBe("delete_records")
      expect(error.reason).toBe("policy")
    })

    it("should have user reason", () => {
      const error = new ToolDeniedError({
        toolName: "send_email",
        reason: "user",
      })
      expect(error.reason).toBe("user")
    })
  })

  describe("ToolTimeoutError", () => {
    it("should have timeout duration", () => {
      const error = new ToolTimeoutError({
        toolName: "slow_tool",
        timeoutMs: 10000,
      })
      expect(error._tag).toBe("ToolTimeoutError")
      expect(error.toolName).toBe("slow_tool")
      expect(error.timeoutMs).toBe(10000)
    })
  })

  describe("ConfigError", () => {
    it("should have message and optional key", () => {
      const error = new ConfigError({
        message: "invalid config",
        key: "API_KEY",
      })
      expect(error._tag).toBe("ConfigError")
      expect(error.message).toBe("invalid config")
      expect(error.key).toBe("API_KEY")
    })
  })

  describe("UserInputError", () => {
    it("should have message", () => {
      const error = new UserInputError({ message: "invalid input" })
      expect(error._tag).toBe("UserInputError")
      expect(error.message).toBe("invalid input")
    })
  })
})

describe("ToolResult", () => {
  describe("constructors", () => {
    it("should create success result", () => {
      const result = ToolResult.success({ data: "test" })
      expect(result._tag).toBe("Success")
      expect(result.value).toEqual({ data: "test" })
    })

    it("should create denied result", () => {
      const result = ToolResult.denied("test_tool", "policy")
      expect(result._tag).toBe("Denied")
      expect(result.toolName).toBe("test_tool")
      expect(result.reason).toBe("policy")
    })

    it("should create timeout result", () => {
      const result = ToolResult.timeout("test_tool", 5000)
      expect(result._tag).toBe("Timeout")
      expect(result.toolName).toBe("test_tool")
      expect(result.timeoutMs).toBe(5000)
    })

    it("should create error result", () => {
      const result = ToolResult.error("test_tool", "something went wrong")
      expect(result._tag).toBe("Error")
      expect(result.toolName).toBe("test_tool")
      expect(result.message).toBe("something went wrong")
    })
  })

  describe("isSuccess", () => {
    it("should return true for success results", () => {
      const success = ToolResult.success("value")
      expect(ToolResult.isSuccess(success)).toBe(true)
    })

    it("should return false for non-success results", () => {
      expect(ToolResult.isSuccess(ToolResult.denied("t", "user"))).toBe(false)
      expect(ToolResult.isSuccess(ToolResult.timeout("t", 1000))).toBe(false)
      expect(ToolResult.isSuccess(ToolResult.error("t", "err"))).toBe(false)
    })
  })

  describe("match", () => {
    it("should match success", () => {
      const result = ToolResult.success(42)
      const matched = ToolResult.match(result, {
        onSuccess: (v) => `success: ${v}`,
        onDenied: () => "denied",
        onTimeout: () => "timeout",
        onError: () => "error",
      })
      expect(matched).toBe("success: 42")
    })

    it("should match denied", () => {
      const result = ToolResult.denied("tool", "user")
      const matched = ToolResult.match(result, {
        onSuccess: () => "success",
        onDenied: (name, reason) => `denied: ${name} (${reason})`,
        onTimeout: () => "timeout",
        onError: () => "error",
      })
      expect(matched).toBe("denied: tool (user)")
    })

    it("should match timeout", () => {
      const result = ToolResult.timeout("tool", 5000)
      const matched = ToolResult.match(result, {
        onSuccess: () => "success",
        onDenied: () => "denied",
        onTimeout: (name, ms) => `timeout: ${name} after ${ms}ms`,
        onError: () => "error",
      })
      expect(matched).toBe("timeout: tool after 5000ms")
    })

    it("should match error", () => {
      const result = ToolResult.error("tool", "failed")
      const matched = ToolResult.match(result, {
        onSuccess: () => "success",
        onDenied: () => "denied",
        onTimeout: () => "timeout",
        onError: (name, msg) => `error: ${name} - ${msg}`,
      })
      expect(matched).toBe("error: tool - failed")
    })
  })

  describe("toDisplayString", () => {
    it("should format success result as JSON", () => {
      const result = ToolResult.success({ temp: 72 })
      const display = ToolResult.toDisplayString(result)
      expect(display).toBe('{"temp":72}')
    })

    it("should format denied result with policy reason", () => {
      const result = ToolResult.denied("delete_records", "policy")
      const display = ToolResult.toDisplayString(result)
      expect(display).toContain("delete_records")
      expect(display).toContain("denied")
      expect(display).toContain("blocked by policy")
    })

    it("should format denied result with user reason", () => {
      const result = ToolResult.denied("send_email", "user")
      const display = ToolResult.toDisplayString(result)
      expect(display).toContain("send_email")
      expect(display).toContain("rejected by user")
    })

    it("should format timeout result", () => {
      const result = ToolResult.timeout("slow_tool", 10000)
      const display = ToolResult.toDisplayString(result)
      expect(display).toContain("slow_tool")
      expect(display).toContain("timed out")
      expect(display).toContain("10000ms")
    })

    it("should format error result", () => {
      const result = ToolResult.error("run_query", "SQL syntax error")
      const display = ToolResult.toDisplayString(result)
      expect(display).toContain("run_query")
      expect(display).toContain("failed")
      expect(display).toContain("SQL syntax error")
    })
  })
})
