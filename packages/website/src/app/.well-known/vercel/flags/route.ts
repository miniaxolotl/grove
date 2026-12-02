import { createFlagsDiscoveryEndpoint } from "flags/next";
import { getProviderData } from "@flags-sdk/vercel";
import {
  billingEnabled,
  billingMonthlyUsd,
  billingYearlyUsd,
  miMoTtsEnabled,
} from "@/lib/flags";

export const GET = createFlagsDiscoveryEndpoint(() =>
  getProviderData({
    billingEnabled,
    billingMonthlyUsd,
    billingYearlyUsd,
    miMoTtsEnabled,
  }),
);
