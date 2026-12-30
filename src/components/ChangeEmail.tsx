"use client";

import React, { useState } from "react";
import Button from "@/components/Button";
import Input from "@/components/Input";
import { useAuth } from "@/contexts/AuthContext";
import { getAuthErrorCode, getAuthErrorMessage } from "@/lib/authErrors";

type ChangeEmailState =
  | { type: "closed" }
  | { type: "editing"; newEmail: string; password: string; error?: string }
  | { type: "sending"; newEmail: string; password: string }
  | { type: "sent"; newEmail: string };

export default function ChangeEmail() {
  const { currentUser, changeEmail } = useAuth();
  const [state, setState] = useState<ChangeEmailState>({ type: "closed" });

  // Confirming the change needs a password, which other sign-in methods don't have
  const hasPassword = currentUser?.providerData.some(
    (provider) => provider.providerId === "password"
  );

  async function handleSubmit(newEmail: string, password: string) {
    if (newEmail.toLowerCase() === currentUser?.email?.toLowerCase()) {
      setState({
        type: "editing",
        newEmail,
        password,
        error: "This is already your email address.",
      });
      return;
    }

    setState({ type: "sending", newEmail, password });
    try {
      await changeEmail(newEmail, password);
      setState({ type: "sent", newEmail });
    } catch (error: unknown) {
      setState({
        type: "editing",
        newEmail,
        password,
        error: getChangeEmailErrorMessage(error),
      });
    }
  }

  return (
    <div className="py-2">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between">
        <span className="font-medium text-foreground text-sm sm:text-base">
          Email
        </span>
        <div className="flex items-center justify-between gap-3 mt-1 sm:mt-0 min-w-0">
          <span className="text-foreground text-sm sm:text-base text-pretty break-all">
            {currentUser?.email || "Not available"}
          </span>
          {hasPassword && (state.type === "closed" || state.type === "sent") && (
            <Button
              variant="secondary"
              aria-label="Change email"
              onClick={() =>
                setState({ type: "editing", newEmail: "", password: "" })
              }
            >
              Change
            </Button>
          )}
        </div>
      </div>

      {(state.type === "editing" || state.type === "sending") && (
        <ChangeEmailForm
          newEmail={state.newEmail}
          password={state.password}
          error={state.type === "editing" ? state.error : undefined}
          isSending={state.type === "sending"}
          onChange={(newEmail, password) =>
            setState({ type: "editing", newEmail, password })
          }
          onSubmit={handleSubmit}
          onCancel={() => setState({ type: "closed" })}
        />
      )}

      {state.type === "sent" && (
        <div
          role="status"
          className="mt-4 rounded-default bg-primary/10 border border-primary p-4 text-sm text-primary text-pretty"
        >
          If <span className="break-all">{state.newEmail}</span> isn&apos;t
          already used by another account, we sent a link to it. Open it to
          confirm the change, then sign in again with your new email. Until
          then, your current email stays active. Didn&apos;t get it? Check your
          spam folder or try again.
        </div>
      )}
    </div>
  );
}

interface ChangeEmailFormProps {
  newEmail: string;
  password: string;
  error?: string;
  isSending: boolean;
  onChange: (newEmail: string, password: string) => void;
  onSubmit: (newEmail: string, password: string) => void;
  onCancel: () => void;
}

function ChangeEmailForm({
  newEmail,
  password,
  error,
  isSending,
  onChange,
  onSubmit,
  onCancel,
}: ChangeEmailFormProps) {
  return (
    <form
      className="mt-4 space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(newEmail.trim(), password);
      }}
    >
      <Input
        type="email"
        label="New email"
        autoComplete="email"
        required
        disabled={isSending}
        value={newEmail}
        onChange={(value) => onChange(String(value), password)}
      />
      <Input
        type="password"
        label="Current password"
        autoComplete="current-password"
        required
        disabled={isSending}
        value={password}
        onChange={(value) => onChange(newEmail, String(value))}
      />

      {error && (
        <div
          role="alert"
          className="rounded-default border border-cancel/40 bg-cancel/10 p-4 text-sm text-foreground text-pretty"
        >
          {error}
        </div>
      )}

      <div className="flex justify-end gap-3">
        <Button
          type="button"
          variant="secondary"
          onClick={onCancel}
          disabled={isSending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={isSending}>
          {isSending ? "Sending link..." : "Send confirmation link"}
        </Button>
      </div>
    </form>
  );
}

function getChangeEmailErrorMessage(error: unknown): string {
  // The current email is filled in for the user, so only the password can be wrong
  if (getAuthErrorCode(error) === "auth/invalid-credential") {
    return "Incorrect password. Please try again.";
  }
  return getAuthErrorMessage(error);
}
