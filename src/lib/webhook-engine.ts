import crypto from "crypto";
import type {
  CheckoutSession,
  CrmContact,
  CrmSyncStatus,
  CrmTimelineEvent,
  DemoStoreState,
  WebhookEventLog,
  WebhookEventType,
  WebhookPayloadInput,
  WebhookProcessResult,
} from "@/types/checkout-crm";
import { computeCrmSegment, computeCrmTags } from "@/lib/crm-segmentation";
import { findOfferBySlug } from "@/lib/seed-data";

export const DEFAULT_WEBHOOK_SECRET = "whsec_demo_checkout_crm_2026";

export const VALID_WEBHOOK_EVENT_TYPES: readonly WebhookEventType[] = [
  "checkout.abandoned",
  "payment.approved",
  "payment.refused",
  "payment.refunded",
] as const;

export function isValidWebhookEventType(
  value: unknown,
): value is WebhookEventType {
  return (
    typeof value === "string" &&
    (VALID_WEBHOOK_EVENT_TYPES as readonly string[]).includes(value)
  );
}

export function getWebhookSecret(): string {
  const configured = process.env.WEBHOOK_SECRET?.trim();
  return configured && configured.length > 0
    ? configured
    : DEFAULT_WEBHOOK_SECRET;
}

export function getWebhookSecretHint(): string {
  const secret = getWebhookSecret();
  if (secret.length <= 12) {
    return `${secret.slice(0, 4)}...`;
  }
  return `${secret.slice(0, 10)}...${secret.slice(-4)}`;
}

/**
 * Gera a assinatura HMAC-SHA256 no formato `sha256=<hex>` para o corpo bruto.
 */
export function computeWebhookSignature(
  rawBody: string,
  secret: string = getWebhookSecret(),
): string {
  const digest = crypto
    .createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("hex");
  return `sha256=${digest}`;
}

/**
 * Verifica a assinatura HMAC-SHA256 usando comparação em tempo constante
 * (`crypto.timingSafeEqual`). Aceita header com ou sem o prefixo `sha256=`.
 */
export function verifyWebhookSignature(
  rawBody: string,
  signature: string | null | undefined,
  secret: string = getWebhookSecret(),
): boolean {
  if (!signature || typeof signature !== "string") {
    return false;
  }

  const normalized = signature.trim().replace(/^sha256=/i, "");
  if (!/^[a-f0-9]{64}$/i.test(normalized)) {
    return false;
  }

  const expectedHex = computeWebhookSignature(rawBody, secret).replace(
    /^sha256=/i,
    "",
  );

  const providedBuffer = Buffer.from(normalized.toLowerCase(), "utf8");
  const expectedBuffer = Buffer.from(expectedHex.toLowerCase(), "utf8");

  if (providedBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(providedBuffer, expectedBuffer);
}

function formatBrlFromCents(cents: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(cents / 100);
}

function createId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

async function syncContactToCrm(
  contact: CrmContact,
  eventType: WebhookEventType,
  eventId: string,
): Promise<CrmSyncStatus> {
  const targetUrl = process.env.CRM_SYNC_WEBHOOK_URL?.trim();
  if (!targetUrl) {
    // Motor interno simulado da vitrine: sincronização concluída imediatamente.
    return "synced";
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);

  try {
    const response = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-crm-source": "checkout-crm-webhook",
        "x-webhook-event-id": eventId,
      },
      body: JSON.stringify({
        event_id: eventId,
        event_type: eventType,
        contact,
      }),
      signal: controller.signal,
    });

    return response.ok ? "synced" : "pending";
  } catch {
    return "pending";
  } finally {
    clearTimeout(timeout);
  }
}

export interface ProcessCheckoutWebhookInput {
  payload: Partial<WebhookPayloadInput>;
  rawBody: string;
  headers?: Record<string, string>;
  signatureHeader?: string | null;
  secret?: string;
}

/**
 * Motor central de ingestão, validação HMAC-SHA256, garantia de idempotência
 * por `event_id`, atualização de sessão e segmentação automática no CRM.
 */
