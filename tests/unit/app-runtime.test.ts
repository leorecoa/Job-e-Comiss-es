import { describe, expect, it } from 'vitest';
import { hasPlayStoreAppSignals } from '../../utils/appRuntime';
import {
  SUBSCRIPTION_BLOCKED_MESSAGE_APP,
  barberLimitMessage,
  getSubscriptionNotice
} from '../../utils/subscription';

describe('detecção da sessão do aplicativo Android', () => {
  it('reconhece o referrer do aplicativo e o marcador da URL inicial', () => {
    expect(hasPlayStoreAppSignals({
      referrer: 'android-app://br.com.jobecomissoes.app/', search: '', storedFlag: null
    })).toBe(true);
    expect(hasPlayStoreAppSignals({
      referrer: '', search: '?origem=app-android', storedFlag: null
    })).toBe(true);
    expect(hasPlayStoreAppSignals({
      referrer: '', search: '', storedFlag: '1'
    })).toBe(true);
  });

  it('navegação web comum não é tratada como aplicativo', () => {
    expect(hasPlayStoreAppSignals({
      referrer: 'https://www.google.com/', search: '', storedFlag: null
    })).toBe(false);
    expect(hasPlayStoreAppSignals({
      referrer: '', search: '?origem=instagram', storedFlag: null
    })).toBe(false);
  });
});

describe('avisos sem condução a pagamento no aplicativo', () => {
  const now = new Date('2027-01-10T12:00:00Z');

  it('teste acabando, tolerância, bloqueio e cancelamento ficam informativos', () => {
    const notices = [
      getSubscriptionNotice(
        { effectiveStatus: 'trial', trialEndsAt: '2027-01-12T12:00:00Z', graceUntil: null },
        now, { hidePurchaseFlow: true }
      ),
      getSubscriptionNotice(
        { effectiveStatus: 'past_due', trialEndsAt: null, graceUntil: '2027-01-13T12:00:00Z' },
        now, { hidePurchaseFlow: true }
      ),
      getSubscriptionNotice(
        { effectiveStatus: 'blocked', trialEndsAt: null, graceUntil: null },
        now, { hidePurchaseFlow: true }
      ),
      getSubscriptionNotice(
        { effectiveStatus: 'canceled', trialEndsAt: null, graceUntil: null },
        now, { hidePurchaseFlow: true }
      )
    ];
    for (const notice of notices) {
      expect(notice).not.toBeNull();
      expect(notice?.actionLabel).toBe('');
      expect(`${notice?.title} ${notice?.message}`).not.toMatch(/assine|regularize|pague/i);
    }
    expect(SUBSCRIPTION_BLOCKED_MESSAGE_APP).not.toMatch(/regularize|pague/i);
    expect(barberLimitMessage('Essencial', 2, true)).not.toMatch(/troque|tela de planos/i);
  });

  it('na web os avisos mantêm a condução atual', () => {
    const notice = getSubscriptionNotice(
      { effectiveStatus: 'trial', trialEndsAt: '2027-01-12T12:00:00Z', graceUntil: null }, now
    );
    expect(notice?.actionLabel).toBe('Assinar agora');
    expect(barberLimitMessage('Essencial', 2)).toContain('tela de planos');
  });
});
