"use client";

import { Spinner } from "@/components/ui/spinner";
import { useState } from "react";
import { FileDown } from "lucide-react";
import { DropdownMenuItem } from "./ui/dropdown-menu";
import { Button } from "./ui/button";
import { toast } from "./ui/toast";

export function ExportPurchases({
  asMenuItem = false,
  endpoint = "/api/order/export",
}: {
  asMenuItem?: boolean;
  endpoint?: string;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleExport = async () => {
    if (loading) return;
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(endpoint, { cache: "no-store" });

      if (!response.ok) {
        let message = "Export failed";
        try {
          const body = await response.json();
          message = body.error ?? message;
        } catch {}
        throw new Error(message);
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const stamp = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.download = `1306 Orders (Generated ${stamp}).csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.add({type:"success",title:"Spending report downloaded"});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed");
      toast.add({
        type: "error",
        title: "Error Generating Spending Report",
      })
    } finally {
      setLoading(false);

    }
  };

  if (asMenuItem) {
    return (
      <DropdownMenuItem className="min-h-11 text-sm" onClick={handleExport}>
        <FileDown />Generate Spending Report
      </DropdownMenuItem>
    );
  }

  return (
    <div>
      <Button variant="outline" disabled={loading} aria-busy={loading} onClick={handleExport}>{loading && <Spinner data-icon="inline-start" aria-hidden="true" />}{loading ? "Exporting…" : "Export spending"}</Button>{error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
    </div>
  );
}