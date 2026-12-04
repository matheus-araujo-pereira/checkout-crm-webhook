# Checkout & CRM Webhook Flow (`checkout-crm-webhook`)

Showcase full-stack em **português (pt-BR)** voltado para operações de **páginas de vendas, funis de conversão, gateways de pagamento e automação de CRM**. Demonstra, ponta a ponta, captura de leads no pré-checkout com atribuição UTM, ingestão segura e **idempotente** de webhooks assinados com **HMAC-SHA256**, segmentação automática de contatos e linha do tempo auditável — pronto para apresentação em portfólio e propostas técnicas (ex.: projetos no 99Freelas).

## Demo ao Vivo / Deploy na Vercel

- **Aplicação em produção (Vercel):** https://checkout-crm-webhook.vercel.app
- **Health Check (`/api/health`):** https://checkout-crm-webhook.vercel.app/api/health
- **Repositório (GitHub):** https://github.com/matheus-araujo-pereira/checkout-crm-webhook

> A vitrine executa em modo autossuficiente (`APP_MODE=demo_vitrine`) direto na Vercel, pronta para testar captura pré-checkout, assinatura HMAC-SHA256, bloqueio de duplicatas por idempotência, segmentação CRM e reset dos dados sem precisar configurar credenciais externas.

---

## Principais Capacidades

- **Captura Pré-Checkout com UTMs:** registra o lead antes mesmo da conclusão do pagamento (`session_code` único, oferta selecionada, `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`), permitindo recuperação ativa em caso de abandono ou recusa.
- **Validação Criptográfica HMAC-SHA256:** verifica o header `x-webhook-signature` (com ou sem prefixo `sha256=`) utilizando `crypto.timingSafeEqual`, rejeitando entregas adulteradas com `HTTP 401` e registro na auditoria.
- **Idempotência Garantida por `event_id`:** impede processamento duplicado sob retentativas do gateway ou concorrência (`processing_status: "duplicate_ignored"` e `idempotent_replay: true`), preservando receita, contagem de pedidos e segmento do cliente intactos.
- **Segmentação Automática de CRM & Timeline:** atualiza segmento, tags, LTV acumulado (`total_spent_cents`), pedidos e linha do tempo cronológica em tempo real.
- **Modo Vitrine Autossuficiente (`demo_vitrine`):** executa 100% sem dependências externas obrigatórias, mantendo o schema PostgreSQL/Supabase completo como referência direta de produção.

---

## Arquitetura e Fluxo de Dados

```text
┌───────────────────────────┐
│  1. Captura Pré-Checkout  │  POST /api/pre-checkout
│  Nome, E-mail, WhatsApp,  │  • Gera session_code (CHK-2026-XXXX)
│  Oferta + Parâmetros UTM  │  • Cria/atualiza contato como Lead Pré-Checkout
└─────────────┬─────────────┘
              │
              ▼
┌───────────────────────────┐
│  2. Webhook do Gateway    │  POST /api/webhooks/checkout
│  checkout.abandoned       │  • Valida HMAC-SHA256 (timingSafeEqual) -> 401 se inválida
│  payment.approved         │  • Checa idempotência por event_id -> 200 duplicate_ignored
│  payment.refused          │  • Aplica transições de sessão e saldo apenas 1x
│  payment.refunded         │
└─────────────┬─────────────┘
              │
              ▼
┌───────────────────────────┐
│  3. Segmentação CRM       │  Motor em src/lib/crm-segmentation.ts
│  & Linha do Tempo         │  • Calcula segmento + tags automáticas
│                           │  • Registra CrmTimelineEvent auditável
│                           │  • Encaminha opcionalmente para CRM_SYNC_WEBHOOK_URL
└─────────────┬─────────────┘
              │
              ▼
┌───────────────────────────┐
│  4. Auditoria & Replay    │  GET /api/state | POST /api/webhooks/:eventId/reprocess
│  Inspeção JSONB + Métricas│  • Exibe headers_json, payload_json e bloqueios 1-clique
└───────────────────────────┘
```

### Regras de Segmentação CRM

| Segmento | Regra de Classificação | Tags Automáticas Principais |
| --- | --- | --- |
| **Lead Pré-Checkout** | Capturado no pré-checkout sem compra aprovada nem abandono/recusa | `pré-checkout`, `utm:*` |
| **Carrinho Abandonado** | Sessão em `abandoned` ou `refused` sem compra aprovada | `abandono-carrinho`, `pagamento-recusado` (se recusado), `utm:*` |
| **Cliente Ativo** | Ao menos 1 pedido aprovado (`orders_count >= 1`) sem status apenas reembolsado | `comprador`, `ativo`, `utm:*` |
| **VIP** | `total_spent_cents >= 250000` (R$ 2.500,00+) ou `orders_count >= 2` aprovados | `comprador`, `ativo`, `vip`, `high-ticket`, `utm:*` |
| **Reembolsado** | Último evento relevante de pagamento foi `payment.refunded` sem compra ativa posterior | `reembolso`, `utm:*` |

