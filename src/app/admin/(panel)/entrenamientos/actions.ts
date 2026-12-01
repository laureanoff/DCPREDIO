"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { phoneSchema } from "@/validations/booking";
import type { ActionResult } from "../reservas/actions";

const idSchema = z.string().uuid();
const refresh = () => revalidatePath("/admin", "layout");

const STATUS_MSG: Record<string, string> = { active: "Inscripción aceptada.", paused: "Inscripción en pausa.", cancelled: "Inscripción dada de baja.", pending: "Inscripción vuelta a pendiente." };

export async function setEnrollmentStatus(id: string, status: "pending" | "active" | "paused" | "cancelled"): Promise<ActionResult> {
  await requireStaff();
  if (!idSchema.safeParse(id).success || !(status in STATUS_MSG)) return { ok: false, error: "Datos inválidos." };
  const supabase = await createClient();
  const patch: { status: string; start_date?: string } = { status };
  if (status === "active") {
    const { data: cur } = await supabase.from("training_enrollments").select("start_date").eq("id", id).maybeSingle();
    if (!cur?.start_date) patch.start_date = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Cordoba" }).format(new Date());
  }
  const { data, error } = await supabase.from("training_enrollments").update(patch).eq("id", id).select("id").maybeSingle();
  if (error || !data) return { ok: false, error: "No se pudo cambiar el estado." };
  refresh();
  return { ok: true, message: STATUS_MSG[status] };
}

export async function saveEnrollmentNotes(id: string, notes: string): Promise<ActionResult> {
  await requireStaff();
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Inscripción inválida." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("training_enrollments").update({ staff_notes: notes.trim().slice(0, 500) || null }).eq("id", id).select("id").maybeSingle();
  if (error || !data) return { ok: false, error: "No se pudo guardar la nota." };
  refresh();
  return { ok: true, message: "Nota guardada." };
}

const dateOrEmpty = (msg: string) => z.string().refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v), { message: msg });

const editSchema = z.object({
  studentName: z.string().trim().min(2, "Ingresá el nombre y apellido del alumno.").max(100),
  birthDate: dateOrEmpty("La fecha de nacimiento no es válida."),
  guardianName: z.string().trim().min(2, "Ingresá el nombre del responsable.").max(100),
  phone: phoneSchema,
  email: z.string().trim().max(150).email("El email no es válido.").or(z.literal("")),
  emergency: z.string().trim().max(200),
  health: z.string().trim().max(500),
  preferredDays: z.array(z.number().int().min(0).max(6)).max(7),
  preferredTime: z.string().trim().max(200),
  notes: z.string().trim().max(500),
  startDate: dateOrEmpty("La fecha de inicio no es válida."),
  // Solo los puede cambiar el administrador:
  packId: z.string().uuid().optional(),
  billing: z.enum(["per_class", "monthly", "quarterly"]).optional(),
  price: z.number({ message: "El precio no es válido." }).min(0, "El precio no puede ser negativo.").max(100_000_000, "El precio es demasiado grande.").optional(),
});

/** Corrige los datos del alumno y de su inscripción. Opción, modalidad y precio: solo administrador. */
export async function updateEnrollmentDetails(id: string, raw: z.input<typeof editSchema>): Promise<ActionResult> {
  const staff = await requireStaff();
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Inscripción inválida." };
  const p = editSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Revisá los datos." };
  const v = p.data;

  if (v.birthDate) {
    const b = new Date(`${v.birthDate}T00:00:00`);
    if (Number.isNaN(b.getTime()) || b > new Date() || b.getFullYear() < 1920) return { ok: false, error: "La fecha de nacimiento no es válida." };
  }
  if (v.startDate && Number.isNaN(new Date(`${v.startDate}T12:00:00Z`).getTime())) return { ok: false, error: "La fecha de inicio no es válida." };

  const supabase = await createClient();
  const { data: cur } = await supabase.from("training_enrollments").select("student_id, pack_id").eq("id", id).maybeSingle();
  if (!cur) return { ok: false, error: "La inscripción no existe." };

  const patch: {
    preferred_days: number[]; preferred_time: string | null; notes: string | null; start_date: string | null;
    billing?: string; price?: number; pack_id?: string; activity_name?: string; pack_name?: string; days_per_week?: number;
  } = {
    preferred_days: [...new Set(v.preferredDays)].sort((x, y) => x - y),
    preferred_time: v.preferredTime || null,
    notes: v.notes || null,
    start_date: v.startDate || null,
  };

  if (staff.role === "admin") {
    if (v.billing) patch.billing = v.billing;
    if (v.price !== undefined) patch.price = Math.round(v.price * 100) / 100;
    if (v.packId && v.packId !== cur.pack_id) {
      const { data: pk } = await supabase.from("training_packs").select("id, name, days_per_week, training_activities(name)").eq("id", v.packId).maybeSingle();
      const act = pk && (Array.isArray(pk.training_activities) ? pk.training_activities[0] : pk.training_activities);
      if (!pk || !act) return { ok: false, error: "Esa opción ya no existe." };
      patch.pack_id = pk.id;
      patch.activity_name = act.name;
      patch.pack_name = pk.name;
      patch.days_per_week = pk.days_per_week;
    }
  }

  const { data: stu, error: e1 } = await supabase
    .from("training_students")
    .update({
      full_name: v.studentName,
      birth_date: v.birthDate || null,
      guardian_name: v.guardianName,
      phone: v.phone,
      email: v.email || null,
      emergency_contact: v.emergency || null,
      health_notes: v.health || null,
    })
    .eq("id", cur.student_id)
    .select("id")
    .maybeSingle();
  if (e1 || !stu) {
    if (e1) console.error("[entrenamientos] editar alumno", e1.code, e1.message);
    return { ok: false, error: "No se pudieron guardar los datos del alumno." };
  }
  const { data: enr, error: e2 } = await supabase.from("training_enrollments").update(patch).eq("id", id).select("id").maybeSingle();
  if (e2 || !enr) {
    if (e2) console.error("[entrenamientos] editar inscripción", e2.code, e2.message);
    return { ok: false, error: "Se guardaron los datos del alumno, pero no los de la inscripción. Probá de nuevo." };
  }
  refresh();
  return { ok: true, message: "Datos guardados." };
}

