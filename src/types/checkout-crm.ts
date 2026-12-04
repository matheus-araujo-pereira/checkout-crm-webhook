/**
 * Tipos de domínio do projeto Checkout & CRM Webhook Flow (`checkout-crm-webhook`).
 *
 * Alinhados 1:1 com o schema SQL de produção (`supabase/schema.sql`) e usados
 * tanto nas rotas de API quanto no motor vitrine (`demo_vitrine`) e na interface.
 */

// ---------------------------------------------------------------------------
// Configuração e saúde da aplicação
// ---------------------------------------------------------------------------

/** Modo operacional da aplicação. */
export type AppMode = "demo_vitrine" | "production";

/** Recursos ativos expostos pelo endpoint `/api/health`. */
export interface HealthFeatures {
  preCheckoutCapture: boolean;
  idempotentWebhook: boolean;
  hmacVerification: boolean;
  crmSegmentation: boolean;
}

/** Resposta padronizada do endpoint `GET /api/health`. */
export interface HealthCheckResponse {
  status: "ok";
  service: "checkout-crm-webhook";
  mode: string;
  timestamp: string;
  features: HealthFeatures;
}

// ---------------------------------------------------------------------------
// Catálogo de ofertas
// ---------------------------------------------------------------------------

/** Tipo de cobrança da oferta. */
export type OfferBillingType = "one_time" | "recurring" | "mentorship";

/** Item disponível para seleção no fluxo de pré-checkout. */
export interface OfferCatalogItem {
  slug: string;
  name: string;
  tagline: string;
  description: string;
  amount_cents: number;
  billing_type: OfferBillingType;
  billing_label: string;
  badge?: string;
  highlights: string[];
  vip_eligible: boolean;
}

// ---------------------------------------------------------------------------
// 1. Sessões de Pré-Checkout (`checkout_sessions`)
// ---------------------------------------------------------------------------

/** Estados possíveis do ciclo de vida de uma sessão de checkout. */
export type CheckoutSessionStatus =
  | "pre_checkout"
  | "abandoned"
  | "paid"
  | "refused"
  | "refunded";

/** Parâmetros de atribuição UTM capturados na entrada do checkout. */
export interface UtmParameters {
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
}

/** Dados enviados na captura de pré-checkout (`POST /api/pre-checkout`). */
export interface PreCheckoutInput {
  full_name: string;
  email: string;
  whatsapp?: string;
  offer_slug: string;
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  utm_content?: string | null;
}

