"use client";

// The round check inside a server form: it flips the moment it's tapped
// instead of waiting for the save to come back.

import type { ButtonHTMLAttributes } from "react";
import { useFormStatus } from "react-dom";

export function TaskCheckSubmit({
  checked,
  disabled,
  ...rest
}: { checked: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" data-checked={checked !== pending ? "" : undefined} disabled={disabled || pending} {...rest} />
  );
}
