import { useState } from "react";
import { printArea } from "../lib/print";
import { Printer, X, CheckCircle2, Ban, Undo2 } from "lucide-react";
import Card from "./ui/Card";
import Button from "./ui/Button";
import { TxnStatusBadge } from "./ui/Badges";
import { ConfirmDialog } from "./ui/Modal";
import { Spinner, ErrorState } from "./ui/States";
import { useToast } from "./ui/Toast";
import useQuery from "../hooks/useQuery";
import { supabase } from "../lib/supabaseClient";
import { dbMessage, unwrap } from "../lib/db";
import { formatDateTime, money, paymentText } from "../lib/format";

const ACTIONS = {
  pending: [
    {
      to: "completed",
      label: "Mark completed",
      icon: CheckCircle2,
      variant: "primary",
    },
    { to: "cancelled", label: "Cancel", icon: Ban, variant: "danger" },
  ],
  completed: [
    { to: "refunded", label: "Refund", icon: Undo2, variant: "danger" },
  ],
};
const CONFIRM = {
  completed: [
    "Mark this sale as completed?",
    "The payment is confirmed. Stock was already reserved.",
  ],
  cancelled: [
    "Cancel this sale?",
    "The items go back into stock. This cannot be undone.",
  ],
  refunded: [
    "Refund this sale?",
    "The items go back into stock and the sale is marked refunded. This cannot be undone.",
  ],
};

// Details panel under the table: items, totals, payment, and (for pending/completed sales) status actions.
export default function TransactionDetail({ txn, onClose, onChanged }) {
  const toast = useToast();
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const items = useQuery(
    async () =>
      unwrap(
        await supabase
          .from("transaction_items")
          .select("id,product_name,sku,quantity,unit_price,line_total")
          .eq("transaction_id", txn.id)
          .order("product_name"),
      ),
    [txn.id],
  );

  const apply = async () => {
    setBusy(true);
    try {
      unwrap(
        await supabase.rpc("set_transaction_status", {
          p_txn_id: txn.id,
          p_new_status: pending.to,
        }),
      );
      toast.success(
        "Transaction updated",
        `${txn.txn_code} is now ${pending.to}.`,
      );
      setPending(null);
      onChanged?.();
    } catch (err) {
      toast.error("Couldn’t update the transaction", dbMessage(err));
      setPending(null);
    } finally {
      setBusy(false);
    }
  };

  const rows = [
    [
      "Customer",
      txn.customer_name
        ? `${txn.customer_name} · ${txn.customer_code}`
        : "Walk-in customer",
    ],
    ["Method", paymentText(txn)],
    ["Organization", txn.organization_name],
  ];

  return (
    <>
      <Card
        id="receipt"
        className="flex flex-col gap-4 p-5"
        aria-label="Transaction details"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-bold text-ink">
              Transaction details
            </h3>
            <p className="text-[11px] text-ink-muted">
              {txn.txn_code} · {formatDateTime(txn.occurred_at)}
            </p>
          </div>
          <div className="no-print flex flex-wrap items-center gap-2">
            {ACTIONS[txn.status]?.map((a) => (
              <Button
                key={a.to}
                variant={a.variant}
                icon={a.icon}
                onClick={() => setPending(a)}
              >
                {a.label}
              </Button>
            ))}
            <Button icon={Printer} onClick={() => printArea("receipt")}>
              Print receipt
            </Button>
            <button
              onClick={onClose}
              aria-label="Close details"
              className="rounded-md p-1.5 text-ink-faint hover:bg-surface hover:text-ink"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
              Order
            </p>
            {items.loading ? (
              <Spinner />
            ) : items.error ? (
              <ErrorState message={items.error} onRetry={items.reload} />
            ) : (
              <ul className="divide-y divide-line text-[12px]">
                {items.data.map((i) => (
                  <li key={i.id} className="flex justify-between gap-3 py-1.5">
                    <span className="text-ink-2">
                      {i.product_name}{" "}
                      <span className="text-ink-faint">
                        × {i.quantity} @ {money(i.unit_price)}
                      </span>
                    </span>
                    <b className="text-ink">{money(i.line_total)}</b>
                  </li>
                ))}
              </ul>
            )}
            <dl className="mt-2 space-y-1 border-t border-line pt-2 text-[12px]">
              <div className="flex justify-between">
                <dt className="text-ink-muted">Subtotal</dt>
                <dd>{money(txn.subtotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-muted">Discount</dt>
                <dd>
                  {Number(txn.discount) ? `−${money(txn.discount)}` : money(0)}
                </dd>
              </div>
              <div className="flex justify-between text-[14px] font-bold text-ink">
                <dt>Total</dt>
                <dd>{money(txn.total)}</dd>
              </div>
            </dl>
          </div>
          <div>
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
              Payment & fulfillment
            </p>
            <dl className="space-y-1.5 text-[12px]">
              {rows.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3">
                  <dt className="text-ink-muted">{k}</dt>
                  <dd className="text-right font-medium text-ink">{v}</dd>
                </div>
              ))}
              <div className="flex items-center justify-between">
                <dt className="text-ink-muted">Status</dt>
                <dd>
                  <TxnStatusBadge status={txn.status} />
                </dd>
              </div>
              {txn.notes && (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">Notes</dt>
                  <dd className="text-right text-ink">{txn.notes}</dd>
                </div>
              )}
            </dl>
          </div>
        </div>
      </Card>
      <ConfirmDialog
        open={Boolean(pending)}
        onClose={() => setPending(null)}
        onConfirm={apply}
        loading={busy}
        title={pending ? CONFIRM[pending.to][0] : ""}
        description={pending ? CONFIRM[pending.to][1] : ""}
        confirmLabel={pending?.label ?? "Confirm"}
      />
    </>
  );
}
