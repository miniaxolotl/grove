# Social sign-in and connected accounts

Grove uses Clerk's existing sign-in and sign-up components for GitHub, Google,
Microsoft and Apple. Which providers appear is controlled by the Clerk instance,
so provider credentials are configured in Clerk rather than the website bundle.

Both entry routes offer a **Back to Grove** link above the form. Clerk handles
the sign-in/sign-up switch and verification. Without a pending destination,
sign-in returns to `/app` and sign-up continues to `/welcome`. If Clerk keys
are missing, the page explains which action is unavailable and links to support
instead of requesting credentials. See the [local fallback captures](design/screenshots/account-entry/README.md).

## Connecting another account

While signed in, open **Settings → Account → Sign-in & connected accounts**. The section
shows the current user's external accounts and distinguishes verified connections
from accounts that still need verification. Choose **Connect an account** or
**Manage connected accounts**, then **Connected accounts → Connect account** in
the Clerk profile dialog. Complete the selected provider's authorization flow.
**Account help** discloses the profile instructions without hiding connected
identities or verification status. Profile access stays disabled until the current
user is available; this presentation does not change linking permissions.

Clerk handles provider verification, callback state, cancellation, duplicate
identities and disconnect restrictions. Linking through the signed-in profile
attaches the provider to the current Clerk user. Grove's database maps that user's
Clerk subject to its existing account, so memories and agent grants remain tied
to the same account. The panel updates from Clerk's reactive user resource.

For providers using different email addresses, including Apple's Hide My Email,
connect from the existing signed-in profile before using that provider to sign in.
Do not create a second Grove account and expect its memories to be merged.

## Production configuration

