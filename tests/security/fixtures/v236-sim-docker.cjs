'use strict';

// Deterministic in-memory Docker model for the V236 executor unit tests. It is
// intentionally strict (name conflicts, double connects, removing a running
// container, CID files that already exist) so that executor mistakes fail here
// before the real disposable-container lane runs. It starts no process.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ZERO = '0001-01-01T00:00:00Z';
const VALUE_FLAGS = new Set(['--name', '--cidfile', '--network', '--network-alias', '--user', '--cap-drop', '--cap-add',
  '--security-opt', '--ipc', '--cgroupns', '--restart', '--log-driver', '--tmpfs', '-p', '--label', '--entrypoint', '-w',
  '--env-file', '--mount']);

function fail(stderr) { return { status: 1, stdout: '', stderr }; }
function ok(stdout = '') { return { status: 0, stdout, stderr: '' }; }

function createSimDocker({ apiAlias = 'proxy-config-api' } = {}) {
  const containers = new Map();
  const counters = new Map();
  let clock = 0;
  const tick = () => new Date(Date.UTC(2026, 11, 2, 0, 0, 0) + (clock += 1000)).toISOString();

  const find = (ref) => {
    const name = String(ref).replace(/^\//, '');
    for (const c of containers.values()) if (c.id === ref || c.name === name) return c;
    const hits = [...containers.values()].filter((c) => /^[a-f0-9]{4,63}$/.test(ref) && c.id.startsWith(ref));
    return hits.length === 1 ? hits[0] : null;
  };
  const nextIp = (net) => {
    const n = (counters.get(net) || 1) + 1;
    counters.set(net, n);
    return `10.99.0.${n}`;
  };
  const attach = (c, net, aliases, assign) => {
    c.networks[net] = { ip: assign ? nextIp(net) : '', aliases: [...aliases, c.id.slice(0, 12)] };
  };
  const row = (c) => ({
    Id: c.id,
    Name: `/${c.name}`,
    State: {
      Status: c.status, Running: c.running, StartedAt: c.startedAt, FinishedAt: c.finishedAt,
      ExitCode: Number.isInteger(c.exitCode) ? c.exitCode : 0, OOMKilled: false,
      Health: { Status: c.health || 'none' },
    },
    RestartCount: Number.isInteger(c.restartCount) ? c.restartCount : 0,
    Image: c.imageId || `sha256:${'ab'.repeat(32)}`,
    Config: { Image: c.image, Labels: {}, Env: [], Entrypoint: [], Cmd: [], User: c.user || '' },
    HostConfig: { RestartPolicy: { Name: c.restart, MaximumRetryCount: 0 }, Privileged: false, ReadonlyRootfs: c.readonly === true, CapDrop: c.capDrop || [], SecurityOpt: c.securityOpt || [], PortBindings: c.portBindings || {}, Tmpfs: {} },
    Mounts: c.mounts.map((m) => ({ Type: 'bind', Source: m.source, Destination: m.target, RW: m.rw })),
    NetworkSettings: { Networks: Object.fromEntries(Object.entries(c.networks).map(([n, v]) => [n, { IPAddress: v.ip, Aliases: v.aliases.slice(), IPAMConfig: null }])) },
  });

  const resolveUpstream = (c) => {
    const net = Object.keys(c.networks)[0];
    for (const other of containers.values()) {
      if (other.running && other.kind === 'api' && other.networks[net] && other.networks[net].aliases.includes(apiAlias)) return other.networks[net].ip;
    }
    return null;
  };

  const model = {
    containers,
    seed(spec) {
      const c = {
        id: crypto.randomBytes(32).toString('hex'), name: spec.name, kind: spec.kind, image: spec.image, mounts: spec.mounts,
        restart: 'unless-stopped', status: 'running', running: true, startedAt: tick(), finishedAt: ZERO, networks: {},
        user: spec.user, readonly: spec.readonly, capDrop: spec.capDrop, securityOpt: spec.securityOpt, portBindings: spec.portBindings,
      };
      attach(c, spec.net, spec.aliases, true);
      containers.set(c.id, c);
      if (c.kind === 'proxy') c.upstreamIp = resolveUpstream(c);
      return row(c);
    },
    createForeign(name, image) {
      const c = { id: crypto.randomBytes(32).toString('hex'), name, kind: 'foreign', image, mounts: [], restart: 'no', status: 'created', running: false, startedAt: ZERO, finishedAt: ZERO, networks: {} };
      containers.set(c.id, c);
      return c.id;
    },
    probe() {
      const proxy = [...containers.values()].find((c) => c.kind === 'proxy' && c.name === model.names.proxy && c.running);
      const api = [...containers.values()].find((c) => c.kind === 'api' && c.name === model.names.api && c.running);
      const out = { apiLoopback: api ? 401 : null, notifications: api ? 200 : null, proxy: null };
      if (proxy) {
        const net = Object.keys(proxy.networks)[0];
        const live = api && api.networks[net] ? api.networks[net].ip : null;
        const status = proxy.mounts.find((m) => m.target === '/usr/share/nginx/html/status');
        const read = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };
        const index = status ? read(path.join(status.source, 'index.html')) : null;
        const apiRoot = api && api.mounts.find((m) => m.target === '/app');
        out.proxy = {
          health: true,
          indexMarker: index ? (/<title>([^<]+)</.exec(index) || [])[1] || null : null,
          apiVersion: proxy.upstreamIp && proxy.upstreamIp === live && apiRoot ? (read(path.join(apiRoot.source, 'VERSION')) || '').trim() : null,
          oldAsset: Boolean(status && fs.existsSync(path.join(status.source, 'common.v225-aaaaaaaaaaaa.css'))),
          newAsset: Boolean(status && fs.existsSync(path.join(status.source, 'common.v236-bbbbbbbbbbbb.css'))),
        };
      }
      return out;
    },
    docker(argv) {
      const [verb, ...rest] = argv;
      if (verb === 'container' || verb === 'inspect') {
        const ref = verb === 'container' ? rest[1] : rest[0];
        const c = find(ref);
        return c ? ok(JSON.stringify([row(c)])) : fail(`Error: No such container: ${ref}`);
      }
      if (verb === 'stop') {
        const c = find(rest[0]);
        if (!c) return fail(`Error response from daemon: No such container: ${rest[0]}`);
        if (c.running) { c.running = false; c.status = 'exited'; c.finishedAt = tick(); }
        return ok(rest[0]);
      }
      if (verb === 'start') {
        const c = find(rest[0]);
        if (!c) return fail(`Error response from daemon: No such container: ${rest[0]}`);
        if (c.running) return ok(rest[0]);
        c.startedAt = tick();
        c.finishedAt = ZERO;
        c.status = 'running';
        c.running = true;
        for (const [net, entry] of Object.entries(c.networks)) if (!entry.ip) entry.ip = nextIp(net);
        if (c.kind === 'proxy') {
          c.upstreamIp = resolveUpstream(c);
          if (!c.upstreamIp) { c.running = false; c.status = 'exited'; c.finishedAt = tick(); }
        }
        return ok(rest[0]);
      }
      if (verb === 'rename') {
        const c = find(rest[0]);
        if (!c) return fail(`Error response from daemon: No such container: ${rest[0]}`);
        if ([...containers.values()].some((other) => other.name === rest[1])) return fail(`Error response from daemon: Conflict. The name "/${rest[1]}" is already in use`);
        c.name = rest[1];
        return ok();
      }
      if (verb === 'rm') {
        if (rest.some((a) => a === '-f' || a === '--force')) return fail('forced removal is not modelled');
        const c = find(rest[0]);
        if (!c) return fail(`Error response from daemon: No such container: ${rest[0]}`);
        if (c.running) return fail('Error response from daemon: cannot remove a running container');
        containers.delete(c.id);
        return ok(rest[0]);
      }
      if (verb === 'update') {
        const c = find(rest[rest.length - 1]);
        if (!c) return fail('Error: No such container');
        c.restart = rest[rest.indexOf('--restart') + 1];
        return ok();
      }
      if (verb === 'network') {
        const action = rest[0];
        const args = rest.slice(1);
        const aliases = [];
        const positional = [];
        for (let i = 0; i < args.length; i += 1) {
          if (args[i] === '--alias') { aliases.push(args[i + 1]); i += 1; } else positional.push(args[i]);
        }
        const [net, ref] = positional;
        const c = find(ref);
        if (!c) return fail(`Error response from daemon: No such container: ${ref}`);
        if (action === 'connect') {
          if (c.networks[net]) return fail('Error response from daemon: endpoint already exists in network');
          attach(c, net, aliases, c.running);
          return ok();
        }
        if (action === 'disconnect') {
          if (!c.networks[net]) return fail('Error response from daemon: container is not connected to the network');
          delete c.networks[net];
          return ok();
        }
      }
      if (verb === 'exec') {
        const args = rest.slice();
        if (args[0] === '-u') args.splice(0, 2);
        const c = find(args[0]);
        if (!c) return fail(`Error response from daemon: No such container: ${args[0]}`);
        if (!c.running) return fail('Error response from daemon: container is not running');
        const cmd = args.slice(1);
        if (cmd[0] === 'nginx' && cmd[1] === '-t') return ok();
        if (cmd[0] === 'nginx' && cmd[1] === '-s' && cmd[2] === 'reload') { c.upstreamIp = resolveUpstream(c); return ok(); }
        if (cmd[0] === 'node') {
          const root = c.mounts.find((m) => m.target === '/app');
          const script = cmd.join(' ');
          const digest = (rel) => crypto.createHash('sha256').update(fs.readFileSync(path.join(root.source, rel))).digest('hex');
          if (!root) return fail('app mount missing');
          if (script.includes('process.stdout.write')) return ok(digest('utils/proxyConfigAPI.js'));
          if (script.includes('createHash')) {
            const files = ['utils/proxyConfigAPI.js', 'utils/reports-read.cjs', 'utils/calliope-route-report-grounding.cjs', 'utils/rc2-local-calliope-evidence.cjs'];
            return ok(files.map((rel) => `${rel} ${digest(rel)}`).join('\n'));
          }
          return ok();
        }
        return ok();
      }
      if (verb === 'create') {
        const opt = { aliases: [], mounts: [] };
        let i = 0;
        for (; i < rest.length; i += 1) {
          const arg = rest[i];
          if (VALUE_FLAGS.has(arg)) {
            const value = rest[i + 1];
            i += 1;
            if (arg === '--name') opt.name = value;
            else if (arg === '--cidfile') opt.cidfile = value;
            else if (arg === '--network') opt.net = value;
            else if (arg === '--network-alias') opt.aliases.push(value);
            else if (arg === '--restart') opt.restart = value;
            else if (arg === '--mount') {
              const parts = Object.fromEntries(value.split(',').map((p) => p.split('=')));
              opt.mounts.push({ source: parts.source, target: parts.target, rw: !('readonly' in parts) });
            }
          } else if (arg.startsWith('-')) {
            // boolean flag
          } else break;
        }
        const image = rest[i];
        if (!opt.name) return fail('create requires --name');
        if ([...containers.values()].some((c) => c.name === opt.name)) return fail(`Error response from daemon: Conflict. The container name "/${opt.name}" is already in use`);
        if (opt.cidfile && fs.existsSync(opt.cidfile)) return fail(`Container ID file found, make sure the other container isn't running or delete ${opt.cidfile}`);
        const kind = model.kinds.get(image) || 'other';
        const c = {
          id: crypto.randomBytes(32).toString('hex'), name: opt.name, kind, image, mounts: opt.mounts, restart: opt.restart || 'no',
          status: 'created', running: false, startedAt: ZERO, finishedAt: ZERO, networks: {},
        };
        if (opt.net) attach(c, opt.net, opt.aliases, false);
        containers.set(c.id, c);
        if (opt.cidfile) fs.writeFileSync(opt.cidfile, c.id, { flag: 'wx', mode: 0o600 });
        return ok(c.id);
      }
      return fail(`unsupported sim command ${verb}`);
    },
  };
  model.kinds = new Map();
  model.names = { proxy: null, api: null };
  return model;
}

