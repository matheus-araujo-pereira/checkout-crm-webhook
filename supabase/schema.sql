-- ============================================================================
-- Projeto 4: Checkout & CRM Webhook Flow (`checkout-crm-webhook`)
-- Schema SQL de Produção (PostgreSQL / Supabase)
-- ============================================================================
-- Este arquivo documenta a modelagem relacional de produção para o fluxo de:
--   1. Captura pré-checkout com rastreamento de UTMs (`checkout_sessions`)
--   2. Ingestão idempotente de webhooks de pagamento (`webhook_events`)
--   3. Base unificada e segmentada de contatos CRM (`crm_contacts`)
--   4. Linha do tempo auditável de interações por contato (`crm_timeline_events`)
--
-- Em modo vitrine (`APP_MODE=demo_vitrine`), a aplicação emula este mesmo
-- contrato relacional em memória, preservando exatamente os mesmos invariantes
-- de negócio, unicidade e idempotência.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- Função utilitária para atualização automática de `updated_at`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 1. TABELA: checkout_sessions
-- ============================================================================
-- Armazena cada sessão iniciada na etapa de captura pré-checkout, antes mesmo
-- de o lead finalizar o pagamento. Permite recuperação de carrinho abandonado,
-- atribuição de origem (UTM) e correlação direta via `session_code` nos
-- webhooks enviados pelo gateway de pagamento.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.checkout_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_code TEXT NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  offer_slug TEXT NOT NULL,
  offer_name TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  utm_content TEXT,
  status TEXT NOT NULL DEFAULT 'pre_checkout'
    CHECK (status IN ('pre_checkout', 'abandoned', 'paid', 'refused', 'refunded')),
  abandoned_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_checkout_sessions_session_code UNIQUE (session_code)
);

COMMENT ON TABLE public.checkout_sessions IS
  'Sessões capturadas no pré-checkout com dados do lead, oferta selecionada, parâmetros UTM e ciclo de vida do pagamento.';

COMMENT ON COLUMN public.checkout_sessions.session_code IS
  'Código legível único da sessão (ex: CHK-2026-8492) enviado como referência externa ao gateway de pagamento.';

COMMENT ON COLUMN public.checkout_sessions.amount_cents IS
  'Valor monetário da oferta em centavos (BRL) para evitar imprecisões de ponto flutuante.';

-- Índices de consulta operacional e recuperação de funil
CREATE INDEX IF NOT EXISTS idx_checkout_sessions_email
  ON public.checkout_sessions (LOWER(email));

CREATE INDEX IF NOT EXISTS idx_checkout_sessions_status_created_at
  ON public.checkout_sessions (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_checkout_sessions_offer_slug
  ON public.checkout_sessions (offer_slug);

CREATE INDEX IF NOT EXISTS idx_checkout_sessions_utm_source
  ON public.checkout_sessions (utm_source)
  WHERE utm_source IS NOT NULL;

DROP TRIGGER IF EXISTS trg_checkout_sessions_updated_at ON public.checkout_sessions;
CREATE TRIGGER trg_checkout_sessions_updated_at
  BEFORE UPDATE ON public.checkout_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 2. TABELA: webhook_events
-- ============================================================================
-- Registra todos os eventos recebidos pelo endpoint de webhooks do gateway,
-- mantendo trilha de auditoria completa (cabeçalhos, payload bruto, status
-- da assinatura HMAC e resultado do processamento).
--
-- GARANTIA DE IDEMPOTÊNCIA EM CONCORRÊNCIA (`UNIQUE (event_id)`):
-- Gateways de pagamento aplicam entregas "at-least-once" com retentativas
-- automáticas e podem disparar duas requisições simultâneas com o mesmo
-- `event_id` em caso de timeout de rede ou reenvio manual.
--
-- A constraint explícita `CONSTRAINT uq_webhook_events_event_id UNIQUE (event_id)`
-- impõe um bloqueio atômico em nível de índice B-Tree no PostgreSQL:
--   - Ao executar `INSERT INTO webhook_events (...) VALUES (...) ON CONFLICT (event_id) DO NOTHING RETURNING id`,
--     apenas a primeira transação adquire o slot e obtém o `id` inserido.
--   - Qualquer entrega concorrente ou posterior com o mesmo `event_id` colide
--     na constraint de unicidade (código SQLSTATE `23505` ou retorno vazio no
--     `ON CONFLICT DO NOTHING`), impedindo que efeitos colaterais (atualização
--     de saldo gasto, contagem de pedidos, troca de segmento ou disparo no CRM)
--     sejam aplicados duas vezes — sem depender de locks distribuídos externos.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL
    CHECK (event_type IN (
      'checkout.abandoned',
      'payment.approved',
      'payment.refused',
      'payment.refunded'
    )),
  session_code TEXT,
  provider TEXT NOT NULL DEFAULT 'gateway-sim',
  signature_valid BOOLEAN NOT NULL DEFAULT FALSE,
  processing_status TEXT NOT NULL
    CHECK (processing_status IN (
      'processed',
      'duplicate_ignored',
      'invalid_signature',
      'session_not_found',
      'error'
    )),
  headers_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_webhook_events_event_id UNIQUE (event_id)
);

