import { redirect } from "next/navigation";
import { PasswordInput, TextInput } from "@mantine/core";
import { loginAction } from "@/app/actions/auth";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { AuthCard } from "@/components/AuthCard";
import { getUser } from "@/lib/auth";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if ((await db.user.count()) === 0) redirect("/setup");
  if (await getUser()) redirect("/dashboard");
  return (
    <AuthCard title="Sign in">
      <ActionForm action={loginAction}>
        <TextInput name="email" type="email" label="Email" required autoComplete="email" />
        <PasswordInput name="password" label="Password" required autoComplete="current-password" />
        <SubmitButton>Sign in</SubmitButton>
      </ActionForm>
    </AuthCard>
  );
}
