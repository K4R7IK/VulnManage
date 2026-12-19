"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Alert,
  Anchor,
  Button,
  Checkbox,
  FileInput,
  Group,
  List,
  NativeSelect,
  Stack,
  Text,
} from "@mantine/core";

type Props = { businessUnits: { id: string; name: string }[] };

type Result = {
  rows: number;
  created: number;
  updated: number;
  matchedScanned: number;
  removed: number;
  errors: string[];
  errorCount: number;
};

export function InventoryUpload({ businessUnits }: Props) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [bu, setBu] = useState(businessUnits[0]?.id ?? "");
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  async function upload() {
    if (!file) return;
    setBusy(true);
    setFailure(null);
    setResult(null);
    try {
      const query = new URLSearchParams({ businessUnitId: bu, replace: String(replace) });
      const response = await fetch(`/api/inventory?${query}`, { method: "POST", body: file });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? `Upload failed (${response.status})`);
      setResult(body as Result);
      setFile(null);
      router.refresh();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack gap="sm">
      {failure && <Alert color="red">{failure}</Alert>}
      {result && (
        <Alert color={result.errorCount ? "yellow" : "green"} title="Inventory updated">
          <Text size="sm">
            {result.created.toLocaleString()} added, {result.updated.toLocaleString()} updated
            {result.removed ? `, ${result.removed.toLocaleString()} removed` : ""}.{" "}
            {result.matchedScanned > 0 &&
              `${result.matchedScanned.toLocaleString()} matched hosts that scans had already found.`}
          </Text>
          {result.errorCount > 0 && (
            <>
              <Text size="sm" mt="xs">
                {result.errorCount.toLocaleString()} rows were skipped:
              </Text>
              <List size="sm">
                {result.errors.map((line) => (
                  <List.Item key={line}>{line}</List.Item>
                ))}
              </List>
            </>
          )}
        </Alert>
      )}
      <Group align="flex-end" gap="sm">
        <FileInput
          label="Inventory CSV"
          description="One asset per row"
          placeholder="Choose a file"
          accept=".csv,text/csv"
          value={file}
          onChange={setFile}
          w={280}
          clearable
        />
        <NativeSelect
          label="Business unit"
          description="Where these assets belong"
          value={bu}
          onChange={(event) => setBu(event.currentTarget.value)}
          data={businessUnits.map((unit) => ({ value: unit.id, label: unit.name }))}
        />
        <Button onClick={upload} loading={busy} disabled={!file || !bu}>
          Upload inventory
        </Button>
      </Group>
      <Checkbox
        checked={replace}
        onChange={(event) => setReplace(event.currentTarget.checked)}
        label="This file is the complete list for the business unit. Remove assets that are not in it from the inventory."
      />
      <Text size="xs" c="dimmed">
        Columns: hostname, fqdn, ip, mac, os, owner, criticality, environment, description. Each row
        needs at least one of hostname, fqdn, ip or mac.{" "}
        <Anchor href="/inventory-template.csv" size="xs" download>
          Download a template
        </Anchor>
      </Text>
    </Stack>
  );
}
