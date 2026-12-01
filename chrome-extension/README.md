# Five9 Agent Desktop Toolkit Docked Window (Chrome extension)

Sample extension that opens the Five9 adapter (`adt.main.html`) in its own popup window docked beside the Chrome window it was opened from. It is configured with enterprise policy (`chrome.storage.managed`), and it registers the Five9 CRM SDK Hook API the same way `embedded-sample-2026.html` does. Like the rest of this repo it is a sample, not a supported Five9 product.

## Try it unpacked

1. Open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select this folder.
2. Click the toolbar button to open the docked window; click it again to close it.

Without a policy the defaults apply (US ADT, Hook API on, docked right, 400 px). Open the extension's **Options** page (right-click the toolbar button) to edit the settings by hand; they are saved to `chrome.storage.local` and take effect the next time the adapter window opens. Settings enforced by policy appear locked and always win over local values.

## How docking works

Chrome popup windows cannot stay on top of another window, so overlaying would hide behind the parent whenever it gains focus. The extension therefore **narrows the parent window** by the panel width and places the panel in the freed space. It then keeps the pair together: moving or resizing the parent moves the panel, minimizing or restoring one does the same to the other, closing either closes the pair (the parent gets its width back), and maximizing the parent re-docks it side by side.

## Policy settings

| Key | Type | Default | Notes |
| --- | --- | --- | --- |
| `region` | `us` / `ca` / `uk` / `eu` | `us` | Picks the regional `adt.main.html` (`app.five9.com`, `app.ca.five9.com`, `app.five9.eu`, `app.eu.five9.com`). |
| `adapterUrl` | string | none | Optional full URL that replaces the region-derived one. The options page fills it from the region and lets users edit it. Fusion (`/home/oidc_client/`) URLs are used as-is. |
| `idpLoginUrl` | string | none | Sent as `idpLoginUrl`. |
| `autoSsoLogin` | boolean | false | Needs `idpLoginUrl`. |
| `fis2RelayState` | boolean | false | Needs `idpLoginUrl`; wraps it with `RelayState` (adapter URL plus `f9idplogin=true`). |
| `hookApi` | boolean | true | Adds `f9hookapi=true` and registers all hooks. |
| `blockedHooks` | string list | none | Hook names rejected with `blockedHookMessage`; the rest return `Proceed`. |
| `blockedHookMessage` | string | generic | Shown to the adapter on rejection. |
| `verticalThreshold` | string | `300px` | `f9verticalthreshold`; empty disables. |
| `anchorSide` | `right` / `left` | `right` | |
| `windowWidth` | integer | 400 | 280 to 1200. |
| `allowCustomScript` | boolean | true | Set to `false` to disable custom JavaScript entirely, including anything entered on the options page. |
| `customScriptUrl` | string | none | HTTPS URL of a script run in the sandbox. |
| `customScript` | string | none | Inline JavaScript, run after the URL script. |
| `autoOpen` | boolean | false | Opens at browser startup only, so several windows never open competing adapter sessions. |

## Custom JavaScript

Set `customScriptUrl`, `customScript`, or both (policy or the options page). Chrome's extension rules do not allow `eval` or remote scripts in extension pages, so the code runs in an isolated sandbox page with no `chrome.*` APIs and talks to the panel only through messages. The script receives a `five9` object:

```js
// Return false, { proceed: false, message }, or a raw { status } hook response. Anything else proceeds.
five9.hooks.beforeDisposition = params => ({ proceed: false, message: 'Dispositions are disabled.' });
five9.hooks.beforeClickToDial = async params => { five9.log(params); };

// Interaction events (callStarted, callEnded, ...) and presence events (presenceChanged, ...).
five9.on('callStarted', params => five9.log('call', params));
```

- Hooks listed in `blockedHooks` are rejected before the script is consulted. A script hook that throws or takes over 5 seconds proceeds, so a broken script cannot stop agents working.
- A script can read everything the SDK passes to hooks and events, which includes call and contact data. Treat a script URL like any code you deploy to agents, serve it over HTTPS from a location you control, and use `allowCustomScript: false` where it is not wanted.
- The panel fetches the URL. Saving it on the options page asks Chrome for access to that origin. Under force-installed policy nobody can approve that prompt, so serve the file with `Access-Control-Allow-Origin` instead.
- The script runs once when the window opens; reopen the window to pick up changes.

Examples: [Windows registry](policy/windows-gpo.example.reg) and [JSON for Linux/macOS or Chrome Browser Cloud Management](policy/managed-policy.example.json). With Group Policy, import the `.reg` values through a Registry preference item or ADMX. Chrome reads them at `HKLM\SOFTWARE\Policies\Google\Chrome\3rdparty\extensions\<extension id>\policy`.

## Deployment notes

- **Extension ID:** policy is keyed by extension ID. Unpacked IDs change per machine, so for a stable ID add a `"key"` to `manifest.json` (or package and sign the extension) before writing policy.
- **Force-install** with `ExtensionInstallForcelist` (see examples).
- **SDK copy:** Chrome's MV3 CSP blocks the CDN script, so `vendor/five9.crm.sdk.js` is a bundled copy of Five9's stable SDK (v1.0.0). Refresh it from `https://cdn.prod.us.five9.net/stable/crm-sdk-lib/five9.crm.sdk.js` when Five9 publishes a new version.
- **Not verified in a live agent session:** the adapter runs as a third-party iframe inside the extension page. Check sign-in (cookies), microphone access and softphone audio in your environment. If Chrome prompts for the microphone every time, pre-grant it with the `AudioCaptureAllowedUrls` policy for `chrome-extension://<extension id>/`. If your IdP is outside `*.five9.com`/`*.five9.eu`, add its origin to `host_permissions`.
