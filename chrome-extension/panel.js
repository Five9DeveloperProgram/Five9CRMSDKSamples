const HOOK_NAMES = [
  'beforeClickToDial', 'beforeMakeCall', 'beforeMakePreviewCall', 'beforePreviewDial',
  'beforeConference', 'beforeTransfer', 'beforeRecord', 'beforeDisposition',
  'beforeObjectVisited', 'beforeSuggestedNumbers',
  'beforeSearch', 'afterSearch', 'beforeScreenPop', 'afterScreenPop',
  'beforeSaveLog', 'afterSaveLog'
];
const INTERACTION_EVENTS = [
  'callStarted', 'callAccepted', 'callRejected', 'callEnded', 'callFinished',
  'chatOffered', 'chatAccepted', 'chatRejected', 'chatTransferred', 'chatEnded', 'chatFinished',
  'emailOffered', 'emailAccepted', 'emailRejected', 'emailTransferred', 'emailFinished',
  'interactionOpened', 'objectSelected'
];
const PRESENCE_EVENTS = ['presenceChanged', 'channelsChanged', 'notReadyCodesChanged'];
const SCRIPT_TIMEOUT_MS = 5000;

// Starts the sandbox page with the custom script(s) and resolves with a small RPC handle, or null when there is
// nothing to run. Custom code never runs in this page: extension pages cannot eval, and the sandbox has no chrome.* APIs.
async function startCustomScript(cfg) {
  if (!cfg.allowCustomScript) return null;
  const codes = [];
  if (cfg.customScriptUrl) {
    try {
      const response = await fetch(cfg.customScriptUrl, { cache: 'no-cache' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      codes.push(await response.text());
    } catch (error) {
      console.warn('[five9] could not load custom script URL:', error.message);
    }
  }
  if (cfg.customScript) codes.push(cfg.customScript);
  if (!codes.length) return null;

  const sandbox = document.getElementById('sandbox');
  const post = msg => sandbox.contentWindow.postMessage(msg, '*');
  const pending = new Map();
  let nextId = 0;

  return new Promise(resolve => {
    const giveUp = setTimeout(() => {
      console.warn('[five9] custom script sandbox did not start; continuing without it.');
      resolve(null);
    }, SCRIPT_TIMEOUT_MS);

    window.addEventListener('message', event => {
      if (event.source !== sandbox.contentWindow) return;
      const msg = event.data || {};
      if (msg.type === 'ready') {
        clearTimeout(giveUp);
        resolve({
          hooks: new Set(msg.hooks),
          events: new Set(msg.events),
          emit: (name, params) => post({ type: 'event', name, params }),
          call: (name, params) => new Promise((ok, fail) => {
            const id = ++nextId;
            const timer = setTimeout(() => { pending.delete(id); fail(new Error('timed out')); }, SCRIPT_TIMEOUT_MS);
            pending.set(id, {
              ok: v => { clearTimeout(timer); ok(v); },
              fail: e => { clearTimeout(timer); fail(e); }
            });
            post({ type: 'hook', id, name, params });
          })
        });
      } else if (msg.type === 'hookResult') {
        const request = pending.get(msg.id);
        pending.delete(msg.id);
        if (request) msg.error ? request.fail(new Error(msg.error)) : request.ok(msg.result);
      } else if (msg.type === 'log') {
        console.log('[five9 custom]', ...msg.args);
      }
    });

    const init = () => post({ type: 'init', codes });
    sandbox.addEventListener('load', init, { once: true });
    sandbox.src = 'sandbox.html';
  });
}

(async function () {
  const frame = document.getElementById('adapterFrame');
  const cfg = await loadConfig();
  let url;
  try {
    url = buildAdapterUrl(cfg);
  } catch (error) {
    const el = document.getElementById('error');
    el.textContent = `Invalid Five9 adapter configuration: ${error.message}`;
    el.hidden = false;
    return;
  }

  const sdk = window.Five9 && window.Five9.CrmSdk;
  if (sdk) {
    const custom = await startCustomScript(cfg);

    sdk.applicationApi().subscribe({
      loginStateChanged: params => console.log('[five9] loginStateChanged', JSON.stringify(params)),
      // A 401 is the adapter's normal "am I signed in yet?" probe before the agent logs in.
      error: event => (event && event.errorCode === 'HTTP_401' ? console.warn : console.error)(
        '[five9] application error', JSON.stringify(event))
    });

    if (custom && custom.events.size) {
      const forward = names => names.reduce((handlers, name) => {
        handlers[name] = params => custom.emit(name, params);
        return handlers;
      }, {});
      sdk.interactionApi().subscribe(forward(INTERACTION_EVENTS));
      sdk.presenceApi().subscribe(forward(PRESENCE_EVENTS));
    }

    if (cfg.hookApi) {
      const blocked = new Set(cfg.blockedHooks);
      const codes = sdk.HookStatusCode || {};
      const respond = (name, code, message) => {
        const status = { statusCode: codes[code] !== undefined ? codes[code] : code };
        if (message) {
          status.message = message;
        }
        console.log('[five9] hook', name, code);
        return { status };
      };
      // A custom hook may return false, { proceed: false, message }, or a raw { status } hook response.
      const fromCustom = (name, result) => {
        if (result && typeof result === 'object' && result.status) return result;
        if (result === false || (result && result.proceed === false)) {
          return respond(name, 'Error', (result && result.message) || cfg.blockedHookMessage);
        }
        return respond(name, 'Proceed');
      };
      // Only one Hook API implementation can exist per adapter.
      sdk.hookApi().registerApi(HOOK_NAMES.reduce((handlers, name) => {
        handlers[name] = params => {
          // Policy-blocked hooks cannot be overridden by a script.
          if (blocked.has(name)) return Promise.resolve(respond(name, 'Error', cfg.blockedHookMessage));
          if (!custom || !custom.hooks.has(name)) return Promise.resolve(respond(name, 'Proceed'));
          // A broken script must not stop agents working, so errors and timeouts proceed.
          return custom.call(name, params).then(
            result => fromCustom(name, result),
            error => {
              console.warn(`[five9] custom ${name} failed, proceeding:`, error.message);
              return respond(name, 'Proceed');
            });
        };
        return handlers;
      }, {}));
    }
  } else {
    console.error('[five9] CRM SDK failed to load; hooks are unavailable.');
  }

  frame.src = url;
  frame.hidden = false;
})();
