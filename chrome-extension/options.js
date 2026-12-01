const FIELDS = [
  { key: 'region', type: 'select', label: 'Region', options: [['us', 'US'], ['ca', 'Canada'], ['uk', 'UK'], ['eu', 'EU']] },
  { key: 'adapterUrl', type: 'text', label: 'Adapter URL', hint: 'Filled in from the region. Edit it to use a custom URL.' },
  { key: 'idpLoginUrl', type: 'text', label: 'IdP-initiated login URL', hint: 'Sent as idpLoginUrl. Leave blank for none.' },
  { key: 'autoSsoLogin', type: 'bool', label: 'Auto SSO login', hint: 'autoSsoLogin=true. Needs an IdP login URL.' },
  { key: 'fis2RelayState', type: 'bool', label: 'FIS2 RelayState', hint: 'Wraps the IdP login URL with RelayState. Needs an IdP login URL.' },
  { key: 'hookApi', type: 'bool', label: 'Hook API', hint: 'f9hookapi=true and register hook handlers.' },
  { key: 'blockedHooks', type: 'list', label: 'Blocked hooks', hint: 'One hook name per line, for example beforeDisposition.' },
  { key: 'blockedHookMessage', type: 'text', label: 'Blocked hook message' },
  { key: 'verticalThreshold', type: 'text', label: 'Vertical layout threshold', hint: 'f9verticalthreshold. Blank disables.' },
  { key: 'anchorSide', type: 'select', label: 'Anchor side', options: [['right', 'Right'], ['left', 'Left']] },
  { key: 'windowWidth', type: 'number', label: 'Window width (px)', min: 280, max: 1200 },
  { key: 'autoOpen', type: 'bool', label: 'Open at browser startup' },
  { key: 'allowCustomScript', type: 'bool', label: 'Allow custom script', hint: 'Run the JavaScript below in an isolated sandbox. It can inspect and block hooks and react to call events.' },
  { key: 'customScriptUrl', type: 'text', label: 'Custom script URL', hint: 'HTTPS URL of a script to load each time the window opens. Saving asks Chrome for permission to fetch it.' },
  { key: 'customScript', type: 'code', label: 'Custom script', hint: 'Runs after the URL script. Example: five9.hooks.beforeDisposition = params => ({ proceed: false, message: \'Not allowed\' }); five9.on(\'callStarted\', p => five9.log(p));' }
];

(async function () {
  const form = document.getElementById('form');
  const managed = await chrome.storage.managed.get(null).catch(() => ({}));
  const cfg = await loadConfig();
  const inputs = {};

  for (const f of FIELDS) {
    const label = document.createElement('label');
    let input;
    if (f.type === 'select') {
      input = document.createElement('select');
      f.options.forEach(([v, text]) => input.add(new Option(text, v)));
    } else if (f.type === 'list' || f.type === 'code') {
      input = document.createElement('textarea');
      input.rows = f.type === 'code' ? 10 : 3;
      if (f.type === 'code') { input.spellcheck = false; input.style.fontFamily = 'ui-monospace, monospace'; }
    } else {
      input = document.createElement('input');
      input.type = f.type === 'bool' ? 'checkbox' : f.type === 'number' ? 'number' : 'text';
      if (f.type === 'number') { input.min = f.min; input.max = f.max; }
    }
    const value = f.key === 'adapterUrl' ? (cfg.adapterUrl || regionUrl(cfg.region)) : cfg[f.key];
    if (f.type === 'bool') input.checked = !!value;
    else if (f.type === 'list') input.value = (value || []).join('\n');
    else input.value = value;
    input.disabled = f.key in managed;
    inputs[f.key] = input;

    const title = document.createElement('span');
    title.textContent = f.label;
    if (input.disabled) {
      const lock = document.createElement('span');
      lock.className = 'locked';
      lock.textContent = ' (set by policy)';
      title.append(lock);
    }
    if (f.type === 'bool') {
      label.className = 'check';
      label.append(input, title);
    } else {
      label.append(title, input);
    }
    if (f.hint) {
      const hint = document.createElement('div');
      hint.className = 'hint';
      hint.textContent = f.hint;
      label.append(hint);
    }
    form.append(label);
  }

  // Region fills the URL; typing a different URL switches to "custom" and disables the region, like the testbed.
  const regionInput = inputs.region;
  const urlInput = inputs.adapterUrl;
  const syncRegion = () => {
    const match = Object.keys(REGION_ORIGINS).find(r => regionUrl(r) === urlInput.value.trim());
    if (match) regionInput.value = match;
    regionInput.disabled = 'region' in managed || 'adapterUrl' in managed || !match;
  };
  regionInput.addEventListener('change', () => { urlInput.value = regionUrl(regionInput.value); syncRegion(); });
  urlInput.addEventListener('input', syncRegion);
  syncRegion();

  const save = document.createElement('button');
  save.type = 'submit';
  save.textContent = 'Save';
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.textContent = 'Reset to defaults';
  const status = document.createElement('span');
  status.id = 'status';
  form.append(save, ' ', reset, status);

  const say = (text, error) => { status.textContent = text; status.className = error ? 'error' : ''; };

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const values = {};
    for (const f of FIELDS) {
      const input = inputs[f.key];
      if (f.key in managed) continue;
      values[f.key] = f.type === 'bool' ? input.checked
        : f.type === 'number' ? Number(input.value)
        : f.type === 'list' ? input.value.split('\n').map(s => s.trim()).filter(Boolean)
        : input.value.trim();
    }
    // A URL that is just the region's ADT page is stored as "no override".
    if ('adapterUrl' in values && values.adapterUrl === regionUrl(values.region || cfg.region)) values.adapterUrl = '';
    try {
      const next = { ...cfg, ...values };
      buildAdapterUrl(next);
      if (next.customScriptUrl && parseHttpUrl(next.customScriptUrl).protocol !== 'https:') throw new Error('The custom script URL must use HTTPS.');
      if (!(next.windowWidth >= 280 && next.windowWidth <= 1200)) throw new Error('Window width must be 280 to 1200.');
    } catch (error) {
      say(error.message, true);
      return;
    }
    if (values.customScriptUrl) {
      try {
        const origins = [new URL(values.customScriptUrl).origin + '/*'];
        if (!(await chrome.permissions.contains({ origins })) && !(await chrome.permissions.request({ origins }))) {
          say('Chrome permission to fetch the script URL was not granted.', true);
          return;
        }
      } catch (error) {
        say(error.message, true);
        return;
      }
    }
    await chrome.storage.local.set(values);
    say('Saved.');
  });

  reset.addEventListener('click', async () => {
    await chrome.storage.local.clear();
    location.reload();
  });
})();
