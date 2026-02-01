import { Config, Layer, Effect, Context } from "effect"

// ============================================================================
// Type definitions
// ============================================================================

export type LLMProvider = "anthropic" | "openai"

export interface AppConfig {
  readonly provider: LLMProvider
  readonly model: string
  readonly streaming: boolean
  readonly defaultTimeout: number
}

// ============================================================================
// Configuration Layer using Effect Config
// ============================================================================

const LLMProviderConfig = Config.literal("anthropic", "openai")("LLM_PROVIDER").pipe(
  Config.withDefault("openai" as LLMProvider)
)

const ModelConfig = Config.string("MODEL").pipe(
  Config.withDefault("")
)

const StreamingConfig = Config.boolean("STREAMING").pipe(
  Config.withDefault(false)
)

const DefaultTimeoutConfig = Config.number("TOOL_TIMEOUT_MS").pipe(
  Config.withDefault(10000)
)

/**
 * Combined application config
 */
export const AppConfigConfig = Config.all({
  provider: LLMProviderConfig,
  model: ModelConfig,
  streaming: StreamingConfig,
  defaultTimeout: DefaultTimeoutConfig,
})

// ============================================================================
// AppConfig Service
// ============================================================================

export class AppConfigService extends Context.Tag("AppConfigService")<
  AppConfigService,
  AppConfig
>() {}

/**
 * Live layer that loads config from environment
 */
export const AppConfigLive = Layer.effect(
  AppConfigService,
  Effect.gen(function* () {
    const config = yield* AppConfigConfig
    return config
  })
)

/**
 * Create a test layer with specific config values
 */
export const AppConfigTest = (config: Partial<AppConfig>) =>
  Layer.succeed(
    AppConfigService,
    {
      provider: config.provider ?? "openai",
      model: config.model ?? "gpt-4o",
      streaming: config.streaming ?? false,
      defaultTimeout: config.defaultTimeout ?? 10000,
    }
  )

// ============================================================================
// Helper to get display model name
// ============================================================================

export const getDisplayModel = (config: AppConfig): string =>
  config.model || (config.provider === "openai" ? "gpt-4o" : "claude-sonnet-4-20250514")
