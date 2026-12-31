// The character's menu as plain data. The same list feeds two things: the system's own menu (the tray), and the
// Companion's drawn menu beside the character, which needs every item numbered so a click can find its way back.

/** The list as the drawn menu takes it: each item numbered, what to run kept aside by number. */
function number(template) {
  let next = 0;
  const handlers = new Map();
  const walk = (items) => items.filter(Boolean).map((item) => {
    if (item.type === 'separator') return { type: 'separator' };
    const id = ++next;
    const type = item.submenu ? 'submenu' : (item.type || 'normal');
    if (typeof item.click === 'function') handlers.set(id, { click: item.click, type });
    const out = { id, label: String(item.label || ''), type, enabled: item.enabled !== false, checked: !!item.checked };
    if (item.glyph) out.glyph = item.glyph;
    if (item.toolTip) out.tip = String(item.toolTip);
    if (item.submenu) out.items = walk(item.submenu);
    return out;
  });
  return { items: walk(template), handlers };
}

/** The list as the system's menu takes it: without what only the drawn menu knows. */
function native(template) {
  return template.filter(Boolean).map((item) => {
    const rest = { ...item };
    delete rest.glyph;
    return rest.submenu ? { ...rest, submenu: native(rest.submenu) } : rest;
  });
}

/** Where the drawn menu goes: beside the character, on the side with room, its foot level with the character's. */
function place(pet, area, width, height) {
  const h = Math.min(height, area.height - 16);
  let x = pet.x - width - 6;
  if (x < area.x + 8) x = pet.x + pet.width + 6;
  x = Math.min(Math.max(x, area.x + 8), area.x + area.width - width - 8);
  const y = Math.min(Math.max(pet.y + pet.height - h, area.y + 8), area.y + area.height - h - 8);
  return { x: Math.round(x), y: Math.round(y), width, height: Math.round(h) };
}

/** The numbers of the lists to open, outermost first, to reach the one drawn with this glyph. */
function way(items, glyph) {
  for (const i of items) {
    if (i.type !== 'submenu') continue;
    if (i.glyph === glyph) return [i.id];
    const inside = way(i.items, glyph);
    if (inside.length) return [i.id, ...inside];
  }
  return [];
}

module.exports = { number, native, place, way };
