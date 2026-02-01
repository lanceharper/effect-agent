import { Context, Effect, Layer } from "effect"
import { ToolDeniedError } from "../errors/index.js"

// ============================================================================
// Permission Types
// ============================================================================

export type Permission = "auto" | "ask" | "deny"

export type PermissionPolicy = Record<string, Permission>

// ============================================================================
// UserPrompt Service - abstraction for user interaction
// ============================================================================

export interface UserPromptService {
  /**
   * Prompt the user for input and return their response
   */
  readonly prompt: (question: string) => Effect.Effect<string>

  /**
   * Request approval from the user for a tool execution
   * Returns true if approved, false if denied
   */
  readonly requestApproval: (
    toolName: string,
    args: Record<string, unknown>
  ) => Effect.Effect<boolean>
}

export class UserPrompt extends Context.Tag("UserPrompt")<
  UserPrompt,
  UserPromptService
>() {}

// ============================================================================
// PermissionService - handles permission checking
// ============================================================================

export interface PermissionServiceImpl {
  /**
   * Get the permission level for a tool
   */
  readonly getPermission: (toolName: string) => Permission

  /**
   * Check if a tool can be executed
   * Returns Effect that succeeds with void if allowed, fails with ToolDeniedError if not
   */
  readonly checkPermission: (
    toolName: string,
    args: Record<string, unknown>
  ) => Effect.Effect<void, ToolDeniedError, UserPrompt>

  /**
   * Update the permission for a tool (useful for testing or runtime changes)
   */
  readonly setPermission: (toolName: string, permission: Permission) => void
}

export class PermissionService extends Context.Tag("PermissionService")<
  PermissionService,
  PermissionServiceImpl
>() {}

// ============================================================================
// Default Permission Policy
// ============================================================================

export const defaultPermissionPolicy: PermissionPolicy = {
  get_weather: "auto",
  search_web: "auto",
  run_query: "ask",
  send_email: "ask",
  delete_records: "deny",
}

// ============================================================================
// Live Implementation
// ============================================================================

const makePermissionService = (
  initialPolicy: PermissionPolicy
): PermissionServiceImpl => {
  // Mutable policy map for runtime updates
  const policy = new Map(Object.entries(initialPolicy))

  return {
    getPermission: (toolName) => policy.get(toolName) ?? "ask",

    checkPermission: (toolName, args) =>
      Effect.gen(function* () {
        const permission = policy.get(toolName) ?? "ask"

        switch (permission) {
          case "auto":
            // Auto-approved, nothing to do
            return
          case "deny":
            // Denied by policy
            return yield* Effect.fail(
              new ToolDeniedError({ toolName, reason: "policy" })
            )
          case "ask": {
            // Need to ask user
            const userPrompt = yield* UserPrompt
            const approved = yield* userPrompt.requestApproval(toolName, args)
            if (!approved) {
              return yield* Effect.fail(
                new ToolDeniedError({ toolName, reason: "user" })
              )
            }
            return
          }
        }
      }),

    setPermission: (toolName, permission) => {
      policy.set(toolName, permission)
    },
  }
}

/**
 * Live layer with default permission policy
 */
export const PermissionServiceLive = Layer.succeed(
  PermissionService,
  makePermissionService(defaultPermissionPolicy)
)

/**
 * Create a layer with a custom permission policy
 */
export const PermissionServiceWithPolicy = (policy: PermissionPolicy) =>
  Layer.succeed(PermissionService, makePermissionService(policy))

/**
 * Test layer that auto-approves everything
 */
export const PermissionServiceAutoApprove = Layer.succeed(
  PermissionService,
  makePermissionService({})
).pipe(
  Layer.map((service) => ({
    ...service,
    getPermission: () => "auto" as Permission,
    checkPermission: () => Effect.void,
  }))
)

/**
 * Test layer that auto-approves everything without requiring UserPrompt.
 * 
 * Note: The checkPermission method in the interface requires UserPrompt,
 * but in tests we provide a function that returns Effect.void (which doesn't
 * require UserPrompt). The cast is safe because the test implementation
 * never actually uses UserPrompt.
 */
export const PermissionServiceTest = (
  overrides: Partial<{
    getPermission: (toolName: string) => Permission
    checkPermission: (
      toolName: string,
      args: Record<string, unknown>
    ) => Effect.Effect<void, ToolDeniedError, never>
    setPermission: (toolName: string, permission: Permission) => void
  }> = {}
): Layer.Layer<PermissionService> => {
  // Create a properly typed implementation
  const impl: PermissionServiceImpl = {
    getPermission: overrides.getPermission ?? (() => "auto"),
    checkPermission: (toolName, args) => {
      if (overrides.checkPermission) {
        // User provided a custom implementation - use it but cast to match interface
        return overrides.checkPermission(toolName, args) as Effect.Effect<void, ToolDeniedError, UserPrompt>
      }
      // Default: allow everything
      return Effect.void as Effect.Effect<void, ToolDeniedError, UserPrompt>
    },
    setPermission: overrides.setPermission ?? (() => {}),
  }
  return Layer.succeed(PermissionService, impl)
}