COMMENT ON TABLE public.webhook_events IS
  'Log imutável e idempotente de webhooks recebidos de gateways de pagamento.';

COMMENT ON CONSTRAINT uq_webhook_events_event_id ON public.webhook_events IS
  'Constraint explícita de idempotência: garante atomicamente no banco que um mesmo event_id nunca dispare efeitos colaterais duplicados mesmo sob concorrência simultânea.';

-- Índices para auditoria, busca por sessão e filtragem por status/evento
CREATE INDEX IF NOT EXISTS idx_webhook_events_session_code
  ON public.webhook_events (session_code)
  WHERE session_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_webhook_events_event_type_created_at
  ON public.webhook_events (event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_webhook_events_processing_status
  ON public.webhook_events (processing_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_webhook_events_payload_gin
  ON public.webhook_events USING GIN (payload_json);

-- ============================================================================
-- 3. TABELA: crm_contacts
-- ============================================================================
-- Visão consolidada por cliente/lead (chave natural única: `email`),
-- mantendo segmentação automática conforme eventos de pré-checkout e pagamento,
-- histórico acumulado de receita (`total_spent_cents`), tags e status da
-- sincronização com o CRM externo ou motor interno.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.crm_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  segment TEXT NOT NULL DEFAULT 'Lead Pré-Checkout'
    CHECK (segment IN (
      'Lead Pré-Checkout',
      'Carrinho Abandonado',
      'Cliente Ativo',
      'Reembolsado',
      'VIP'
    )),
  tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  total_spent_cents INTEGER NOT NULL DEFAULT 0 CHECK (total_spent_cents >= 0),
  orders_count INTEGER NOT NULL DEFAULT 0 CHECK (orders_count >= 0),
  last_offer_name TEXT,
  last_utm_source TEXT,
  crm_sync_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (crm_sync_status IN ('synced', 'pending', 'failed')),
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_crm_contacts_email UNIQUE (email)
);

COMMENT ON TABLE public.crm_contacts IS
  'Base unificada de leads e clientes segmentados automaticamente a partir do funil de checkout e webhooks de pagamento.';

COMMENT ON COLUMN public.crm_contacts.tags IS
  'Conjunto de tags operacionais e de campanha (ex: pre-checkout, recuperacao-carrinho, vip-ltv, utm:meta-ads).';

-- Índices para segmentação, filtros de CRM e busca por tags
CREATE INDEX IF NOT EXISTS idx_crm_contacts_segment
  ON public.crm_contacts (segment);

CREATE INDEX IF NOT EXISTS idx_crm_contacts_sync_status
  ON public.crm_contacts (crm_sync_status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_crm_contacts_total_spent
  ON public.crm_contacts (total_spent_cents DESC);

CREATE INDEX IF NOT EXISTS idx_crm_contacts_tags_gin
  ON public.crm_contacts USING GIN (tags);

DROP TRIGGER IF EXISTS trg_crm_contacts_updated_at ON public.crm_contacts;
CREATE TRIGGER trg_crm_contacts_updated_at
  BEFORE UPDATE ON public.crm_contacts
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 4. TABELA: crm_timeline_events
-- ============================================================================
-- Linha do tempo cronológica de cada contato no CRM: registra capturas de
-- pré-checkout, abandonos, aprovações, recusas, reembolsos, mudanças de
-- segmento e eventos de sincronização externa.
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.crm_timeline_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id UUID NOT NULL REFERENCES public.crm_contacts (id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.crm_timeline_events IS
  'Histórico cronológico de eventos e transições de segmento vinculados a cada contato do CRM.';

CREATE INDEX IF NOT EXISTS idx_crm_timeline_events_contact_created_at
  ON public.crm_timeline_events (contact_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_crm_timeline_events_event_type
  ON public.crm_timeline_events (event_type, created_at DESC);
