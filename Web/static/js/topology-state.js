
import { mayEditPage, themeText } from './config.js';
import { withSaved } from './topology-draw-model.js';

export const TP_TEXT = {
  view_topology: 'WIRING',
  tp_sub: 'where the wiring is drawn: every card, cable and stub, live',
  tp_canvas: 'Wiring: {n} devices and {c} cables',
  tp_empty: 'Nothing to draw yet. Hosts, routes and cables appear here as the map gains them.',
  tp_find: 'Find a host, address or port',
  tp_find_count: '{i} of {n}',
  tp_find_none: 'Nothing found',
  tp_panel: 'VLANs and legend',
  tp_vlans: 'VLANs',
  tp_vlans_none: 'No VLAN is named on this map yet.',
  tp_vlan_cables_one: '1 cable',
  tp_vlan_cables: '{n} cables',
  tp_vlan_lit: 'Lit: press again to clear',
  tp_view: 'View',
  tp_view_all: 'Wiring',
  tp_view_infra: 'Infrastructure',
  tp_labels: 'Labels',
  tp_label_address: 'Address',
  tp_label_kind: 'Vendor and kind',
  tp_label_ports: 'Ports',
  tp_arrange: 'Arrange and export',
  tp_fit: 'Fit',
  tp_rearrange: 'Re-arrange',
  tp_legend: 'Legend',
  tp_lg_copper: 'Copper',
  tp_lg_fibre: 'Fibre',
  tp_lg_dac: 'DAC',
  tp_lg_wireless: 'Wireless',
  tp_lg_virtual: 'Virtual',
  tp_lg_assumed: 'Dashed: assumed, not yet checked',
  tp_lg_trunk: 'Striped: a trunk, a stripe per VLAN',
  tp_lg_route: 'Dotted: a route, or a guest’s tie to its hypervisor, no cable known',
  tp_lg_up: 'Up',
  tp_lg_warn: 'Degraded',
  tp_lg_down: 'Down',
  tp_lg_maint: 'Maintenance',
  tp_lg_none: 'No word',
  tp_stub_internet: 'Internet line',
  tp_stub_switch: 'Switch, not charted',
  tp_stub_patch: 'Patch panel',
  tp_stub_outlet: 'Wall outlet',
  tp_stub_other: 'Other gear',
  tp_group: '{n} {kind}',
  tp_group_things: 'things',
  tp_group_open: 'Press to open',
  tp_watched: 'Watched by {by}',
  tp_poe: '{w} W',
  tp_note_close: 'Close',
  tp_keys: 'Arrows pan the canvas and step between cards (Shift pans from a card), + and - zoom, 0 fits, Enter opens a card, Ctrl+F finds.',
  tp_x_svg: 'SVG',
  tp_x_svg_title: 'Save the whole drawing as an SVG file, as it looks now',
  tp_x_png: 'PNG',
  tp_x_png_title: 'Save the whole drawing as a picture, at twice its size',
  tp_x_csv: 'Connections CSV',
  tp_x_csv_title: 'Save every connection as a spreadsheet',
  tp_x_report: 'Site report',
  tp_x_report_title: 'Print the map, its connections, what is down and the certificates near their end, or save them as a PDF',
  tp_x_title: '{map}: wiring',
  tp_x_date: 'Taken out {date}',
  tp_x_working: 'Making the file…',
  tp_x_busy: 'One file at a time: the last one is still being made.',
  tp_x_saved: 'Saved {file}',
  tp_x_png_reduced: 'Saved {file} at {pct}% of the drawing size, as twice its size is more than a picture can hold.',
  tp_x_png_canvas: 'This browser could not paint a picture that large.',
  tp_x_csv_refused: 'The server refused the sheet ({status}).',
  tp_x_failed: 'The file could not be made: {why}',
  tp_x_external: 'The drawing reached outside itself, so it was not saved.',
  tp_x_empty: 'Nothing to take out yet.',
  tp_x_partial: 'Only {got} of {want} cards could be drawn, so no file was made.',
  tp_x_rp_head: 'Site report',
  tp_x_rp_when: 'Made {when}',
  tp_x_rp_map: 'The map, every device and the cables between them',
  tp_x_rp_conn: 'Connections',
  tp_x_rp_conn_none: 'No host on this map yet.',
  tp_x_rp_down: 'Down now',
  tp_x_rp_down_none: 'Nothing is down.',
  tp_x_rp_down_nofeed: 'No live word has come yet, so nothing can be said to be down.',
  tp_x_rp_certs: 'Certificates near their end',
  tp_x_rp_certs_none: 'No certificate has lapsed or lapses within 14 days.',
  tp_x_col_device: 'Device',
  tp_x_col_to: 'Connected to',
  tp_x_col_port: 'Port',
  tp_x_col_far: 'Far port',
  tp_x_col_vlan: 'VLAN',
  tp_x_col_poe: 'PoE (W)',
  tp_x_col_path: 'Path to the head',
  tp_x_col_name: 'Name',
  tp_x_col_kind: 'Kind',
  tp_x_col_note: 'Note',
  tp_x_col_by: 'Watched by',
  tp_x_col_host: 'Presented from',
  tp_x_col_expires: 'Expires',
  tp_x_col_days: 'Days left',
  tp_x_col_renews: 'Renews',
  tp_x_down_place: 'Host',
  tp_x_down_service: 'Service',
  tp_x_down_behind: 'Down behind {name}',
  tp_x_down_on: 'On {name}',
  tp_x_days_left: '{n} days left',
  tp_x_day_left: '1 day left',
  tp_x_days_today: 'Lapses today',
  tp_x_day_lapsed: 'Lapsed 1 day ago',
  tp_x_days_lapsed: 'Lapsed {n} days ago',
  tp_x_renews_none: 'Nothing renews this',
  tp_draw_keys: 'Drag a card to move it, or Alt and an arrow. Draw cables: drag from one card to another, or press one and then the other; press a cable, or Enter on it, to change it.',
  tp_draw: 'Draw cables',
  tp_draw_stop: 'Stop drawing',
  tp_draw_title: 'Lay a cable between two cards, or press a cable to change it',
  tp_draw_on: 'Drawing cables. Drag from one card to another, or press one card and then the other. Escape stops.',
  tp_draw_pick: '{name} is end A. Now press the card at the other end, or Escape to let go.',
  tp_draw_group: 'Open the group first: a cable joins two things, not a group.',
  tp_add_stub: 'Add a stub',
  tp_add_stub_title: 'Gear on the wiring that is not a host: the line in, a wall jack, a desk switch',
  tp_add_place: 'Add a host',
  tp_from_routes: 'Cables from routes',
  tp_from_routes_title: 'Make a cable for each route that has none yet',
  tp_cable_new: 'A new cable',
  tp_cable_edit: 'Cable {id}',
  tp_cable_between: '{a} to {b}',
  tp_port_other: 'Other…',
  tp_port_type: 'Type the port',
  tp_save: 'Save',
  tp_cancel: 'Cancel',
  tp_remove: 'Remove',
  tp_remove_sure: 'Remove again to take it out',
  tp_cable_saved: 'Cable {id} saved.',
  tp_cable_saved_ports: 'Cable {id} saved, and {n} new ports added to their hosts.',
  tp_cable_saved_port: 'Cable {id} saved, and 1 new port added to its host.',
  tp_cable_removed: 'Cable {id} taken out.',
  tp_cable_gone: 'That cable is no longer on the map.',
  tp_need_id: 'Give the cable an id.',
  tp_same_end: 'A cable needs two different ends.',
  tp_nothing_changed: 'Nothing was changed.',
  tp_stub_new: 'A new stub',
  tp_stub_need_name: 'Give the stub a name.',
  tp_stub_saved: '{name} added. It is a card now: draw a cable to it.',
  tp_routes_head: 'Make cables from these routes',
  tp_routes_lead: 'Each route here joins two hosts with no cable between them yet. Each one ticked becomes a cable marked assumed, with no ports, until someone gives it them.',
  tp_routes_go: 'Make {n} cables',
  tp_routes_go_one: 'Make 1 cable',
  tp_routes_none: 'Every route already has a cable.',
  tp_routes_more: 'The first {n} are listed. Make these, then open this again for the rest.',
  tp_routes_made: '{n} cables made, each marked assumed.',
  tp_routes_made_one: '1 cable made, marked assumed.',
  tp_rearrange_ask: 'Re-arrange throws away where the cards were put. Press Re-arrange again to do it.',
  tp_rearranged: 'Laid out afresh. The saved layout is gone.',
  tp_layout_conflict: 'Someone else moved cards on this map. The layout was read again: move the card again if you still want it there.',
  tp_layout_failed: 'Where the card was put could not be saved: {why}',
  tp_conflict: 'Someone else saved the map first. It was read again: look, then try again.',
  tp_readonly: 'This Atlas is read-only, so nothing here can be saved.',
  tp_editor_failed: 'The map editor could not be opened: {why}',
  tp_busy: 'Saving…',
  tp_dx: 'Where does it break?',
  tp_dx_title: 'Ask the selected host from the head of the network down, and light the way as far as it answers',
  tp_dx_head: 'Where {name} breaks',
  tp_dx_pick: 'Pick a host first.',
  tp_dx_not_place: 'A stub or a folded group has nothing to ask. Pick a host.',
  tp_loc: 'Location…',
  tp_loc_title: 'Say where the selected host stands: a location the map has, or a new one',
  tp_loc_pick: 'Pick a host first, then Location.',
  tp_loc_not_place: 'A stub or a folded group stands nowhere. Pick a host.',
};

