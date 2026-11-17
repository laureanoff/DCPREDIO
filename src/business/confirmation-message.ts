import { BRAND } from "@/config/brand";

export type ConfirmationData = {
  venueName?: string | null;
  customerName: string;
  code: string;
  dateLabel: string; // ej. "sábado 7 de noviembre de 2026"
  startTime: string;
  endTime: string;
  players: number;
};

export const CONFIRMATION_MAX_LENGTH = 1500;

/** Mensaje original del sistema. Usa el formato de WhatsApp: *negrita* con un solo asterisco. */
export const DEFAULT_CONFIRMATION_TEMPLATE = `¡Hola {nombre}!

✅ ¡Tu reserva en DC | PREDIO quedó confirmada!

📅 *Día:* {dia}
🕒 *Horario:* {horario}
⚽ *Turno:* {turno}
🔖 *Código de reserva:* {codigo}

⏱️ *IMPORTANTE:* Contás con 5 minutos de tolerancia para el inicio del turno. Te pedimos respetar el horario para garantizar el comienzo puntual de las siguientes reservas.

Guardá este código para cualquier consulta.

¡Te esperamos en DC | PREDIO!`;

/** Datos que se pueden insertar en el mensaje escribiendo {variable}. */
export const CONFIRMATION_VARIABLES = [
  { key: "nombre", label: "Nombre del cliente" },
  { key: "dia", label: "Día" },
  { key: "horario", label: "Horario" },
  { key: "turno", label: "Turno" },
  { key: "jugadores", label: "Jugadores" },
  { key: "codigo", label: "Código de reserva" },
  { key: "predio", label: "Nombre del predio" },
] as const;

/** Reserva de ejemplo para la vista previa en Configuración. */
export const SAMPLE_CONFIRMATION: ConfirmationData = {
  venueName: "DC Predio",
  customerName: "Claudio Gauna",
  code: "DC-YWTXH7",
  dateLabel: "sábado 14 de noviembre de 2026",
  startTime: "16:00",
  endTime: "17:00",
  players: 10,
};

/** Reemplaza las {variables} del texto. Las que no existen se dejan tal cual, así nunca se rompe el envío. */
export function renderConfirmation(template: string, d: ConfirmationData): string {
  const values: Record<string, string> = {
    nombre: d.customerName,
    dia: d.dateLabel,
    horario: `${d.startTime} a ${d.endTime} hs`,
    turno: `Cancha de fútbol 5 (hasta ${d.players} jugadores)`,
    jugadores: String(d.players),
    codigo: d.code,
    predio: d.venueName?.trim() || BRAND.name,
  };
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
}

/** Mensaje de confirmación con los datos reales de la reserva. Sin texto guardado se usa el original. */
export function confirmationMessage(d: ConfirmationData, template?: string | null): string {
  return renderConfirmation(template?.trim() ? template : DEFAULT_CONFIRMATION_TEMPLATE, d);
}

export function whatsappLink(phone: string, text: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
