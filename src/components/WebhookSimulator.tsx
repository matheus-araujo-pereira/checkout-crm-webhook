"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  RefreshCw,
  Repeat,
  Send,
  ShieldAlert,
  ShieldCheck,
  Webhook,
} from "lucide-react";
import type {
  CheckoutSession,
  DemoStateSnapshot,
  OfferCatalogItem,
  WebhookEventType,
  WebhookProcessResult,
} from "@/types/checkout-crm";
import type { UiFeedback } from "@/components/PreCheckoutFlow";
import {
  formatCurrencyCents,
  getWebhookEventTypeLabel,
  getWebhookStatusBadge,
} from "@/lib/formatters";

type SimulatorSignatureMode = "valid" | "invalid" | "demo_bypass";

interface WebhookSimulatorProps {
  offers: OfferCatalogItem[];
  sessions: CheckoutSession[];
  activeSession: CheckoutSession | null;
  webhookSecretHint: string;
  onStateUpdated: (
    nextState: DemoStateSnapshot,
    feedback?: UiFeedback,
  ) => void;
}

const DEMO_HMAC_SECRET = "whsec_demo_checkout_crm_2026";
const INVALID_DEMO_SIGNATURE =
  "sha256=000000000000000000000000000000000000000000000000000000000000dead";

function generateEventId(): string {
  const suffix = Math.random().toString(36).slice(2, 8);
  return `evt_sim_${Date.now().toString(36)}_${suffix}`;
}

async function computeBrowserHmacSha256(
  rawBody: string,
  secret: string,
): Promise<string | null> {
  if (typeof window === "undefined" || !window.crypto?.subtle) {
    return null;
  }
  try {
    const encoder = new TextEncoder();
    const key = await window.crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const sigBuffer = await window.crypto.subtle.sign(
      "HMAC",
      key,
      encoder.encode(rawBody),
    );
    const hex = Array.from(new Uint8Array(sigBuffer))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    return `sha256=${hex}`;
  } catch {
    return null;
  }
}

