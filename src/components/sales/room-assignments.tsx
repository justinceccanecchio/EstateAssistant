"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Card, CardHeader } from "@/components/ui/card";
import { Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client/api";

/** Assign rooms to team members so crews split a big house without overlap. */
export function RoomAssignments({ saleId, rooms, assignments, members }: { saleId: string; rooms: { room: string; count: number }[]; assignments: Record<string, string>; members: { id: string; name: string }[] }) {
  const router = useRouter();
  const toast = useToast();
  const [value, setValue] = useState(assignments);
  if (!rooms.length) return null;
  return (
    <details className="rounded-xl border border-stone-200 bg-white" data-testid="room-assignments">
      <summary className="flex min-h-12 cursor-pointer items-center justify-between px-4 text-sm font-semibold text-stone-800">
        Rooms and who&apos;s on them <span className="font-normal text-stone-500">{Object.keys(value).length} of {rooms.length} assigned</span>
      </summary>
      <Card className="rounded-none border-0 border-t border-stone-100 shadow-none">
        <CardHeader title="Room assignments" description="Assigned people see their rooms under “Assigned to me”." as="h3" />
        <ul className="grid gap-2 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {rooms.map(({ room, count }) => (
            <li key={room} className="flex items-center justify-between gap-2 text-sm">
              <span className="truncate">
                {room} <span className="text-stone-500">({count})</span>
              </span>
              <Select
                aria-label={`Who is working in ${room}`}
                className="h-9 w-40! text-sm"
                value={value[room] ?? ""}
                onChange={async (e) => {
                  const next = { ...value };
                  if (e.target.value) next[room] = e.target.value;
                  else delete next[room];
                  setValue(next);
                  try {
                    await api(`/api/sales/${saleId}`, { method: "PATCH", json: { room_assignments: next } });
                    toast("Saved");
                    router.refresh();
                  } catch (err) {
                    toast(err instanceof Error ? err.message : "Couldn't save.", "error");
                  }
                }}
              >
                <option value="">Nobody</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </li>
          ))}
        </ul>
      </Card>
    </details>
  );
}
