"use client";

import { TokenCreatedModalProps } from "@/types/artifactoryTokenTypes";
import { useEffect, useState } from "react";


export default function TokenCreatedModal({
  isOpen,
  token,
  isCreating = false,
  onCreateToken,
  onClose,
}: TokenCreatedModalProps) {
  const [tokenName, setTokenName] = useState("");
  const [error, setError] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [copied, setCopied] = useState(false);

  // Token is available = creation completed
  const tokenCreated = !!token;

  useEffect(() => {
    if (!isOpen) {
      setTokenName("");
      setError("");
      setShowToken(false);
      setCopied(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const validateTokenName = (value: string) => {
    const name = value.trim();

    if (!name) {
      return "Token name is required.";
    }

    if (name.length < 3) {
      return "Token name must be at least 3 characters.";
    }

    if (name.length > 50) {
      return "Token name must not exceed 50 characters.";
    }

    // Allow letters, numbers, spaces, -, _
    if (!/^[a-zA-Z0-9][a-zA-Z0-9 _/-]*$/.test(name)) {
      return "Token name can only contain letters, numbers, spaces, hyphens, and underscores.";
    }

    return "";
  };

  const handleTokenNameChange = (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const value = event.target.value;

    setTokenName(value);

    if (error) {
      setError(validateTokenName(value));
    }
  };

  const handleCreateToken = () => {
    const validationError = validateTokenName(tokenName);

    if (validationError) {
      setError(validationError);
      return;
    }

    setError("");

    onCreateToken(tokenName.trim());
  };

  const handleCopy = async () => {
    if (!token?.access_token) return;

    try {
      await navigator.clipboard.writeText(token.access_token);
      setCopied(true);

      setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch (error) {
      console.error("Failed to copy token", error);
    }
  };

  const handleClose = () => {
    if (isCreating) return;

    setTokenName("");
    setError("");
    setShowToken(false);
    setCopied(false);

    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-2xl overflow-hidden rounded-xl bg-white shadow-2xl">

        {/* =====================================================
            HEADER
        ====================================================== */}
        <div className="flex items-center justify-between border-b border-gray-200 px-6 py-5">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">
              {tokenCreated ? "Access Token Created" : "Create Access Token"}
            </h2>

            <p className="mt-1 text-sm text-gray-500">
              {tokenCreated
                ? "Your access token has been created successfully."
                : "Create a personal access token for API access."}
            </p>
          </div>

          <button
            type="button"
            onClick={handleClose}
            disabled={isCreating}
            className="rounded-md p-2 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600 disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        {/* =====================================================
            STEP 1 - CREATE TOKEN
        ====================================================== */}

        {!tokenCreated && (
          <div className="px-6 py-7">

            <div className="mx-auto max-w-xl">

              <div className="mb-6">
                <label
                  htmlFor="token-name"
                  className="mb-2 block text-sm font-medium text-gray-900"
                >
                  Token Name
                  <span className="ml-1 text-red-500">*</span>
                </label>

                <div className="relative">
                  <input
                    id="token-name"
                    type="text"
                    value={tokenName}
                    onChange={handleTokenNameChange}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        handleCreateToken();
                      }
                    }}
                    maxLength={50}
                    disabled={isCreating}
                    placeholder="e.g. Production API Token"
                    className={`w-full rounded-lg border px-4 py-3 pr-16 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 ${
                      error
                        ? "border-red-400 focus:border-red-500 focus:ring-2 focus:ring-red-100"
                        : "border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                    } disabled:cursor-not-allowed disabled:bg-gray-50`}
                    autoFocus
                  />

                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400">
                    {tokenName.length}/50
                  </span>
                </div>

                {error ? (
                  <p className="mt-2 text-sm text-red-600">
                    {error}
                  </p>
                ) : (
                  <p className="mt-2 text-xs text-gray-500">
                    Use a descriptive name so you can easily identify this
                    token later.
                  </p>
                )}
              </div>

              {/* Info */}
              <div className="mb-7 rounded-lg border border-blue-100 bg-blue-50 p-4">
                <div className="flex gap-3">
                  <div className="mt-0.5 text-blue-600">
                    ℹ
                  </div>

                  <div>
                    <p className="text-sm font-medium text-blue-900">
                      Keep your token secure
                    </p>

                    <p className="mt-1 text-sm leading-5 text-blue-800">
                      Your token will be displayed only once after it is
                      created. Make sure you save it in a secure location.
                    </p>
                  </div>
                </div>
              </div>

              {/* Create button */}
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={isCreating}
                  className="rounded-lg border border-gray-300 bg-white px-5 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  onClick={handleCreateToken}
                  disabled={isCreating}
                  className="inline-flex min-w-[130px] items-center justify-center gap-2 rounded-lg bg-gray-900 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isCreating ? (
                    <>
                      <svg
                        className="h-4 w-4 animate-spin"
                        viewBox="0 0 24 24"
                        fill="none"
                      >
                        <circle
                          className="opacity-25"
                          cx="12"
                          cy="12"
                          r="10"
                          stroke="currentColor"
                          strokeWidth="4"
                        />

                        <path
                          className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
                        />
                      </svg>

                      Creating...
                    </>
                  ) : (
                    "Create Token"
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* =====================================================
            STEP 2 - TOKEN CREATED
        ====================================================== */}

        {tokenCreated && (
          <>
            <div className="max-h-[75vh] overflow-y-auto px-6 py-5">

              {/* Warning */}
              <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-4">
                <div className="flex gap-3">
                  <div className="mt-0.5 text-amber-600">
                    ⚠
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold text-amber-900">
                      Save your access token now
                    </h3>

                    <p className="mt-1 text-sm leading-5 text-amber-800">
                      This access token will only be shown once. We do not
                      store the token, and you will not be able to view it
                      again after closing this window.
                    </p>
                  </div>
                </div>
              </div>

              {/* Access Token */}
              <div className="mb-6">
                <label className="mb-2 block text-sm font-medium text-gray-700">
                  Access Token
                </label>

                <div className="flex overflow-hidden rounded-lg border border-gray-300">

                  <div className="min-w-0 flex-1 bg-gray-50 px-4 py-3">
                    <code className="block overflow-x-auto whitespace-nowrap text-sm text-gray-800">
                      {showToken
                        ? token.access_token
                        : "••••••••••••••••••••••••••••••••••••••••"}
                    </code>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowToken((prev) => !prev)}
                    className="border-l border-gray-300 bg-white px-4 text-sm font-medium text-gray-700 hover:bg-gray-50"
                  >
                    {showToken ? "Hide" : "Show"}
                  </button>

                  <button
                    type="button"
                    onClick={handleCopy}
                    className="border-l border-gray-300 bg-white px-4 text-sm font-medium text-blue-600 hover:bg-blue-50"
                  >
                    {copied ? "Copied!" : "Copy"}
                  </button>
                </div>

                <p className="mt-2 text-xs text-gray-500">
                  Store this token securely. For security reasons, it cannot
                  be retrieved later.
                </p>
              </div>

              {/* Token Details */}
              <div>
                <h3 className="mb-3 text-base font-semibold text-gray-900">
                  Token Details
                </h3>

                <div className="overflow-hidden rounded-lg border border-gray-200">
                  <dl className="divide-y divide-gray-200">

                    {token.token_id && (
                      <div className="grid grid-cols-3 gap-4 px-4 py-3">
                        <dt className="text-sm font-medium text-gray-500">
                          Token ID
                        </dt>

                        <dd className="col-span-2 break-all text-sm text-gray-900">
                          {token.token_id}
                        </dd>
                      </div>
                    )}

                    {token.subject && (
                      <div className="grid grid-cols-3 gap-4 px-4 py-3">
                        <dt className="text-sm font-medium text-gray-500">
                          Subject
                        </dt>

                        <dd className="col-span-2 break-all text-sm text-gray-900">
                          {token.subject}
                        </dd>
                      </div>
                    )}

                    {token.description && (
                      <div className="grid grid-cols-3 gap-4 px-4 py-3">
                        <dt className="text-sm font-medium text-gray-500">
                          Description
                        </dt>

                        <dd className="col-span-2 text-sm text-gray-900">
                          {token.description}
                        </dd>
                      </div>
                    )}

                    {token.scope && (
                      <div className="grid grid-cols-3 gap-4 px-4 py-3">
                        <dt className="text-sm font-medium text-gray-500">
                          Scope
                        </dt>

                        <dd className="col-span-2 break-all text-sm text-gray-900">
                          {token.scope}
                        </dd>
                      </div>
                    )}

                    {token.issued_at && (
                      <div className="grid grid-cols-3 gap-4 px-4 py-3">
                        <dt className="text-sm font-medium text-gray-500">
                          Issued At
                        </dt>

                        <dd className="col-span-2 text-sm text-gray-900">
                          {token.issued_at}
                        </dd>
                      </div>
                    )}

                    {token.expires_at && (
                      <div className="grid grid-cols-3 gap-4 px-4 py-3">
                        <dt className="text-sm font-medium text-gray-500">
                          Expires At
                        </dt>

                        <dd className="col-span-2 text-sm text-gray-900">
                          {token.expires_at}
                        </dd>
                      </div>
                    )}

                    {token.refreshable !== undefined && (
                      <div className="grid grid-cols-3 gap-4 px-4 py-3">
                        <dt className="text-sm font-medium text-gray-500">
                          Refreshable
                        </dt>

                        <dd className="col-span-2 text-sm text-gray-900">
                          {token.refreshable ? "Yes" : "No"}
                        </dd>
                      </div>
                    )}

                  </dl>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="flex justify-end border-t border-gray-200 bg-gray-50 px-6 py-4">
              <button
                type="button"
                onClick={handleClose}
                className="rounded-lg bg-gray-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-gray-800"
              >
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

