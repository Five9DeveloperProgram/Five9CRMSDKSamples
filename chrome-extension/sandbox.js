// Runs admin/user supplied JavaScript. This page is declared as a manifest sandbox page, so it has an opaque origin,
// no chrome.* APIs, and a CSP that allows eval. It can only talk to panel.js through postMessage.
const hooks = {};
const listeners = {};

function show(value) {
  if (typeof value === 'string') return value;
  try { return JSON.stringify(value); } catch (e) { return String(value); }
}

const five9 = {
  // five9.hooks.beforeDisposition = async params => ({ proceed: false, message: 'Not allowed' });
  hooks,
  // five9.on('callStarted', params => { ... });
  on(name, fn) { (listeners[name] = listeners[name] || []).push(fn); },
  log(...args) { parent.postMessage({ type: 'log', args: args.map(show) }, '*'); }
};

window.addEventListener('message', async event => {
  if (event.source !== parent) return;
  const msg = event.data || {};
  if (msg.type === 'init') {
    msg.codes.forEach((code, i) => {
      try {
        new Function('five9', code)(five9);
      } catch (error) {
        five9.log(`script ${i + 1} failed:`, error.message);
      }
    });
    parent.postMessage({ type: 'ready', hooks: Object.keys(hooks), events: Object.keys(listeners) }, '*');
  } else if (msg.type === 'event') {
    (listeners[msg.name] || []).forEach(fn => {
      try { fn(msg.params); } catch (error) { five9.log(`${msg.name} handler failed:`, error.message); }
    });
  } else if (msg.type === 'hook') {
    try {
      const result = await hooks[msg.name](msg.params);
      parent.postMessage({ type: 'hookResult', id: msg.id, result: result === undefined ? null : result }, '*');
    } catch (error) {
      parent.postMessage({ type: 'hookResult', id: msg.id, error: String(error && error.message || error) }, '*');
    }
  }
});
