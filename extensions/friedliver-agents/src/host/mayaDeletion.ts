import type { BridgeCall } from '../bridge/protocol';
import type { UiNode } from '../shared/system';
import { ASKED } from '../shared/riskWords';

export type Deletion = Pick<UiNode, 'id' | 'name'>;
const verb = /^(?:delete|remove|erase|discard|trash)\b\s*/i;
const clarify = 'Ask which item to delete. Do not choose for the user or try another input method.';
const tokens = (s: string) => s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';

export function deletionControls(nodes: UiNode[]): Deletion[] {
  return nodes.filter(n => /^(button|link|menu item|push button)$/i.test(n.role) && verb.test(n.name))
    .map(({ id, name }) => ({ id, name }));
}

// Only the user's request can disambiguate a destructive control. A screen label, the
// planner's own explanation or a keyboard shortcut must never resolve the choice.
export function deletionTarget(request: string, call: BridgeCall, controls: Deletion[]): string | undefined {
  const direct = call.tool === 'system_ui_act' && (call.action === 'press' || call.action === 'select')
    ? controls.find(c => c.id === call.id) : undefined;
  const wantsDeletion = /\b(?:delet(?:e|ing)|remov(?:e|ing)|eras(?:e|ing)|discard|trash|get rid of)\b/i.test(request) || ASKED.delete.test(request);
  const hidden = call.tool === 'system_ui_plan' && call.steps.some(step =>
    ('id' in step && controls.some(c => c.id === step.id)) || (step.do === 'keys' && /delete$/i.test(step.keys)));
  if (hidden || (controls.length && call.tool === 'system_ui_keys' && /delete$/i.test(call.keys))) throw new Error(clarify);
  if (!direct && !wantsDeletion) return;
  // Typing quoted text (for example "delete a report") is not a deletion.
  if (call.tool === 'system_ui_type' || (call.tool === 'system_ui_act' && (call.action === 'set_value' || call.action === 'focus'))) return;
  if (!direct || !wantsDeletion || /\b(?:not|never|don['’]t|ask|confirm(?:ation)?|before|unless|except|or)\b/i.test(request)) throw new Error(clarify);
  // A label in a filename, a quotation or an earlier clause is not itself an instruction.
  const normalized = tokens(request).replace(/^(?:hey maya |maya )?(?:(?:please|can you|could you|would you) )*/, '');
  if (!verb.test(normalized)) throw new Error(clarify);
  const object = normalized.replace(verb, '').replace(/^the /, '');
  const matches = controls.filter(c => {
    const target = tokens(c.name.replace(verb, ''));
    return target && !/…|\.\.\./.test(c.name) && (object === target || object.startsWith(target + ' in '));
  });
  if (matches.length !== 1 || matches[0].id !== direct.id) throw new Error(clarify);
  return direct.name;
}

export function checkDeletionLabel(expected: string | undefined, actual: string): void {
  if (expected !== undefined ? expected !== actual : verb.test(actual)) throw new Error(clarify);
}