export async function processCheckoutWebhook(
  store: DemoStoreState,
  input: ProcessCheckoutWebhookInput,
): Promise<WebhookProcessResult> {
  const nowIso = new Date().toISOString();
  const payload = input.payload;
  const eventId =
    typeof payload.event_id === "string" ? payload.event_id.trim() : "";
  const rawEventType = payload.event_type;
  const provider =
    typeof payload.provider === "string" && payload.provider.trim().length > 0
      ? payload.provider.trim()
      : "gateway-sim";

  const headersJson: Record<string, string> = {
    ...(input.headers ?? {}),
  };

  // 1. Validação estrutural básica do payload
  if (!eventId || !isValidWebhookEventType(rawEventType)) {
    const fallbackType: WebhookEventType = isValidWebhookEventType(rawEventType)
      ? rawEventType
      : "payment.approved";

    const invalidPayloadLog: WebhookEventLog = {
      id: createId("wh"),
      event_id: eventId || "missing_event_id",
      event_type: fallbackType,
      session_code: payload.session_code?.trim() || null,
      provider,
      signature_valid: false,
      processing_status: "error",
      headers_json: headersJson,
      payload_json: payload as Record<string, unknown>,
      processed_at: null,
      created_at: nowIso,
    };

    return {
      ok: false,
      http_status: 400,
      event_id: invalidPayloadLog.event_id,
      event_type: fallbackType,
      processing_status: "error",
      signature_valid: false,
      idempotent_duplicate: false,
      idempotent_replay: false,
      message:
        "Payload inválido: informe `event_id` não vazio e um `event_type` válido (checkout.abandoned, payment.approved, payment.refused ou payment.refunded).",
      webhook_log: invalidPayloadLog,
    };
  }

  const eventType: WebhookEventType = rawEventType;
  const secret = input.secret ?? getWebhookSecret();
  const simMode = payload.simulate_signature_mode;
  const providedSig =
    input.signatureHeader ?? headersJson["x-webhook-signature"] ?? null;

  // 2. Validação criptográfica HMAC-SHA256 (ou modo simulado explícito da vitrine)
  let signatureValid = false;
  if (simMode === "invalid") {
    signatureValid = false;
    headersJson["x-webhook-signature"] =
      providedSig || "sha256=assinatura_invalida_simulada";
    headersJson["x-demo-signature-mode"] = "invalid";
  } else if (providedSig) {
    signatureValid = verifyWebhookSignature(input.rawBody, providedSig, secret);
    headersJson["x-webhook-signature"] = providedSig;
  } else if (
    simMode === "valid" ||
    simMode === "demo_token" ||
    simMode === "demo_bypass"
  ) {
    signatureValid = true;
    headersJson["x-webhook-signature"] = computeWebhookSignature(
      input.rawBody,
      secret,
    );
    headersJson["x-demo-signature-mode"] = simMode;
  } else {
    signatureValid = false;
  }

  const sessionCode = payload.session_code?.trim() || null;

  if (!signatureValid) {
    const invalidSigLog: WebhookEventLog = {
      id: createId("wh"),
      event_id: eventId,
      event_type: eventType,
      session_code: sessionCode,
      provider,
      signature_valid: false,
      processing_status: "invalid_signature",
      headers_json: headersJson,
      payload_json: payload as Record<string, unknown>,
      processed_at: null,
      created_at: nowIso,
    };

    store.webhookEvents.unshift(invalidSigLog);

    return {
      ok: false,
      http_status: 401,
      event_id: eventId,
      event_type: eventType,
      processing_status: "invalid_signature",
      signature_valid: false,
      idempotent_duplicate: false,
      idempotent_replay: false,
      message:
        "Assinatura HMAC-SHA256 ausente ou inválida. Evento rejeitado e registrado na trilha de auditoria sem alterar sessão ou CRM.",
      webhook_log: invalidSigLog,
    };
  }

  // 3. Verificação obrigatória de idempotência por `event_id`
  const alreadyProcessed = store.webhookEvents.find(
    (log) =>
      log.event_id === eventId && log.processing_status === "processed",
  );

  if (alreadyProcessed) {
    const duplicateLog: WebhookEventLog = {
      id: createId("wh"),
      event_id: eventId,
      event_type: eventType,
      session_code: sessionCode ?? alreadyProcessed.session_code,
      provider,
      signature_valid: true,
      processing_status: "duplicate_ignored",
      headers_json: headersJson,
      payload_json: payload as Record<string, unknown>,
      processed_at: nowIso,
      created_at: nowIso,
    };

    store.webhookEvents.unshift(duplicateLog);

    const existingSession = duplicateLog.session_code
      ? (store.sessions.find(
          (item) => item.session_code === duplicateLog.session_code,
        ) ?? null)
      : null;

    const lookupEmail = (
      payload.email ??
      existingSession?.email ??
      ""
    )
      .trim()
      .toLowerCase();

    const existingContact = lookupEmail
      ? (store.contacts.find(
          (item) => item.email.toLowerCase() === lookupEmail,
        ) ?? null)
      : null;

    return {
      ok: true,
      http_status: 200,
      event_id: eventId,
      event_type: eventType,
      processing_status: "duplicate_ignored",
      signature_valid: true,
      idempotent_duplicate: true,
      idempotent_replay: true,
      message: `Evento duplicado (${eventId}) bloqueado por idempotência. Nenhum efeito financeiro, status de sessão ou segmento CRM foi reaplicado.`,
      webhook_log: duplicateLog,
      session: existingSession,
      contact: existingContact,
      timeline_event: null,
    };
  }

  // 4. Localização da sessão e resolução de dados do cliente/oferta
  const session: CheckoutSession | null = sessionCode
    ? (store.sessions.find((item) => item.session_code === sessionCode) ?? null)
    : null;

  const resolvedEmail = (payload.email ?? session?.email ?? "")
    .trim()
    .toLowerCase();

  if (!session && !resolvedEmail) {
    const notFoundLog: WebhookEventLog = {
      id: createId("wh"),
      event_id: eventId,
      event_type: eventType,
      session_code: sessionCode,
      provider,
      signature_valid: true,
      processing_status: "session_not_found",
      headers_json: headersJson,
      payload_json: payload as Record<string, unknown>,
      processed_at: nowIso,
      created_at: nowIso,
    };

    store.webhookEvents.unshift(notFoundLog);

    return {
      ok: false,
      http_status: 404,
      event_id: eventId,
      event_type: eventType,
      processing_status: "session_not_found",
      signature_valid: true,
      idempotent_duplicate: false,
      idempotent_replay: false,
      message:
        "Sessão não encontrada e nenhum e-mail foi informado no payload para reconciliação de contato no CRM.",
      webhook_log: notFoundLog,
      session: null,
      contact: null,
      timeline_event: null,
    };
  }

  const offer = findOfferBySlug(payload.offer_slug ?? session?.offer_slug);
  const resolvedAmountCents =
    typeof payload.amount_cents === "number" &&
    Number.isFinite(payload.amount_cents) &&
    payload.amount_cents >= 0
      ? Math.round(payload.amount_cents)
      : (session?.amount_cents ?? offer?.amount_cents ?? 0);

  const resolvedOfferName =
    session?.offer_name ?? offer?.name ?? "Oferta Checkout";
  const resolvedFullName =
    payload.full_name?.trim() ||
    session?.full_name ||
    resolvedEmail.split("@")[0] ||
    "Cliente Checkout";
  const resolvedWhatsapp =
    payload.whatsapp?.trim() || session?.whatsapp || "(11) 99999-0000";
  const resolvedUtmSource =
    payload.utm_source !== undefined
      ? payload.utm_source
      : (session?.utm_source ?? null);

  // 5. Atualização da CheckoutSession vinculada (quando existir)
  if (session) {
    if (eventType === "checkout.abandoned") {
      if (session.status !== "paid") {
        session.status = "abandoned";
        session.abandoned_at = nowIso;
      }
    } else if (eventType === "payment.approved") {
      session.status = "paid";
      session.paid_at = nowIso;
    } else if (eventType === "payment.refused") {
      if (session.status !== "paid") {
        session.status = "refused";
      }
    } else if (eventType === "payment.refunded") {
      session.status = "refunded";
    }
    session.updated_at = nowIso;
  }

  // 6. Atualização ou criação do contato no CRM + recálculo de segmento e tags
  let contact = store.contacts.find(
    (item) => item.email.toLowerCase() === resolvedEmail,
  );

  if (!contact) {
    contact = {
      id: createId("cnt"),
      email: resolvedEmail,
      full_name: resolvedFullName,
      whatsapp: resolvedWhatsapp,
      segment: "Lead Pré-Checkout",
      tags: [],
      total_spent_cents: 0,
      orders_count: 0,
      last_offer_name: resolvedOfferName,
      last_utm_source: resolvedUtmSource,
      crm_sync_status: "pending",
      last_synced_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    };
    store.contacts.unshift(contact);
  } else {
    contact.full_name = resolvedFullName || contact.full_name;
    contact.whatsapp = resolvedWhatsapp || contact.whatsapp;
    contact.last_offer_name = resolvedOfferName;
    if (resolvedUtmSource) {
      contact.last_utm_source = resolvedUtmSource;
    }
  }

  if (eventType === "payment.approved") {
    contact.total_spent_cents += resolvedAmountCents;
    contact.orders_count += 1;
  } else if (eventType === "payment.refunded") {
    contact.total_spent_cents = Math.max(
      0,
      contact.total_spent_cents - resolvedAmountCents,
    );
    contact.orders_count = Math.max(0, contact.orders_count - 1);
  }

  const hasAbandonedOrRefusedSession = store.sessions.some(
    (item) =>
      item.email.toLowerCase() === resolvedEmail &&
      (item.status === "abandoned" || item.status === "refused"),
  );

  const nextSegment = computeCrmSegment({
    ordersCount: contact.orders_count,
    totalSpentCents: contact.total_spent_cents,
    lastRelevantEvent: eventType,
    hasAbandonedOrRefusedSession,
    hasActivePurchaseAfterRefund: eventType === "payment.approved",
  });

  contact.segment = nextSegment;
  contact.tags = computeCrmTags({
    segment: nextSegment,
    existingTags: contact.tags,
    utmSource: resolvedUtmSource ?? contact.last_utm_source,
    totalSpentCents: contact.total_spent_cents,
    lastRelevantEvent: eventType,
  });

  const syncStatus = await syncContactToCrm(contact, eventType, eventId);
  contact.crm_sync_status = syncStatus;
  if (syncStatus === "synced") {
    contact.last_synced_at = nowIso;
  }
  contact.updated_at = nowIso;

  // 7. Registro na linha do tempo do contato
  const formattedAmount = formatBrlFromCents(resolvedAmountCents);
  const sessionRef = session?.session_code ?? sessionCode ?? "sem-sessão";
  let timelineTitle = "";
  let timelineDescription = "";

  switch (eventType) {
    case "payment.approved":
      timelineTitle = `Pagamento aprovado — segmento ${nextSegment}`;
      timelineDescription = `Webhook ${eventId} confirmou ${formattedAmount} (${resolvedOfferName}, sessão ${sessionRef}). LTV acumulado: ${formatBrlFromCents(contact.total_spent_cents)}.`;
      break;
    case "checkout.abandoned":
      timelineTitle = `Carrinho abandonado — segmento ${nextSegment}`;
      timelineDescription = `Webhook ${eventId} registrou abandono na sessão ${sessionRef} (${resolvedOfferName}, ${formattedAmount}).`;
      break;
    case "payment.refused":
      timelineTitle = `Pagamento recusado — segmento ${nextSegment}`;
      timelineDescription = `Webhook ${eventId} registrou recusa na sessão ${sessionRef} (${payload.failure_reason || "falha informada pelo gateway"}).`;
      break;
    case "payment.refunded":
      timelineTitle = `Pagamento reembolsado — segmento ${nextSegment}`;
      timelineDescription = `Webhook ${eventId} estornou ${formattedAmount} da sessão ${sessionRef} (${payload.refund_reason || "reembolso solicitado"}).`;
      break;
  }

  const timelineEvent: CrmTimelineEvent = {
    id: createId("tl"),
    contact_id: contact.id,
    event_type: eventType,
    title: timelineTitle,
    description: timelineDescription,
    metadata_json: {
      event_id: eventId,
      session_code: sessionRef,
      amount_cents: resolvedAmountCents,
      segment: nextSegment,
      crm_sync_status: syncStatus,
    },
    created_at: nowIso,
  };

  store.timelineEvents.unshift(timelineEvent);

  // 8. Registro imutável do webhook processado
  const processedLog: WebhookEventLog = {
    id: createId("wh"),
    event_id: eventId,
    event_type: eventType,
    session_code: session?.session_code ?? sessionCode,
    provider,
    signature_valid: true,
    processing_status: "processed",
    headers_json: headersJson,
    payload_json: payload as Record<string, unknown>,
    processed_at: nowIso,
    created_at: nowIso,
  };

  store.webhookEvents.unshift(processedLog);

  return {
    ok: true,
    http_status: 201,
    event_id: eventId,
    event_type: eventType,
    processing_status: "processed",
    signature_valid: true,
    idempotent_duplicate: false,
    idempotent_replay: false,
    message: `Webhook ${eventId} (${eventType}) processado com sucesso. Contato ${contact.full_name} atualizado para o segmento "${nextSegment}".`,
    webhook_log: processedLog,
    session,
    contact,
    timeline_event: timelineEvent,
  };
}
