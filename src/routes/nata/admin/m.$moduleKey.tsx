import { createFileRoute } from "@tanstack/react-router";
import { NataAdminCatalogView } from "@/components/natagamestore/admin/nata-admin-catalog";
import { NataAdminDigiflazzView } from "@/components/natagamestore/admin/nata-admin-digiflazz";
import { NataAdminOrdersView } from "@/components/natagamestore/admin/nata-admin-orders";
import { NataAdminOverviewView } from "@/components/natagamestore/admin/nata-admin-overview";
import { NataAdminPaymentView } from "@/components/natagamestore/admin/nata-admin-payment";
import { NataAdminPromosView } from "@/components/natagamestore/admin/nata-admin-promos";
import { NataAdminSettingsView } from "@/components/natagamestore/admin/nata-admin-settings";
import { NataAdminTeamView } from "@/components/natagamestore/admin/nata-admin-team";
import {
  NataAssetIconsModuleView,
  NataBulkRepriceModuleView,
  NataCatalogLayoutModuleView,
  NataCostHistoryModuleView,
  NataSkuHealthModuleView,
  NataSkuPricingModuleView,
} from "@/components/natagamestore/admin/modules/domain-catalog-views";
import {
  NataAccountingExportModuleView,
  NataAntiBoncosModuleView,
  NataCashReconcileModuleView,
  NataDepositLedgerModuleView,
  NataFeeRulesModuleView,
  NataPnlReportModuleView,
  NataQrisPoolModuleView,
  NataSupplierLogsModuleView,
} from "@/components/natagamestore/admin/modules/domain-finance-supplier-views";
import {
  NataAffiliatesModuleView,
  NataAnnouncementsModuleView,
  NataArticlesModuleView,
  NataFlashSalesModuleView,
  NataLivescoresModuleView,
  NataMembersUsersModuleView,
  NataQuickTopupModuleView,
  NataRewardsModuleView,
  NataTournamentsModuleView,
  NataVouchersModuleView,
} from "@/components/natagamestore/admin/modules/domain-marketing-community-views";
import {
  NataOrderQueueModuleView,
  NataReconcileMonitorModuleView,
  NataRefundsModuleView,
  NataSnLookupModuleView,
  NataTargetRulesModuleView,
} from "@/components/natagamestore/admin/modules/domain-ops-views";
import {
  NataNotificationsHubModuleView,
  NataSecurityModuleView,
  NataSeoLegalModuleView,
} from "@/components/natagamestore/admin/modules/domain-system-views";

export const Route = createFileRoute("/nata/admin/m/$moduleKey")({
  head: () => ({
    meta: [
      { title: "Panel Admin | NataGamestore" },
      { name: "robots", content: "noindex, nofollow, noarchive" },
    ],
  }),
  component: NataAdminDynamicModulePage,
});

function NataAdminDynamicModulePage() {
  const { moduleKey } = Route.useParams();

  switch (moduleKey) {
    // Domain 1: Operasional & Pesanan (1–7)
    case "overview":
      return <NataAdminOverviewView />;
    case "orders":
      return <NataAdminOrdersView />;
    case "order-queue":
      return <NataOrderQueueModuleView />;
    case "refunds":
      return <NataRefundsModuleView />;
    case "sn-lookup":
      return <NataSnLookupModuleView />;
    case "target-rules":
      return <NataTargetRulesModuleView />;
    case "reconcile-monitor":
      return <NataReconcileMonitorModuleView />;

    // Domain 2: Game, PPOB & Harga (8–14)
    case "catalog":
      return <NataAdminCatalogView />;
    case "sku-pricing":
      return <NataSkuPricingModuleView />;
    case "bulk-reprice":
      return <NataBulkRepriceModuleView />;
    case "sku-health":
      return <NataSkuHealthModuleView />;
    case "asset-icons":
      return <NataAssetIconsModuleView />;
    case "catalog-layout":
      return <NataCatalogLayoutModuleView />;
    case "cost-history":
      return <NataCostHistoryModuleView />;

    // Domain 3: Pembayaran, QRIS & Keuangan (15–20)
    case "payment":
      return <NataAdminPaymentView />;
    case "qris-pool":
      return <NataQrisPoolModuleView />;
    case "pnl-report":
      return <NataPnlReportModuleView />;
    case "cash-reconcile":
      return <NataCashReconcileModuleView />;
    case "fee-rules":
      return <NataFeeRulesModuleView />;
    case "accounting-export":
      return <NataAccountingExportModuleView />;

    // Domain 4: Supplier Digiflazz & Anti Rugi (21–24)
    case "digiflazz":
      return <NataAdminDigiflazzView />;
    case "anti-boncos":
      return <NataAntiBoncosModuleView />;
    case "deposit-ledger":
      return <NataDepositLedgerModuleView />;
    case "supplier-logs":
      return <NataSupplierLogsModuleView />;

    // Domain 5: Marketing, Promo & Pertumbuhan (25–30)
    case "promo":
      return <NataAdminPromosView />;
    case "vouchers":
      return <NataVouchersModuleView />;
    case "flash-sales":
      return <NataFlashSalesModuleView />;
    case "quick-topup":
      return <NataQuickTopupModuleView />;
    case "affiliates":
      return <NataAffiliatesModuleView />;
    case "announcements":
      return <NataAnnouncementsModuleView />;

    // Domain 6: Pengguna, Member & Explore (31–35)
    case "members":
      return <NataMembersUsersModuleView />;
    case "rewards":
      return <NataRewardsModuleView />;
    case "articles":
      return <NataArticlesModuleView />;
    case "tournaments":
      return <NataTournamentsModuleView />;
    case "livescores":
      return <NataLivescoresModuleView />;

    // Domain 7: Pengaturan Website, Notifikasi & Keamanan (36–40)
    case "notifications":
      return <NataNotificationsHubModuleView />;
    case "settings":
      return <NataAdminSettingsView />;
    case "seo-legal":
      return <NataSeoLegalModuleView />;
    case "team":
      return <NataAdminTeamView />;
    case "security":
      return <NataSecurityModuleView />;

    default:
      return <NataAdminOverviewView />;
  }
}
