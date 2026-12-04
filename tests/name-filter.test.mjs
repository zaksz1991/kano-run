import test from 'node:test';
import assert from 'node:assert/strict';
import { isOffensiveHandle } from '../js/kano-name-filter.js';

test('clearly offensive handles are blocked, including disguised ones', () => {
  for (const name of ['FUCKER', 'f u c k', 'sh1t', 'b1tch', 'N1gga', 'ashawo king']) assert.equal(isOffensiveHandle(name), true, name);
});

test('ordinary Nigerian names and words are never blocked', () => {
  for (const name of ['Ruffneck', 'Shittu', 'Dickson', 'Hassan Zakariya', 'Scunthorpe', 'Nigeria', 'Okonkwo', 'Cassidy', 'Kano Driver 4F2A']) assert.equal(isOffensiveHandle(name), false, name);
});
