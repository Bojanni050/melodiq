import { NextResponse } from "next/server";
import { getPoYoCredits } from "@/lib/providers/poyo";
import { getTempolorCredits } from "@/lib/providers/tempolor";
import { getApiframeCredits } from "@/lib/providers/apiframe";
import { getApimartCredits } from "@/lib/providers/apimart";
import { requireAuth } from "@/lib/require-auth";

// This route is a dashboard widget: it must answer even when one provider is
// unreachable. Without a cap, one provider whose socket hangs (Tempolor's host
// stopped responding on 2026-12-13, connect ETIMEDOUT after ~2 minutes) holds
// Promise.all open until Plesk's 60s proxy timeout answers 504 — and the Studio
// then shows "Niet geconfigureerd" for every provider, including the ones that
// did answer. Each call gets its own deadline; a slow provider shows as
// unconfigured instead of blanking the rest.
const PROVIDER_TIMEOUT_MS = 12_000;

function withTimeout<T>(promise: Promise<T>, fallback: T, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<T>((resolve) => {
    timer = setTimeout(() => {
      console.warn(`[credits] ${label} did not answer within ${PROVIDER_TIMEOUT_MS}ms`);
      resolve(fallback);
    }, PROVIDER_TIMEOUT_MS);
  });

  return Promise.race([promise, deadline]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export async function GET() {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;

  // MiniMax is deliberately absent: it dropped the key-scoped balance endpoint
  // (GET /v1/user_balance answers 404 since 2026-12-13; the replacement
  // /v1/admin/balance only accepts an admin key) and this deployment routes
  // MiniMax through PoYo anyway, so PoYo's balance is the one that matters.
  const [poyoCredits, tempolorCredits, apiframeCredits, apimartCredits] = await Promise.all([
    withTimeout(getPoYoCredits(), null, "poyo"),
    withTimeout(getTempolorCredits(), null, "tempolor"),
    withTimeout(getApiframeCredits(), null, "apiframe"),
    withTimeout(getApimartCredits(), null, "apimart"),
  ]);

  return NextResponse.json({
    lyria: "Pay-per-use",
    poyo: poyoCredits,
    tempolor: tempolorCredits,
    apiframe: apiframeCredits,
    apimart: apimartCredits,
  });
}
