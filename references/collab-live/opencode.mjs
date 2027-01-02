#!/usr/bin/env node
// OpenCode's model providers and a rider's model.
//
//   opencode.mjs providers                      what is on and off
//   opencode.mjs providers off venice vercel    hide their models everywhere
//   opencode.mjs providers on venice            bring them back (keys are kept)
//   opencode.mjs pick [--model m] [--effort e]  the model a rider would run, or why it can't
//   opencode.mjs args <dir> [--model m] [--effort e]   launch flags for a rider in <dir>
//
// OpenCode 2 dropped `opencode --model`: a chat's model belongs to its session.
// So a rider's session is made first, with the model in it, and the window opens
// that session. With no model named, a rider runs its driver's, or the default in
// opencode.json when the driver isn't OpenCode. Left to itself, OpenCode opens a new
// chat on the last model used, even one whose provider is off.
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CONFIG = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'opencode', 'opencode.json');
const BINS = [process.env.RAPID_OPENCODE, 'opencode', join(homedir(), '.opencode', 'bin', 'opencode')].filter(Boolean);
const oc = (...a) => {
  let r;
  for (const b of BINS) { r = spawnSync(b, a, { encoding: 'utf8', timeout: 30_000, maxBuffer: 64e6 }); if (r.error?.code !== 'ENOENT') break; }
  return { ok: r.status === 0, out: r.stdout || '', err: (r.stderr || r.error?.message || '').trim() };
};
const api = (method, path, body) => {
  const r = oc('api', method, path, ...(body ? ['-d', JSON.stringify(body)] : []));
  if (!r.ok) throw new Error(r.err || r.out || `OpenCode didn't answer ${path}`);
  if (!r.out.trim()) return null;
  const d = JSON.parse(r.out);
  return d && typeof d === 'object' && 'data' in d ? d.data : d;
};

// ── Providers ───────────────────────────────────────────────────────────────
function readConfig() {
  if (existsSync(`${CONFIG}c`)) throw new Error(`OpenCode's settings are in ${CONFIG}c, which can hold comments, so rapid won't rewrite it. Edit "disabled_providers" there.`);
  if (!existsSync(CONFIG)) return {};
  try { return JSON.parse(readFileSync(CONFIG, 'utf8')); } catch { throw new Error(`${CONFIG} isn't plain JSON, so rapid won't rewrite it. Edit "disabled_providers" there.`); }
}
function writeConfig(c) {
  mkdirSync(dirname(CONFIG), { recursive: true });
  const to = existsSync(CONFIG) ? realpathSync(CONFIG) : CONFIG;
  const tmp = `${to}.rapid-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(c, null, 2) + '\n', { mode: 0o600 });
  renameSync(tmp, to);
}
const plain = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
// "Vercel gateway", "vercel" and "Vercel AI Gateway" are all the provider `vercel`.
export function match(word, known) {
  const w = plain(word);
  const exact = known.filter((p) => plain(p.id) === w || plain(p.name) === w);
  if (exact.length) return exact;
  const near = known.filter((p) => w.length > 3 && (plain(p.name).startsWith(w) || w.startsWith(plain(p.id)) && plain(p.id).length > 3));
  return near.length === 1 ? near : near.filter((p) => plain(p.id) === w);
}
function known(c) {
  const m = new Map();
  let live = true;
  try { for (const i of api('GET', '/api/integration')) m.set(i.id, { id: i.id, name: i.name || i.id }); } catch { live = false; }
  for (const [id, p] of Object.entries({ ...c.provider, ...c.providers })) m.set(id, { id, name: p?.name || id });
  try { for (const p of api('GET', '/api/provider')) m.set(p.id, { id: p.id, name: p.name || p.id }); } catch {}
  for (const id of c.disabled_providers || []) if (!m.has(id)) m.set(id, { id, name: id });
  return Object.assign([...m.values()], { live });
}
function settled(off) {
  for (let i = 0; i < 12; i++) {
    try {
      const deny = api('GET', '/api/config').flatMap((d) => (d.path && existsSync(d.path) && realpathSync(d.path) === realpathSync(CONFIG) && d.info?.policies) || []).filter((p) => p.action === 'provider.use' && p.effect === 'deny').map((p) => p.resource);
      if (deny.length === off.size && deny.every((id) => off.has(id))) return true;
    } catch { return false; }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }
  return false;
}
function providers(verb, words) {
  const c = readConfig(), all = known(c), off = new Set(c.disabled_providers || []);
  if (verb) {
    if (!['on', 'off'].includes(verb) || !words.length) throw new Error('use: rapid providers on|off <name> [<name>…]');
    const ids = words.flatMap((w) => {
      const hit = match(w, all);
      // OpenCode isn't answering: take a plain id as it is.
      if (!hit.length && !all.live && /^[a-z0-9][a-z0-9-]*$/.test(w)) return w;
      if (hit.length !== 1) throw new Error(`no single provider is called "${w}". See the names with: rapid providers`);
      return hit[0].id;
    });
    for (const id of ids) verb === 'off' ? off.add(id) : off.delete(id);
    const mainModel = typeof c.model === 'string' ? c.model.split('/')[0] : c.model?.providerID;
    if (off.size) c.disabled_providers = [...off]; else delete c.disabled_providers;
    writeConfig(c);
    // OpenCode watches this file. Never `opencode reload`: it cuts off the step
    // every open chat is on.
    if (!settled(off)) console.log("Saved. OpenCode hasn't picked it up yet; it will the next time it starts.");
    if (off.has(mainModel)) console.log(`Heads up: OpenCode's default model is from ${mainModel}, which is now off. Pick another default in opencode.json ("model").`);
  }
  const count = {};
  try { for (const m of api('GET', '/api/model')) count[m.providerID] = (count[m.providerID] || 0) + 1; } catch {}
  const name = (id) => all.find((p) => p.id === id)?.name || id;
  const line = (id, extra) => `  ${id}${name(id) === id ? '' : ` (${name(id)})`}${extra}`;
  console.log('On:');
  const on = Object.keys(count).filter((id) => !off.has(id));
  console.log(on.length ? on.map((id) => line(id, `: ${count[id]} model${count[id] === 1 ? '' : 's'}`)).join('\n') : '  none');
  console.log('Off:');
  console.log(off.size ? [...off].map((id) => line(id, '')).join('\n') : '  none');
}

