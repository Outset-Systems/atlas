
export function setups(token, forKind, url, readUrl) {
  const shown = token || 'PASTE_YOUR_TOKEN';
  const cloud = (vendor) => `Cloud model: what this token reads is sent to ${vendor}. `;
  if (forKind === 'relay') {
    return {
      relay: { name: 'Relay', lang: 'relay.toml',
        note: 'For atlas-relay on a network this Atlas cannot reach (Hyper-V over WinRM). It also needs ATLAS_INGEST_ENABLED=1 here. Write the token into the file the relay names, readable by the relay alone: paste it, then Enter and Ctrl-D.',
        text: `[server]\nurl = "${url.replace(/api\/v2\/mcp$/, '')}"\ntoken_file = "/etc/atlas-relay/token"\n\n` +
          `# the token: paste it, then Enter and Ctrl-D. Then give the file to the relay's user.\n` +
          `#   sudo install -d -m 700 /etc/atlas-relay\n` +
          `#   sudo sh -c 'umask 077; cat > /etc/atlas-relay/token'` },
    };
  }
  if (forKind === 'packages') {
    const base = url.replace(/api\/v2\/mcp$/, '');
    const tokenLine = 'paste the token, then Enter and Ctrl-D (it is never on a command line or in your history)';
    return {
      linux: { name: 'Linux', lang: 'shell, with sudo',
        note: 'Debian or Ubuntu, from a copy of collectors/packages/atlas-packages.sh. It sends the installed packages once a day as root; this Atlas also needs ATLAS_THREATS=1. If the machine does not trust the authority that signed this Atlas\'s certificate, add that authority\'s certificate file (public, not secret) as a third argument on the cron line.',
        text: `sudo install -m 755 atlas-packages.sh /usr/local/bin/atlas-packages\n` +
          `sudo install -d -m 700 /etc/atlas-packages\n` +
          `# ${tokenLine}\n` +
          `sudo sh -c 'umask 077; cat > /etc/atlas-packages/token'\n` +
          `echo '17 5 * * * root /usr/local/bin/atlas-packages ${base} /etc/atlas-packages/token' | sudo tee /etc/cron.d/atlas-packages >/dev/null` },
      user: { name: 'Linux, no sudo', lang: 'shell, as the user who runs it',
        note: 'For a machine where you have no sudo: the package list is readable by every user, so the collector runs from your own crontab. The certificate file is used only if it is there: put the authority\'s certificate (public, not secret) in it when the machine does not trust the authority that signed this Atlas\'s certificate.',
        text: `install -D -m 755 atlas-packages.sh ~/.local/bin/atlas-packages\n` +
          `mkdir -p -m 700 ~/.config/atlas-packages\n` +
          `# ${tokenLine}\n` +
          `(umask 077; cat > ~/.config/atlas-packages/token)\n` +
          `# only if needed: the authority's certificate, in ~/.config/atlas-packages/ca.pem\n` +
          `(crontab -l 2>/dev/null; echo "17 5 * * * $HOME/.local/bin/atlas-packages ${base} $HOME/.config/atlas-packages/token $HOME/.config/atlas-packages/ca.pem") | crontab -` },
      windows: { name: 'Windows', lang: 'PowerShell, as an administrator',
        note: 'From a copy of collectors/packages/atlas-packages.ps1. The folder is closed to everyone but SYSTEM and Administrators, the token is typed at a prompt (not kept in history), and the daily task sends the updates Windows Update says are missing.',
        text: `$dir = 'C:\\ProgramData\\AtlasPackages'\n` +
          `New-Item -ItemType Directory -Force $dir | Out-Null\n` +
          `icacls $dir /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null\n` +
          `Copy-Item .\\atlas-packages.ps1 $dir\n` +
          `$t = Read-Host 'Paste the token' -AsSecureString\n` +
          `[Net.NetworkCredential]::new('', $t).Password | Set-Content -NoNewline -Encoding ascii "$dir\\token.txt"\n` +
          `Register-ScheduledTask -TaskName 'Atlas packages' -User 'SYSTEM' -RunLevel Highest \`\n  -Trigger (New-ScheduledTaskTrigger -Daily -At 5:17am) \`\n  -Action (New-ScheduledTaskAction -Execute 'powershell.exe' \`\n    -Argument "-NoProfile -ExecutionPolicy Bypass -File $dir\\atlas-packages.ps1 -Atlas ${base} -TokenFile $dir\\token.txt")` },
    };
  }
  if (forKind !== 'cloud') {
    return {
      local: { name: 'Local model', lang: 'any MCP client',
        note: 'For Ollama, LM Studio or your own harness: point any client that speaks MCP over HTTP at this address. Answers stay on your network.',
        text: `URL:    ${url}\nHeader: Authorization: Bearer ${shown}` },
      rest: { name: 'REST', lang: 'shell',
        note: 'The same token reads lab-data, maps, signals, rites and events under api/v2. The reference is api/v2/openapi.json.',
        text: `curl -H "Authorization: Bearer ${shown}" ${readUrl}` },
    };
  }
  return {
    claude: { name: 'Claude Code (cloud)', lang: 'shell',
      note: cloud('Anthropic') + 'Then run claude mcp list to check it.',
      text: `export ATLAS_TOKEN="${shown}"\nclaude mcp add --transport http --scope user atlas ${url} --header "Authorization: Bearer $ATLAS_TOKEN"` },
    codex: { name: 'Codex (cloud)', lang: '~/.codex/config.toml',
      note: cloud('OpenAI') + 'The file names the variable, so the token stays out of it. Set ATLAS_TOKEN before starting Codex.',
      text: `[mcp_servers.atlas]\nurl = "${url}"\nbearer_token_env_var = "ATLAS_TOKEN"` },
    gemini: { name: 'Gemini CLI (cloud)', lang: '~/.gemini/settings.json',
      note: cloud('Google') + 'This file holds the token in plain text, so never commit it. Check with /mcp.',
      text: JSON.stringify({ mcpServers: { atlas: { httpUrl: url, headers: { Authorization: `Bearer ${shown}` } } } }, null, 2) },
    other: { name: 'Another cloud tool', lang: 'any MCP client',
      note: 'Any client that speaks MCP over HTTP. What this token reads is sent to that tool\u2019s vendor.',
      text: `URL:    ${url}\nHeader: Authorization: Bearer ${shown}` },
  };
}

