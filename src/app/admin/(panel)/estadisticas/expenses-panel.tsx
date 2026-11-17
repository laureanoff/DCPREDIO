"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABEL, EXPENSE_METHOD_LABEL } from "@/business/expenses";
import { cn, formatMoney } from "@/lib/utils";
import { addExpense, voidExpense } from "./actions";

export type ExpenseItem = { id: string; spentOn: string; category: string; description: string; amount: number; method: string };

const field = "h-11 w-full rounded-xl border border-border bg-surface-2 px-3 text-base outline-none transition focus:border-lime focus:ring-2 focus:ring-lime/30";
const shortDate = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}/${key.slice(0, 4)}`;

/** Alta y listado de salidas del período que se está mirando. */
export function ExpensesPanel({ items, defaultDate }: { items: ExpenseItem[]; defaultDate: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [spentOn, setSpentOn] = useState(defaultDate);
  const [category, setCategory] = useState("proveedores");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    start(async () => {
      const r = await addExpense({ spentOn, category, description, amount: Number(amount.replace(",", ".")), method: method as "cash" | "transfer" | "other" });
      setMsg({ ok: r.ok, text: r.ok ? r.message : r.error });
      if (r.ok) {
        setDescription("");
        setAmount("");
        router.refresh();
      }
    });
  }

  return (
    <div className="mt-4 flex flex-col gap-4">
      <form onSubmit={submit} className="grid gap-3 rounded-xl border border-border bg-surface-2/40 p-3 sm:grid-cols-2 lg:grid-cols-6">
        <label className="flex flex-col gap-1 text-sm">
          Fecha
          <input className={field} type="date" value={spentOn} onChange={(e) => setSpentOn(e.target.value)} required />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Categoría
          <select className={field} value={category} onChange={(e) => setCategory(e.target.value)}>
            {EXPENSE_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm lg:col-span-2">
          Detalle <span className="sr-only">(proveedor o concepto)</span>
          <input className={field} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} placeholder="Ej. bebidas para el buffet, anuncio en Instagram" />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Monto (pesos)
          <input className={field} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" required />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Se pagó con
          <select className={field} value={method} onChange={(e) => setMethod(e.target.value)}>
            {Object.entries(EXPENSE_METHOD_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-6">
          <button type="submit" disabled={pending} className="h-11 rounded-xl bg-lime px-5 text-sm font-semibold text-black disabled:opacity-50">
            {pending ? "Guardando…" : "Registrar salida"}
          </button>
          {msg && <span role={msg.ok ? "status" : "alert"} className={cn("text-sm", msg.ok ? "text-lime-ink" : "text-danger")}>{msg.text}</span>}
        </div>
      </form>

      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted">No hay salidas registradas en este período.</p>
      ) : (
        <ul className="flex max-h-96 flex-col divide-y divide-border overflow-y-auto rounded-xl border border-border">
          {items.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{EXPENSE_CATEGORY_LABEL[x.category] ?? x.category}{x.description ? ` · ${x.description}` : ""}</span>
                <span className="block text-xs text-muted">{shortDate(x.spentOn)} · {EXPENSE_METHOD_LABEL[x.method] ?? x.method}</span>
              </span>
              <strong>{formatMoney(x.amount)}</strong>
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  if (!window.confirm("¿Anular esta salida? Deja de sumarse en las estadísticas.")) return;
                  start(async () => {
                    const r = await voidExpense(x.id);
                    setMsg({ ok: r.ok, text: r.ok ? r.message : r.error });
                    router.refresh();
                  });
                }}
                className="h-9 rounded-lg border border-border px-3 text-xs text-muted transition hover:border-danger hover:text-danger disabled:opacity-50"
              >
                Anular
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