- Website: `https://grovenote.app` (see [domain cutover](deploy.md#domain-cutover)).
- Clerk application: `app_3KtGcnwE2Yg0P34l9PVij7LnOTS`.
- Production instance: `ins_3Ktp2ZQ986pL3Dmhk7tJkesRR6A`.
- Clerk issuer: `https://clerk.grovenote.app`; the existing production instance
  and user identities are retained.
- Dedicated Google project: `grove-clerk-auth-2026` (`Grove Authentication`).

The production callback is `https://clerk.grovenote.app/v1/oauth_callback`.
Check each provider's saved callback independently; changing the Clerk domain
does not update a provider's registration. Development uses a separate Clerk
instance. Keep the existing provider applications and stable identifiers; an
identifier containing `usegrove` is not a callback URL to rename.

### Verified domain state — 29 November 2026

The existing Clerk production domain is `grovenote.app`; its DNS, TLS and mail
verification report complete. All four social connections are enabled and allow
sign-in. Their live Clerk client IDs match the saved private inventory:

| Provider  | Clerk production client ID                                                                  |
| --------- | ------------------------------------------------------------------------------------------- |
| GitHub    | `Ov23liUu9OnmcwEZjPSY`                                                                      |
| Google    | `913831798455-k1uv2lgpv8mffqkfp61pg4saq57mcdr3.apps.googleusercontent.com`                  |
| Microsoft | `4772cb1f-a86c-423b-b123-a3efb67e7f4f`                                                      |
| Apple     | `cloud.usegrove.web` (Services ID; retain the existing primary App ID `cloud.usegrove.app`) |

The live website's sign-in form initializes without page errors. All four provider
actions generate authorization requests with these client IDs and
`https://clerk.grovenote.app/v1/oauth_callback`. The 18:15 UTC browser check
intercepts navigation before provider sign-in; it verifies the website's outgoing
configuration, not the provider's full registration or a completed login.

Unauthenticated Google and Apple authorization requests reach sign-in with both
the new callback and the legacy `https://clerk.usegrove.cloud/v1/oauth_callback`.
An unregistered diagnostic path on the new host is rejected: Google reports
`redirect_uri_mismatch`; Apple reports `invalid_request` / `Invalid web redirect url`.
This supports that both callbacks are registered, not that sign-in, token exchange
or account linking completed. It does not enumerate every allowed callback.

GitHub and Microsoft also reach sign-in for the new callback, but do the same for
the invalid control. Those unauthenticated responses cannot verify their registered
callbacks. Current provider-console readback, Google's JavaScript origins/branding,
Apple's private-relay sender and real-account journeys remain unverified. The
October account-linking evidence below does not establish new-domain acceptance.

### Verify the deployed public key

`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` is a build-time input. Updating its saved Vercel
value or redeploying an old `.vercel/output` directory does not replace the key
already compiled into the browser bundle. A READY deployment or HTTP 200 sign-in
document is not sufficient: the form can remain at “Loading sign-in…” while the
old Clerk script host fails CORS.

For a configuration-only repair, use a clean checkout of the **currently admitted
website source**, pull its current production environment, and run an actual
production build before deploying the resulting prebuilt output. Preserve the
release source/version identity and coordinate with the release owner; do not
substitute a newer moving branch or bypass backend/schema admission. Keep pulled
environment files private and remove them after use.

Verify the public-key hostname in the built output before deployment. Then check
the served sign-in document, successfully loaded Clerk scripts and initialized
form in a real browser on `grovenote.app`. The current host must be
`clerk.grovenote.app`, not `clerk.usegrove.cloud`. See the scoped
[browser comparison](design/screenshots/clerk-build/README.md).
Rendering the form is not a completed provider login, email-delivery test or
authenticated API/MCP acceptance; perform those checks separately with the user.

| Provider  | Registration requirements                                                                                                                  | Clerk configuration section  |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- |
| GitHub    | OAuth app, homepage, exact authorization callback, client ID and secret                                                                    | `connection_oauth_github`    |
| Google    | Web OAuth client; External audience published to production; Grove branding, authorized origins and exact redirect                         | `connection_oauth_google`    |
| Microsoft | Entra app supporting organizational and personal accounts; web redirect; client-secret value; email verification claims per Clerk's guide  | `connection_oauth_microsoft` |
| Apple     | App ID with Sign in with Apple, web Services ID, Team ID, Key ID, `.p8` private key, exact return URL and Clerk private-relay email source | `connection_oauth_apple`     |

Configure each connection with `enabled: true`, `authenticatable: true`,
`client_id` and `client_secret` together. Apple additionally needs `team_id` and
`key_id`; its `client_secret` is the complete PEM private key, not a manually
generated client-secret JWT. Validate the partial patch with Clerk's dry-run
before applying it. Never include credentials in Git, command-line arguments,
screenshots or public verification receipts. Maintain the private Grove inventory.

Only basic identity/email scopes are needed. Grove does not request repository,
calendar, email inbox or cloud administration access to sign users in.

### Private recovery inventory

Doppler project `grove`, config `ops`, holds per-provider `*_OAUTH_CONFIG_JSON`
snapshots and corresponding scalar fields. These are private recovery records,
not runtime configuration or an automatically synchronized provider registry.
Never copy credential values from them into source, plans or evidence.
Matching client IDs or internally matching copies do not prove that credentials
remain valid or that a provider's registration is current.

The 29 November readback finds stale domain metadata in that inventory:

- Google's snapshot and `GOOGLE_OAUTH_REDIRECT_URIS` list only the old Clerk
  callback, despite the new callback passing the bounded check above.
  `GOOGLE_OAUTH_JAVASCRIPT_ORIGINS` still lists `https://usegrove.cloud`; its live
  authorized-origin list and branding links have not been read back.
- Apple's snapshot and `APPLE_OAUTH_RELAY_SOURCE` still list
  `bounces+116872475@clkmail.usegrove.cloud`. This is a saved historical sender,
  not a verified current Apple relay registration. Clerk mail verification on the
  new domain does not establish Apple's relay authorization or inbox delivery.
- Microsoft's saved credential expiry is **2027-04-17**. Confirm the actual expiry
  in Entra and rotate the matching Clerk credential before that deadline; do not
  treat the snapshot as a live validity check.

Before using these records for recovery or reconciling them:

1. Read the existing application's authoritative provider settings. Confirm the
   full callback list, Google's JavaScript origins and branding/legal links, and
   Apple's relay sender. Do not replace provider settings with an old snapshot.
2. Preserve stable application/client IDs and deliberately retained legacy
   callbacks. Do not infer that any old-domain value is either required or safe to
   remove solely from the callback probes.
3. Update the JSON snapshot and corresponding scalar fields together from the
   verified settings, preserving credentials and unrelated fields. Read both back;
   record the verification date and remaining limits without secret values.
4. Verify real sign-in, existing-account linking and Apple relay delivery separately
   using the matrix below. Updating a recovery record does not complete these checks.

Current public branding destinations are `https://grovenote.app`,
`https://grovenote.app/privacy` and `https://grovenote.app/terms`; support is
`support@grovenote.app`. Verify their saved provider values instead of assuming
that the working website or its legacy redirects updated the provider console.

## Verification and delivery

For each enabled provider, verify:

1. The provider appears on sign-in and sign-up, and its authorization request uses
   the intended Grove client and exact callback.
2. A real provider sign-in returns to `/app` and can access only that Grove account.
3. From an existing account, connecting another provider preserves both the Clerk
   user ID and `/api/grove/me` account ID. Existing memories remain accessible.
4. Cancelling authorization leaves the session and existing connections usable;
   failed/pending connections are not displayed as verified.
5. A later sign-in through the added provider reaches that same account.
6. Apple's Hide My Email flow can receive verification mail via the registered
   relay source. Microsoft supports both intended account audiences.

Configuration inspection and mocked website checks do not establish successful
real-provider OAuth. Keep completion evidence explicit in the execution status.

### Historical account-linking evidence — October 2026

The [preserved registration and account-linking record](https://github.com/miniaxolotl/grove/blob/0967b7c11bea458bf915c0cc0db3729930bca8cb/documentation/social-sign-in.md)
documents the October setup, provider identifiers, credential-expiry inventory
and real-account checks before the domain cutover. Those checks covered Google
cancellation/linking/subsequent sign-in and verified connections for all four
providers on the existing account. They are historical evidence, not current
provider-console, new-domain login or Apple relay-delivery acceptance.

Provider instructions: [GitHub](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/github),
[Google](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/google),
[Microsoft](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/microsoft),
[Apple](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/apple).
