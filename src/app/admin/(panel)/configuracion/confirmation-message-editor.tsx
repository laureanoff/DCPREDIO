"use client";

import { Fragment, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CONFIRMATION_MAX_LENGTH,
  CONFIRMATION_VARIABLES,
  DEFAULT_CONFIRMATION_TEMPLATE,
  SAMPLE_CONFIRMATION,
  renderConfirmation,
} from "@/business/confirmation-message";
import { cn } from "@/lib/utils";
import { saveConfirmationMessage } from "./actions";

/** Vista previa al estilo WhatsApp: *texto* se ve en negrita. */
function WhatsAppText({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((line, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          {line.split(/(\*[^*\n]+\*)/g).map((part, j) =>
            /^\*[^*\n]+\*$/.test(part) ? <strong key={j}>{part.slice(1, -1)}</strong> : <Fragment key={j}>{part}</Fragment>,
          )}
        </Fragment>
      ))}
    </>
  );
}

/** Texto del mensaje que se le manda al cliente por WhatsApp al confirmar su turno. */
export function ConfirmationMessageEditor({ initial }: { initial: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [text, setText] = useState(initial ?? DEFAULT_CONFIRMATION_TEMPLATE);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const isDefault = text.trim() === DEFAULT_CONFIRMATION_TEMPLATE.trim();

  function insert(key: string) {
    const el = area.current;
    const token = `{${key}}`;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + token + text.slice(end);
    if (next.length > CONFIRMATION_MAX_LENGTH) return;
    setText(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  return (
    <section className="rounded-2xl border border-border bg-surface p-4">
      <h2 className="font-[family-name:var(--font-display)] text-lg font-bold uppercase">Mensaje de confirmación del turno</h2>
      <p className="mb-3 text-sm text-muted">
        Es el texto que se arma al tocar «Enviar confirmación por WhatsApp». Podés cambiarlo cuando quieras; vale para las próximas confirmaciones. Usá *asteriscos* para poner negrita.
      </p>

      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={cn("mb-3 rounded-xl border px-3 py-2 text-sm", msg.ok ? "border-lime-ink/40 bg-lime/10 text-lime-ink" : "border-danger/50 bg-danger/10 text-danger")}>
          {msg.text}
        </p>
      )}

      <div className="mb-2 flex flex-wrap items-center gap-2" role="group" aria-label="Datos que se pueden insertar">
        <span className="text-sm text-muted">Insertar dato:</span>
        {CONFIRMATION_VARIABLES.map((v) => (
          <button key={v.key} type="button" onClick={() => insert(v.key)} title={v.label} className="h-9 rounded-lg border border-border px-3 text-sm font-medium transition hover:border-lime">
            {`{${v.key}}`}
          </button>
        ))}
      </div>

      <textarea
        ref={area}
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={CONFIRMATION_MAX_LENGTH}
        rows={14}
        aria-label="Mensaje de confirmación"
        className="w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-base outline-none transition focus:border-lime focus:ring-2 focus:ring-lime/30"
      />
      <p className="mt-1 text-right text-xs text-muted">{text.length}/{CONFIRMATION_MAX_LENGTH}</p>

      <h3 className="mb-2 mt-3 text-xs font-semibold uppercase tracking-wide text-muted">Así lo recibe el cliente (con una reserva de ejemplo)</h3>
      <div className="rounded-2xl rounded-tl-sm bg-surface-2 p-3 text-sm leading-relaxed">
        <WhatsAppText text={renderConfirmation(text.trim() || DEFAULT_CONFIRMATION_TEMPLATE, SAMPLE_CONFIRMATION)} />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            setMsg(null);
            start(async () => {
              const r = await saveConfirmationMessage(text);
              setMsg({ ok: r.ok, text: r.ok ? r.message : r.error });
              if (r.ok) router.refresh();
            });
          }}
          className="h-11 rounded-xl bg-lime px-5 text-sm font-semibold text-black disabled:opacity-50"
        >
          {pending ? "Guardando…" : "Guardar mensaje"}
        </button>
        <button
          type="button"
          disabled={pending || isDefault}
          onClick={() => {
            setText(DEFAULT_CONFIRMATION_TEMPLATE);
            setMsg({ ok: true, text: "Se cargó el mensaje original. Tocá «Guardar mensaje» para aplicarlo." });
          }}
          className="h-11 rounded-xl border border-border px-4 text-sm font-medium transition hover:border-lime disabled:opacity-40"
        >
          Restaurar mensaje original
        </button>
      </div>
    </section>
  );
}