export function WebhookSimulator({
  offers,
  sessions,
  activeSession,
  webhookSecretHint,
  onStateUpdated,
}: WebhookSimulatorProps) {
  const [eventId, setEventId] = useState<string>("evt_sim_demo_001");
  const [eventType, setEventType] =
    useState<WebhookEventType>("payment.approved");
  const [sessionCode, setSessionCode] = useState<string>(
    activeSession?.session_code ?? sessions[0]?.session_code ?? "",
  );
  const [email, setEmail] = useState<string>(
    activeSession?.email ?? sessions[0]?.email ?? "",
  );
  const [fullName, setFullName] = useState<string>(
    activeSession?.full_name ?? sessions[0]?.full_name ?? "",
  );
  const [offerSlug, setOfferSlug] = useState<string>(
    activeSession?.offer_slug ?? offers[0]?.slug ?? "funil-automacao-pro",
  );
  const [amountCents, setAmountCents] = useState<string>(
    String(
      activeSession?.amount_cents ?? offers[0]?.amount_cents ?? 149700,
    ),
  );
  const [signatureMode, setSignatureMode] =
    useState<SimulatorSignatureMode>("valid");

  const [hmacPreview, setHmacPreview] = useState<string>(
    "Calculando assinatura HMAC-SHA256...",
  );
  const [submitting, setSubmitting] = useState(false);
  const [lastResult, setLastResult] = useState<WebhookProcessResult | null>(
    null,
  );

  // Sincroniza campos quando uma nova sessão é selecionada no pré-checkout
  useEffect(() => {
    if (!activeSession) return;
    setSessionCode(activeSession.session_code);
    setEmail(activeSession.email);
    setFullName(activeSession.full_name);
    setOfferSlug(activeSession.offer_slug);
    setAmountCents(String(activeSession.amount_cents));
  }, [activeSession]);

  const parsedAmountCents = useMemo(() => {
    const num = Number.parseInt(amountCents, 10);
    return Number.isFinite(num) && num >= 0 ? num : 0;
  }, [amountCents]);

  const requestBodyString = useMemo(() => {
    const payload: Record<string, unknown> = {
      event_id: eventId.trim(),
      event_type: eventType,
      session_code: sessionCode.trim() || undefined,
      email: email.trim() || undefined,
      full_name: fullName.trim() || undefined,
      offer_slug: offerSlug || undefined,
      amount_cents: parsedAmountCents,
      provider: "gateway-sim",
    };

    if (signatureMode === "invalid") {
      payload.simulate_signature_mode = "invalid";
    } else if (signatureMode === "demo_bypass") {
      payload.simulate_signature_mode = "demo_bypass";
    }

    return JSON.stringify(payload);
  }, [
    email,
    eventId,
    eventType,
    fullName,
    offerSlug,
    parsedAmountCents,
    sessionCode,
    signatureMode,
  ]);

  useEffect(() => {
    let cancelled = false;
    async function refreshPreview() {
      if (signatureMode === "invalid") {
        setHmacPreview(INVALID_DEMO_SIGNATURE);
        return;
      }
      const computed = await computeBrowserHmacSha256(
        requestBodyString,
        DEMO_HMAC_SECRET,
      );
      if (!cancelled) {
        setHmacPreview(
          computed ?? "sha256=(assinatura gerada no servidor em demo_bypass)",
        );
      }
    }
    void refreshPreview();
    return () => {
      cancelled = true;
    };
  }, [requestBodyString, signatureMode]);

  function handleSelectSessionCode(code: string) {
    setSessionCode(code);
    const matched = sessions.find((item) => item.session_code === code);
    if (matched) {
      setEmail(matched.email);
      setFullName(matched.full_name);
      setOfferSlug(matched.offer_slug);
      setAmountCents(String(matched.amount_cents));
    }
  }

  function handleSelectOfferSlug(slug: string) {
    setOfferSlug(slug);
    const matched = offers.find((item) => item.slug === slug);
    if (matched) {
      setAmountCents(String(matched.amount_cents));
    }
  }

  async function dispatchWebhook(targetEventId: string) {
    setSubmitting(true);

    const payload: Record<string, unknown> = {
      event_id: targetEventId.trim(),
      event_type: eventType,
      session_code: sessionCode.trim() || undefined,
      email: email.trim() || undefined,
      full_name: fullName.trim() || undefined,
      offer_slug: offerSlug || undefined,
      amount_cents: parsedAmountCents,
      provider: "gateway-sim",
    };

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "x-webhook-provider": "gateway-sim",
    };

    if (signatureMode === "invalid") {
      payload.simulate_signature_mode = "invalid";
      headers["x-webhook-signature"] = INVALID_DEMO_SIGNATURE;
    } else if (signatureMode === "demo_bypass") {
      payload.simulate_signature_mode = "demo_bypass";
    }

    const rawBody = JSON.stringify(payload);

    if (signatureMode === "valid") {
      const computed = await computeBrowserHmacSha256(rawBody, DEMO_HMAC_SECRET);
      if (computed) {
        headers["x-webhook-signature"] = computed;
      } else {
        // Fallback seguro caso crypto.subtle não esteja disponível no ambiente
        const fallbackPayload = {
          ...payload,
          simulate_signature_mode: "valid",
        };
        const response = await fetch("/api/webhooks/checkout", {
          method: "POST",
          headers,
          body: JSON.stringify(fallbackPayload),
        });
        await handleWebhookResponse(response);
        return;
      }
    }

    try {
      const response = await fetch("/api/webhooks/checkout", {
        method: "POST",
        headers,
        body: rawBody,
      });
      await handleWebhookResponse(response);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleWebhookResponse(response: Response) {
    try {
      const data = await response.json();
      if (data.webhook_log) {
        setLastResult(data as WebhookProcessResult);
      }

      if (data.state) {
        let feedback: UiFeedback;
        if (data.idempotent_replay || data.processing_status === "duplicate_ignored") {
          feedback = {
            tone: "warning",
            title: `Idempotência ativa — ${data.event_id} ignorado`,
            detail:
              data.message ||
              "Evento duplicado bloqueado sem alterar receita ou segmento.",
          };
        } else if (data.processing_status === "invalid_signature") {
          feedback = {
            tone: "error",
            title: "Assinatura HMAC inválida (HTTP 401)",
            detail:
              data.message ||
              "Webhook rejeitado pela verificação HMAC-SHA256.",
          };
        } else if (data.ok) {
          feedback = {
            tone: "success",
            title: `Webhook processado (${data.event_type})`,
            detail:
              data.message || "Sessão e contato CRM atualizados com sucesso.",
          };
        } else {
          feedback = {
            tone: "error",
            title: `Webhook retornou HTTP ${response.status}`,
            detail: data.message || data.error || "Falha ao processar webhook.",
          };
        }

        onStateUpdated(data.state as DemoStateSnapshot, feedback);
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await dispatchWebhook(eventId);
  }

  async function handleIdempotentReplay() {
    const replayId = lastResult?.event_id || eventId;
    setEventId(replayId);
    await dispatchWebhook(replayId);
  }

  const lastBadge = lastResult
    ? getWebhookStatusBadge(lastResult.processing_status)
    : null;

  return (
    <section
      aria-labelledby="webhook-simulator-heading"
      className="flex flex-col rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 shadow-sm backdrop-blur-sm sm:p-6"
    >
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
            <Webhook className="h-3 w-3" aria-hidden="true" />
            <span>Etapa 2 — Simulador de Gateway &amp; HMAC</span>
          </div>
          <h2
            id="webhook-simulator-heading"
            className="mt-2 text-lg font-semibold text-white"
          >
            Disparo de Webhooks &amp; Teste de Idempotência
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Dispare eventos assinados via HMAC-SHA256, teste assinatura inválida
            (401) e reenvie o mesmo <code className="font-mono text-xs text-slate-200">event_id</code>{" "}
            para provar bloqueio idempotente.
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1 font-mono text-[11px] text-slate-300">
          <KeyRound className="h-3 w-3 text-emerald-400" aria-hidden="true" />
          {webhookSecretHint}
        </span>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {/* event_id + botão Novo ID */}
          <div className="sm:col-span-2">
            <label
              htmlFor="webhook-event-id"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              Chave de Idempotência (event_id) *
            </label>
            <div className="flex gap-2">
              <input
                id="webhook-event-id"
                name="event_id"
                type="text"
                required
                value={eventId}
                onChange={(e) => setEventId(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-slate-700/90 bg-slate-950/80 px-3 py-2 font-mono text-xs text-white focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
              />
              <button
                type="button"
                onClick={() => setEventId(generateEventId())}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-emerald-500/50 hover:text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Novo ID
              </button>
            </div>
          </div>

          {/* event_type */}
          <div>
            <label
              htmlFor="webhook-event-type"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              Tipo de Evento *
            </label>
            <select
              id="webhook-event-type"
              value={eventType}
              onChange={(e) => setEventType(e.target.value as WebhookEventType)}
              className="w-full rounded-lg border border-slate-700/90 bg-slate-950/80 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            >
              {(
                [
                  "payment.approved",
                  "checkout.abandoned",
                  "payment.refused",
                  "payment.refunded",
                ] as WebhookEventType[]
              ).map((type) => (
                <option key={type} value={type}>
                  {getWebhookEventTypeLabel(type)}
                </option>
              ))}
            </select>
          </div>

          {/* session_code */}
          <div>
            <label
              htmlFor="webhook-session-code"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              Sessão (session_code opcional)
            </label>
            <select
              id="webhook-session-code"
              value={sessionCode}
              onChange={(e) => handleSelectSessionCode(e.target.value)}
              className="w-full rounded-lg border border-slate-700/90 bg-slate-950/80 px-3 py-2 font-mono text-xs text-white focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            >
              <option value="">Sem sessão (usar e-mail direto)</option>
              {sessions.map((sess) => (
                <option key={sess.id} value={sess.session_code}>
                  {sess.session_code} — {sess.full_name} ({sess.status})
                </option>
              ))}
            </select>
          </div>

          {/* full_name */}
          <div>
            <label
              htmlFor="webhook-full-name"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              Nome do Cliente
            </label>
            <input
              id="webhook-full-name"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Nome completo"
              className="w-full rounded-lg border border-slate-700/90 bg-slate-950/80 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {/* email */}
          <div>
            <label
              htmlFor="webhook-email"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              E-mail do Cliente
            </label>
            <input
              id="webhook-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="cliente@empresa.com.br"
              className="w-full rounded-lg border border-slate-700/90 bg-slate-950/80 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {/* offer_slug */}
          <div>
            <label
              htmlFor="webhook-offer-slug"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              Oferta (offer_slug)
            </label>
            <select
              id="webhook-offer-slug"
              value={offerSlug}
              onChange={(e) => handleSelectOfferSlug(e.target.value)}
              className="w-full rounded-lg border border-slate-700/90 bg-slate-950/80 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
            >
              {offers.map((offer) => (
                <option key={offer.slug} value={offer.slug}>
                  {offer.name} ({formatCurrencyCents(offer.amount_cents)})
                </option>
              ))}
            </select>
          </div>

          {/* amount_cents */}
          <div>
            <label
              htmlFor="webhook-amount-cents"
              className="mb-1 block text-xs font-medium text-slate-300"
            >
              Valor em centavos ({formatCurrencyCents(parsedAmountCents)})
            </label>
            <input
              id="webhook-amount-cents"
              type="number"
              min={0}
              step={100}
              value={amountCents}
              onChange={(e) => setAmountCents(e.target.value)}
              className="w-full rounded-lg border border-slate-700/90 bg-slate-950/80 px-3 py-2 font-mono text-xs text-white tabular-nums focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Modo de Assinatura */}
        <fieldset>
          <legend className="mb-2 text-xs font-medium text-slate-300">
            Modo de Assinatura (x-webhook-signature)
          </legend>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                {
                  value: "valid",
                  label: "HMAC Válida",
                  desc: "Assina em SHA-256",
                },
                {
                  value: "invalid",
                  label: "Inválida (401)",
                  desc: "Testa bloqueio",
                },
                {
                  value: "demo_bypass",
                  label: "Demo Bypass",
                  desc: "Token vitrine",
                },
              ] as const
            ).map((option) => {
              const selected = signatureMode === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setSignatureMode(option.value)}
                  className={`rounded-xl border px-2.5 py-2 text-left transition ${
                    selected
                      ? option.value === "invalid"
                        ? "border-rose-500/60 bg-rose-500/15 text-rose-100"
                        : "border-emerald-500/60 bg-emerald-500/15 text-emerald-100"
                      : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <span className="block text-xs font-semibold">
                    {option.label}
                  </span>
                  <span className="block text-[10px] text-slate-400">
                    {option.desc}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* Preview da Assinatura HMAC-SHA256 */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-400">
              {signatureMode === "invalid"
                ? "Assinatura adulterada enviada no header"
                : signatureMode === "demo_bypass"
                  ? "Assinatura HMAC esperada (fallback demo_bypass ativo)"
                  : "Assinatura HMAC-SHA256 calculada (x-webhook-signature)"}
            </span>
            <span
              className={`text-[10px] font-semibold uppercase ${
                signatureMode === "invalid"
                  ? "text-rose-400"
                  : "text-emerald-400"
              }`}
            >
              {signatureMode}
            </span>
          </div>
          <code className="mt-1.5 block break-all font-mono text-[11px] leading-relaxed text-slate-200">
            {hmacPreview}
          </code>
        </div>

        {/* Botões de Ação */}
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-4 w-4" aria-hidden="true" />
            )}
            Disparar Webhook
          </button>

          <button
            type="button"
            onClick={handleIdempotentReplay}
            disabled={submitting}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
            Reenviar Mesmo event_id (Teste Idempotência)
          </button>
        </div>
      </form>

      {/* Resultado Detalhado da Última Execução */}
      {lastResult && lastBadge && (
        <div
          data-testid="webhook-last-result"
          aria-live="polite"
          className={`mt-5 rounded-xl border p-4 ${
            lastResult.processing_status === "invalid_signature"
              ? "border-rose-500/40 bg-rose-500/10"
              : lastResult.idempotent_replay ||
                  lastResult.processing_status === "duplicate_ignored"
                ? "border-amber-500/40 bg-amber-500/10"
                : "border-emerald-500/40 bg-emerald-500/10"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {lastResult.processing_status === "invalid_signature" ? (
                <ShieldAlert
                  className="h-4 w-4 text-rose-300"
                  aria-hidden="true"
                />
              ) : lastResult.idempotent_replay ? (
                <ShieldCheck
                  className="h-4 w-4 text-amber-300"
                  aria-hidden="true"
                />
              ) : (
                <CheckCircle2
                  className="h-4 w-4 text-emerald-300"
                  aria-hidden="true"
                />
              )}
              <span className="text-xs font-semibold text-white">
                Última Resposta — HTTP {lastResult.http_status}
              </span>
            </div>

            <span
              className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${lastBadge.className}`}
            >
              {lastBadge.label}
            </span>
          </div>

          <p className="mt-2 text-xs leading-relaxed text-slate-200">
            {lastResult.message}
          </p>

          <div className="mt-3 flex flex-wrap gap-2 font-mono text-[11px] text-slate-300">
            <span className="rounded bg-slate-950/70 px-2 py-0.5">
              event_id: {lastResult.event_id}
            </span>
            <span className="rounded bg-slate-950/70 px-2 py-0.5">
              signature_valid: {String(lastResult.signature_valid)}
            </span>
            <span className="rounded bg-slate-950/70 px-2 py-0.5">
              idempotent_replay: {String(lastResult.idempotent_replay)}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
