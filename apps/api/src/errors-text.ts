/** Sentences shown in the app. Upstream error bodies are never forwarded: they may echo request data. */
export function describe(code: string, provider: string): string {
  const messages: Record<string, string> = {
    provider_auth: `${provider} rejected the API key. Check it in Settings > Models.`,
    provider_model_not_found: `${provider} does not know this model. Check the model list in Settings > Models.`,
    provider_rate_limited: `${provider} is rate limiting requests. Try again in a moment.`,
    provider_rejected: `${provider} rejected the request (400 or 413).`,
    provider_error: `${provider} returned a server error.`,
    provider_unreachable: `Network error contacting ${provider}. Check the base URL in Settings > Models.`,
    provider_timeout: `${provider} did not answer in time.`,
    provider_bad_response: `${provider} sent a response that could not be read.`,
    stream_interrupted: `The connection to ${provider} was interrupted.`,
    blocked_address: "That base URL points to a private address, which this server does not allow. Change it in Settings > Models.",
  };
  return messages[code] ?? "Something went wrong on the server.";
}