// ── A rider's model ─────────────────────────────────────────────────────────
const label = (m) => `${m.providerID}/${m.id}${m.variant ? `#${m.variant}` : ''}`;
// The model for a rider: the one named, else the driver's, else the default in
// opencode.json, else whatever OpenCode picks (null).
export function choose(want, effort, models, driver, fallback) {
  let ref = null;
  if (want) {
    const [full, variant] = want.split('#');
    let hits = models.filter((m) => `${m.providerID}/${m.id}` === full);
    if (!hits.length) hits = models.filter((m) => m.id === full);
    if (hits.length > 1) hits = hits.filter((m) => m.providerID === driver?.providerID);
    if (hits.length !== 1) {
      const like = models.filter((m) => plain(`${m.providerID}/${m.id}`).includes(plain(full.split('/').pop()))).slice(0, 5).map((m) => `${m.providerID}/${m.id}`);
      throw new Error(`OpenCode has no model "${want}" that is on.${like.length ? ` Close: ${like.join(', ')}.` : ''} Leave --model out to use the driver's model; rapid providers shows what is off.`);
    }
    ref = { id: hits[0].id, providerID: hits[0].providerID, ...(variant ? { variant } : {}) };
  } else {
    const on = [driver, fallback].find((d) => d && models.some((m) => m.id === d.id && m.providerID === d.providerID));
    if (on) ref = { ...on };
  }
  if (ref && effort) {
    const has = (models.find((m) => m.id === ref.id && m.providerID === ref.providerID).variants || []).map((v) => v.id);
    if (has.includes(effort)) ref.variant = effort;
    else if (has.length) throw new Error(`${ref.providerID}/${ref.id} takes these efforts: ${has.join(', ')}.`);
  }
  return ref;
}
function driverModel() {
  const id = process.env.OPENCODE_SESSION_ID;
  if (!id) return null;
  try { return api('GET', `/api/session/${id}`)?.model || null; } catch { return null; }
}
// `model` in opencode.json: "provider/model" or "provider/model#variant".
function defaultModel() {
  let m;
  try { m = readConfig().model; } catch { return null; }
  if (typeof m !== 'string' || !m.includes('/')) return null;
  const [full, variant] = m.split('#'), cut = full.indexOf('/');
  return { id: full.slice(cut + 1), providerID: full.slice(0, cut), ...(variant ? { variant } : {}) };
}
const pick = (o) => choose(o.model, o.effort, api('GET', '/api/model'), driverModel(), defaultModel());
// OpenCode 1 still takes --model on its launch line.
const takesModel = () => /^\s+(-m, )?--model\b/m.test(oc('--help').out);
function args(dir, o) {
  if (takesModel()) return o.model ? ['--model', o.model] : [];
  const ref = pick(o);
  if (!ref) return [];
  const s = api('POST', '/api/session', { model: ref, location: { directory: realpathSync(dir) } });
  if (!s?.id) throw new Error("OpenCode didn't make the rider's session.");
  return ['--session', s.id];
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...rest] = process.argv.slice(2), o = {}, words = [];
  for (let i = 0; i < rest.length; i++) {
    if (cmd !== 'providers' && /^--(model|effort)$/.test(rest[i])) o[rest[i].slice(2)] = rest[++i]; else words.push(rest[i]);
  }
  try {
    if (cmd === 'providers') providers(words[0], words.slice(1));
    else if (cmd === 'pick') { if (!takesModel()) { const r = pick(o); console.log(r ? label(r) : ''); } }
    else if (cmd === 'args') console.log(args(words[0], o).join('\n'));
    else throw new Error('use: opencode.mjs providers | pick | args');
  } catch (e) { console.error(`rapid: ${e.message}`); process.exit(1); }
}