export function t(key, vars = {}) {
  return themeText(key, TP_TEXT[key] || '').replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

export const stubWords = (kind) => t(`tp_stub_${Object.prototype.hasOwnProperty.call(TP_TEXT, `tp_stub_${kind}`) ? kind : 'other'}`);

export let store = null;
try { store = localStorage; } catch {   }
export const STORE_KEY = 'atlas.topology';

export function readPrefs() {
  try {
    const p = JSON.parse(store?.getItem(STORE_KEY) || '{}');
    return {
      mode: p.mode === 'infra' ? 'infra' : 'all',
      labels: {
        address: p.labels?.address !== false,
        kind: p.labels?.kind !== false,
        ports: p.labels?.ports !== false,
      },
    };
  } catch {
    return { mode: 'all', labels: { address: true, kind: true, ports: true } };
  }
}
export function writePrefs() {
  try { store?.setItem(STORE_KEY, JSON.stringify({ mode: T.mode, labels: T.labels })); } catch {   }
}

const prefs = readPrefs();

export const T = {
  data: null,
  graph: null,
  shown: null,
  layout: null,
  view: { k: 1, x: 0, y: 0 },
  fitted: false,
  mode: prefs.mode,
  labels: prefs.labels,
  vlan: null,
  path: null,
  find: '',
  matches: [],
  match: -1,
  selected: '',
  focusId: '',
  open: new Set(),
  svg: null,
  stage: null,
  drawn: new Set(),
  up: false,
};

export const zones = () => (Array.isArray(T.data?.zones) ? T.data.zones : []);

export const hooks = {};

export const tools = [];
const listeners = new Set();


export const shownGraph = () => T.shown;
export const positions = () => T.layout?.positions || null;
export const svgEl = () => T.svg;
export const redraw = () => hooks.redraw?.();

export function lightPath(things, links, failedAt = null) {
  T.vlan = null;
  T.path = {
    things: Array.isArray(things) ? [...things] : [],
    links: Array.isArray(links) ? [...links] : [],
    failedAt: Number.isInteger(failedAt) ? failedAt : null,
  };
  hooks.lit?.();
}

export function clearLight() {
  T.vlan = null;
  T.path = null;
  hooks.lit?.();
}

export const focusThing = (id) => hooks.focusThing?.(id);

export function addTool(spec) {
  if (!spec || typeof spec.onPress !== 'function') return () => {};
  const tool = { id: String(spec.id || `tool-${tools.length}`), label: String(spec.label || ''),
    title: String(spec.title || ''), onPress: spec.onPress };
  tools.push(tool);
  hooks.toolsChanged?.();
  return () => {
    const i = tools.indexOf(tool);
    if (i >= 0) { tools.splice(i, 1); hooks.toolsChanged?.(); }
  };
}

export function onPointer(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emitPointer(kind, detail) {
  let handled = false;
  for (const fn of listeners) {
    try { handled = fn(kind, detail) === true || handled; } catch {   }
  }
  return handled;
}


export const mayDraw = () => mayEditPage() &&
  !document.body.classList.contains('phone');

export const stageEl = () => T.stage;

let laid = null;
let shownLayout = null;
const layoutListeners = new Set();
T.saved = null;
Object.defineProperty(T, 'layout', {
  enumerable: true,
  get: () => shownLayout,
  set: (value) => {
    laid = value;
    shownLayout = value ? withSaved(value, T.saved || {}) : value;
    for (const fn of layoutListeners) {
      try { fn(); } catch {   }
    }
  },
});

export function setSaved(cards) {
  T.saved = cards && typeof cards === 'object' ? cards : null;
  T.layout = laid;
}

export function onLayout(fn) {
  if (typeof fn !== 'function') return () => {};
  layoutListeners.add(fn);
  return () => layoutListeners.delete(fn);
}

const rearrangeGuards = new Set();
let conductorRearrange = null;
Object.defineProperty(hooks, 'rearrange', {
  enumerable: true,
  configurable: true,
  get: () => (conductorRearrange ? () => {
    for (const fn of rearrangeGuards) {
      try { if (fn() === false) return; } catch {   }
    }
    conductorRearrange();
  } : undefined),
  set: (fn) => { conductorRearrange = typeof fn === 'function' ? fn : null; },
});

export function guardRearrange(fn) {
  if (typeof fn !== 'function') return () => {};
  rearrangeGuards.add(fn);
  return () => rearrangeGuards.delete(fn);
}
