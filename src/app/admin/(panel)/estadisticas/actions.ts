"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { EXPENSE_CATEGORIES } from "@/business/expenses";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "../reservas/actions";

const expenseSchema = z.object({
  spentOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Elegí la fecha de la salida.")
    .refine((v) => !Number.isNaN(new Date(`${v}T12:00:00Z`).getTime()) && v >= "2020-01-01" && v <= "2100-12-31", { message: "La fecha no es válida." }),
  category: z.enum(EXPENSE_CATEGORIES.map((c) => c.value) as [string, ...string[]], { message: "Elegí una categoría." }),
  description: z.string().trim().max(200, "El detalle es muy largo (máximo 200 caracteres)."),
  amount: z.number({ message: "Ingresá el monto." }).positive("El monto tiene que ser mayor a cero.").max(1_000_000_000, "El monto es demasiado grande."),
  method: z.enum(["cash", "transfer", "other"], { message: "Elegí cómo se pagó." }),
});

/** Registra una salida de dinero (proveedores, publicidad, sueldos, etc.). Solo administrador. */
export async function addExpense(raw: z.input<typeof expenseSchema>): Promise<ActionResult> {
  await requireAdmin();
  const p = expenseSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Revisá los datos." };
  const supabase = await createClient();
  const { error } = await supabase.from("expenses").insert({
    spent_on: p.data.spentOn,
    category: p.data.category,
    description: p.data.description || null,
    amount: Math.round(p.data.amount * 100) / 100,
    method: p.data.method,
  });
  if (error) {
    console.error("[estadisticas] salida", error.code, error.message);
    return { ok: false, error: "No se pudo registrar la salida." };
  }
  revalidatePath("/admin/estadisticas");
  return { ok: true, message: "Salida registrada." };
}

/** Anula una salida cargada por error: deja de sumar, pero queda el registro. */
export async function voidExpense(id: string): Promise<ActionResult> {
  const staff = await requireAdmin();
  if (!z.string().uuid().safeParse(id).success) return { ok: false, error: "Salida inválida." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("expenses")
    .update({ is_voided: true, voided_at: new Date().toISOString(), voided_by: staff.userId })
    .eq("id", id)
    .eq("is_voided", false)
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("[estadisticas] anular salida", error.code, error.message);
    return { ok: false, error: "No se pudo anular la salida." };
  }
  if (!data) return { ok: false, error: "La salida no existe o ya estaba anulada." };
  revalidatePath("/admin/estadisticas");
  return { ok: true, message: "Salida anulada." };
}
