import React, { useEffect, useMemo, useState } from 'react';
import { Ban, Check, MessageCircle, RotateCcw } from 'lucide-react';
import type { Appointment, Client } from '../types';
import {
  loadMessageMarkings,
  loadMessageTemplates,
  markMessageSent,
  saveMessageTemplates,
  setMessageOptOut,
  unmarkMessageSent,
  type AutomationSource
} from '../services/automationRepository';
import {
  buildMessageQueue,
  DEFAULT_MESSAGE_TEMPLATES,
  MESSAGE_KIND_LABELS,
  type MessageKind,
  type MessageQueueItem,
  type MessageTemplates
} from '../utils/messageQueue';
import { Badge, Button, EmptyState, InlineNotice, Surface, Textarea } from './ui';

interface OwnerMessageQueueProps {
  barbershopId: string;
  barbershopName: string;
  bookingUrl?: string;
  appointments: Appointment[];
  clients: Client[];
  timezone?: string;
}

const KIND_ORDER: MessageKind[] = ['reminder', 'confirmation', 'cancellation', 'inactive'];

/**
 * Mensagens (fase 6): fila assistida de WhatsApp sem custo. O sistema
 * monta confirmações, lembretes, avisos de cancelamento e recuperação de
 * inativos com texto pronto; quem envia é o dono/barbeiro, com um toque
 * no wa.me. Marcar como enviado tira da fila para não repetir, e quem
 * pediu para não receber (opt-out) nunca aparece.
 */
