/**
 * Garage: "Skins & nameplate" (Phase 8).
 *
 * Cosmetic items for the keke, bought with banked naira (the same wallet as paints and drivers). Premium paints live in the
 * KEKE STORE list above because they use the existing paint flow; everything else (skins, nameplate, bundles, planned route
 * packs) is here. Loaded on demand from `UI.renderGarage()`, so it adds nothing to the start-up download.
 *
 * Real-money buttons appear only when a payment provider has been configured (`window.kanoPaymentProvider`, see
 * docs/MONETIZATION.md). By default none is, so players see naira prices only.
 */
import { save, persist } from './storage.js';
import {
  CATALOG, NAMEPLATE_PHRASES, SEASON_LABELS, FAIRNESS_PLEDGE,
  activeSeasons, nextSeasonStart, isAvailable, ownsItem, priceFor, whyNotBuyable, buyWithNaira,
  cleanEntitlements, equipSkin, equipNameplate, setPlateFrame, createPaymentGateway, catalogById,
} from './KanoMonetization.mjs';

const naira = (n) => `₦${Math.round(Number(n) || 0).toLocaleString('en-NG')}`;

function make(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function card(host, titleText, bodyText, buttons) {
  const entry = make('article', 'garage-item');
  const copy = make('div', 'garage-copy');
  copy.append(make('strong', '', titleText), make('small', '', bodyText));
  entry.append(copy);
  for (const spec of buttons || []) {
    const button = make('button', spec.disabled ? 'selected-button' : 'garage-action', spec.text);
    button.type = 'button';
    button.disabled = Boolean(spec.disabled);
    if (spec.action) button.addEventListener('click', spec.action);
    entry.append(button);
  }
  host.append(entry);
}

function seasonLine(now) {
  // Only seasons that actually have items for sale are worth mentioning (Harmattan, for example, has none yet).
  const withItems = [...new Set(CATALOG.filter((e) => e.season && e.status === 'live').map((e) => e.season))];
  const onSale = CATALOG.filter((e) => e.season && e.kind !== 'bundle' && isAvailable(e, now));
  if (onSale.length) return `${activeSeasons(now).filter((id) => withItems.includes(id)).map((id) => SEASON_LABELS[id]).join(' and ')} season is on: ${onSale.map((e) => e.name).join(', ')} can be bought today.`;
  let best = null;
  for (const id of withItems) {
    const start = nextSeasonStart(id, now);
    if (start && (!best || start < best.start)) best = { id, start };
  }
  if (!best) return 'No seasonal items are on sale right now.';
  const when = new Date(best.start).toLocaleDateString('en-NG', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  return `No seasonal items are on sale today. ${SEASON_LABELS[best.id]} items return from about ${when}, and they come back every year.`;
}

export function renderStorePanel(ui, now = new Date()) {
  const garage = document.getElementById('garage-screen');
  const anchor = document.getElementById('garage-store') || document.getElementById('garage-paints');
  if (!garage || !anchor) return;

  let host = document.getElementById('garage-skins');
  if (!host) {
    const heading = make('h3', '', 'SKINS & NAMEPLATE');
    heading.id = 'garage-skins-title';
    const note = make('p', 'garage-wallet-line', '');
    note.id = 'garage-skins-note';
    host = make('div', 'garage-list');
    host.id = 'garage-skins';
    anchor.after(heading, note, host);
  }
  const note = document.getElementById('garage-skins-note');
  if (note) note.textContent = `${FAIRNESS_PLEDGE} ${seasonLine(now)}`;
  host.replaceChildren();

  save.entitlements = cleanEntitlements(save.entitlements);
  const ent = save.entitlements;
  const gateway = createPaymentGateway(typeof window !== 'undefined' ? window.kanoPaymentProvider || null : null);
  const byId = catalogById();

  const refresh = () => {
    persist();
    ui?.refreshWallet?.();
    renderStorePanel(ui, now);
  };

  const buyButton = (entry) => {
    const price = priceFor(save, entry);
    const reason = whyNotBuyable(save, entry, now);
    const buttons = [];
    if (ownsItem(save, entry)) return buttons;
    buttons.push({
      text: reason && !/^You need/.test(reason) ? reason.replace(/\.$/, '').toUpperCase() : `BUY · ${naira(price)}`,
      disabled: Boolean(reason && !/^You need/.test(reason)),
      action: () => {
        const result = buyWithNaira(save, entry.id, new Date());
        ui?.toast?.(result.message);
        if (result.ok) refresh();
      },
    });
    if (gateway.configured && entry.cash && entry.status === 'live' && !reason?.startsWith('Back for') && !reason?.startsWith('Needs')) {
      buttons.push({
        text: `PAY ${naira(entry.cash.ngn)} CASH`,
        action: async () => {
          const started = await gateway.startPurchase(entry, {});
          if (!started.ok) { ui?.toast?.('Payments are not available right now.'); return; }
          const ref = started.checkout && started.checkout.reference;
          if (ref) {
            save.pendingPayments = [...(Array.isArray(save.pendingPayments) ? save.pendingPayments : []).filter((p) => p.reference !== ref), { sku: entry.id, reference: String(ref) }].slice(-5);
            persist();
          }
          if (started.checkout && /^https:\/\//.test(String(started.checkout.checkoutUrl || ''))) window.open(started.checkout.checkoutUrl, '_blank', 'noopener');
          renderStorePanel(ui, now);
        },
      });
    }
    return buttons;
  };

  // Payments waiting to be checked (only exists if a provider was configured earlier)
  if (gateway.configured && Array.isArray(save.pendingPayments)) {
    for (const pending of save.pendingPayments) {
      const entry = byId.get(pending.sku);
      if (!entry) continue;
      card(host, `${entry.name} · payment started`, 'Finished paying? Check it and the item is added.', [{
        text: 'CHECK PAYMENT',
        action: async () => {
          const done = await gateway.completePurchase(save, entry, pending.reference);
          if (done.ok) {
            save.pendingPayments = save.pendingPayments.filter((p) => p.reference !== pending.reference);
            ui?.toast?.(`${entry.name} is yours. Thank you for backing the game.`);
            refresh();
          } else ui?.toast?.('Not paid yet. Try again in a minute.');
        },
      }]);
    }
  }

  for (const entry of CATALOG) {
    if (entry.kind === 'paint') continue;
    const owned = ownsItem(save, entry);
    const seasonTag = entry.season ? ` · ${SEASON_LABELS[entry.season]} season` : '';
    const tierTag = entry.tier === 'supporter' ? ' · Supporter' : entry.tier === 'premium' ? ' · Premium' : '';
    if (entry.kind === 'route-pack') {
      card(host, entry.name, `${entry.blurb} The routes you have now stay free.`, [{ text: 'COMING LATER', disabled: true }]);
      continue;
    }
    const price = owned ? '' : ` · ${naira(priceFor(save, entry))}`;
    if (entry.kind === 'skin') {
      const fitted = ent.equipped.skin === entry.id;
      const buttons = owned
        ? [{ text: fitted ? 'FITTED · REMOVE' : 'FIT', action: () => { const r = equipSkin(save, fitted ? null : entry.id); ui?.toast?.(r.message); refresh(); } }]
        : buyButton(entry);
      card(host, entry.name, `${entry.blurb}${seasonTag}${tierTag}${price}`, buttons);
    } else if (entry.kind === 'bundle') {
      card(host, entry.name, `${entry.blurb}${seasonTag}${price}`, owned ? [{ text: 'OWNED', disabled: true }] : buyButton(entry));
    } else if (entry.id === 'plate-phrases') {
      card(host, entry.name, `${entry.blurb}${tierTag}${price}`, owned ? [{ text: 'OWNED', disabled: true }] : buyButton(entry));
      if (owned) {
        for (const phrase of NAMEPLATE_PHRASES) {
          const fitted = ent.equipped.nameplate === phrase.id;
          card(host, phrase.text, `${phrase.meaning} · on your rear plate`, [{
            text: fitted ? 'FITTED · REMOVE' : 'FIT',
            action: () => { const r = equipNameplate(save, fitted ? null : phrase.id); ui?.toast?.(r.message); refresh(); },
          }]);
        }
      }
    } else if (entry.id === 'plate-founder-frame') {
      const framed = ent.equipped.frame;
      const buttons = owned
        ? [{ text: framed ? 'FRAME ON · REMOVE' : 'FIT FRAME', action: () => { const r = setPlateFrame(save, !framed); ui?.toast?.(r.message); refresh(); } }]
        : buyButton(entry);
      card(host, entry.name, `${entry.blurb}${tierTag}${price}`, buttons);
    }
  }
}
