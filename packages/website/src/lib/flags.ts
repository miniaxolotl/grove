import "server-only";
import { auth } from "@clerk/nextjs/server";
import { flag, dedupe } from "flags/next";
import { vercelAdapter } from "@flags-sdk/vercel";
import {
  billingFlagKey,
  billingPriceFlagKey,
  billingPriceYearlyFlagKey,
} from "@lib/shared/billing";
import { miMoTtsFlagKey } from "@lib/shared/speech-voices";

const identify = dedupe(async () => {
  if (!process.env.CLERK_SECRET_KEY) return {};
  const { userId } = await auth();
  return userId ? { user: { id: userId } } : {};
});
export const billingEnabled = flag<boolean, { user?: { id: string } }>({
  key: billingFlagKey,
  description:
    "Offer Free and Pro subscriptions and enforce plan usage allowances",
  defaultValue: true,
  identify,
  adapter: vercelAdapter,
});
export const billingMonthlyUsd = flag<number, { user?: { id: string } }>({
  key: billingPriceFlagKey,
  description: "Monthly USD price for new Grove Pro subscriptions",
  defaultValue: 19.99,
  identify,
  adapter: vercelAdapter,
});
export const billingYearlyUsd = flag<number, { user?: { id: string } }>({
  key: billingPriceYearlyFlagKey,
  description: "Yearly USD price for new Grove Pro subscriptions",
  defaultValue: 159,
  identify,
  adapter: vercelAdapter,
});

export async function showBilling() {
  if (process.env.BILLING_CONFIGURED !== "true") return false;
  return billingEnabled();
}

export const miMoTtsEnabled = flag<boolean>({
  key: miMoTtsFlagKey,
  description: "Enable the Moss read-aloud voice",
  defaultValue: false,
  adapter: vercelAdapter,
});