/** Borra la inscripción (y la ficha del alumno si no le quedan otras). Solo administrador. */
export async function deleteEnrollment(id: string): Promise<ActionResult> {
  await requireAdmin();
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Inscripción inválida." };
  const supabase = await createClient();
  const { data: e } = await supabase.from("training_enrollments").select("student_id").eq("id", id).maybeSingle();
  if (!e) return { ok: false, error: "La inscripción no existe." };
  const { error } = await supabase.from("training_enrollments").delete().eq("id", id);
  if (error) return { ok: false, error: "No se pudo borrar." };
  const { count } = await supabase.from("training_enrollments").select("id", { count: "exact", head: true }).eq("student_id", e.student_id);
  if (!count) await supabase.from("training_students").delete().eq("id", e.student_id);
  refresh();
  return { ok: true, message: "Inscripción borrada." };
}

const paySchema = z.object({
  amount: z.number().positive("Ingresá un monto mayor a cero.").max(100_000_000),
  method: z.enum(["cash", "transfer", "other"]),
  concept: z.string().trim().max(100),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha no es válida."),
  notes: z.string().trim().max(500),
});

/** Registra un cobro de una inscripción (se cobró en el predio). */
export async function addTrainingPayment(enrollmentId: string, raw: z.input<typeof paySchema>): Promise<ActionResult> {
  await requireStaff();
  const p = paySchema.safeParse(raw);
  if (!idSchema.safeParse(enrollmentId).success || !p.success) return { ok: false, error: p.success ? "Inscripción inválida." : p.error.issues[0].message };
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Cordoba" }).format(new Date());
  if (p.data.date > today) return { ok: false, error: "La fecha del cobro no puede ser futura." };
  const supabase = await createClient();
  const { error } = await supabase.from("training_payments").insert({
    enrollment_id: enrollmentId,
    amount: p.data.amount,
    method: p.data.method,
    concept: p.data.concept || null,
    notes: p.data.notes || null,
    paid_at: p.data.date === today ? new Date().toISOString() : `${p.data.date}T12:00:00-03:00`,
  });
  if (error) {
    console.error("[entrenamientos] cobro", error.code, error.message);
    return { ok: false, error: "No se pudo registrar el cobro." };
  }
  refresh();
  return { ok: true, message: "Cobro registrado." };
}

export async function voidTrainingPayment(id: string, reason: string): Promise<ActionResult> {
  await requireStaff();
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Cobro inválido." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("training_payments")
    .update({ is_voided: true, voided_at: new Date().toISOString(), void_reason: reason.trim().slice(0, 300) || null })
    .eq("id", id)
    .eq("is_voided", false)
    .select("id")
    .maybeSingle();
  if (error || !data) return { ok: false, error: "No se pudo anular el cobro." };
  refresh();
  return { ok: true, message: "Cobro anulado." };
}

const attSchema = z.object({
  enrollmentId: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha no es válida."),
  status: z.enum(["present", "absent", "justified"]).nullable(),
});

/** Marca la asistencia de un alumno a la clase de un día. status=null borra la marca. */
export async function setAttendance(raw: z.input<typeof attSchema>): Promise<ActionResult> {
  await requireStaff();
  const p = attSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0].message };
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Cordoba" }).format(new Date());
  if (p.data.date > today) return { ok: false, error: "No se puede marcar asistencia de un día que todavía no llegó." };
  const supabase = await createClient();
  const { error } = p.data.status
    ? await supabase.from("training_attendance").upsert({ enrollment_id: p.data.enrollmentId, class_date: p.data.date, status: p.data.status }, { onConflict: "enrollment_id,class_date" })
    : await supabase.from("training_attendance").delete().eq("enrollment_id", p.data.enrollmentId).eq("class_date", p.data.date);
  if (error) {
    console.error("[entrenamientos] asistencia", error.code, error.message);
    return { ok: false, error: "No se pudo guardar la asistencia." };
  }
  refresh();
  return { ok: true, message: "Guardado." };
}
