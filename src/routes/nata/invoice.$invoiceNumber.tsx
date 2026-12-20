import { createFileRoute } from "@tanstack/react-router";
import { NataInvoiceView } from "@/components/natagamestore/nata-invoice-view";

export const Route = createFileRoute("/nata/invoice/$invoiceNumber")({
  validateSearch: (search: Record<string, unknown>): { t?: string } => ({
    t: typeof search?.t === "string" ? search.t : undefined,
  }),
  component: function NataInvoiceRoute() {
    const { invoiceNumber } = Route.useParams();
    const { t } = Route.useSearch();
    return <NataInvoiceView invoiceNumber={invoiceNumber} initialToken={t ?? ""} />;
  },
});
