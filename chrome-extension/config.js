// Shared by the service worker and the panel page. Managed (policy) values win over chrome.storage.local,
// which exists only so the extension can be tried out unpacked without deploying a policy.
const DEFAULTS = {
  region: 'us',
  adapterUrl: '',
  idpLoginUrl: '',
  autoSsoLogin: false,
  fis2RelayState: false,
  hookApi: true,
  blockedHooks: [],
  blockedHookMessage: 'Blocked by organization policy.',
  verticalThreshold: '300px',
  anchorSide: 'right',
  windowWidth: 400,
  autoOpen: false,
  allowCustomScript: true,
  customScriptUrl: '',
  customScript: ''
};

const REGION_ORIGINS = {
  us: 'https://app.five9.com',
  ca: 'https://app.ca.five9.com',
  uk: 'https://app.five9.eu',
  eu: 'https://app.eu.five9.com'
};
const ADT_PATH = '/clients/integrations/adt.main.html';

function regionUrl(region) {
  return new URL(ADT_PATH, REGION_ORIGINS[region]).href;
}

async function loadConfig() {
  const [local, managed] = await Promise.all([
    chrome.storage.local.get(null).catch(() => ({})),
    chrome.storage.managed.get(null).catch(() => ({}))
  ]);
  return { ...DEFAULTS, ...local, ...managed };
}

function parseHttpUrl(value) {
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Use an absolute HTTP or HTTPS URL without embedded credentials.');
  }
  return url;
}

// Mirrors buildAdapterUrl / buildSsoLoginUrl in embedded-sample-2026.html.
function buildAdapterUrl(cfg) {
  const origin = REGION_ORIGINS[cfg.region];
  if (!cfg.adapterUrl && !origin) {
    throw new Error(`Unknown region "${cfg.region}".`);
  }
  const url = parseHttpUrl(cfg.adapterUrl || new URL(ADT_PATH, origin).href);
  // Five9 Fusion (OIDC) URLs are used as-is.
  if (url.pathname.startsWith('/home/oidc_client/')) {
    return url.href;
  }
  ['f9crmapi', 'f9hookapi', 'f9verticalthreshold', 'idpLoginUrl', 'autoSsoLogin'].forEach(n => url.searchParams.delete(n));
  if (cfg.hookApi) {
    url.searchParams.set('f9hookapi', 'true');
  }
  if (cfg.verticalThreshold) {
    url.searchParams.set('f9verticalthreshold', cfg.verticalThreshold);
  }
  const idp = (cfg.idpLoginUrl || '').trim();
  if (idp) {
    const login = parseHttpUrl(idp);
    if (cfg.fis2RelayState) {
      const relay = new URL(url.href);
      ['f9crmapi', 'f9hookapi', 'f9verticalthreshold'].forEach(n => relay.searchParams.delete(n));
      relay.searchParams.set('f9idplogin', 'true');
      login.searchParams.set('RelayState', relay.href);
    }
    url.searchParams.set('idpLoginUrl', login.href);
    if (cfg.autoSsoLogin) {
      url.searchParams.set('autoSsoLogin', 'true');
    }
  }
  return url.href;
}
