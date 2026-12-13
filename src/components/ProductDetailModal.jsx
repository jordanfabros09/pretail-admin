import { Package } from "lucide-react";
import Modal from "./ui/Modal";
import Button from "./ui/Button";
import { ActiveBadge, StockBadge } from "./ui/Badges";
import { formatDate, money, num } from "../lib/format";

export default function ProductDetailModal({ product, onClose }) {
  const rows = product
    ? [
        ["Product ID", product.product_code],
        ["SKU", product.sku],
        ["Organization", product.organization_name],
        ["Category", product.category_name ?? "—"],
        ["Price", money(product.price)],
        ["In stock", num(product.stock_quantity)],
        ["Low-stock threshold", num(product.reorder_threshold)],
        ["Added", formatDate(product.created_at)],
      ]
    : [];
  return (
    <Modal
      open={Boolean(product)}
      onClose={onClose}
      icon={Package}
      title={product?.name ?? ""}
      description={product?.description || "Product details"}
      width="max-w-lg"
      footer={<Button onClick={onClose}>Close</Button>}
    >
      {product && (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <ActiveBadge active={product.is_active} />
            {product.is_active && <StockBadge status={product.stock_status} />}
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[12px]">
            {rows.map(([k, v]) => (
              <div
                key={k}
                className="flex justify-between gap-3 border-b border-line py-1.5"
              >
                <dt className="text-ink-muted">{k}</dt>
                <dd className="text-right text-ink">{v}</dd>
              </div>
            ))}
          </dl>
          <div>
            <h3 className="mb-1.5 text-[12px] text-ink">Stock by warehouse</h3>
            {product.warehouse_stock?.length ? (
              <div className="overflow-x-auto rounded-card border border-line">
                <table className="w-full text-[12px]">
                  <thead>
                    <tr className="bg-surface text-left text-ink-muted">
                      <th className="px-3 py-2 font-normal">Warehouse</th>
                      <th className="px-3 py-2 text-right font-normal">
                        Stock
                      </th>
                      <th className="px-3 py-2 text-right font-normal">
                        Low at
                      </th>
                      <th className="px-3 py-2 font-normal">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {product.warehouse_stock.map((w) => (
                      <tr key={w.warehouse_id} className="border-t border-line">
                        <td className="px-3 py-2 text-ink">
                          {w.warehouse_name}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {num(w.current_stock)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {num(w.threshold)}
                        </td>
                        <td className="px-3 py-2">
                          <StockBadge status={w.stock_status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-[11px] text-ink-muted">
                No warehouse stock records for this product yet.
              </p>
            )}
          </div>
          <p className="text-[11px] text-ink-muted">
            Detailed stock movement history is available in the source organization’s
            inventory system where that source exposes movement records.
          </p>
        </div>
      )}
    </Modal>
  );
}
