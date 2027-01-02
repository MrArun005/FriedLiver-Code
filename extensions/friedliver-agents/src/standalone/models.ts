// The models Maya's own app can think with beside the signed-in agents: any that speaks OpenAI's way, on this computer
// (Ollama, LM Studio, llama.cpp) or online with the person's own key. They run through dist/openai-agent.js.
import type { CustomAgentConfig } from '../host/customAgents';
import { OPENAI_AGENT_COMMAND } from '../host/core';

export interface OwnModel {
  /** The address the model answers at, up to /v1. */
  url: string;
  model: string;
}

/** Programs that serve models on this computer, where they listen when nobody changed it. */
const HERE: readonly [name: string, url: string][] = [
  ['Ollama', 'http://127.0.0.1:11434/v1'],
  ['LM Studio', 'http://127.0.0.1:1234/v1'],
  ['llama.cpp', 'http://127.0.0.1:8080/v1'],
];

const PRIVATE = /^(?:localhost|127(?:\.\d+){3}|\[::1\]|10(?:\.\d+){3}|192\.168(?:\.\d+){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d+){2}|[a-z0-9-]+\.local)$/i;

/** The address as it is kept, or undefined: https, or http on this computer and the person's own network. */
export function modelUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length > 300) return undefined;
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return undefined;
  }
  if (u.username || u.password || u.search || u.hash) return undefined;
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && PRIVATE.test(u.hostname))) return undefined;
  return `${u.origin}${u.pathname}`.replace(/\/(?:chat\/completions|models)?\/*$/, '').replace(/\/+$/, '');
}

export function ownModel(raw: unknown): OwnModel | undefined {
  const o = (typeof raw === 'object' && raw ? raw : {}) as Record<string, unknown>;
  const url = modelUrl(o.url);
  // eslint-disable-next-line no-control-regex
  return url && typeof o.model === 'string' && o.model.trim() && o.model.length <= 200 && !/[\u0000-\u001f\u007f]/.test(o.model) ? { url, model: o.model.trim() } : undefined;
}

/** The models an address offers. Its redirects are not followed: the key is for that address alone. */
export async function modelsAt(url: string, key?: string, ms = 8000): Promise<string[]> {
  const res = await fetch(`${url}/models`, { redirect: 'error', signal: AbortSignal.timeout(ms), headers: key ? { authorization: `Bearer ${key}` } : {} });
  if (res.status === 401 || res.status === 403) throw new Error('The key was not accepted.');
  if (!res.ok) throw new Error(`It answered with an error (${res.status}).`);
  const { data } = (await res.json()) as { data?: unknown };
  if (!Array.isArray(data)) throw new Error('It does not list its models.');
  // One that only makes numbers of words can answer nothing.
  return data.flatMap((m: { id?: unknown }) => (typeof m?.id === 'string' && m.id.length <= 200 && !/embed|whisper|tts|rerank|moderation|dall-e/i.test(m.id) ? [m.id] : [])).sort().slice(0, 500);
}

/** What runs on this computer now. */
export async function modelsHere(places = HERE): Promise<{ name: string; url: string; models: string[] }[]> {
  const found = await Promise.all(places.map(async ([name, url]) => ({ name, url, models: await modelsAt(url, undefined, 1500).catch(() => []) })));
  return found.filter((f) => f.models.length);
}

/** What she needs to work in apps. All of them at once are more than a small model can choose from. */
const TOOLS = 'system_open,system_apps,system_focus,system_window,system_files,system_setting,system_table,system_ui_read,system_ui_act,system_ui_plan,system_ui_keys,system_ui_type,system_ui_point';

/** That model as an agent of its own. `n` changes with the model or its key, so that a chat never goes on with another. */
export function modelAgent(own: OwnModel, key: string | undefined, n: number): CustomAgentConfig {
  const here = new URL(own.url).protocol === 'http:';
  return {
    key: `custom:own${n}`, id: `own${n}`, name: own.model.split('/').pop()!.slice(0, 40), command: OPENAI_AGENT_COMMAND, args: [],
    env: {
      FRIEDLIVER_OPENAI_BASE_URL: own.url, FRIEDLIVER_OPENAI_MODEL: own.model, ...(key ? { FRIEDLIVER_OPENAI_API_KEY: key } : {}),
      // A model at home has little room; one online has plenty.
      ...(here ? { FRIEDLIVER_OPENAI_TOOLS: TOOLS, FRIEDLIVER_OPENAI_CONTEXT_CHARS: '42000' } : { FRIEDLIVER_OPENAI_CONTEXT_CHARS: '200000', FRIEDLIVER_OPENAI_MAX_TOKENS: '4096' }),
      FRIEDLIVER_OPENAI_MAX_STEPS: '60',
    },
  };
}
