/**
 * Model pricing information
 *
 * Prices are in USD per million tokens (MTok)
 * Sources:
 * - https://claude.com/pricing
 * - https://platform.minimax.io/docs/guides/pricing-paygo
 */

export type ModelName =
  | "minimax-m4"
  | "minimax-m3"
  | "minimax-m2.7-highspeed"
  | "minimax-m2.7"
  | "claude-opus-4.5"
  | "claude-opus-4.1"
  | "claude-sonnet-4.5"
  | "claude-3.5-sonnet"
  | "claude-haiku-4.5"
  | "claude-3-opus"
  | "claude-3-haiku";

export type TokenType = "input" | "output" | "cache_creation" | "cache_read";

export type ModelPricing = {
  readonly input: number;
  readonly output: number;
  readonly cache_creation: number;
  readonly cache_read: number;
};

/**
 * Pricing per million tokens (MTok) in USD
 *
 * Note: Claude Sonnet 4.5 has tiered pricing based on prompt length:
 * - ≤200K tokens: $3/$15 (standard tier, used here)
 * - >200K tokens: $6/$22.50 (extended context tier, not implemented)
 * This implementation uses standard Claude pricing as the default approximation.
 * MiniMax-M3 pricing is selected from the total reported input token count.
 */
export const MINIMAX_M3_LONG_CONTEXT_THRESHOLD_TOKENS = 512_000;

export const MINIMAX_M3_LONG_CONTEXT_PRICING: ModelPricing = {
  input: 0.6,
  output: 2.4,
  cache_creation: 0,
  cache_read: 0.12,
};

export const MODEL_PRICING: Record<ModelName, ModelPricing> = {
  "minimax-m4": {
    input: 0.8,
    output: 3.1,
    cache_creation: 0,
    cache_read: 0.05,
  },
  "minimax-m3": {
    input: 0.3,
    output: 1.2,
    cache_creation: 0,
    cache_read: 0.06,
  },
  "minimax-m2.7-highspeed": {
    input: 0.6,
    output: 2.4,
    cache_creation: 0.375,
    cache_read: 0.06,
  },
  "minimax-m2.7": {
    input: 0.3,
    output: 1.2,
    cache_creation: 0.375,
    cache_read: 0.06,
  },
  "claude-opus-4.5": {
    input: 5.0,
    output: 25.0,
    cache_creation: 6.25,
    cache_read: 0.5,
  },
  "claude-opus-4.1": {
    input: 15.0,
    output: 75.0,
    cache_creation: 18.75,
    cache_read: 1.5,
  },
  "claude-sonnet-4.5": {
    input: 3.0,
    output: 15.0,
    cache_creation: 3.75,
    cache_read: 0.3,
  },
  "claude-3.5-sonnet": {
    input: 3.0,
    output: 15.0,
    cache_creation: 3.75,
    cache_read: 0.3,
  },
  "claude-haiku-4.5": {
    input: 1.0,
    output: 5.0,
    cache_creation: 1.25,
    cache_read: 0.1,
  },
  "claude-3-opus": {
    input: 15.0,
    output: 75.0,
    cache_creation: 18.75,
    cache_read: 1.5,
  },
  "claude-3-haiku": {
    input: 0.25,
    output: 1.25,
    cache_creation: 0.3,
    cache_read: 0.03,
  },
} as const;

/**
 * Default pricing for unknown models
 * Uses Claude 3.5 Sonnet pricing as a safe default
 */
export const DEFAULT_MODEL_PRICING: ModelPricing = MODEL_PRICING["claude-3.5-sonnet"];
