"use client";

// Mantine's polymorphic `component` prop takes a function, which a server
// component cannot pass across the client boundary. These wrappers do it here.
import type { ReactNode } from "react";
import Link from "next/link";
import {
  Anchor,
  Button,
  Paper,
  type AnchorProps,
  type ButtonProps,
  type PaperProps,
} from "@mantine/core";

type LinkProps = { href: string; children: ReactNode };

export function LinkAnchor(props: AnchorProps & LinkProps) {
  return <Anchor component={Link} {...props} />;
}

export function LinkButton({ disabled, ...props }: ButtonProps & LinkProps) {
  if (disabled) return <Button disabled {...props} />;
  return <Button component={Link} {...props} />;
}

export function LinkPaper(props: PaperProps & LinkProps) {
  return <Paper component={Link} {...props} />;
}
