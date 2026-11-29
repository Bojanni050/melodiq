/**
 * Turns a failed LyricIQ call into a message that names the actual cause.
 *
 * callLLM already throws descriptive provider errors ("DeepInfra request failed
 * (HTTP 401): ...", "No deepinfra LLM provider configured. ..."). The route used
 * to throw that away and answer "AI provider failed", and the client replaced it
 * with "couldn't improve this section. Please try again." — which is why a
 * misconfigured LyricIQ provider looked like a random glitch.
 */
export function lyricIqErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const detail = raw.trim();

  if (!detail) return "LyricIQ: the AI provider returned no response.";

  const message = /^LyricIQ:/i.test(detail) ? detail : `LyricIQ: ${detail}`;

  // A missing key is a settings problem, not a transient failure — point at the
  // exact place the user has to fix it.
  if (/no .* LLM provider configured/i.test(detail)) {
    return `${message} (Settings → AI Routing → LyricIQ provider)`;
  }

  return message;
}
