import { createHash, randomUUID } from "node:crypto";
import type { MemoryService } from "./index.ts";
import { GroveError, type Principal } from "@lib/shared/contracts";
import {
  proofingScope,
  proofingVersion,
  browserProofingSiteSchema,
  type ProofingConsent,
} from "@lib/shared/proofing-contract";

export class ProofingConsents {
  constructor(private service: MemoryService) {}

  // access() rechecks account lifecycle and the authoritative session revocation
  // even when this is the second access within one already-admitted request.
  private state(principal: Principal, next?: ProofingConsent, site?: string) {
    if (
      site !== undefined &&
      (principal.type !== "oauth" || !principal.connectionId)
    )
      throw new GroveError(
        "forbidden",
        "Connect the browser extension first.",
        403,
      );
    if (
      site === undefined &&
      (principal.type !== "session" || !principal.sessionId)
    )
      throw new GroveError(
        "forbidden",
        "A signed-in editor session is required",
        403,
      );
    return this.service.access(
      principal,
      next ? (site === undefined ? "admin" : "self") : null,
      async ({ trx, account, grant }) => {
        // Store consent scope without raw site origins or any prose.
        const scope =
          site === undefined
            ? proofingScope
            : `grove-browser:${principal.connectionId}:${createHash("sha256").update(browserProofingSiteSchema.parse(site)).digest("hex")}`;
        const key = { accountId: account.id, scope };
        const old = await trx("proofing_consents").where(key).first();
        const current =
          old?.version === proofingVersion &&
          (site === undefined ||
            (!!grant &&
              new Date(old.updatedAt).getTime() >=
                new Date(grant.authorizedAfter).getTime()));
        const enabled = current && !old.revokedAt;
        const consent = {
          enabled,
          automatic: enabled && old.automatic === true,
        };
        if (
          !next ||
          ((!old || current) &&
            consent.enabled === next.enabled &&
            consent.automatic === next.automatic)
        )
          return {
            consent,
            generation: enabled ? String(old.generation) : null,
          };
        const generation = randomUUID();
        if (site !== undefined && !old && next.enabled) {
          const count = await trx("proofing_consents")
            .where({ accountId: account.id })
            .whereLike("scope", `grove-browser:${principal.connectionId}:%`)
            .count("*")
            .first();
          if (Number(count?.count) >= 200)
            throw new GroveError(
              "rate_limited",
              "This connection has too many website choices.",
              429,
            );
        }
        await trx("proofing_consents")
          .insert({
            ...key,
            version: proofingVersion,
            automatic: next.automatic,
            generation,
            updatedAt: trx.fn.now(),
            revokedAt: next.enabled ? null : trx.fn.now(),
          })
          .onConflict(["accountId", "scope"])
          .merge();
        return { consent: next, generation: next.enabled ? generation : null };
      },
    );
  }
  async settings(principal: Principal, next?: ProofingConsent) {
    return (await this.state(principal, next)).consent;
  }
  async browserSettings(
    principal: Principal,
    site: string,
    next?: ProofingConsent,
  ) {
    return (await this.state(principal, next, site)).consent;
  }
  async browserGrant(
    principal: Principal,
    site: string,
    mode: "automatic" | "manual",
    expected?: string,
  ) {
    return this.requireGrant(
      await this.state(principal, undefined, site),
      mode,
      expected,
    );
  }
  async grant(
    principal: Principal,
    mode: "automatic" | "manual",
    expected?: string,
  ) {
    return this.requireGrant(await this.state(principal), mode, expected);
  }
  private requireGrant(
    {
      generation,
      consent,
    }: { generation: string | null; consent: ProofingConsent },
    mode: "automatic" | "manual",
    expected?: string,
  ) {
    if (
      !generation ||
      (mode === "automatic" && !consent.automatic) ||
      (expected && expected !== generation)
    )
      throw new GroveError(
        "proofing_consent_required",
        "Review Enhanced grammar in Writing settings.",
        403,
      );
    return generation;
  }
}