function createSimBackend() {
  const { apiMounts, proxyMounts } = require('../../../scripts/v236-operator-packet-rehearsal.cjs');
  const sim = createSimDocker();
  const proxyImage = `sha256:${'1'.repeat(64)}`;
  const apiImage = `sha256:${'2'.repeat(64)}`;
  sim.kinds.set(proxyImage, 'proxy');
  sim.kinds.set(apiImage, 'api');
  return {
    sim,
    prepare(layout, names) {
      sim.names = { proxy: names.proxy, api: names.api };
      const apiRow = sim.seed({ name: names.api, kind: 'api', image: apiImage, mounts: apiMounts(layout, layout.apiBaseline), net: names.net, aliases: ['proxy-config-api'], user: '1000:1000', readonly: true, capDrop: ['ALL'], securityOpt: ['no-new-privileges:true'] });
      const proxyRow = sim.seed({ name: names.proxy, kind: 'proxy', image: proxyImage, mounts: proxyMounts(layout), net: names.net, aliases: ['proxy'] });
      return { proxyRow, apiRow };
    },
    docker: (argv) => sim.docker(argv),
    probe: () => sim.probe(),
    createForeign: (name) => sim.createForeign(name, proxyImage),
    cleanup() {},
  };
}

module.exports = { createSimDocker, createSimBackend, ZERO };