export function removals(forKind) {
  if (forKind !== 'packages') return {};
  return {
    linux: { name: 'Linux', lang: 'shell, with sudo',
      text: 'sudo rm -f /etc/cron.d/atlas-packages /usr/local/bin/atlas-packages\n' +
        'sudo rm -rf /etc/atlas-packages' },
    user: { name: 'Linux, no sudo', lang: 'shell, as the user who ran it',
      text: 'crontab -l 2>/dev/null | grep -v atlas-packages | crontab -\n' +
        'rm -f ~/.local/bin/atlas-packages\n' +
        'rm -rf ~/.config/atlas-packages' },
    windows: { name: 'Windows', lang: 'PowerShell, as an administrator',
      text: "Unregister-ScheduledTask -TaskName 'Atlas packages' -Confirm:$false\n" +
        "Remove-Item -Recurse -Force 'C:\\ProgramData\\AtlasPackages'" },
  };
}

export function kindNote(tok, kind) {
  if (kind === 'relay') {
    return 'Reads nothing. It lets a relay send what it read (a Hyper-V inventory) for you to review; '
      + 'nothing reaches the map until you tick it in the review.';
  }
  if (kind === 'packages') {
    return 'Reads nothing. It lets a machine send its installed packages (or its missing Windows updates) '
      + 'once a day, for THREATS to match against OSV and the KEV catalogue. Only package names and versions '
      + 'leave this Atlas, never a machine\u2019s name.';
  }
  if (kind !== 'cloud') {
    return 'Reads everything on the map a viewer with no groups could, addresses included, on every '
      + 'route. For a model or a script that runs on your own network.';
  }
  const v = tok.cloud_view;
  const count = v && (v.readable + v.withheld) ? ` That is ${v.readable} of ${v.readable + v.withheld} hosts on this map.` : '';
  const empty = v && !v.readable && v.withheld ? ' Check hosts in the Desk first, or the tool reads an empty map.' : '';
  return 'Reads only hosts a person has checked and nothing has changed since.' + count + empty
    + ' No addresses, MAC addresses, URLs, hardware or notes, and through the MCP address only.'
    + ' The names of those hosts, what they are for and how they connect still go to the tool\u2019s vendor.';
}


export const tickable = (r) => (r.status === 'new' || r.status === 'clash') && !r.blocked;

export function groupsOf(rows) {
  const groups = new Map();
  for (const r of rows) groups.set(r.group, [...(groups.get(r.group) || []), r]);
  return groups;
}

const STANDS = new Set(['service', 'port', 'route']);
export const standsOn = (r, key) => STANDS.has(r.type) && (r.parent === key || r.peer === key);

