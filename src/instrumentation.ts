export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { failInterruptedScans } = await import("@/lib/import/runner");
  await failInterruptedScans().catch((error) => {
    console.error("Could not reset interrupted scans", error);
  });
}
