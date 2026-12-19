import { Alert, PasswordInput, TextInput } from "@mantine/core";
import { acceptInviteAction } from "@/app/actions/auth";
import { ActionForm, SubmitButton } from "@/components/ActionForm";
import { AuthCard } from "@/components/AuthCard";
import { sha256 } from "@/lib/auth";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await db.invite.findUnique({
    where: { tokenHash: sha256(token) },
    include: { tenant: true },
  });
  const valid = invite && !invite.usedAt && invite.expiresAt > new Date();

  if (!valid) {
    return (
      <AuthCard title="Invite not valid">
        <Alert color="red">
          This invite link has expired or was already used. Ask your administrator for a new one.
        </Alert>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Create your account" subtitle={`You were invited to ${invite.tenant.name}.`}>
      <ActionForm action={acceptInviteAction}>
        <input type="hidden" name="token" value={token} />
        <TextInput label="Email" value={invite.email} readOnly />
        <TextInput name="name" label="Your name" required autoComplete="name" />
        <PasswordInput
          name="password"
          label="Password"
          description="At least 12 characters"
          required
          autoComplete="new-password"
        />
        <SubmitButton>Create account</SubmitButton>
      </ActionForm>
    </AuthCard>
  );
}
