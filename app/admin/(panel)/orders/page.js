import OrdersTable from "@/components/admin/OrdersTable";
import { ORDER_STATUSES, getOrders } from "@/lib/db";
import { syncStore } from "@/lib/store";

export const metadata = { title: "Porudžbine" };

export default async function AdminOrdersPage() {
  await syncStore({ fresh: true });
  return (
    <div className="max-w-6xl">
      <h1 className="t-section">Porudžbine</h1>
      <OrdersTable initialOrders={await getOrders()} statuses={ORDER_STATUSES} />
    </div>
  );
}
