import crypto from "crypto";
import type {
  CheckoutSession,
  CrmContact,
  CrmTimelineEvent,
  DemoStateSnapshot,
  DemoStoreState,
  PreCheckoutInput,
  WebhookPayloadInput,
  WebhookProcessResult,
} from "@/types/checkout-crm";
import {
  calculateDashboardMetrics,
  computeCrmSegment,
  computeCrmTags,
} from "@/lib/crm-segmentation";
import {
  createSeedState,
  findOfferBySlug,
  OFFER_CATALOG,
} from "@/lib/seed-data";
import {
  computeWebhookSignature,
  getWebhookSecretHint,
  processCheckoutWebhook,
} from "@/lib/webhook-engine";

declare global {
  var __checkoutCrmStore: DemoStoreState | undefined;
}

export class StoreError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "StoreError";
    this.statusCode = statusCode;
  }
}

export function getDemoStore(): DemoStoreState {
  if (!globalThis.__checkoutCrmStore) {
    globalThis.__checkoutCrmStore = createSeedState();
  }
  return globalThis.__checkoutCrmStore;
}

export function getDemoStateSnapshot(): DemoStateSnapshot {
  const store = getDemoStore();
  return {
    mode: process.env.APP_MODE || "demo_vitrine",
    offers: OFFER_CATALOG,
    sessions: [...store.sessions],
    webhookEvents: [...store.webhookEvents],
    contacts: [...store.contacts],
    timelineEvents: [...store.timelineEvents],
    metrics: calculateDashboardMetrics(store),
    webhookSecretHint: getWebhookSecretHint(),
  };
}

export function resetDemoStore(): DemoStateSnapshot {
  globalThis.__checkoutCrmStore = createSeedState();
  return getDemoStateSnapshot();
}

function createId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

function generateSessionCode(store: DemoStoreState): string {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const suffix = crypto.randomInt(1000, 9999);
    const candidate = `CHK-2026-${suffix}`;
    if (!store.sessions.some((s) => s.session_code === candidate)) {
      return candidate;
    }
  }
  return `CHK-2026-${Date.now().toString().slice(-6)}`;
}

function sanitizeOptionalField(value?: string | null): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export interface CreatePreCheckoutResult {
  session: CheckoutSession;
  contact: CrmContact;
  timeline_event: CrmTimelineEvent;
  state: DemoStateSnapshot;
}

/**
 * Captura um lead no pré-checkout, cria a `CheckoutSession`, atualiza/cria
 * o `CrmContact` correspondente e registra o evento na timeline do CRM.
 */
