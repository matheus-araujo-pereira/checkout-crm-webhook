"use client";

import { useMemo, useState } from "react";
import {
  Clock,
  Mail,
  Phone,
  Search,
  Sparkles,
  Tag as TagIcon,
  Users,
} from "lucide-react";
import type {
  CrmContact,
  CrmSegment,
  CrmTimelineEvent,
  SegmentBreakdown,
} from "@/types/checkout-crm";
import {
  formatCurrencyCents,
  formatDateTimePtBr,
  getCrmSegmentBadge,
  getCrmSyncBadge,
} from "@/lib/formatters";

interface CrmPanelProps {
  contacts: CrmContact[];
  timelineEvents: CrmTimelineEvent[];
  segmentBreakdown: SegmentBreakdown;
}

type SegmentFilter = "Todos" | CrmSegment;

const SEGMENT_FILTERS: SegmentFilter[] = [
  "Todos",
  "Lead Pré-Checkout",
  "Carrinho Abandonado",
  "Cliente Ativo",
  "Reembolsado",
  "VIP",
];

export function CrmPanel({
  contacts,
  timelineEvents,
  segmentBreakdown,
}: CrmPanelProps) {
  const [segmentFilter, setSegmentFilter] = useState<SegmentFilter>("Todos");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedContactId, setSelectedContactId] = useState<string | null>(
    contacts[0]?.id ?? null,
  );

  const filteredContacts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return contacts.filter((contact) => {
      if (segmentFilter !== "Todos" && contact.segment !== segmentFilter) {
        return false;
      }
      if (!query) return true;
      const haystack = [
        contact.full_name,
        contact.email,
        contact.whatsapp,
        contact.segment,
        contact.last_offer_name ?? "",
        contact.last_utm_source ?? "",
        ...contact.tags,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [contacts, searchQuery, segmentFilter]);

  const effectiveSelectedContact = useMemo(() => {
    if (selectedContactId) {
      const foundInFiltered = filteredContacts.find(
        (c) => c.id === selectedContactId,
      );
      if (foundInFiltered) return foundInFiltered;
      const foundInAll = contacts.find((c) => c.id === selectedContactId);
      if (foundInAll && segmentFilter === "Todos" && !searchQuery.trim()) {
        return foundInAll;
      }
    }
    return filteredContacts[0] ?? contacts[0] ?? null;
  }, [contacts, filteredContacts, searchQuery, segmentFilter, selectedContactId]);

  const selectedTimeline = useMemo(() => {
    if (!effectiveSelectedContact) return [];
    return timelineEvents.filter(
      (item) => item.contact_id === effectiveSelectedContact.id,
    );
  }, [effectiveSelectedContact, timelineEvents]);

  return (
    <section
      aria-labelledby="crm-panel-heading"
      className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-5 shadow-sm backdrop-blur-sm sm:p-6"
    >
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-medium text-indigo-300">
            <Users className="h-3 w-3" aria-hidden="true" />
            <span>Etapa 3 — CRM Segmentado &amp; Linha do Tempo</span>
          </div>
          <h2
            id="crm-panel-heading"
            className="mt-2 text-lg font-semibold text-white"
          >
            Contatos Sincronizados ({filteredContacts.length})
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Cada evento de pré-checkout e webhook atualiza segmento, tags, LTV e
            histórico do contato em tempo real.
          </p>
        </div>

        <div className="w-full lg:w-72">
          <label
            htmlFor="crm-search-input"
            className="sr-only"
          >
            Buscar contatos no CRM
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
              aria-hidden="true"
            />
            <input
              id="crm-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar nome, e-mail, tag ou UTM..."
              className="w-full rounded-xl border border-slate-700/90 bg-slate-950/80 py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
        </div>
      </div>

      {/* Filtros por Segmento */}
      <div
        role="group"
        aria-label="Filtrar contatos por segmento CRM"
        className="mb-5 flex flex-wrap gap-1.5"
      >
        {SEGMENT_FILTERS.map((seg) => {
          const isActive = segmentFilter === seg;
          const count =
            seg === "Todos" ? contacts.length : (segmentBreakdown[seg] ?? 0);

          return (
            <button
              key={seg}
              type="button"
              aria-pressed={isActive}
              onClick={() => setSegmentFilter(seg)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                isActive
                  ? "border-indigo-500/60 bg-indigo-500/20 text-indigo-100"
                  : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700 hover:text-white"
              }`}
            >
              <span>{seg}</span>
              <span className="rounded-full bg-slate-900/90 px-1.5 py-0.2 font-mono text-[10px] text-slate-300">
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid gap-5 xl:grid-cols-12">
        {/* Lista de Contatos */}
        <div className="space-y-2.5 xl:col-span-7">
          {filteredContacts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/50 p-6 text-center text-sm text-slate-400">
              Nenhum contato encontrado para os filtros aplicados.
            </div>
          ) : (
            filteredContacts.map((contact) => {
              const segBadge = getCrmSegmentBadge(contact.segment);
              const syncBadge = getCrmSyncBadge(contact.crm_sync_status);
              const isSelected = effectiveSelectedContact?.id === contact.id;

              return (
                <button
                  key={contact.id}
                  type="button"
                  data-testid={`crm-contact-${contact.email}`}
                  onClick={() => setSelectedContactId(contact.id)}
                  aria-pressed={isSelected}
                  className={`block w-full rounded-xl border p-4 text-left transition ${
                    isSelected
                      ? "border-indigo-500/60 bg-indigo-500/10 ring-1 ring-indigo-500/30"
                      : "border-slate-800 bg-slate-950/65 hover:border-slate-700 hover:bg-slate-900/90"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-white">
                          {contact.full_name}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${segBadge.className}`}
                        >
                          {segBadge.label}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-slate-400">
                        {contact.email} • {contact.whatsapp}
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="text-sm font-semibold text-emerald-300 tabular-nums">
                        {formatCurrencyCents(contact.total_spent_cents)}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {contact.orders_count}{" "}
                        {contact.orders_count === 1 ? "pedido" : "pedidos"}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1">
                      {contact.tags.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-300"
                        >
                          <TagIcon
                            className="h-2.5 w-2.5 text-slate-500"
                            aria-hidden="true"
                          />
                          {tag}
                        </span>
                      ))}
                    </div>

                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${syncBadge.className}`}
                    >
                      CRM: {syncBadge.label}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Linha do Tempo do Contato Selecionado */}
        <aside
          aria-label="Linha do tempo do contato selecionado"
          className="rounded-xl border border-slate-800 bg-slate-950/75 p-4 xl:col-span-5"
        >
          {effectiveSelectedContact ? (
            <>
              <div className="border-b border-slate-800 pb-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    Linha do Tempo CRM
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${getCrmSegmentBadge(effectiveSelectedContact.segment).className}`}
                  >
                    {effectiveSelectedContact.segment}
                  </span>
                </div>

                <h3 className="mt-2 text-base font-semibold text-white">
                  {effectiveSelectedContact.full_name}
                </h3>

                <div className="mt-1.5 space-y-1 text-xs text-slate-400">
                  <p className="flex items-center gap-1.5 truncate">
                    <Mail className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                    <span className="truncate">{effectiveSelectedContact.email}</span>
                  </p>
                  <p className="flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                    <span>{effectiveSelectedContact.whatsapp}</span>
                  </p>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-slate-800/80 bg-slate-900/70 p-2.5 text-xs">
                  <div>
                    <span className="block text-[10px] uppercase text-slate-500">
                      LTV Acumulado
                    </span>
                    <span className="font-semibold text-emerald-300 tabular-nums">
                      {formatCurrencyCents(
                        effectiveSelectedContact.total_spent_cents,
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase text-slate-500">
                      Última Oferta
                    </span>
                    <span className="block truncate font-medium text-slate-200">
                      {effectiveSelectedContact.last_offer_name || "—"}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-4">
                <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Eventos Registrados ({selectedTimeline.length})
                </p>

                {selectedTimeline.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Nenhum evento registrado na timeline deste contato.
                  </p>
                ) : (
                  <ol className="relative space-y-4 border-l border-slate-800 pl-4">
                    {selectedTimeline.map((item) => (
                      <li key={item.id} className="relative">
                        <span
                          aria-hidden="true"
                          className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border border-indigo-400 bg-indigo-500/40"
                        />
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <span className="font-mono text-[10px] text-indigo-300">
                              {item.event_type}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[10px] text-slate-500">
                              <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                              {formatDateTimePtBr(item.created_at)}
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-slate-100">
                            {item.title}
                          </p>
                          <p className="text-xs leading-relaxed text-slate-400">
                            {item.description}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </>
          ) : (
            <p className="text-sm text-slate-400">
              Selecione um contato para inspecionar sua linha do tempo no CRM.
            </p>
          )}
        </aside>
      </div>
    </section>
  );
}
