import { Suspense } from "react";
import { PanelLoading } from "@/components/ui/Loaders";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { getStaff, requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { EnrollmentList, type EnrollmentRow, type PackOption } from "./enrollment-list";
import { GalleryList } from "../galeria/gallery-list";
import { GalleryUploader } from "../galeria/uploader";
import { TestimonialsManager, type TestimonialRow } from "./testimonials";
import { Dues } from "./dues";
import { Attendance, type AttStudent } from "./attendance";
import { loadDueRows, todayAR } from "@/queries/training-dues";
import { Agenda, type DayStudent, type SessionRow } from "./agenda";
import { CoachEditor, TrainingManager, type ActivityRow, type ContentRow } from "./training-manager";
import type { Billing } from "@/lib/training";
import { parseAvailableDays, parseBenefits, parseProposals, parseStats } from "@/queries/trainings";

export const metadata: Metadata = { title: "Entrenamientos" };

const FILTERS = [
  ["pending", "Pendientes"],
  ["active", "Alumnos activos"],
  ["paused", "En pausa"],
  ["cancelled", "Bajas"],
  ["all", "Todos"],
] as const;

const VIEWS = [
  ["inscripciones", "Inscripciones y alumnos", false],
  ["cuotas", "Cuotas", false],
  ["asistencia", "Asistencia", false],
  ["agenda", "Días y horarios", false],
  ["packs", "Actividades y opciones", true],
  ["web", "Textos y profe", true],
  ["testimonios", "Testimonios", true],
  ["fotos", "Fotos y videos", true],
] as const;

async function Content({ searchParams }: { searchParams: Promise<{ estado?: string; vista?: string; fecha?: string }> }) {
  await connection();
  await requireStaff();
  const staff = await getStaff();
  const isAdmin = staff?.role === "admin";
  const { estado, vista, fecha } = await searchParams;
  const view = VIEWS.find(([k, , adm]) => k === vista && (!adm || isAdmin))?.[0] ?? "inscripciones";
  const filter = FILTERS.some(([k]) => k === estado) ? (estado as string) : "pending";
  const supabase = await createClient();

  const [rows, counts] = await Promise.all([
    (() => {
      let q = supabase
        .from("training_enrollments")
        .select("id, pack_id, activity_name, pack_name, days_per_week, billing, price, preferred_days, preferred_time, notes, status, start_date, staff_notes, created_at, training_students(full_name, birth_date, guardian_name, phone, email, emergency_contact, health_notes)")
        .order("created_at", { ascending: false })
        .limit(300);
      if (filter !== "all") q = q.eq("status", filter);
      return q;
    })(),
    supabase.from("training_enrollments").select("status"),
  ]);

  const ids = (rows.data ?? []).map((e) => e.id);
  const pays = ids.length
    ? (await supabase.from("training_payments").select("id, enrollment_id, amount, method, concept, paid_at, is_voided, void_reason").in("enrollment_id", ids).order("paid_at", { ascending: false })).data ?? []
    : [];

  const count = (s: string) => (counts.data ?? []).filter((r) => r.status === s).length;
  const enrollments: EnrollmentRow[] = (rows.data ?? []).map((e) => {
    const s = Array.isArray(e.training_students) ? e.training_students[0] : e.training_students;
    return {
      id: e.id,
      packId: e.pack_id,
      activity: e.activity_name,
      pack: e.pack_name,
      daysPerWeek: e.days_per_week,
      billing: e.billing,
      price: Number(e.price),
      preferredDays: e.preferred_days,
      preferredTime: e.preferred_time ?? "",
      notes: e.notes ?? "",
      status: e.status,
      startDate: e.start_date,
      staffNotes: e.staff_notes ?? "",
      createdAt: e.created_at,
      student: s?.full_name ?? "(sin nombre)",
      birthDate: s?.birth_date ?? null,
      guardian: s?.guardian_name ?? "",
      phone: s?.phone ?? "",
      email: s?.email ?? "",
      emergency: s?.emergency_contact ?? "",
      health: s?.health_notes ?? "",
      payments: pays
        .filter((x) => x.enrollment_id === e.id)
        .map((x) => ({ id: x.id, amount: Number(x.amount), method: x.method, concept: x.concept ?? "", paidAt: x.paid_at, voided: x.is_voided, voidReason: x.void_reason ?? "" })),
    };
  });

  const [sesRes, actRes, packRes, priceRes, coachRes, actives, galRes, tesRes] = await Promise.all([
    supabase.from("training_sessions").select("id, weekday, start_time, end_time, title, details, is_active").order("weekday").order("start_time"),
    isAdmin ? supabase.from("training_activities").select("id, name, description, location, is_active").order("sort_order").order("created_at") : Promise.resolve({ data: [] }),
    isAdmin ? supabase.from("training_packs").select("id, activity_id, name, description, days_per_week, is_active").order("sort_order").order("days_per_week") : Promise.resolve({ data: [] }),
    isAdmin ? supabase.from("training_pack_prices").select("pack_id, billing, price") : Promise.resolve({ data: [] }),
    isAdmin ? supabase.from("training_settings").select("coach_name, coach_title, coach_bio, coach_story, show_coach, coach_photo_url, coach_photo_zoom, coach_photo_x, coach_photo_y, hero_tagline, hero_text, proposals_title, proposals, show_prices, show_schedule, benefits_title, benefits, stats, available_days, ask_days").maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("training_enrollments").select("activity_name, status, preferred_days, training_students(full_name)").eq("status", "active"),
    isAdmin ? supabase.from("gallery_items").select("id, kind, url, poster_url, title, is_active").eq("placement", "trainings").order("sort_order").order("created_at") : Promise.resolve({ data: [] }),
    isAdmin ? supabase.from("training_testimonials").select("id, author, detail, body, rating, is_active, placement, source").order("sort_order").order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
  ]);
  const today = todayAR();
  const needDues = view === "cuotas";
  const needAtt = view === "asistencia";
  const attDate = fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha) && fecha <= today ? fecha : today;
  const monthStart = `${today.slice(0, 7)}-01`;
  const monthLabel = new Date(`${today}T12:00:00Z`).toLocaleDateString("es-AR", { month: "long", timeZone: "UTC" });
  const dueRows = needDues || needAtt ? await loadDueRows(supabase) : [];
  const collectedMonth = needDues
    ? ((await supabase.from("training_payments").select("amount").eq("is_voided", false).gte("paid_at", `${monthStart}T00:00:00-03:00`)).data ?? []).reduce((t, p) => t + Number(p.amount), 0)
    : 0;
  const attMarks: Record<string, "present" | "absent" | "justified"> = {};
  if (needAtt) {
    const { data: marks } = await supabase.from("training_attendance").select("enrollment_id, status").eq("class_date", attDate);
    for (const m of marks ?? []) attMarks[m.enrollment_id] = m.status as "present" | "absent" | "justified";
  }
  const preferredById = new Map<string, number[]>();
  if (needAtt) {
    const { data: prefs } = await supabase.from("training_enrollments").select("id, preferred_days").eq("status", "active");
    for (const x of prefs ?? []) preferredById.set(x.id, x.preferred_days ?? []);
  }
  const attStudents: AttStudent[] = needAtt ? dueRows.map((r) => ({ id: r.id, name: r.student, activity: r.activity, preferredDays: preferredById.get(r.id) ?? [], presentMonth: r.presentMonth, absentMonth: r.absentMonth })) : [];
  const sessions: SessionRow[] = (sesRes.data ?? []).map((x) => ({ id: x.id, weekday: x.weekday, start: x.start_time.slice(0, 5), end: x.end_time?.slice(0, 5) ?? "", title: x.title, details: x.details ?? "", isActive: x.is_active }));
  const byDay: Record<number, DayStudent[]> = {};
  for (const e of actives.data ?? []) {
    const st = Array.isArray(e.training_students) ? e.training_students[0] : e.training_students;
    for (const d of e.preferred_days ?? []) (byDay[d] ??= []).push({ name: st?.full_name ?? "(sin nombre)", activity: e.activity_name, status: e.status });
  }
  const testimonials: TestimonialRow[] = (tesRes.data ?? []).map((t) => ({ id: t.id, author: t.author, detail: t.detail ?? "", body: t.body, rating: t.rating, isActive: t.is_active, placement: t.placement === "courts" ? "courts" : "trainings", fromPublic: t.source === "public" }));
  const pendingReviews = testimonials.filter((t) => t.fromPublic && !t.isActive).length;
  // Opciones para cambiar la actividad de una inscripción (solo las ve el administrador).
  const actName = new Map((actRes.data ?? []).map((a) => [a.id, a.name]));
  const packOptions: PackOption[] = (packRes.data ?? []).map((k) => ({ id: k.id, label: `${actName.get(k.activity_id) ?? "Actividad"} · ${k.name} (${k.days_per_week} ${k.days_per_week === 1 ? "día" : "días"}/sem)${k.is_active ? "" : " · inactiva"}` }));

  const activities: ActivityRow[] = (actRes.data ?? []).map((a) => ({
    id: a.id, name: a.name, description: a.description ?? "", location: a.location ?? "", isActive: a.is_active,
    packs: (packRes.data ?? []).filter((p) => p.activity_id === a.id).map((p) => ({
      id: p.id, name: p.name, description: p.description ?? "", daysPerWeek: p.days_per_week, isActive: p.is_active,
      prices: Object.fromEntries((priceRes.data ?? []).filter((x) => x.pack_id === p.id).map((x) => [x.billing, Number(x.price)])) as Partial<Record<Billing, number>>,
    })),
  }));
  const coach = { name: coachRes.data?.coach_name ?? "", title: coachRes.data?.coach_title ?? "", bio: coachRes.data?.coach_bio ?? "", story: coachRes.data?.coach_story ?? "", show: coachRes.data?.show_coach ?? true, photo: coachRes.data?.coach_photo_url ? { url: coachRes.data.coach_photo_url, zoom: Number(coachRes.data.coach_photo_zoom), x: coachRes.data.coach_photo_x, y: coachRes.data.coach_photo_y } : null };

  const content: ContentRow = {
    stats: parseStats(coachRes.data?.stats).map((s) => ({ value: String(s.value), suffix: s.suffix, label: s.label })),
    benefitsTitle: coachRes.data?.benefits_title ?? "", benefits: parseBenefits(coachRes.data?.benefits),
    tagline: coachRes.data?.hero_tagline ?? "", text: coachRes.data?.hero_text ?? "", proposalsTitle: coachRes.data?.proposals_title ?? "",
    proposals: parseProposals(coachRes.data?.proposals).map((p) => ({ ...p, tags: p.tags.join(", ") })),
    showPrices: coachRes.data?.show_prices ?? false, showSchedule: coachRes.data?.show_schedule ?? false,
    availableDays: parseAvailableDays(coachRes.data?.available_days),
    askDays: coachRes.data?.ask_days ?? true,
  };

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-3xl font-extrabold uppercase">Entrenamientos</h1>
          <p className="text-sm text-muted">Inscripciones de alumnos a clases y entrenamientos. El cobro se hace en el predio.</p>
        </div>
      </div>

      <nav aria-label="Secciones" className="flex flex-wrap gap-2 border-b border-border pb-3">
        {VIEWS.filter(([, , adm]) => !adm || isAdmin).map(([k, label]) => (
          <Link key={k} href={`/admin/entrenamientos?vista=${k}`} aria-current={view === k ? "page" : undefined}
            className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${view === k ? "bg-lime text-black" : "border border-border text-muted hover:text-foreground"}`}>{label}{k === "testimonios" && pendingReviews > 0 && <span className="ml-2 rounded-full bg-black/80 px-2 py-0.5 text-xs text-lime">{pendingReviews}</span>}</Link>
        ))}
      </nav>

      {view === "cuotas" && <Dues rows={dueRows} collectedMonth={collectedMonth} monthLabel={monthLabel} />}
      {view === "asistencia" && <Attendance key={attDate} date={attDate} today={today} students={attStudents} marks={attMarks} />}
      {view === "agenda" && <Agenda sessions={sessions} students={byDay} />}
      {view === "packs" && <TrainingManager activities={activities} />}
      {view === "fotos" && (
        <div className="flex flex-col gap-5">
          <p className="text-sm text-muted">Fotos y videos de las clases: se ven en la sección «Así se entrena» de la página de Entrenamientos. Mientras no haya ninguno, la sección no aparece.</p>
          <GalleryUploader placement="trainings" />
          <GalleryList items={(galRes.data ?? []).map((g) => ({ id: g.id, kind: g.kind, url: g.url, posterUrl: g.poster_url, title: g.title, isActive: g.is_active }))} />
        </div>
      )}
      {view === "testimonios" && <TestimonialsManager items={testimonials} />}
      {view === "web" && <CoachEditor coach={coach} content={content} />}
      {view === "inscripciones" && (<>
      <nav aria-label="Filtrar inscripciones" className="flex flex-wrap gap-2">
        {FILTERS.map(([k, label]) => (
          <Link
            key={k}
            href={`/admin/entrenamientos?vista=inscripciones&estado=${k}`}
            aria-current={filter === k ? "page" : undefined}
            className={`rounded-full border px-4 py-1.5 text-sm font-medium transition ${filter === k ? "border-lime bg-lime/15 text-lime-ink" : "border-border text-muted hover:text-foreground"}`}
          >
            {label}
            {k !== "all" && <span className="ml-1.5 text-xs opacity-70">{count(k)}</span>}
          </Link>
        ))}
      </nav>

      <EnrollmentList rows={enrollments} isAdmin={isAdmin} packs={packOptions} />
      </>)}
    </div>
  );
}

export default function Page({ searchParams }: { searchParams: Promise<{ estado?: string; vista?: string; fecha?: string }> }) {
  return (
    <Suspense fallback={<PanelLoading />}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}
