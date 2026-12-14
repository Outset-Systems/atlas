
import { removals } from './connections-model.js';

const OFF = {
  threats: {
    stops: 'Unset ATLAS_THREATS and restart: the door machines report through answers 404, '
      + 'nothing is asked of OSV or the KEV catalogue, and the map stops blinking.',
    stays: 'What was kept stays, and is still shown here as kept, until it is forgotten below. '
      + 'Each machine’s packages token stays until it is revoked in Settings, Connections.',
    left: 'On each machine: the collector, its token file and its daily schedule. '
      + 'Until they are taken off, each machine keeps sending, and is refused while THREATS is off.',
    commands: () => Object.values(removals('packages')),
    forget: 'machines, findings and acceptances',
  },
  tripwires: {
    stops: 'Unset ATLAS_TRIPWIRES_WEBHOOK and restart, and take the decoy feed out of Settings, Sources: '
      + 'nothing is heard and no trip reaches the map.',
    stays: 'The trips already heard stay in the event history; the tripwires stay on the map until they are '
      + 'removed in the map editor; when each sender was last heard stays in tripwires.json.',
    left: 'Elsewhere: the honeypots and canary tokens themselves, and the webhook address set in each '
      + '(OpenCanary’s logger handler, each Canarytoken’s alert URL). Retire them where they were made.',
    commands: () => [],
    forget: '',
  },
  accounts: {
    stops: 'There is nothing to turn off: nothing runs and nothing calls out. With no roster charted, '
      + 'the scene is empty.',
    stays: 'Each roster is part of its place in the map; remove it on that place’s form.',
    left: 'Nothing: nothing was installed on a machine.',
    commands: () => [],
    forget: '',
  },
};

export function turningOff(scene) {
  const o = OFF[scene];
  if (!o) return null;
  return { stops: o.stops, stays: o.stays, left: o.left, commands: o.commands(), forget: o.forget };
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ESC[c]);

export function turningOffHTML(scene, canForget = false, open = false) {
  const t = turningOff(scene);
  if (!t) return '';
  const row = (label, text) => `<div class="toff-row"><span class="toff-label">${label}</span>`
    + `<span class="toff-text">${esc(text)}</span></div>`;
  return `<details class="toff" data-off="${esc(scene)}"${open ? ' open' : ''}><summary class="toff-sum">Turning this off</summary>`
    + row('Stops', t.stops) + row('Stays', t.stays) + row('Left on machines', t.left)
    + t.commands.map((c) => `<div class="toff-cmd"><span class="toff-label">${esc(c.name)} · ${esc(c.lang)}</span>`
      + `<pre class="toff-pre">${esc(c.text)}</pre></div>`).join('')
    + (t.forget && canForget
      ? `<div class="toff-forget"><span class="toff-text">Forget everything kept here: ${esc(t.forget)}. `
        + 'Backups and snapshots of the file still hold them.</span>'
        + `<button type="button" class="sp-btn sp-btn-warn toff-forget-btn" data-forget="${esc(scene)}">Forget everything</button>`
        + '<span class="toff-said" aria-live="polite"></span></div>'
      : '')
    + '</details>';
}