---

## Modo `demo_vitrine` vs. Produção (PostgreSQL / Supabase)

- **Modo Vitrine (`APP_MODE=demo_vitrine`, padrão):**
  - Mantém o estado em memória no servidor (`globalThis.__checkoutCrmStore` em `src/lib/demo-store.ts`), já populado com 4 ofertas, 7 sessões, 6 contatos cobrindo os 5 segmentos, timeline e logs de webhook (incluindo um bloqueio idempotente e uma rejeição `401`).
  - Permite testar livremente e restaurar tudo com um clique em **"Resetar Dados da Vitrine"** (`POST /api/state/reset`).
- **Referência de Produção (`supabase/schema.sql` e `.env.example`):**
  - Modelagem PostgreSQL completa com 4 tabelas (`checkout_sessions`, `webhook_events`, `crm_contacts`, `crm_timeline_events`), constraints `CHECK`, índices B-Tree/GIN e trigger de `updated_at`.
  - A constraint `CONSTRAINT uq_webhook_events_event_id UNIQUE (event_id)` assegura idempotência atômica em banco sob requisições concorrentes (`INSERT ... ON CONFLICT (event_id) DO NOTHING`), eliminando condições de corrida em retentativas simultâneas.
  - Caso deseje encaminhar eventos sincronizados para um CRM real (n8n, Make, HubSpot, ActiveCampaign ou API própria), basta preencher `CRM_SYNC_WEBHOOK_URL` no `.env.local`.

---

## Rotas de API

| Método | Endpoint | Descrição |
| --- | --- | --- |
| `GET` | `/api/health` | Status operacional do serviço, modo ativo, timestamp ISO e flags de recursos. |
| `GET` | `/api/state` | Snapshot completo da vitrine (`offers`, `sessions`, `webhookEvents`, `contacts`, `timelineEvents`, `metrics`, `webhookSecretHint`). |
| `POST` | `/api/state/reset` | Restaura os dados iniciais da vitrine e retorna o novo snapshot. |
| `POST` | `/api/pre-checkout` | Valida dados do lead/oferta, cria `CheckoutSession` (`HTTP 201`), atualiza CRM e adiciona evento na timeline. |
| `POST` | `/api/sessions/[sessionCode]/abandon` | Marca a sessão como `abandoned` (protegendo sessões já `paid`), atualiza contato para `Carrinho Abandonado` e registra na timeline. |
| `POST` | `/api/webhooks/checkout` | Recebe webhooks do gateway, valida HMAC-SHA256 (`401` se inválida), aplica idempotência por `event_id` (`200 duplicate_ignored` se repetido) e processa novos eventos (`201`). |
| `POST` | `/api/webhooks/[eventId]/reprocess` | Reenvia o evento registrado pelo motor de webhook para demonstrar bloqueio idempotente ou reprocessamento controlado. |

---

## Stack Técnica

- **Framework:** Next.js 15 (App Router + Turbopack) & React 19
- **Linguagem:** TypeScript (`strict: true`)
- **Estilização:** Tailwind CSS v4 + `lucide-react`
- **Testes:** Vitest (`vitest` + `@vitejs/plugin-react` + `jsdom`) e Playwright (`@playwright/test`)
- **Banco (Referência Produção):** PostgreSQL / Supabase (`supabase/schema.sql`)

---

## Como Executar Localmente

```bash
# 1. Instalar dependências
npm install

# 2. (Opcional) Copiar variáveis de ambiente de exemplo
cp .env.example .env.local

# 3. Rodar em desenvolvimento (Turbopack)
npm run dev
```

Acesse `http://localhost:3000`.

### Scripts de Qualidade e Testes

```bash
# Testes unitários e de domínio (Vitest)
npm test

# Verificação de lint (ESLint)
npm run lint

# Verificação estrita de tipos (TypeScript)
npx tsc --noEmit

# Build de produção
npm run build

# Testes End-to-End (Playwright)
npm run test:e2e
```

---

## Estrutura do Projeto

```text
├── .env.example
├── supabase/
│   └── schema.sql                 # Schema PostgreSQL completo com UNIQUE (event_id)
├── src/
│   ├── app/
│   │   ├── api/                   # Rotas REST (health, state, pre-checkout, sessions, webhooks)
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx
│   ├── components/                # MetricsBar, PreCheckoutFlow, WebhookSimulator, CrmPanel, WebhookAuditLog
│   ├── lib/
│   │   ├── __tests__/             # Suítes Vitest (segmentação, webhook/HMAC, demo-store)
│   │   ├── crm-segmentation.ts
│   │   ├── demo-store.ts
│   │   ├── formatters.ts
│   │   ├── seed-data.ts
│   │   └── webhook-engine.ts
│   └── types/
│       └── checkout-crm.ts
└── tests/
    └── e2e/
        └── checkout-crm.spec.ts   # Suíte E2E Playwright
```
