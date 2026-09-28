"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";

export function LoadDemoButton({ variant = "secondary" as const, label = "Load demo sale" }: { variant?: "secondary" | "ghost"; label?: string }) {
  const router = useRouter();
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  return (
    <Button
      variant={variant}
      size="lg"
      loading={loading}
      onClick={async () => {
        setLoading(true);
        try {
          const { saleId } = await api<{ saleId: string }>("/api/demo", { method: "POST" });
          router.push(`/sales/${saleId}`);
        } catch (e) {
          toast((e as Error).message, "error");
          setLoading(false);
        }
      }}
    >
      {label}
    </Button>
  );
}