export function createPreCheckoutSession(
  input: Partial<PreCheckoutInput>,
): CreatePreCheckoutResult {
  const fullName =
    typeof input.full_name === "string" ? input.full_name.trim() : "";
  const email =
    typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const offerSlug =
    typeof input.offer_slug === "string" ? input.offer_slug.trim() : "";

  if (fullName.length < 2) {
    throw new StoreError(
      "Informe o nome completo com pelo menos 2 caracteres.",
      400,
    );
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new StoreError("Informe um endereço de e-mail válido.", 400);
  }

  const offer = findOfferBySlug(offerSlug);
  if (!offer) {
    throw new StoreError(
      `Oferta inválida ou não encontrada: "${offerSlug || "(vazio)"}".`,
      400,
    );
  }

  const store = getDemoStore();
  const nowIso = new Date().toISOString();
  const whatsapp =
    typeof input.whatsapp === "string" && input.whatsapp.trim().length > 0
      ? input.whatsapp.trim()
      : "(11) 99999-0000";

  const utmSource = sanitizeOptionalField(input.utm_source);
  const utmMedium = sanitizeOptionalField(input.utm_medium);
  const utmCampaign = sanitizeOptionalField(input.utm_campaign);
  const utmContent = sanitizeOptionalField(input.utm_content);

  const session: CheckoutSession = {
    id: createId("sess"),
    session_code: generateSessionCode(store),
    full_name: fullName,
    email,
    whatsapp,
    offer_slug: offer.slug,
    offer_name: offer.name,
    amount_cents: offer.amount_cents,
    utm_source: utmSource,
    utm_medium: utmMedium,
    utm_campaign: utmCampaign,
    utm_content: utmContent,
    status: "pre_checkout",
    abandoned_at: null,
    paid_at: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  store.sessions.unshift(session);

  let contact = store.contacts.find(
    (item) => item.email.toLowerCase() === email,
  );

  if (!contact) {
    const segment = computeCrmSegment({
      ordersCount: 0,
      totalSpentCents: 0,
      lastRelevantEvent: "pre_checkout",
    });

    contact = {
      id: createId("cnt"),
      email,
      full_name: fullName,
      whatsapp,
      segment,
      tags: computeCrmTags({
        segment,
        utmSource,
        totalSpentCents: 0,
        lastRelevantEvent: "pre_checkout",
      }),
      total_spent_cents: 0,
      orders_count: 0,
      last_offer_name: offer.name,
      last_utm_source: utmSource,
      crm_sync_status: "synced",
      last_synced_at: nowIso,
      created_at: nowIso,
      updated_at: nowIso,
    };

    store.contacts.unshift(contact);
  } else {
    const hasAbandonedOrRefusedSession = store.sessions.some(
      (item) =>
        item.email.toLowerCase() === email &&
        (item.status === "abandoned" || item.status === "refused"),
    );

    const nextSegment =
      contact.segment === "Reembolsado" && contact.orders_count === 0
        ? "Lead Pré-Checkout"
        : computeCrmSegment({
            ordersCount: contact.orders_count,
            totalSpentCents: contact.total_spent_cents,
            lastRelevantEvent: "pre_checkout",
            hasAbandonedOrRefusedSession,
          });

    contact.full_name = fullName;
    contact.whatsapp = whatsapp;
    contact.segment = nextSegment;
    contact.tags = computeCrmTags({
      segment: nextSegment,
      existingTags: contact.tags,
      utmSource: utmSource ?? contact.last_utm_source,
      totalSpentCents: contact.total_spent_cents,
      lastRelevantEvent: "pre_checkout",
    });
    contact.last_offer_name = offer.name;
    if (utmSource) {
      contact.last_utm_source = utmSource;
    }
    contact.crm_sync_status = "synced";
    contact.last_synced_at = nowIso;
    contact.updated_at = nowIso;
  }

  const timelineEvent: CrmTimelineEvent = {
    id: createId("tl"),
    contact_id: contact.id,
    event_type: "pre_checkout.captured",
    title: "Lead capturado no pré-checkout",
    description: `${fullName} iniciou a sessão ${session.session_code} para ${offer.name}${utmSource ? ` via ${utmSource}` : ""}.`,
    metadata_json: {
      session_code: session.session_code,
      offer_slug: offer.slug,
      amount_cents: offer.amount_cents,
      utm_source: utmSource,
      segment: contact.segment,
    },
    created_at: nowIso,
  };

  store.timelineEvents.unshift(timelineEvent);

  return {
    session,
    contact,
    timeline_event: timelineEvent,
    state: getDemoStateSnapshot(),
  };
}

export interface MarkSessionAbandonedResult {
  already_paid: boolean;
  message: string;
  session: CheckoutSession;
  contact: CrmContact | null;
  timeline_event: CrmTimelineEvent | null;
  state: DemoStateSnapshot;
}

/**
 * Marca uma sessão como abandonada (caso ainda não esteja `paid`),
 * atualiza o contato no CRM para `Carrinho Abandonado` (quando aplicável)
 * e registra o evento na linha do tempo.
 */
export function markSessionAbandoned(
  sessionCode: string,
): MarkSessionAbandonedResult {
  const store = getDemoStore();
  const normalizedCode = sessionCode.trim();
  const session = store.sessions.find(
    (item) => item.session_code === normalizedCode,
  );

  if (!session) {
    throw new StoreError(
      `Sessão "${normalizedCode}" não encontrada na vitrine.`,
      404,
    );
  }

  const existingContact =
    store.contacts.find(
      (item) => item.email.toLowerCase() === session.email.toLowerCase(),
    ) ?? null;

  if (session.status === "paid") {
    return {
      already_paid: true,
      message: `A sessão ${session.session_code} já está paga (paid) e não pode ser convertida em abandono.`,
      session,
      contact: existingContact,
      timeline_event: null,
      state: getDemoStateSnapshot(),
    };
  }

  const nowIso = new Date().toISOString();
  session.status = "abandoned";
  session.abandoned_at = nowIso;
  session.updated_at = nowIso;

  let contact = existingContact;
  if (!contact) {
    contact = {
      id: createId("cnt"),
      email: session.email.toLowerCase(),
      full_name: session.full_name,
      whatsapp: session.whatsapp,
      segment: "Carrinho Abandonado",
      tags: computeCrmTags({
        segment: "Carrinho Abandonado",
        utmSource: session.utm_source,
        totalSpentCents: 0,
        lastRelevantEvent: "checkout.abandoned",
      }),
      total_spent_cents: 0,
      orders_count: 0,
      last_offer_name: session.offer_name,
      last_utm_source: session.utm_source,
      crm_sync_status: "synced",
      last_synced_at: nowIso,
      created_at: nowIso,
      updated_at: nowIso,
    };
    store.contacts.unshift(contact);
  } else {
    const nextSegment = computeCrmSegment({
      ordersCount: contact.orders_count,
      totalSpentCents: contact.total_spent_cents,
      lastRelevantEvent: "checkout.abandoned",
      hasAbandonedOrRefusedSession: true,
    });

    contact.segment = nextSegment;
    contact.tags = computeCrmTags({
      segment: nextSegment,
      existingTags: contact.tags,
      utmSource: session.utm_source ?? contact.last_utm_source,
      totalSpentCents: contact.total_spent_cents,
      lastRelevantEvent: "checkout.abandoned",
    });
    contact.last_offer_name = session.offer_name;
    contact.crm_sync_status = "synced";
    contact.last_synced_at = nowIso;
    contact.updated_at = nowIso;
  }

  const timelineEvent: CrmTimelineEvent = {
    id: createId("tl"),
    contact_id: contact.id,
    event_type: "checkout.abandoned",
    title: `Carrinho abandonado — segmento ${contact.segment}`,
    description: `Sessão ${session.session_code} (${session.offer_name}) marcada como abandonada manualmente. Régua de recuperação pronta no CRM.`,
    metadata_json: {
      session_code: session.session_code,
      offer_slug: session.offer_slug,
      segment: contact.segment,
    },
    created_at: nowIso,
  };

  store.timelineEvents.unshift(timelineEvent);

  return {
    already_paid: false,
    message: `Sessão ${session.session_code} marcada como abandonada e contato atualizado para "${contact.segment}".`,
    session,
    contact,
    timeline_event: timelineEvent,
    state: getDemoStateSnapshot(),
  };
}

export interface ReprocessWebhookResult {
  result: WebhookProcessResult;
  state: DemoStateSnapshot;
}

/**
 * Reenvia um evento já registrado na auditoria pelo motor de webhooks,
 * demonstrando bloqueio idempotente (quando já processado) ou reprocessamento
 * controlado com assinatura válida (quando o original teve assinatura inválida).
 */
export async function reprocessWebhookEvent(
  eventId: string,
): Promise<ReprocessWebhookResult> {
  const store = getDemoStore();
  const normalizedEventId = eventId.trim();

  const referenceLog =
    store.webhookEvents.find(
      (item) =>
        item.event_id === normalizedEventId &&
        item.processing_status === "processed",
    ) ??
    store.webhookEvents.find((item) => item.event_id === normalizedEventId);

  if (!referenceLog) {
    throw new StoreError(
      `Evento de webhook "${normalizedEventId}" não encontrado na auditoria.`,
      404,
    );
  }

  const rawPayload = referenceLog.payload_json as Partial<WebhookPayloadInput>;
  const replayPayload: Partial<WebhookPayloadInput> = {
    ...rawPayload,
    event_id: referenceLog.event_id,
    event_type: referenceLog.event_type,
    session_code:
      rawPayload.session_code ?? referenceLog.session_code ?? undefined,
    provider: referenceLog.provider,
    simulate_signature_mode: undefined,
  };

  const serializedBody = JSON.stringify(replayPayload);
  const validSignature = computeWebhookSignature(serializedBody);

  const result = await processCheckoutWebhook(store, {
    payload: replayPayload,
    rawBody: serializedBody,
    signatureHeader: validSignature,
    headers: {
      "content-type": "application/json",
      "x-webhook-signature": validSignature,
      "x-webhook-provider": referenceLog.provider,
      "x-reprocess-source": "demo-vitrine-replay",
    },
  });

  return {
    result,
    state: getDemoStateSnapshot(),
  };
}
