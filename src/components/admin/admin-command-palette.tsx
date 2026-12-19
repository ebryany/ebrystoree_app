import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRight,
  ExternalLink,
  Moon,
  PanelLeft,
  Search,
  Sun,
} from "@/components/icons/lucide-compat";

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import {
  adminNav,
  canAccessAdminNavItem,
  type AdminBadgeKey,
  type AdminNavGroup,
} from "@/lib/admin-nav";
import type { AdminBadges } from "@/lib/admin.functions";
import { usePortalSwitch } from "@/components/security/portal-switcher";
import { getPublicWebsiteHref } from "@/lib/portal-domains";

export function AdminCommandPalette({
  open,
  onOpenChange,
  permissions,
  isSuperAdmin,
  badges,
  darkMode,
  onToggleTheme,
  onToggleSidebar,
  onSelectBadge,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  permissions: string[];
  isSuperAdmin: boolean;
  badges?: AdminBadges;
  darkMode: boolean;
  onToggleTheme: () => void;
  onToggleSidebar: () => void;
  onSelectBadge?: (badgeKey: AdminBadgeKey) => void;
}) {
  const navigate = useNavigate();
  const { switchPortal } = usePortalSwitch();
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const groups: AdminNavGroup[] = useMemo(() => {
    return adminNav
      .map((group) => ({
        ...group,
        items: group.items.filter((item) =>
          canAccessAdminNavItem(item, { isSuperAdmin, permissions }),
        ),
      }))
      .filter((group) => group.items.length > 0);
  }, [permissions, isSuperAdmin]);

  const urgentItems = useMemo(() => {
    if (!badges) return [];
    return groups
      .flatMap((g) => g.items)
      .filter((item) => item.badgeKey && (badges[item.badgeKey] ?? 0) > 0)
      .sort((a, b) => {
        const countA = a.badgeKey ? badges[a.badgeKey] : 0;
        const countB = b.badgeKey ? badges[b.badgeKey] : 0;
        return countB - countA;
      });
  }, [groups, badges]);

  const trimmed = query.trim();
  const canSearchOrders = isSuperAdmin || permissions.includes("orders.view");
  const canSearchPayments = isSuperAdmin || permissions.includes("payments.view");
  const canSearchUsers = isSuperAdmin || permissions.includes("users.view");
  const canSearchSellers = isSuperAdmin || permissions.includes("sellers.view");

  function goTo(to: string, badgeKey?: AdminBadgeKey, search?: Record<string, string>) {
    if (badgeKey) onSelectBadge?.(badgeKey);
    onOpenChange(false);
    void navigate({ to, ...(search ? { search: search as any } : {}) });
  }

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder="Cari menu admin, kode EBS-/PAY-, seller, atau email…"
      />
      <CommandList className="max-h-[420px]">
        <CommandEmpty>Tidak ada menu atau perintah yang cocok.</CommandEmpty>

        {trimmed.length >= 2 ? (
          <>
            <CommandGroup heading="Cari langsung di modul">
              {canSearchOrders ? (
                <CommandItem
                  value={`cari order ${trimmed}`}
                  onSelect={() => goTo("/admin/orders", "orders", { q: trimmed })}
                  className="min-h-10"
                >
                  <Search className="size-4 text-muted-foreground" aria-hidden="true" />
                  <span className="truncate">
                    Cari &ldquo;{trimmed}&rdquo; di <strong>Daftar Order</strong>
                  </span>
                  <ArrowUpRight className="ml-auto size-3.5 text-muted-foreground" aria-hidden="true" />
                </CommandItem>
              ) : null}
              {canSearchPayments ? (
                <CommandItem
                  value={`cari pembayaran ${trimmed}`}
                  onSelect={() => goTo("/admin/payments", "payments", { q: trimmed })}
                  className="min-h-10"
                >
                  <Search className="size-4 text-muted-foreground" aria-hidden="true" />
                  <span className="truncate">
                    Cari &ldquo;{trimmed}&rdquo; di <strong>Pembayaran</strong>
                  </span>
                  <ArrowUpRight className="ml-auto size-3.5 text-muted-foreground" aria-hidden="true" />
                </CommandItem>
              ) : null}
              {canSearchSellers ? (
                <CommandItem
                  value={`cari seller ${trimmed}`}
                  onSelect={() => goTo("/admin/seller", "sellers", { q: trimmed })}
                  className="min-h-10"
                >
                  <Search className="size-4 text-muted-foreground" aria-hidden="true" />
                  <span className="truncate">
                    Cari &ldquo;{trimmed}&rdquo; di <strong>Daftar Seller</strong>
                  </span>
                  <ArrowUpRight className="ml-auto size-3.5 text-muted-foreground" aria-hidden="true" />
                </CommandItem>
              ) : null}
              {canSearchUsers ? (
                <CommandItem
                  value={`cari pengguna ${trimmed}`}
                  onSelect={() => goTo("/admin/pengguna", undefined, { q: trimmed })}
                  className="min-h-10"
                >
                  <Search className="size-4 text-muted-foreground" aria-hidden="true" />
                  <span className="truncate">
                    Cari &ldquo;{trimmed}&rdquo; di <strong>Pengguna &amp; Peran</strong>
                  </span>
                  <ArrowUpRight className="ml-auto size-3.5 text-muted-foreground" aria-hidden="true" />
                </CommandItem>
              ) : null}
            </CommandGroup>
            <CommandSeparator />
          </>
        ) : null}

        {!trimmed && urgentItems.length > 0 ? (
          <>
            <CommandGroup heading="Antrean perlu tindakan">
              {urgentItems.slice(0, 6).map((item) => {
                const count = item.badgeKey && badges ? badges[item.badgeKey] : 0;
                return (
                  <CommandItem
                    key={`urgent-${item.to}`}
                    value={`antrean ${item.label}`}
                    onSelect={() => {
                    if (item.targetPortal && item.to) {
                      onOpenChange(false);
                      void switchPortal(item.targetPortal, item.to);
                      return;
                    }
                    if (item.to) goTo(item.to, item.badgeKey);
                  }}
                    className="min-h-10"
                  >
                    <item.icon className="size-4 text-muted-foreground" aria-hidden="true" />
                    <span className="flex-1 truncate">{item.label}</span>
                    <span className="rounded-full bg-destructive px-1.5 py-0.5 text-[11px] font-bold leading-none tabular-nums text-destructive-foreground">
                      {count > 99 ? "99+" : count}
                    </span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
            <CommandSeparator />
          </>
        ) : null}

        {groups.map((group) => (
          <CommandGroup key={group.label} heading={group.label}>
            {group.items.map((item) => {
              const count = item.badgeKey && badges ? badges[item.badgeKey] : 0;
              const keywords = item.keywords?.join(" ") ?? "";
              return (
                <CommandItem
                  key={item.to}
                  value={`${group.label} ${item.label} ${keywords}`}
                  onSelect={() => {
                    if (item.targetPortal && item.to) {
                      onOpenChange(false);
                      void switchPortal(item.targetPortal, item.to);
                      return;
                    }
                    if (item.to) goTo(item.to, item.badgeKey);
                  }}
                  className="min-h-10"
                >
                  <item.icon className="size-4 text-muted-foreground" aria-hidden="true" />
                  <span className="flex-1 truncate">{item.label}</span>
                  {count > 0 ? (
                    <span className="rounded-full bg-destructive/15 px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums text-destructive">
                      {count > 99 ? "99+" : count}
                    </span>
                  ) : null}
                </CommandItem>
              );
            })}
          </CommandGroup>
        ))}

        <CommandSeparator />
        <CommandGroup heading="Tindakan cepat">
          <CommandItem
            value="ganti tema gelap terang dark light mode"
            onSelect={() => {
              onToggleTheme();
              onOpenChange(false);
            }}
            className="min-h-10"
          >
            {darkMode ? (
              <Sun className="size-4 text-muted-foreground" aria-hidden="true" />
            ) : (
              <Moon className="size-4 text-muted-foreground" aria-hidden="true" />
            )}
            <span>{darkMode ? "Beralih ke Mode Terang" : "Beralih ke Mode Gelap"}</span>
          </CommandItem>
          <CommandItem
            value="ciutkan perluas sidebar menu kiri"
            onSelect={() => {
              onToggleSidebar();
              onOpenChange(false);
            }}
            className="min-h-10"
          >
            <PanelLeft className="size-4 text-muted-foreground" aria-hidden="true" />
            <span>Ciutkan / perluas sidebar</span>
            <kbd className="ml-auto rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              [
            </kbd>
          </CommandItem>
          <CommandItem
            value="buka website utama storefront"
            onSelect={() => {
              onOpenChange(false);
              window.open(getPublicWebsiteHref("/"), "_blank", "noopener,noreferrer");
            }}
            className="min-h-10"
          >
            <ExternalLink className="size-4 text-muted-foreground" aria-hidden="true" />
            <span>Lihat website utama</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
