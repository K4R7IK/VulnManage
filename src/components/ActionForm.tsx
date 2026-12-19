"use client";

import {
  createContext,
  startTransition,
  useActionState,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import { Alert, Button, Stack, type ButtonProps } from "@mantine/core";

export type ActionState = { error?: string; ok?: string } | undefined;
export type FormAction = (state: ActionState, formData: FormData) => Promise<ActionState>;

const PendingContext = createContext(false);

export function ActionForm({ action, children }: { action: FormAction; children: ReactNode }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const form = useRef<HTMLFormElement>(null);

  // Clear the fields after a successful save, never after an error.
  useEffect(() => {
    if (state?.ok) form.current?.reset();
  }, [state]);

  return (
    <form
      ref={form}
      onSubmit={(event) => {
        // Submitting by hand stops React from resetting the form when the
        // action returns a validation error, which would wipe what was typed.
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      <PendingContext value={pending}>
        <Stack gap="sm">
          {state?.error && (
            <Alert color="red" title="Could not save">
              {state.error}
            </Alert>
          )}
          {state?.ok && (
            <Alert color="green" style={{ overflowWrap: "anywhere" }}>
              {state.ok}
            </Alert>
          )}
          {children}
        </Stack>
      </PendingContext>
    </form>
  );
}

export function SubmitButton({ children, ...props }: ButtonProps & { children: ReactNode }) {
  const pending = useContext(PendingContext);
  return (
    <Button type="submit" loading={pending} {...props}>
      {children}
    </Button>
  );
}
