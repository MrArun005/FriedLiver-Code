// Evaluates an expression in a companion window over its debug port. Usage: node cdp-eval.mjs <urlPart> <expr>
const [, , part, expr] = process.argv;
const port = process.env.CDP_PORT || 9333;
const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const t = list.find((x) => x.url.includes(part));
if (!t) { console.error('no target', list.map((x) => x.url)); process.exit(2); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } }));
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) { console.log(JSON.stringify(d.result.result.value ?? d.result)); ws.close(); } };
