"use client";

import { useState } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import Link from "next/link";

export default function PickupDateFilter({ day, sort, status }: { day: string; sort: string; status: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="inline-block normal-case tracking-normal">
      <button type="button" aria-expanded={open} aria-controls="pickup-date-filter"
        onClick={() => setOpen(!open)} className="inline-flex items-center gap-1.5 rounded px-1 py-1 text-xs font-semibold text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2">
        <CalendarDays className="size-3.5" aria-hidden="true" />
        Date {day && <span className="text-muted-foreground">· {day.split("-").reverse().join("/")}</span>}
        <ChevronDown className="size-3.5" aria-hidden="true" />
      </button>
      <form id="pickup-date-filter" action="/admin/orders" hidden={!open} onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.currentTarget.parentElement?.querySelector("button")?.focus();
          setOpen(false);
        }
      }} className="mt-2 w-56 space-y-3 rounded-xl border border-border bg-background p-3 text-xs text-foreground">
        <input type="hidden" name="status" value={status} />
        <label className="block space-y-1">
          <span>Jour de retrait</span>
          <input type="date" name="pickup" defaultValue={day} className="block w-full rounded-md border border-border bg-background p-2" />
        </label>
        <label className="block space-y-1">
          <span>Tri par date</span>
          <select name="pickupSort" defaultValue={sort} className="block w-full rounded-md border border-border bg-background p-2">
            <option value="created">Commande la plus récente</option>
            <option value="asc">Retrait · croissant</option>
            <option value="desc">Retrait · décroissant</option>
          </select>
        </label>
        <div className="flex items-center justify-between gap-2">
          <Link href={{ pathname: "/admin/orders", query: { status } }} className="underline">Réinitialiser</Link>
          <button type="submit" className="rounded-md bg-foreground px-3 py-2 font-semibold text-background">Appliquer</button>
        </div>
      </form>
    </div>
  );
}