/** Registro completo de uma sessão de checkout (`public.checkout_sessions`). */
export interface CheckoutSession extends UtmParameters {
  id: string;
  session_code: string;
  full_name: string;
  email: string;
  whatsapp: string;
  offer_slug: string;
  offer_name: string;
  amount_cents: number;
  status: CheckoutSessionStatus;
  abandoned_at: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// 2. Logs de Webhooks de Pagamento (`webhook_events`)
// ---------------------------------------------------------------------------

/** Tipos de eventos de webhook suportados pelo gateway de pagamentos. */
export type WebhookEventType =
  | "checkout.abandoned"
  | "payment.approved"
  | "payment.refused"
  | "payment.refunded";

/** Resultado persistido do processamento de cada entrega de webhook. */
export type WebhookProcessingStatus =
  | "processed"
  | "duplicate_ignored"
  | "invalid_signature"
  | "session_not_found"
  | "error";

/** Registro de auditoria e idempotência de um webhook (`public.webhook_events`). */
export interface WebhookEventLog {
  id: string;
  event_id: string;
  event_type: WebhookEventType;
  session_code: string | null;
  provider: string;
  signature_valid: boolean;
  processing_status: WebhookProcessingStatus;
  headers_json: Record<string, string>;
  payload_json: Record<string, unknown>;
  processed_at: string | null;
  created_at: string;
}

/** Modo de simulação de assinatura aceito pela UI da vitrine. */
export type WebhookSignatureSimulationMode =
  | "valid"
  | "invalid"
  | "demo_token"
  | "demo_bypass";

/** Payload de entrada enviado pelo gateway (ou simulador) ao endpoint de webhook. */
export interface WebhookPayloadInput {
  event_id: string;
  event_type: WebhookEventType;
  session_code?: string;
  email?: string;
  full_name?: string;
  whatsapp?: string;
  offer_slug?: string;
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  utm_content?: string | null;
  provider?: string;
  occurred_at?: string;
  amount_cents?: number;
  payment_method?: "pix" | "credit_card" | "boleto";
  failure_reason?: string;
  refund_reason?: string;
  simulate_signature_mode?: WebhookSignatureSimulationMode;
  metadata?: Record<string, unknown>;
}

/** Retorno estruturado após validar, deduplicar e processar um webhook. */
export interface WebhookProcessResult {
  ok: boolean;
  http_status: number;
  event_id: string;
  event_type: WebhookEventType;
  processing_status: WebhookProcessingStatus;
  signature_valid: boolean;
  idempotent_duplicate: boolean;
  idempotent_replay: boolean;
  message: string;
  webhook_log: WebhookEventLog;
  session?: CheckoutSession | null;
  contact?: CrmContact | null;
  timeline_event?: CrmTimelineEvent | null;
}

// ---------------------------------------------------------------------------
// 3. Contatos Segmentados de CRM (`crm_contacts`)
// ---------------------------------------------------------------------------

/** Segmentos de ciclo de vida atribuídos automaticamente no CRM. */
export type CrmSegment =
  | "Lead Pré-Checkout"
  | "Carrinho Abandonado"
  | "Cliente Ativo"
  | "Reembolsado"
  | "VIP";

/** Status da última sincronização do contato com o CRM. */
export type CrmSyncStatus = "synced" | "pending" | "failed";

/** Contato consolidado na base de CRM (`public.crm_contacts`). */
export interface CrmContact {
  id: string;
  email: string;
  full_name: string;
  whatsapp: string;
  segment: CrmSegment;
  tags: string[];
  total_spent_cents: number;
  orders_count: number;
  last_offer_name: string | null;
  last_utm_source: string | null;
  crm_sync_status: CrmSyncStatus;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// 4. Linha do Tempo de Eventos no CRM (`crm_timeline_events`)
// ---------------------------------------------------------------------------

/** Evento cronológico auditável vinculado a um contato (`public.crm_timeline_events`). */
export interface CrmTimelineEvent {
  id: string;
  contact_id: string;
  event_type: string;
  title: string;
  description: string;
  metadata_json: Record<string, unknown>;
  created_at: string;
}

// ---------------------------------------------------------------------------
// 5. Métricas Consolidadas do Painel
// ---------------------------------------------------------------------------

/** Distribuição de contatos agrupada por segmento de CRM. */
export type SegmentBreakdown = Record<CrmSegment, number>;

/** Indicadores de funil, receita, idempotência e CRM exibidos no dashboard. */
export interface DashboardMetrics {
  total_sessions: number;
  pre_checkout_count: number;
  abandoned_count: number;
  paid_count: number;
  refused_count: number;
  refunded_count: number;
  gross_revenue_cents: number;
  net_revenue_cents: number;
  conversion_rate_percent: number;
  abandonment_rate_percent: number;
  total_webhooks_received: number;
  webhooks_processed: number;
  duplicates_blocked: number;
  invalid_signatures_blocked: number;
  total_crm_contacts: number;
  synced_contacts_count: number;
  segment_breakdown: SegmentBreakdown;
}

// ---------------------------------------------------------------------------
// 6. Estado da Store de Vitrine (`demo_vitrine`)
// ---------------------------------------------------------------------------

/** Estado interno mantido em memória pela vitrine autossuficiente. */
export interface DemoStoreState {
  sessions: CheckoutSession[];
  webhookEvents: WebhookEventLog[];
  contacts: CrmContact[];
  timelineEvents: CrmTimelineEvent[];
}

/** Snapshot completo retornado por `GET /api/state` e `POST /api/state/reset`. */
export interface DemoStateSnapshot extends DemoStoreState {
  mode: string;
  offers: OfferCatalogItem[];
  metrics: DashboardMetrics;
  webhookSecretHint: string;
}