export function follow(rows, key, checked) {
  const row = rows.find((r) => r.key === key);
  const tick = [];
  const untick = [];
  if (checked && STANDS.has(row.type)) {
    for (const end of [row.parent, row.peer]) {
      if (end) tick.push(end);
    }
  }
  if (!checked) {
    for (const r of rows) {
      if (standsOn(r, key)) untick.push(r.key);
    }
  }
  return { tick, untick };
}

export const differs = (r) => r.type === 'cable' && r.blocked === true
  && Array.isArray(r.differs) && r.differs.length > 0 && r.status !== 'ignored';

export function cableState(r) {
  if (r.updates) return 'updates the cable it gave before';
  return 'a new cable, port to port';
}

export function reviewCounts(rows) {
  return {
    fresh: rows.filter(tickable).length,
    charted: rows.filter((r) => r.status === 'charted').length,
    differ: rows.filter(differs).length,
    ignored: rows.filter((r) => r.status === 'ignored').length,
  };
}

export function countsLine({ fresh, charted, differ, ignored }) {
  return [`${fresh} new`, `${charted} already on the map`,
    differ ? `${differ} cable${differ === 1 ? '' : 's'} the map has otherwise` : '',
    ignored ? `${ignored} ignored` : ''].filter(Boolean).join(' · ');
}

export function ignoreLocally(view, key, ignoring) {
  const row = view.rows.find((r) => r.key === key);
  if (ignoring) { row.was = row.status; row.status = 'ignored'; } else { row.status = row.was || 'new'; }
  for (const r of view.rows) {
    if (standsOn(r, key) && r.status !== 'charted') {
      r.blocked = ignoring;
      r.note = ignoring ? `${row.name} is ignored.` : '';
    }
  }
}


export function fromWords(networks) {
  if (!networks || !networks.length) return 'from any address';
  if (networks.length === 1 && networks[0] === 'lan') return 'local network only';
  return `only from ${networks.map((n) => (n === 'lan' ? 'the local network' : n)).join(', ')}`;
}

export function bindNote(you) {
  const base = 'Bound to the local network, a token is refused from anywhere else, so a copy that '
    + 'leaks is no use from outside. It does not limit what a tool on your network does with what it reads.';
  if (!you || !you.ip) return base;
  return you.local
    ? `${base} This Atlas sees you at ${you.ip}. If that is a proxy's address and not your own, `
      + 'name the proxy in ATLAS_TRUSTED_PROXIES, or every caller will look local.'
    : `${base} This Atlas sees you at ${you.ip}, which is not a local address: a tool where you are `
      + 'would be refused.';
}

const size = (n) => (n >= 1024 * 1024 ? `${(n / 1048576).toFixed(1)} MB`
  : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);

const oneLine = (text) => String(text).replace(/[\r\n\u2028\u2029\u0085]+/g, ' ');

export function readLine(row) {
  const args = row.args && Object.keys(row.args).length
    ? ` ${Object.entries(row.args).map(([k, v]) => `${k}=${oneLine(typeof v === 'string' ? v : JSON.stringify(v))}`).join(' ')}`
    : '';
  const what = row.tool ? `${row.tool}${args}` : row.method ? row.method : row.path;
  const bits = [row.at, `from ${row.ip || 'an unknown address'}`, what];
  if (row.refused) bits.push(`refused: ${row.refused}`);
  else {
    if (typeof row.places === 'number') bits.push(`${row.places} host${row.places === 1 ? '' : 's'}`);
    if (typeof row.bytes === 'number') bits.push(size(row.bytes));
    if (row.status >= 400) bits.push(`answered ${row.status}`);
  }
  return bits.join(' · ');
}

export function readsHead(rows, days, name) {
  if (!rows.length) return `Nothing has been read with "${name}" in the last ${days} days.`;
  return `The last ${rows.length} request${rows.length === 1 ? '' : 's'} made with "${name}", newest first. `
    + `Kept for ${days} days. The answers are not stored: each line has the size and, in the file, a hash.`;
}


export function wentThrough(done, unread, again) {
  const names = unread.filter(Boolean);
  if (!names.length) return done;
  const many = names.length > 1;
  const what = names.join(' and ');
  return `${done} ${what[0].toUpperCase()}${what.slice(1)} could not be read again, so what `
    + `${many ? 'they show' : 'it shows'} is from before this change. ${again} to read ${many ? 'them' : 'it'}.`;
}

export const sectionWentThrough = (done, read) =>
  wentThrough(done, read ? [] : ['this section'], 'Close Settings and open it again');
