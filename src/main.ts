import { Effect, Console, Layer } from "effect"
import {
  AppConfigService,
  AppConfigLive,
  getDisplayModel,
} from "./config/index.js"
import {
  AgentService,
  AgentServiceLive,
  PermissionService,
  PermissionServiceLive,
  UserPrompt,
  UserPromptLive,
  ToolExecutor,
  ToolExecutorLive,
} from "./services/index.js"
import {
  WeatherService,
  WeatherServiceLive,
  SearchService,
  SearchServiceLive,
  DatabaseService,
  DatabaseServiceLive,
  EmailService,
  EmailServiceLive,
} from "./tools/index.js"

// ============================================================================
// REPL Loop
// ============================================================================

const repl = Effect.gen(function* () {
  const config = yield* AppConfigService
  const agent = yield* AgentService
  const userPrompt = yield* UserPrompt
  const displayModel = getDisplayModel(config)

  yield* Console.log("\nEffect Agent with AI SDK (Refactored)")
  yield* Console.log("=====================================")
  yield* Console.log(`Provider: ${config.provider.toUpperCase()}`)
  yield* Console.log(`Model: ${displayModel}`)
  yield* Console.log(`Mode: ${config.streaming ? "Streaming" : "Non-streaming"}`)
  yield* Console.log("")
  yield* Console.log("Try these commands:")
  yield* Console.log("  - 'weather in New York' (auto-approved)")
  yield* Console.log("  - 'run a database query' (requires approval)")
  yield* Console.log("  - 'send email to bob@example.com' (requires approval)")
  yield* Console.log("  - 'delete old records' (denied by policy)")
  yield* Console.log("  - 'search for effect typescript'")
  yield* Console.log("  - 'quit' to exit")
  yield* Console.log("")

  let running = true

  while (running) {
    const input = yield* userPrompt.prompt("\n> ")

    if (input === "quit" || input === "exit") {
      running = false
      yield* Console.log("Goodbye!")
    } else if (input.length > 0) {
      if (config.streaming) {
        yield* agent.runStreaming(input, (chunk) => process.stdout.write(chunk))
        process.stdout.write("\n")
      } else {
        yield* agent.run(input)
      }
    }
  }
})

// ============================================================================
// Layer Composition - All dependencies wired together
// ============================================================================

const MainLive = Layer.mergeAll(
  AppConfigLive,
  PermissionServiceLive,
  UserPromptLive,
  ToolExecutorLive,
  AgentServiceLive,
  WeatherServiceLive,
  SearchServiceLive,
  DatabaseServiceLive,
  EmailServiceLive
)

// ============================================================================
// Program Entry Point
// ============================================================================

const program = repl.pipe(Effect.provide(MainLive))

Effect.runPromise(program).catch(console.error)
