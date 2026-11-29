import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { bindWeeklyFlow, weeklyFlow, weeklyFlowRoles, WEEKLY_FLOW_POLICY, type WeeklyFlow, type WeeklyFlowRole } from './weekly-flow.ts';
import { dialogueAgentKeys } from '../weekly/dialogue-policy.ts';
import { agentKeys } from './prompt-pack.ts';
import { CONSOLE_VARIABLES } from '../prompt.ts';

type Json = Record<string, unknown>;
const object = (v: unknown): Json => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Unrecognised flow response.');
  return v as Json;
};
export type FlowMode = 'check' | 'stage' | 'activate' | 'deactivate';
export interface FlowApi { request(method: 'GET' | 'PUT' | 'POST', path: string, body?: unknown): Promise<unknown>; }
export interface FlowState { version: 1; pending?: { role: WeeklyFlowRole; action: 'activate' | 'deactivate' }; }

export class SpeechifyFlowApi implements FlowApi {
  constructor(private readonly key: string, private readonly fetcher: typeof fetch = fetch) {
    if (!key || /[\r\n]/.test(key)) throw new Error('Speechify key is missing or invalid.');
  }
  async request(method: 'GET' | 'PUT' | 'POST', path: string, body?: unknown): Promise<unknown> {
    const valid = method === 'GET' ? /^\/v1\/agents\/[a-zA-Z0-9_-]+(?:\/(?:tools|variables|flow(?:\/versions)?))?$/.test(path)
      : method === 'PUT' ? /^\/v1\/agents\/[a-zA-Z0-9_-]+\/flow$/.test(path)
        : /^\/v1\/agents\/[a-zA-Z0-9_-]+\/flow\/(?:publish|deactivate)$/.test(path);
    if (!valid) throw new Error('Unsupported weekly flow operation.');
    let response: Response;
    try {
      response = await this.fetcher('https://api.speechify.ai' + path, {
        method, redirect: 'error', signal: AbortSignal.timeout(25000),
        headers: { authorization: 'Bearer ' + this.key, ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch { throw new Error('Weekly flow request is unconfirmed; inspect saved state before any retry.'); }
    if (!response.ok) throw new Error(`Weekly flow request refused (HTTP ${response.status}); response withheld.`);
    if (response.status === 204) return null;
    try { return await response.json(); } catch { throw new Error('Weekly flow response is unreadable.'); }
  }
}

/** Provider node/edge order and UI metadata are not execution semantics. */
export function flowGraph(value: unknown): WeeklyFlow | null {
  if (value == null) return null;
  const v = object(value);
  if (!Array.isArray(v['nodes']) || !Array.isArray(v['edges'])) throw new Error('Incomplete flow graph.');
  const nodes = v['nodes'].map(item => {
    const n = object(item);
    if (typeof n['key'] !== 'string' || !['start', 'say', 'subagent', 'end'].includes(String(n['type']))) throw new Error('Unexpected node in weekly flow.');
    return { key: n['key'], type: n['type'], config: n['config'] ?? {} };
  }).sort((a, b) => a.key.localeCompare(b.key));
  const edges = v['edges'].map(item => {
    const e = object(item);
    if (typeof e['from'] !== 'string' || typeof e['to'] !== 'string' || !['default', 'llm_condition'].includes(String(e['type']))) throw new Error('Unexpected edge in weekly flow.');
    return { from: e['from'], to: e['to'], type: e['type'], ...(e['condition'] ? { condition: e['condition'] } : {}) };
  }).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return { nodes, edges } as WeeklyFlow;
}
function heads(value: unknown): { active: WeeklyFlow | null; draft: WeeklyFlow | null } {
  const v = value == null ? {} : object(value);
  if (Object.keys(v).some(k => !['active', 'draft'].includes(k))) throw new Error('Unknown flow-head response.');
  return { active: flowGraph(v['active']), draft: flowGraph(v['draft']) };
}

// Exact portable graphs from PR46 source 48808c8c82a91b40123762aa4243cfaf900e8c8e.
// PR56 source 97fc501 and publishable successor 46e67b9 are also pinned below.
// PR59/60 (2753247) and PR61 (3b959d8) pin the last two portable graph pairs.
// PR63 source 5832cef pins the correction-wait graph before appointment fixes.
// PR62/64 source a84de859 pins the phone-tested v6 appointment graph.
// PR65 source 294f363 pins the v7 map-repair and reaction graph.
// Release ca635f1 pins the first-call graph before the new opening. Its return graph is unchanged.
// PR91 pins both graphs before the Alex-inspired contextual questions and reflection.
// Only attached tool IDs vary per agent. Matching a policy label or topology is
// insufficient: a manually edited prompt must not be silently overwritten.
const previousGraphDigests = {
  first: ['702da32fe97b8ad3082b1c317f00b1ff7b9d0b774e36075c5e7505c0ed4a0980',
    '2afc6fe84690af03707c0ae0622862218a3cf999d7e06975c3270c14a0793fef',
    '31ad484e6994b5dd7f55d0eb8219d7cebff5db59b91f2fd8cb74a7087322de6d',
    '75c7d098f2efdc79a0c18ce3fe2031dc03df4c2cee7239a663febd78bd141716',
    '2f57ce9b064d5dd5eddf7ef21f586993acdb71e8db27880e4f39bf11db91aee8',
    '645ed965255e49963127a39ad2f2b038d1f9f435de162e610ac574ad5a3c7ee4',
    '0b85a7a5f5eb3ab8727def5a571dd4d897aa8a96d987ca9420bb3fc832f9ed3b',
    'b863f8098f6d6bb0f26293399c9b9db7f4652070aa70825ae9248c37fdfd60e0',
    '74940e93600ca8590dc44a1c22af8231dec48c8290c8ea7e80fd19de02cdb627',
    'f414df07d898d07495505db84455f601e61735dcb3013dceeabdde234dff4c16'],
  return: ['70133db7a71d2a03a6604ca1ae6ab7c79f443289befdda34e75684466879163e',
    '3d0b35bcc55bc9bc1c26321d5a1dce74a2ca0705ff6bcc46fcb2db32b6a0bff9',
    '15aace53134f9622f4959ccde308ea00f47d9936dd1873fb5e1711bb541dce5b',
    '4d5586a24e901cfaa71b9ed49646e84e6891be2f36f0fbe44fcfaad2f0005f1b',
    '5971985ff0719c38b300cfe8ba852803bc931d1c3e0f1e856842cd1309b48d48',
    '960d83f793e23294644b519785fadcd80823cb202ce24f11a28c2aaf814bc01c',
    '810eea7dfb9d7107b528ac8c4acfe3b03eaadd20a3ca6e52284a2c8b83259093',
    '64dff79c2e8056969f23a21b1d5dc851b8b23a851fdf85dec9bced3f38f35193',
    '9e823cb0ddce36e601c8300245d03ff46a97a3e9a2f25d776d87f11b9fca86e5'],
};
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, v]) => [key, canonical(v)]));
  return value;
}
function isPreviousGraph(previous: WeeklyFlow, role: WeeklyFlowRole, bound: WeeklyFlow): boolean {
  const ids = bound.nodes.find(n => n.type === 'subagent')?.config?.tools_filter as string[];
  const names = new Map(ids.map((id, i) => [id, ['skip_turn', 'weekly_assist'][i]]));
  const portable = structuredClone(previous);
  for (const node of portable.nodes.filter(n => n.type === 'subagent')) {
    const filter = node.config?.tools_filter;
    if (!Array.isArray(filter) || filter.length !== 2 || filter.some(id => !names.has(id))) return false;
    node.config!.tools_filter = filter.map(id => names.get(id));
  }
  const digest = createHash('sha256').update(JSON.stringify(canonical(flowGraph(portable)))).digest('hex');
  return previousGraphDigests[role.endsWith('first') ? 'first' : 'return'].includes(digest);
}

