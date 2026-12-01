import { createFileRoute } from "@tanstack/react-router";
import { AvtalTab } from "@/components/AvtalTab";

export const Route = createFileRoute("/_authenticated/properties/$id/avtal")({
  head: () => ({ meta: [{ title: "Avtal — BAYT" }] }),
  component: AvtalRoute,
});

function AvtalRoute() {
  const { id } = Route.useParams();
  return <AvtalTab propertyId={id} />;
}
