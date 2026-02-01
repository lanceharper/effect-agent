import { Data } from "effect"

// ============================================================================
// Domain Errors using Effect's Data.TaggedError pattern
// These provide proper type inference and integrate with Effect's error channel
// ============================================================================

/**
 * Error thrown when LLM API calls fail
 */
export class LLMError extends Data.TaggedError("LLMError")<{
  readonly message: string
  readonly cause?: unknown
}> {}

/**
 * Error thrown when tool execution fails
 */
export class ToolExecutionError extends Data.TaggedError("ToolExecutionError")<{
  readonly toolName: string
  readonly message: string
  readonly cause?: unknown
}> {}

/**
 * Error thrown when tool execution is denied by permission policy
 */
export class ToolDeniedError extends Data.TaggedError("ToolDeniedError")<{
  readonly toolName: string
  readonly reason: "policy" | "user"
}> {}

/**
 * Error thrown when tool execution times out
 */
export class ToolTimeoutError extends Data.TaggedError("ToolTimeoutError")<{
  readonly toolName: string
  readonly timeoutMs: number
}> {}

/**
 * Error thrown for configuration issues
 */
export class ConfigError extends Data.TaggedError("ConfigError")<{
  readonly message: string
  readonly key?: string
}> {}

/**
 * Error thrown when user input fails
 */
export class UserInputError extends Data.TaggedError("UserInputError")<{
  readonly message: string
}> {}

// ============================================================================
// Tool Result types - discriminated union for type-safe tool results
// ============================================================================

export type ToolResultSuccess<T> = {
  readonly _tag: "Success"
  readonly value: T
}

export type ToolResultDenied = {
  readonly _tag: "Denied"
  readonly toolName: string
  readonly reason: "policy" | "user"
}

export type ToolResultTimeout = {
  readonly _tag: "Timeout"
  readonly toolName: string
  readonly timeoutMs: number
}

export type ToolResultError = {
  readonly _tag: "Error"
  readonly toolName: string
  readonly message: string
}

export type ToolResult<T> =
  | ToolResultSuccess<T>
  | ToolResultDenied
  | ToolResultTimeout
  | ToolResultError

// ============================================================================
// Constructors for ToolResult
// ============================================================================

export const ToolResult = {
  success: <T>(value: T): ToolResultSuccess<T> => ({
    _tag: "Success",
    value,
  }),

  denied: (toolName: string, reason: "policy" | "user"): ToolResultDenied => ({
    _tag: "Denied",
    toolName,
    reason,
  }),

  timeout: (toolName: string, timeoutMs: number): ToolResultTimeout => ({
    _tag: "Timeout",
    toolName,
    timeoutMs,
  }),

  error: (toolName: string, message: string): ToolResultError => ({
    _tag: "Error",
    toolName,
    message,
  }),

  /**
   * Pattern match on a ToolResult
   */
  match: <T, R>(
    result: ToolResult<T>,
    handlers: {
      onSuccess: (value: T) => R
      onDenied: (toolName: string, reason: "policy" | "user") => R
      onTimeout: (toolName: string, timeoutMs: number) => R
      onError: (toolName: string, message: string) => R
    }
  ): R => {
    switch (result._tag) {
      case "Success":
        return handlers.onSuccess(result.value)
      case "Denied":
        return handlers.onDenied(result.toolName, result.reason)
      case "Timeout":
        return handlers.onTimeout(result.toolName, result.timeoutMs)
      case "Error":
        return handlers.onError(result.toolName, result.message)
    }
  },

  /**
   * Check if result is successful
   */
  isSuccess: <T>(result: ToolResult<T>): result is ToolResultSuccess<T> =>
    result._tag === "Success",

  /**
   * Convert to a display string for the AI
   */
  toDisplayString: <T>(result: ToolResult<T>): string =>
    ToolResult.match(result, {
      onSuccess: (value) => JSON.stringify(value),
      onDenied: (toolName, reason) =>
        `Tool "${toolName}" was denied: ${reason === "policy" ? "blocked by policy" : "rejected by user"}`,
      onTimeout: (toolName, timeoutMs) =>
        `Tool "${toolName}" timed out after ${timeoutMs}ms`,
      onError: (toolName, message) =>
        `Tool "${toolName}" failed: ${message}`,
    }),
}
