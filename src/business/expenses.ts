export const EXPENSE_CATEGORIES = [
  { value: "proveedores", label: "Proveedores" },
  { value: "publicidad", label: "Publicidad" },
  { value: "sueldos", label: "Sueldos" },
  { value: "servicios", label: "Servicios (luz, agua, internet)" },
  { value: "mantenimiento", label: "Mantenimiento" },
  { value: "impuestos", label: "Impuestos" },
  { value: "otros", label: "Otros" },
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]["value"];

export const EXPENSE_CATEGORY_LABEL: Record<string, string> = Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c.value, c.label]));
export const EXPENSE_METHOD_LABEL: Record<string, string> = { cash: "Efectivo", transfer: "Transferencia", other: "Otro" };
