import Link from "next/link";
import { pickupDayKey, shiftPickupDay } from "@/lib/pickup-date";

const shortDate = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("fr-FR", { dateStyle: "full", timeZone: "UTC" });
const weekday = new Intl.DateTimeFormat("fr-FR", { weekday: "short", timeZone: "UTC" });

type ScheduledOrder = {
  id: string;
  status: string;
  pickupDate: Date | null;
  items: { quantity: number; product: { name: string } }[];
};

export default function PickupCalendar({ start, orders }: { start: Date; orders: ScheduledOrder[] }) {
  const ordersByDay = new Map<string, ScheduledOrder[]>();
  for (const order of orders) {
    if (!order.pickupDate) continue;
    const day = pickupDayKey(order.pickupDate);
    const dailyOrders = ordersByDay.get(day) ?? [];
    dailyOrders.push(order);
    ordersByDay.set(day, dailyOrders);
  }

  return (
    <section aria-labelledby="pickup-calendar" className="min-w-0 rounded-2xl border border-border bg-background p-4 shadow-sm sm:p-6">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="pickup-calendar" className="text-xl font-bold">Planning des retraits</h2>
        <p className="text-sm text-muted-foreground">Du {shortDate.format(start)} au {shortDate.format(shiftPickupDay(start, 13))}</p>
      </div>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
        {Array.from({ length: 14 }, (_, index) => {
          const date = shiftPickupDay(start, index);
          const day = pickupDayKey(date);
          const dailyOrders = ordersByDay.get(day) ?? [];
          const count = dailyOrders.length;
          const label = `${count} ${count > 1 ? "commandes" : "commande"}`;

          return (
            <li key={day} className="group relative min-w-0">
              <Link href={{ pathname: "/admin/orders", query: { pickup: day, pickupSort: "asc" } }}
                aria-label={`${fullDate.format(date)}, ${label}`}
                aria-describedby={count ? `pickup-${day}` : undefined}
                aria-current={index === 0 ? "date" : undefined}
                className={`flex min-h-24 flex-col justify-between gap-2 rounded-xl border p-2.5 hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground ${index === 0 ? "border-primary bg-accent/30" : "border-border"}`}>
                <span className="text-xs font-medium capitalize text-foreground">{weekday.format(date)} {shortDate.format(date)}</span>
                <span className={count ? "text-xs font-semibold" : "text-xs text-muted-foreground"}>
                  <span className="block font-serif text-2xl leading-none">{count}</span>
                  {count > 1 ? "commandes" : "commande"}
                </span>
              </Link>
              {count > 0 && (
                <div id={`pickup-${day}`} className="pointer-events-none absolute left-0 top-full z-30 w-56 max-w-[75vw] rounded-xl border border-border bg-background p-3 text-xs text-foreground opacity-0 shadow-lg group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:opacity-100 max-sm:group-even:left-auto max-sm:group-even:right-0 sm:max-xl:group-[&:nth-child(4n)]:left-auto sm:max-xl:group-[&:nth-child(4n)]:right-0 xl:group-[&:nth-child(7n)]:left-auto xl:group-[&:nth-child(7n)]:right-0 xl:group-[&:nth-child(7n-1)]:left-auto xl:group-[&:nth-child(7n-1)]:right-0">
                  <ul className="space-y-2">
                    {dailyOrders.slice(0, 4).map((order) => (
                      <li key={order.id} className="break-words">
                        <span className="font-bold">{order.pickupDate?.toISOString().slice(11, 16)}</span>
                        {order.status === "CANCELLED" && " · Annulée"}
                        {" · "}{order.items.slice(0, 3).map((item) => `${item.quantity} × ${item.product.name}`).join(", ")}
                        {order.items.length > 3 && ` (+${order.items.length - 3} articles)`}
                      </li>
                    ))}
                  </ul>
                  {count > 4 && <p className="mt-2 font-semibold">+ {count - 4} à voir dans Commandes</p>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
