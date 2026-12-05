"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { api } from "@/components/forms";
import { Button, Modal, useToast } from "@/components/ui";

export function DeleteRecordButton({ href, label, name, description, success, redirectTo, onDeleted, showLabel = false }: {
  href: string;
  label: string;
  name: string;
  description: string;
  success?: string;
  redirectTo?: string;
  onDeleted?: () => void;
  showLabel?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const toast = useToast();

  async function remove() {
    if (busy) return;
    setBusy(true);
    try {
      await api(href, { method: "DELETE" });
      setOpen(false);
      toast.success(success || "Record deleted");
      onDeleted?.();
      if (redirectTo) router.replace(redirectTo);
      router.refresh();
    } catch (error) {
      toast.error("Delete failed", (error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button type="button" variant={showLabel ? "outline" : "ghost"} size={showLabel ? "sm" : "icon"}
        className="text-danger" aria-label={label + " " + name} title={label} onClick={() => setOpen(true)}>
        <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
        {showLabel ? label : null}
      </Button>
      <Modal open={open} title={label} onClose={() => { if (!busy) setOpen(false); }} footer={<>
        <Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
        <Button variant="danger" loading={busy} onClick={remove}>{label}</Button>
      </>}>
        <p className="break-words text-sm font-semibold text-ink">{name}</p>
        <p className="mt-2 text-xs leading-relaxed text-muted">{description}</p>
      </Modal>
    </>
  );
}
