/**
 * Garage: "Business & reputation" (Phase 6).
 *
 * Shows the driver's reputation (tier, progress, average passenger rating), the last closed day, and the next step in
 * business growth with a buy button. The money comes out of the banked wallet (`save.money`), the same wallet the
 * paints and drivers use. Loaded on demand from `UI.renderGarage()`, so it costs nothing at start-up.
 */
import { save, persist } from './storage.js';
import {
  RideEconomy, BUSINESS, TIERS, upgradeBlock, fleetIncome, gradeDay, netOf, averageStars, dailyTarget,
} from './KanoRideEconomy.mjs';

const naira = (n) => `₦${Math.round(Number(n) || 0).toLocaleString('en-NG')}`;

function make(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function card(host, titleText, bodyText, buttonText, disabled, action) {
  const item = make('article', 'garage-item');
  const copy = make('div', 'garage-copy');
  copy.append(make('strong', '', titleText), make('small', '', bodyText));
  item.append(copy);
  if (buttonText) {
    const button = make('button', disabled ? 'selected-button' : 'garage-action', buttonText);
    button.type = 'button';
    button.disabled = Boolean(disabled);
    if (action) button.addEventListener('click', action);
    item.append(button);
  }
  host.append(item);
}

/** The economy of the run in progress if there is one, otherwise one built from the saved block. */
export function economyFor(ui) {
  return ui?.game?.econ || new RideEconomy(save.economy);
}

export function renderBusinessPanel(ui) {
  const garage = document.getElementById('garage-screen');
  const anchor = document.getElementById('garage-class') || document.getElementById('garage-store') || document.getElementById('garage-paints');
  if (!garage || !anchor) return;

  let host = document.getElementById('garage-business');
  if (!host) {
    const heading = make('h3', '', 'BUSINESS & REPUTATION');
    heading.id = 'garage-business-title';
    const note = make('p', 'garage-wallet-line', 'Smooth rides earn stars. Stars build your name, and your name fills your seats. Grow from one keke to a keke park.');
    note.id = 'garage-business-note';
    host = make('div', 'garage-list');
    host.id = 'garage-business';
    anchor.after(heading, note, host);
  }
  host.replaceChildren();

  const econ = economyFor(ui);
  const tier = econ.tier;
  const rep = econ.data.reputation;
  const rating = econ.rating;

  card(
    host,
    `${tier.name}${rating ? ` · ${rating.toFixed(1)}★` : ''}`,
    `${rep.rides} rides · ${rep.fiveStar} five-star · best streak ${rep.bestStreak}. `
      + `${tier.fareMult > 1 ? `Fares +${Math.round((tier.fareMult - 1) * 100)}%, ` : ''}`
      + `${tier.demandMult > 1 ? `${Math.round((tier.demandMult - 1) * 100)}% more people hail you. ` : 'Drive smoothly to build a name. '}`
      + `${tier.next ? `${tier.toNext} points to ${tier.next.name}.` : 'You are a legend of the road.'}`,
    tier.next ? `${Math.round(tier.progress * 100)}% TO NEXT` : 'TOP',
    true,
  );

  const last = econ.data.days[econ.data.days.length - 1];
  if (last) {
    const g = gradeDay(last);
    const avg = averageStars(last);
    card(
      host,
      `Last day (day ${last.day}) · grade ${g.grade}`,
      `${last.rides} rides${avg ? ` · ${avg.toFixed(1)}★` : ''} · earned ${naira(last.fares + last.tips + last.bonuses + last.fleet)} · `
        + `costs ${naira(last.fuel + last.repairs + last.fines)} · net ${naira(netOf(last))}. ${g.note}`,
      last.targetHit ? 'TARGET HIT' : 'TARGET MISSED',
      true,
    );
  }

  card(
    host,
    `Daily target ${naira(dailyTarget(tier.level, econ.data.business.level))}`,
    'Earn this much in one game day to get a 10% bonus. The target grows as your name and business grow.',
    '',
    true,
  );

  const level = econ.data.business.level;
  const current = BUSINESS[level];
  const next = BUSINESS[level + 1];
  card(
    host,
    `Business: ${current.name}`,
    `${current.blurb}${current.perDay ? ` Earns about ${naira(fleetIncome(level, tier.level))} a game day while you drive.` : ''}`,
    'OWNED',
    true,
  );

  if (next) {
    const block = upgradeBlock(level, save.money, tier.level);
    card(
      host,
      `${next.name} · ${naira(next.cost)}`,
      `${next.blurb} Earns about ${naira(fleetIncome(next.level, tier.level))} a game day, fares +${Math.round((next.fareMult - 1) * 100)}%. Needs ${TIERS[next.needRep].name}.`,
      block ? block.toUpperCase() : `BUY · ${naira(next.cost)}`,
      Boolean(block),
      () => {
        const result = econ.buyUpgrade(save.money);
        if (result.ok) {
          save.money = Math.max(0, Math.floor(save.money) - result.cost);
          save.economy = econ.toJSON();
          persist();
        }
        ui?.toast?.(result.ok ? `${result.message}. Your fleet now earns while you drive.` : result.message);
        ui?.refreshWallet?.();
        renderBusinessPanel(ui);
      },
    );
  }
}
