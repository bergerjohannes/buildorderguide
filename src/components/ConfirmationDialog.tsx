"use client";

import React from "react";
import Button from "./Button";

interface ConfirmationDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  isDestructive?: boolean;
  isBusy?: boolean; // Keeps the dialog open while the confirmed action runs
}

export default function ConfirmationDialog({
  isOpen,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  onConfirm,
  onCancel,
  isDestructive = false,
  isBusy = false,
}: ConfirmationDialogProps) {
  if (!isOpen) return null;

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 bg-muted/80 z-50 backdrop-blur-sm cursor-pointer" onClick={isBusy ? undefined : onCancel} />

      {/* Dialog */}
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
        <div className="bg-background rounded-default shadow-hover max-w-md w-full p-6 pointer-events-auto">
          <h3 className="text-lg font-semibold text-foreground mb-4 text-pretty">
            {title}
          </h3>

          <p className="text-foreground mb-6 text-pretty">{message}</p>

          <div className="flex justify-end space-x-3">
            <Button onClick={onCancel} disabled={isBusy}>{cancelLabel}</Button>

            <Button
              variant={isDestructive ? "danger" : "default"}
              onClick={onConfirm}
              disabled={isBusy}
            >
              {confirmLabel}
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
