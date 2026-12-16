/**
 * Far detail cut: people, animals and vehicles that are far down the road.
 *
 * On the phone setting the fog is nearly opaque past about 70 m, and a person
 * that far away is 10-15 pixels tall. Measured in the running game, drawing the
 * people beyond ~65 m and the vehicles beyond ~80 m changes under 0.03% of the
 * pixels but costs about 18% of the triangles and 13% of the draw calls.
 *
 * Nothing is removed from the game. The figures keep moving, keep their gameplay
 * state and come back when they get close. They are only left out of the draw
 * call for the frames in which they are that far away: just before the renderer
 * draws, far ones are hidden, and straight after they get their old visibility
 * back, so no other script's show/hide logic is ever disturbed.
 *
 *   installFarDetail(webgl, getGame)   wraps one renderer's render()
 *   window.kanoFarDetail               { stats(), disable(), enable() }
 */
import * as THREE from 'three';

const SCAN_EVERY = 20; // frames between full scene scans for new figures
const PEOPLE_FRACTION = 0.65; // of the fog's far distance
const VEHICLE_FRACTION = 0.78;
const MIN_PEOPLE = 42; // metres; never cut closer than this, whatever the fog
const MIN_VEHICLE = 54;
const HYSTERESIS = 0.08; // come back at 92% of the hide distance, so nothing flickers

const PEOPLE_KEYS = /^(passenger|passengerWoman|passengerMan|passengerVIP|security|karotaOfficer|pedestrian|pedestrianWoman|hijabWoman[ABC]|hausaMan|hausaFlagger|womanShaped|goat|cow|chicken)$/;
const VEHICLE_KEYS = /^(keke|car|taxi|suv|truck|truckTanker|truckBox|bus|busB|busC|motorcycle|police|karota|ambulance)$/;
const PERSON_NAME = /^KANO_STREET_PERSON_\d+$/;

export const stats = { scans: 0, people: 0, vehicles: 0, hiddenPeople: 0, hiddenVehicles: 0, errors: [] };

/** 'people', 'vehicle' or null for one object. */
export function classify(node) {
  const data = node?.userData;
  if (!data) return null;
  const key = data.modelKey;
  if (typeof key === 'string') {
    if (PEOPLE_KEYS.test(key)) return 'people';
    if (VEHICLE_KEYS.test(key)) return 'vehicle';
  }
  if (data.kanoStreetPerson || PERSON_NAME.test(node.name || '')) return 'people';
  return null;
}

/** Hide distances (metres) for the current fog. */
export function cutDistances(fog) {
  const far = Number.isFinite(fog?.far) ? fog.far : 105;
  return {
    people: Math.max(MIN_PEOPLE, far * PEOPLE_FRACTION),
    vehicle: Math.max(MIN_VEHICLE, far * VEHICLE_FRACTION),
  };
}

/** Collect the figures worth cutting. Each is the outermost object of its kind. */
export function findFigures(scene, { player, trafficRoots } = {}) {
  const found = [];
  const traffic = trafficRoots || new Set();
  const visit = (node) => {
    if (node === player) return;
    let kind = classify(node);
    if (!kind && traffic.has(node)) kind = 'vehicle';
    if (kind) { found.push({ node, kind }); return; }
    const children = node.children;
    for (let i = 0; i < children.length; i += 1) visit(children[i]);
  };
  visit(scene);
  return found;
}

export function installFarDetail(webgl, getGame) {
  if (!webgl || typeof webgl.render !== 'function' || webgl.__kanoFarDetail) return;
  webgl.__kanoFarDetail = true;
  const original = webgl.render.bind(webgl);
  const camPos = new THREE.Vector3();
  const pos = new THREE.Vector3();
  let figures = [];
  let frame = 0;
  let enabled = true;
  let broken = false;
  const hidden = [];

  const scan = (scene, game) => {
    const roots = new Set();
    const actors = game.trafficActors;
    if (actors && typeof actors.values === 'function') for (const a of actors.values()) if (a?.isObject3D) roots.add(a);
    const before = new Map(figures.map((f) => [f.node, f.near]));
    figures = findFigures(scene, { player: game.player, trafficRoots: roots });
    stats.scans += 1;
    stats.people = figures.filter((f) => f.kind === 'people').length;
    stats.vehicles = figures.length - stats.people;
    for (const f of figures) f.near = before.get(f.node) ?? true; // keep the in/out state so nothing flickers at the edge
  };

  webgl.render = function kanoFarDetailRender(scene, camera) {
    hidden.length = 0;
    const game = enabled && !broken && scene?.isScene && camera ? getGame?.() : null;
    if (game && (!game.scene || scene === game.scene)) {
      try {
        if (frame++ % SCAN_EVERY === 0) scan(scene, game);
        camera.getWorldPosition(camPos);
        const cut = cutDistances(scene.fog);
        let people = 0;
        let vehicles = 0;
        for (const figure of figures) {
          const { node } = figure;
          if (!node.parent || node.visible === false) continue;
          node.getWorldPosition(pos);
          const limit = figure.kind === 'people' ? cut.people : cut.vehicle;
          const d = pos.distanceTo(camPos);
          if (d > limit) figure.near = false;
          else if (d < limit * (1 - HYSTERESIS)) figure.near = true;
          if (!figure.near) {
            node.visible = false;
            hidden.push(node);
            if (figure.kind === 'people') people += 1; else vehicles += 1;
          }
        }
        stats.hiddenPeople = people;
        stats.hiddenVehicles = vehicles;
      } catch (error) {
        broken = true;
        for (const node of hidden) node.visible = true;
        hidden.length = 0;
        stats.errors.push(String(error?.message || error).slice(0, 160));
        console.warn('[Kano far detail] stopped', error);
      }
    }
    try {
      return original(scene, camera);
    } finally {
      for (const node of hidden) node.visible = true; // everything hidden above was visible before
      hidden.length = 0;
    }
  };

  if (typeof window !== 'undefined') {
    window.kanoFarDetail = {
      stats: () => ({ ...stats }),
      disable: () => { enabled = false; },
      enable: () => { enabled = true; },
    };
  }
}
