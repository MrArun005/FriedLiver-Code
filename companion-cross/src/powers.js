// The characters' powers: a short flourish drawn around the character where it stands. Shared by both apps —
// the cross-platform one runs it in the character's window, the Mac one on its stage. It only draws: it is
// given a layer to draw in and where the character is, and takes nothing else.
//
//   companionPower(kind, { layer, x, bottom, size, toward })  ->  Promise, resolved when it is over
//
// `x` is the character's left edge and `bottom` how far its feet are above the layer's bottom, in CSS px;
// `toward` is -1 or 1, the side with more room. Kinds: lightning, web, smash, beam, shield, sparkle.
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  function svg(layer, w, h) {
    const el = document.createElementNS(NS, 'svg');
    el.setAttribute('width', w);
    el.setAttribute('height', h);
    el.setAttribute('viewBox', `0 0 ${w} ${h}`);
    el.style.cssText = 'position:absolute;left:0;top:0;z-index:5;pointer-events:none;overflow:visible';
    layer.append(el);
    return el;
  }
  function shape(parent, name, attrs) {
    const el = document.createElementNS(NS, name);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    parent.append(el);
    return el;
  }
  function box(layer, css) {
    const el = document.createElement('div');
    el.style.cssText = 'position:absolute;z-index:5;pointer-events:none;' + css;
    layer.append(el);
    return el;
  }
  // A jagged line from one point to another: the same bolt is never drawn twice.
  function jagged(x1, y1, x2, y2, steps, sway) {
    const pts = [[x1, y1]];
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      pts.push([x1 + (x2 - x1) * t + (Math.random() - 0.5) * sway, y1 + (y2 - y1) * t]);
    }
    pts.push([x2, y2]);
    return pts.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ');
  }

  const POWERS = {
    // A bolt from the sky to its head, three flickers, and the corner of the screen lit for a blink.
    async lightning({ layer, W, H, cx, headY }) {
      const s = svg(layer, W, H);
      const flash = box(layer, `left:0;top:0;width:${W}px;height:${H}px;background:radial-gradient(circle 520px at ${cx}px ${headY}px,rgba(190,220,255,.55),transparent);opacity:0`);
      for (let i = 0; i < 3; i++) {
        const top = cx + (Math.random() - 0.5) * 260;
        const glow = shape(s, 'polyline', { points: jagged(top, 0, cx, headY, 9, 90), fill: 'none', stroke: '#9cc9ff', 'stroke-width': 12, 'stroke-linejoin': 'round', opacity: 0.45 });
        const bolt = shape(s, 'polyline', { points: glow.getAttribute('points'), fill: 'none', stroke: '#fff', 'stroke-width': 4, 'stroke-linejoin': 'round' });
        flash.style.opacity = 1;
        await wait(70);
        flash.style.opacity = 0.25;
        await wait(60);
        glow.remove(); bolt.remove();
        flash.style.opacity = 0;
        await wait(90);
      }
      const ring = shape(s, 'circle', { cx, cy: headY + 40, r: 10, fill: 'none', stroke: '#bfe0ff', 'stroke-width': 5 });
      ring.animate([{ r: 10, opacity: 0.9 }, { r: 120, opacity: 0 }], { duration: 420, easing: 'ease-out' });
      await wait(420);
      s.remove(); flash.remove();
    },

    // A strand shot up and across, a web opening where it lands, and the strand drawn back in.
    async web({ layer, W, H, cx, headY, toward, size }) {
      const s = svg(layer, W, H);
      s.style.filter = 'drop-shadow(0 0 1.5px rgba(0,0,0,.75))'; // white silk shows on a white window too
      const hand = [cx + toward * size * 0.3, headY + size * 0.25];
      const end = [Math.max(40, Math.min(W - 40, cx + toward * Math.min(420, W * 0.35))), Math.max(60, headY - 260)];
      const strand = shape(s, 'line', { x1: hand[0], y1: hand[1], x2: hand[0], y2: hand[1], stroke: '#fff', 'stroke-width': 3, 'stroke-linecap': 'round' });
      const T = 200, t0 = performance.now();
      await new Promise((done) => (function step(now) {
        const t = Math.min(1, (now - t0) / T);
        strand.setAttribute('x2', hand[0] + (end[0] - hand[0]) * t);
        strand.setAttribute('y2', hand[1] + (end[1] - hand[1]) * t);
        if (t < 1) requestAnimationFrame(step); else done();
      })(t0));
      const net = shape(s, 'g', { stroke: '#fff', 'stroke-width': 2, fill: 'none', 'stroke-linecap': 'round' });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        shape(net, 'line', { x1: end[0], y1: end[1], x2: end[0] + Math.cos(a) * 46, y2: end[1] + Math.sin(a) * 46 });
      }
      for (const r of [16, 31, 46]) {
        const pts = [];
        for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI * 2; pts.push(`${(end[0] + Math.cos(a) * r).toFixed(1)},${(end[1] + Math.sin(a) * r).toFixed(1)}`); }
        shape(net, 'polyline', { points: pts.join(' ') });
      }
      net.style.transformOrigin = `${end[0]}px ${end[1]}px`;
      net.animate([{ transform: 'scale(.1)', opacity: 0.4 }, { transform: 'scale(1)', opacity: 1 }], { duration: 160, easing: 'ease-out' });
      await wait(520);
      s.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' });
      await wait(260);
      s.remove();
    },

    // The ground takes it: a shockwave along the floor, cracks, and the whole stage shudders.
    async smash({ layer, W, H, cx, floorY }) {
      const s = svg(layer, W, H);
      const cracks = shape(s, 'g', { stroke: '#2b2b2b', 'stroke-width': 3, fill: 'none', 'stroke-linecap': 'round', opacity: 0.85 });
      for (const dir of [-1, 1]) for (let i = 0; i < 3; i++) {
        shape(cracks, 'polyline', { points: jagged(cx, floorY, cx + dir * (60 + i * 55 + Math.random() * 30), floorY - 6 - i * 16 - Math.random() * 14, 4, 0) });
      }
      for (const [rx, delay] of [[70, 0], [130, 90]]) {
        const wave = shape(s, 'ellipse', { cx, cy: floorY, rx: 10, ry: 4, fill: 'none', stroke: '#7ed957', 'stroke-width': 6 });
        wave.animate([{ rx: 10, ry: 4, opacity: 0.95 }, { rx: rx * 2.2, ry: rx * 0.42, opacity: 0 }], { duration: 520, delay, easing: 'ease-out', fill: 'forwards' });
      }
      const stage = layer.parentElement || layer;
      stage.animate([0, -9, 8, -6, 5, -3, 2, 0].map((y, i) => ({ transform: `translate(${i % 2 ? 4 : -4}px, ${y}px)` })).concat([{ transform: 'none' }]), { duration: 420 });
      await wait(700);
      cracks.animate([{ opacity: 0.85 }, { opacity: 0 }], { duration: 300, fill: 'forwards' });
      await wait(300);
      s.remove();
    },

    // A bright beam from its chest across the screen, with a glow where it leaves.
    async beam({ layer, W, H, cx, headY, size, toward }) {
      const y = headY + size * 0.45;
      const far = toward > 0 ? W : 0;
      const s = svg(layer, W, H);
      const glow = shape(s, 'line', { x1: cx, y1: y, x2: cx, y2: y, stroke: '#7fd8ff', 'stroke-width': 22, 'stroke-linecap': 'round', opacity: 0.4 });
      const core = shape(s, 'line', { x1: cx, y1: y, x2: cx, y2: y, stroke: '#fff', 'stroke-width': 7, 'stroke-linecap': 'round' });
      const orb = shape(s, 'circle', { cx, cy: y, r: 6, fill: '#fff' });
      orb.animate([{ r: 6 }, { r: 20 }, { r: 12 }], { duration: 300, fill: 'forwards' });
      await wait(180);
      const T = 220, t0 = performance.now();
      await new Promise((done) => (function step(now) {
        const t = Math.min(1, (now - t0) / T);
        for (const l of [glow, core]) l.setAttribute('x2', cx + (far - cx) * t);
        if (t < 1) requestAnimationFrame(step); else done();
      })(t0));
      await wait(260);
      s.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, fill: 'forwards' });
      await wait(240);
      s.remove();
    },

    // A disc thrown out in an arc, spinning, that comes back to the hand.
    async shield({ layer, cx, headY, size, toward, W }) {
      const reach = Math.min(460, W * 0.36) * toward;
      const disc = box(layer, `left:${cx - 22}px;top:${headY + size * 0.4 - 22}px;width:44px;height:44px;border-radius:50%;background:radial-gradient(circle,#fff 0 18%,#2a6fdb 19% 40%,#fff 41% 60%,#d8343a 61% 100%);box-shadow:0 2px 10px rgba(0,0,0,.35)`);
      await disc.animate([
        { transform: 'translate(0,0) rotate(0turn)' },
        { transform: `translate(${reach * 0.6}px,-150px) rotate(2turn)`, offset: 0.3 },
        { transform: `translate(${reach}px,-60px) rotate(3.2turn)`, offset: 0.5 },
        { transform: `translate(${reach * 0.5}px,-190px) rotate(4.5turn)`, offset: 0.75 },
        { transform: 'translate(0,0) rotate(6turn)' },
      ], { duration: 1150, easing: 'ease-in-out' }).finished.catch(() => {});
      disc.remove();
    },

    // For a character with no power of its own: a burst of sparks.
    async sparkle({ layer, cx, headY, size }) {
      const colors = ['#ffd84d', '#ff8a5c', '#7fd8ff', '#b79bff', '#7ed957'];
      const all = [];
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + Math.random() * 0.3, d = 70 + Math.random() * 70;
        const p = box(layer, `left:${cx - 5}px;top:${headY + size * 0.4}px;width:10px;height:10px;border-radius:2px;background:${colors[i % colors.length]}`);
        all.push(p.animate([{ transform: 'translate(0,0) rotate(0) scale(1)', opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d - 40}px) rotate(1turn) scale(.3)`, opacity: 0 }], { duration: 700 + Math.random() * 250, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' }).finished.then(() => p.remove(), () => p.remove()));
      }
      await Promise.all(all);
    },
  };

  window.COMPANION_POWERS = Object.keys(POWERS);
  window.companionPower = async function (kind, o) {
    const play = POWERS[kind] || POWERS.sparkle;
    const W = o.layer.clientWidth, H = o.layer.clientHeight;
    const floorY = H - o.bottom;
    try {
      await play({ layer: o.layer, W, H, size: o.size, toward: o.toward < 0 ? -1 : 1, cx: o.x + o.size / 2, floorY, headY: floorY - o.size });
    } catch (e) {
      console.error('power', kind, e);
    }
  };
})();
