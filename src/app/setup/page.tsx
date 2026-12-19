import { redirect } from "next/navigation";
import { PasswordInput, TextInput } from "@mantine/core";
import { setupAction } from "@/app/actions/auth";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { AuthCard } from "@/components/AuthCard";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  if ((await db.user.count()) > 0) redirect("/login");
  return (
    <AuthCard
      title="Set up this instance"
      subtitle="Create the first administrator and the organisation you will track."
    >
      <ActionForm action={setupAction}>
        <TextInput name="name" label="Your name" required autoComplete="name" />
        <TextInput name="email" type="email" label="Email" required autoComplete="email" />
        <PasswordInput
          name="password"
          label="Password"
          description="At least 12 characters"
          required
          autoComplete="new-password"
        />
        <TextInput name="tenant" label="Organisation" required />
        <TextInput
          name="businessUnit"
          label="First business unit"
          description="Scans and assets are grouped by business unit"
          required
        />
        <SubmitButton>Create administrator</SubmitButton>
      </ActionForm>
    </AuthCard>
  );
}
