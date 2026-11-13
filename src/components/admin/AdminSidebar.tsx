"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Package, ShoppingCart, LogOut, Settings } from "lucide-react";
import { signOut } from "next-auth/react";

export function AdminSidebar() {
  const pathname = usePathname();

  const links = [
    { href: "/admin", label: "Tableau de bord", icon: LayoutDashboard },
    { href: "/admin/products", label: "Produits", icon: Package },
    { href: "/admin/orders", label: "Commandes", icon: ShoppingCart },
    { href: "/admin/settings", label: "Paramètres", icon: Settings },
  ];

  // Cacher la sidebar sur la page 2FA
  if (pathname === "/admin/2fa") return null;

  return (
    <aside className="flex flex-wrap items-center bg-background border-b border-border md:w-64 md:shrink-0 md:border-r md:border-b-0 md:flex-col md:items-stretch md:h-screen md:sticky md:top-0">
      <nav aria-label="Administration" className="flex flex-1 flex-wrap gap-1 px-2 py-2 md:flex-col md:gap-2 md:px-4 md:py-6">
        {links.map((link) => {
          const Icon = link.icon;
          const isActive = pathname === link.href || (pathname.startsWith(link.href) && link.href !== "/admin");

          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={isActive ? "page" : undefined}
              className={`flex items-center gap-2 px-2 py-2 rounded-xl transition-all font-medium text-sm md:gap-3 md:px-4 md:py-3 ${
                isActive
                  ? "bg-primary text-primary-foreground shadow-md shadow-primary/20"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              <Icon className="w-5 h-5" />
              {link.label}
            </Link>
          );
        })}
      </nav>

      <div className="p-2 md:p-4 md:border-t border-border">
        <button
          onClick={async () => {
            const { logoutAdmin } = await import("@/actions/auth");
            await logoutAdmin();
            signOut({ callbackUrl: "/" });
          }}
          className="flex w-full items-center gap-2 px-2 py-2 rounded-xl transition-all font-medium text-sm text-destructive hover:bg-destructive/10 md:gap-3 md:px-4 md:py-3"
        >
          <LogOut className="w-5 h-5" />
          Déconnexion
        </button>
      </div>
    </aside>
  );
}
