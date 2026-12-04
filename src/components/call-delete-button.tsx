"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { Button, useToast } from "@/components/ui";
import { api } from "@/components/forms";

export function CallDeleteButton({ id, reference }: { id: string; reference: string }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  return (
    <Button
      size="icon"
      variant="ghost"
      aria-label={`Delete ${reference}`}
      title={`Delete ${reference}`}
      loading={busy}
      onClick={async () => {
        if (!window.confirm(`Delete ${reference}? Its transcript, audit and reviews will be removed permanently.`)) return;
        setBusy(true);
        try {
          await api(`/api/calls/${id}`, { method: "DELETE" });
          toast.success("Call deleted", `${reference} was removed.`);
          router.refresh();
        } catch (err) {
          toast.error("Delete failed", (err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Trash2 className="h-3.5 w-3.5" />
    </Button>
  );
}