export const OwnerMessageQueue: React.FC<OwnerMessageQueueProps> = ({
  barbershopId,
  barbershopName,
  bookingUrl,
  appointments,
  clients,
  timezone
}) => {
  const [sentKeys, setSentKeys] = useState<Set<string>>(new Set());
  const [optOutPhones, setOptOutPhones] = useState<Set<string>>(new Set());
  const [source, setSource] = useState<AutomationSource>('local');
  const [templates, setTemplates] = useState<MessageTemplates>(DEFAULT_MESSAGE_TEMPLATES);
  const [showSent, setShowSent] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setTemplates(loadMessageTemplates(barbershopId));
    let cancelled = false;
    void loadMessageMarkings(barbershopId).then((markings) => {
      if (cancelled) return;
      setSentKeys(markings.sentKeys);
      setOptOutPhones(markings.optOutPhones);
      setSource(markings.source);
    });
    return () => { cancelled = true; };
  }, [barbershopId]);

  const queue = useMemo(() => buildMessageQueue({
    appointments,
    clients,
    barbershopId,
    barbershopName,
    bookingUrl,
    templates,
    sentKeys,
    optOutPhones,
    includeSent: showSent,
    timezone
  }), [appointments, clients, barbershopId, barbershopName, bookingUrl, templates, sentKeys, optOutPhones, showSent, timezone]);

  const pendingCount = queue.filter((item) => !item.sent).length;

  const handleSend = (item: MessageQueueItem) => {
    void markMessageSent(barbershopId, item).then((savedSource) => {
      setSource(savedSource);
      setSentKeys((current) => new Set(current).add(item.dispatchKey));
      setNotice(`Marcado como enviado para ${item.clientName}. Ele sai da fila para não repetir.`);
    });
  };

  const handleUndo = (item: MessageQueueItem) => {
    void unmarkMessageSent(barbershopId, item.dispatchKey).then((savedSource) => {
      setSource(savedSource);
      setSentKeys((current) => {
        const next = new Set(current);
        next.delete(item.dispatchKey);
        return next;
      });
      setNotice(`Envio desfeito: ${item.clientName} voltou para a fila.`);
    });
  };

  const handleOptOut = (item: MessageQueueItem) => {
    void setMessageOptOut(barbershopId, item.clientPhone, true).then((savedSource) => {
      setSource(savedSource);
      setOptOutPhones((current) => new Set(current).add(item.clientPhone));
      setNotice(`${item.clientName} não vai mais aparecer na fila de mensagens.`);
    });
  };

  const handleTemplateChange = (kind: MessageKind, value: string) => {
    setTemplates((current) => {
      const next = { ...current, [kind]: value };
      saveMessageTemplates(barbershopId, next);
      return next;
    });
  };

  return (
    <section aria-labelledby="owner-messages-title" className="grid gap-4">
      <div>
        <h2 id="owner-messages-title" className="text-xl font-bold text-foreground">Mensagens para clientes</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Confirmações, lembretes, cancelamentos e clientes inativos com o texto pronto.
          Você confere e envia com um toque no seu WhatsApp — sem custo e sem envio automático.
        </p>
      </div>

      {source === 'local' && (
        <InlineNotice tone="info">
          As marcações de enviado estão salvas só neste aparelho por enquanto.
          Quando a atualização do banco (migração 050) for aplicada, elas passam a valer para toda a equipe.
        </InlineNotice>
      )}
      {notice && <InlineNotice tone="success">{notice}</InlineNotice>}

      <div className="flex flex-wrap items-center gap-2">
        <Badge>{pendingCount} aguardando envio</Badge>
        <Button variant="ghost" size="sm" type="button" onClick={() => setShowSent((value) => !value)}>
          {showSent ? 'Esconder enviadas' : 'Mostrar enviadas'}
        </Button>
        <Button variant="ghost" size="sm" type="button" onClick={() => setShowTemplates((value) => !value)}>
          {showTemplates ? 'Fechar modelos de texto' : 'Editar modelos de texto'}
        </Button>
      </div>

      {showTemplates && (
        <Surface className="grid gap-4 p-4">
          <p className="text-sm text-muted-foreground">
            Use os marcadores {'{nome}'}, {'{barbearia}'}, {'{servico}'}, {'{barbeiro}'}, {'{data}'}, {'{hora}'} e {'{link}'}.
            O texto é preenchido automaticamente para cada cliente.
          </p>
          {KIND_ORDER.map((kind) => (
            <label key={kind} className="grid gap-1 text-sm font-semibold text-foreground">
              {MESSAGE_KIND_LABELS[kind]}
              <Textarea
                value={templates[kind]}
                rows={3}
                onChange={(event) => handleTemplateChange(kind, event.target.value)}
              />
            </label>
          ))}
        </Surface>
      )}

      {queue.length === 0 ? (
        <Surface>
          <EmptyState
            title="Nenhuma mensagem aguardando."
            description="Quando houver horário próximo para confirmar ou lembrar, cancelamento para avisar ou cliente sumido para recuperar, aparece aqui."
          />
        </Surface>
      ) : (
        <ul className="grid gap-3">
          {queue.map((item) => (
            <li key={item.dispatchKey}>
              <Surface className="grid gap-3 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge>{MESSAGE_KIND_LABELS[item.kind]}</Badge>
                  <strong className="text-foreground">{item.clientName}</strong>
                  <span className="text-sm text-muted-foreground">{item.detail}</span>
                  {item.sent && <Badge>Enviada</Badge>}
                </div>
                <p className="whitespace-pre-wrap rounded-md border border-border bg-surface p-3 text-sm text-foreground">{item.message}</p>
                <div className="flex flex-wrap gap-2">
                  {!item.sent ? (
                    <a
                      href={item.whatsappUrl}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => handleSend(item)}
                      className="ui-button ui-button-primary"
                    >
                      <MessageCircle size={17} aria-hidden="true" /> Enviar no WhatsApp
                    </a>
                  ) : (
                    <Button variant="secondary" type="button" onClick={() => handleUndo(item)}>
                      <RotateCcw size={16} aria-hidden="true" /> Desfazer envio
                    </Button>
                  )}
                  {!item.sent && (
                    <Button variant="ghost" type="button" onClick={() => handleSend(item)}>
                      <Check size={16} aria-hidden="true" /> Já enviei
                    </Button>
                  )}
                  <Button variant="ghost" type="button" onClick={() => handleOptOut(item)}>
                    <Ban size={16} aria-hidden="true" /> Não quer receber
                  </Button>
                </div>
              </Surface>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
