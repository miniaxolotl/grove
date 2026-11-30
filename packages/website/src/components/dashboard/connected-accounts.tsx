"use client";

import { useClerk, useUser } from "@clerk/nextjs";

export function ConnectedAccounts() {
  const { user, isLoaded } = useUser();
  const { openUserProfile } = useClerk();
  const accounts = user?.externalAccounts ?? [];

  return (
    <section
      className="app-panel account-section"
      aria-labelledby="connected-accounts-heading"
    >
      <div className="account-section-heading">
        <h2 id="connected-accounts-heading">
          Sign-in &amp; connected accounts
        </h2>
        <p>
          Add sign-in methods without separating your notes or agent
          connections.
        </p>
      </div>
      {!isLoaded ? (
        <p className="account-section-content text-sm text-muted" role="status">
          Loading connected accounts…
        </p>
      ) : !user ? (
        <p className="account-section-content text-sm text-muted" role="status">
          Connected accounts are unavailable.
        </p>
      ) : accounts.length ? (
        <ul
          className="account-section-content connected-account-list divide-y divide-line"
          aria-label="Connected accounts"
        >
          {accounts.map((account) => (
            <li
              key={account.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium">{account.providerTitle()}</p>
                <p className="mt-1 break-all text-xs text-muted">
                  {account.accountIdentifier()}
                </p>
              </div>
              <span className="rounded-full bg-sage px-3 py-1 text-xs">
                {account.verification?.status === "verified"
                  ? "Connected"
                  : "Verification needed"}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="account-section-content text-sm text-muted">
          You haven’t connected a social account yet.
        </p>
      )}
      <button
        type="button"
        className="app-button secondary"
        disabled={!isLoaded || !user}
        onClick={() => openUserProfile()}
      >
        {accounts.length ? "Manage connected accounts" : "Connect an account"}
      </button>
      <details className="account-section-content account-help">
        <summary>Account help</summary>
        <p>
          In your profile, choose Connected accounts, then Connect account. You
          can also change your email and account security there.
        </p>
      </details>
    </section>
  );
}
