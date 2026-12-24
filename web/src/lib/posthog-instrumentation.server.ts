import type { Instrumentation } from "next";
import { getPostHogServer } from "@/lib/posthog-server";

/**
 * Server-side PostHog wiring, called from `src/instrumentation.ts`. Both
 * functions do nothing without a PostHog key.
 */

/**
 * Sends LLM analytics to PostHog: the AI SDK emits gen_ai.* OpenTelemetry
 * spans for streamText / generateText through the integration registered here,
 * and PostHogSpanProcessor ships them as $ai_generation events with tokens,
 * latency, and cost.
 */
export async function startLlmAnalytics(): Promise<void> {
  if (!process.env.NEXT_PUBLIC_POSTHOG_KEY) return;

  const { NodeSDK } = await import("@opentelemetry/sdk-node");
  const { resourceFromAttributes } = await import("@opentelemetry/resources");
  const { PostHogSpanProcessor } = await import("@posthog/ai/otel");
  const { registerTelemetry } = await import("ai");
  const { OpenTelemetry } = await import("@ai-sdk/otel");

  const sdk = new NodeSDK({
    resource: resourceFromAttributes({
      "service.name": "volunteer-portal",
    }),
    spanProcessors: [
      new PostHogSpanProcessor({
        projectToken: process.env.NEXT_PUBLIC_POSTHOG_KEY,
        host: process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com",
      }),
    ],
  });
  sdk.start();

  registerTelemetry(
    new OpenTelemetry({
      // PostHog attributes a generation to a person through this attribute.
      enrichSpan: ({ runtimeContext }) => {
        const distinctId = runtimeContext?.posthog_distinct_id;
        return typeof distinctId === "string"
          ? { "ai.telemetry.metadata.posthog_distinct_id": distinctId }
          : undefined;
      },
    }),
  );
}

/**
 * Reports an error Next caught while handling a request, with the route it hit.
 * Sends the route pattern (`/surveys/[token]`), not the URL: real paths and
 * query strings can hold survey and password reset tokens.
 */
export function captureRequestError(
  error: unknown,
  request: Parameters<Instrumentation.onRequestError>[1],
  context: Parameters<Instrumentation.onRequestError>[2],
): void {
  if (!process.env.NEXT_PUBLIC_POSTHOG_KEY) return;

  getPostHogServer().captureException(
    error instanceof Error ? error : new Error(String(error)),
    browserDistinctId(request.headers.cookie),
    {
      route: context.routePath,
      route_type: context.routeType,
      method: request.method,
    },
  );
}

/**
 * PostHog's distinct_id from the browser's cookie, so a server error is
 * attributed to the same person as their browser events.
 */
function browserDistinctId(
  cookieHeader: string | string[] | undefined,
): string | undefined {
  const cookies = Array.isArray(cookieHeader)
    ? cookieHeader.join("; ")
    : cookieHeader;
  const match = cookies?.match(/ph_phc_.*?_posthog=([^;]+)/);
  if (!match?.[1]) return undefined;
  try {
    const parsed = JSON.parse(decodeURIComponent(match[1])) as {
      distinct_id?: string;
    };
    return parsed.distinct_id;
  } catch {
    return undefined; // Malformed cookie: report without a person
  }
}
