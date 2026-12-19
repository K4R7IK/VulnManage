"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, FileInput, Group, NativeSelect, Stack, TextInput } from "@mantine/core";

type Props = { businessUnits: { id: string; name: string }[]; maxUploadMb: number };

export function ScanUpload({ businessUnits, maxUploadMb }: Props) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [bu, setBu] = useState(businessUnits[0]?.id ?? "");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ color: string; text: string } | null>(null);

  const isCsv = file?.name.toLowerCase().endsWith(".csv") ?? false;

  async function upload() {
    if (!file) return;
    if (file.size > maxUploadMb * 1024 * 1024) {
      setMessage({ color: "red", text: `The file is larger than ${maxUploadMb} MB.` });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const query = new URLSearchParams({
        name: name || file.name,
        fileName: file.name,
        businessUnitId: bu,
        scanDate: date,
      });
      // The file is sent as the raw body so the server can stream it to disk.
      const response = await fetch(`/api/scans?${query}`, { method: "POST", body: file });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(body.error ?? `Upload failed (${response.status})`);
      setMessage({ color: "green", text: "Upload received. The import is running below." });
      setFile(null);
      setName("");
      router.refresh();
    } catch (error) {
      setMessage({ color: "red", text: error instanceof Error ? error.message : "Upload failed" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack gap="sm">
      {message && <Alert color={message.color}>{message.text}</Alert>}
      <Group align="flex-end" gap="sm">
        <FileInput
          label="Nessus export"
          description=".nessus (recommended) or .csv"
          placeholder="Choose a file"
          accept=".nessus,.xml,.csv"
          value={file}
          onChange={setFile}
          w={280}
          clearable
        />
        <TextInput
          label="Scan name"
          description="Optional"
          value={name}
          onChange={(event) => setName(event.currentTarget.value)}
          maxLength={120}
        />
        <NativeSelect
          label="Business unit"
          description="Where these assets belong"
          value={bu}
          onChange={(event) => setBu(event.currentTarget.value)}
          data={businessUnits.map((unit) => ({ value: unit.id, label: unit.name }))}
        />
        {isCsv && (
          <TextInput
            type="date"
            label="Scan date"
            description="CSV exports carry no date"
            value={date}
            onChange={(event) => setDate(event.currentTarget.value)}
          />
        )}
        <Button onClick={upload} loading={busy} disabled={!file || !bu}>
          Upload
        </Button>
      </Group>
    </Stack>
  );
}