export function privateFlowTargets(env: NodeJS.ProcessEnv): { role: WeeklyFlowRole; id: string }[] {
  const live = Object.values(agentKeys).map(k => env[k]).filter(Boolean);
  const result = weeklyFlowRoles.map(role => ({ role, id: env[dialogueAgentKeys[role]] ?? '' }));
  if (result.some(v => !/^agent_[a-zA-Z0-9_-]{1,120}$/.test(v.id) || live.includes(v.id)) || new Set(result.map(v => v.id)).size !== 4) throw new Error('Four distinct private pilot agents are required; live agents are refused.');
  return result;
}

export async function syncWeeklyFlows(api: FlowApi, options: {
  env: NodeJS.ProcessEnv; mode: FlowMode; ownerPilot: boolean; state: FlowState;
  saveState: (s: FlowState) => Promise<void>; backup: (v: unknown) => Promise<void>;
  assertIdle: () => Promise<void>;
}) {
  const { env, mode, state } = options, write = mode !== 'check';
  if (write && (!options.ownerPilot || env['WEEKLY_DIALOGUE_PILOT'] !== '1' || env['WEEKLY_DIALOGUE_READY'] === '1')) throw new Error('Flow writes require an isolated owner pilot; global rollout is refused.');
  const entries = [];
  for (const target of privateFlowTargets(env)) {
    const path = '/v1/agents/' + target.id;
    const agent = object(await api.request('GET', path));
    if (agent['is_public'] !== false || object(agent['memory'])['enabled'] !== false || agent['save_audio_recording'] !== false) throw new Error('Private, memory-free, recording-free pilot agents are required.');
    const catalog = object(await api.request('GET', path + '/tools'));
    if (catalog['has_more'] !== false) throw new Error('Complete pilot bindings are required.');
    const graph = bindWeeklyFlow(weeklyFlow(target.role), catalog['tools']);
    const variables = object(await api.request('GET', path + '/variables'))['variables'];
    if (!Array.isArray(variables) || CONSOLE_VARIABLES.some(key => !variables.some(v => v.key === key))) throw new Error('The weekly variable catalog is incomplete.');
    const original = await api.request('GET', path + '/flow'), current = heads(original);
    const expected = flowGraph(graph)!;
    if ([current.active, current.draft].some(g => g !== null && !isDeepStrictEqual(g, expected)
      && (mode === 'deactivate' || !isPreviousGraph(g, target.role, graph)))) throw new Error('An unrelated flow exists; it was not overwritten.');
    entries.push({ ...target, path, graph, expected, current, original });
  }
  if (state.pending) {
    const e = entries.find(e => e.role === state.pending!.role);
    const confirmed = e && (state.pending.action === 'activate' ? isDeepStrictEqual(e.current.active, e.expected) : e.current.active === null);
    if (!confirmed) throw new Error('An earlier flow activation is unconfirmed; no publish request was repeated.');
    delete state.pending; await options.saveState(state);
  }
  if (write) {
    await options.assertIdle();
    await options.backup({ version: 1, at: new Date().toISOString(), agents: entries.map(e => ({ role: e.role, id: e.id, flow: e.original })) });
  }
  const report = [];
  for (const e of entries) {
    let current = e.current;
    if (mode === 'stage' || mode === 'activate') {
      if (!isDeepStrictEqual(current.draft, e.expected) && !isDeepStrictEqual(current.active, e.expected)) {
        await options.assertIdle();
        const result = await api.request('PUT', e.path + '/flow', e.graph);
        if (!isDeepStrictEqual(flowGraph(result), e.expected)) throw new Error('Flow draft read-back did not match source.');
        current = heads(await api.request('GET', e.path + '/flow'));
        if (!isDeepStrictEqual(current.draft, e.expected)) throw new Error('The flow draft was not retained.');
      }
      if (mode === 'activate' && !isDeepStrictEqual(current.active, e.expected)) {
        await options.assertIdle();
        state.pending = { role: e.role, action: 'activate' }; await options.saveState(state);
        await api.request('POST', e.path + '/flow/publish');
        current = heads(await api.request('GET', e.path + '/flow'));
        if (!isDeepStrictEqual(current.active, e.expected)) throw new Error('Published flow is unconfirmed; no automatic retry.');
        delete state.pending; await options.saveState(state);
      }
    } else if (mode === 'deactivate' && current.active !== null) {
      await options.assertIdle();
      state.pending = { role: e.role, action: 'deactivate' }; await options.saveState(state);
      await api.request('POST', e.path + '/flow/deactivate');
      current = heads(await api.request('GET', e.path + '/flow'));
      if (current.active !== null) throw new Error('Flow deactivation is unconfirmed.');
      delete state.pending; await options.saveState(state);
    }
    report.push({ role: e.role, draftMatches: isDeepStrictEqual(current.draft, e.expected), activeMatches: isDeepStrictEqual(current.active, e.expected), inactive: current.active === null });
  }
  return { policy: WEEKLY_FLOW_POLICY, roles: report, mode, voiceApproved: false, phoneTestRequired: true, callsStarted: 0, messagesSent: 0 };
}
