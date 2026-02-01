import { Effect, Layer, Console } from "effect"
import * as readline from "node:readline"
import { UserPrompt, type UserPromptService } from "./PermissionService.js"

// ============================================================================
// Readline with proper resource management
// ============================================================================

/**
 * Create a readline interface with proper cleanup using acquireRelease
 */
const withReadline = <A, E>(
  use: (rl: readline.Interface) => Effect.Effect<A, E>
): Effect.Effect<A, E> =>
  Effect.acquireUseRelease(
    // Acquire: create the readline interface
    Effect.sync(() =>
      readline.createInterface({
        input: process.stdin,
        output: process.stdout,
      })
    ),
    // Use: run the provided function
    use,
    // Release: always close the interface
    (rl) => Effect.sync(() => rl.close())
  )

/**
 * Prompt the user for input using readline
 */
const promptUserImpl = (question: string): Effect.Effect<string> =>
  withReadline((rl) =>
    Effect.async<string>((resume) => {
      rl.question(question, (answer) => {
        resume(Effect.succeed(answer.trim().toLowerCase()))
      })
    })
  )

/**
 * Request approval from user with formatted display
 */
const requestApprovalImpl = (
  toolName: string,
  args: Record<string, unknown>
): Effect.Effect<boolean> =>
  Effect.gen(function* () {
    yield* Console.log(`\n┌─ Approval Required ─────────────────`)
    yield* Console.log(`│ Tool: ${toolName}`)
    yield* Console.log(
      `│ Args: ${JSON.stringify(args, null, 2).split("\n").join("\n│       ")}`
    )
    yield* Console.log(`└────────────────────────────────────────`)

    const answer = yield* promptUserImpl("Execute? [y/n]: ")
    return answer === "y" || answer === "yes"
  })

// ============================================================================
// Live Implementation
// ============================================================================

const liveUserPromptService: UserPromptService = {
  prompt: promptUserImpl,
  requestApproval: requestApprovalImpl,
}

export const UserPromptLive = Layer.succeed(UserPrompt, liveUserPromptService)

// ============================================================================
// Test Implementations
// ============================================================================

/**
 * Create a test layer that always approves
 */
export const UserPromptAutoApprove = Layer.succeed(UserPrompt, {
  prompt: (_question) => Effect.succeed("y"),
  requestApproval: (_toolName, _args) => Effect.succeed(true),
})

/**
 * Create a test layer that always denies
 */
export const UserPromptAutoDeny = Layer.succeed(UserPrompt, {
  prompt: (_question) => Effect.succeed("n"),
  requestApproval: (_toolName, _args) => Effect.succeed(false),
})

/**
 * Create a test layer with custom responses
 */
export const UserPromptTest = (responses: {
  prompt?: (question: string) => string
  requestApproval?: (toolName: string, args: Record<string, unknown>) => boolean
}): Layer.Layer<UserPrompt> =>
  Layer.succeed(UserPrompt, {
    prompt: (question) =>
      Effect.succeed(responses.prompt?.(question) ?? ""),
    requestApproval: (toolName, args) =>
      Effect.succeed(responses.requestApproval?.(toolName, args) ?? true),
  })

/**
 * Create a test layer that records all prompts for assertions
 */
export const UserPromptRecording = (): {
  layer: Layer.Layer<UserPrompt>
  getPrompts: () => string[]
  getApprovalRequests: () => Array<{ toolName: string; args: Record<string, unknown> }>
  setNextResponse: (response: string) => void
  setNextApproval: (approved: boolean) => void
} => {
  const prompts: string[] = []
  const approvalRequests: Array<{ toolName: string; args: Record<string, unknown> }> = []
  let nextResponse = ""
  let nextApproval = true

  const service: UserPromptService = {
    prompt: (question) => {
      prompts.push(question)
      return Effect.succeed(nextResponse)
    },
    requestApproval: (toolName, args) => {
      approvalRequests.push({ toolName, args })
      return Effect.succeed(nextApproval)
    },
  }

  return {
    layer: Layer.succeed(UserPrompt, service),
    getPrompts: () => [...prompts],
    getApprovalRequests: () => [...approvalRequests],
    setNextResponse: (response) => {
      nextResponse = response
    },
    setNextApproval: (approved) => {
      nextApproval = approved
    },
  }
}
