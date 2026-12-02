# Building `idpLoginUrl` for Okta

The Five9 adapter accepts an `idpLoginUrl` parameter that tells it where to send the agent to sign in with your identity provider. To land the agent back on the adapter page after sign-in, the URL also needs a `RelayState`. Okta drops `RelayState` on its dashboard links, so use the SAML sign-on endpoint instead.

> This is sample guidance, not an official Five9 resource. It was verified against an Okta Integrator tenant with a SAML 2.0 app that has Five9 as the service provider. Test it in your own tenant.

## Do not use the App Embed Link

The **App Embed Link** on the app's General tab looks like this:

```
https://<org>.okta.com/home/<appName>/<appInstanceId>/<linkId>
```

This is a dashboard launcher. Okta redirects it internally and discards query parameters, so a `RelayState` you append never reaches the SAML response. Five9 then falls back to the default unified portal.

## Use the app's Sign on URL

1. In the Okta Admin Console, open the Five9 SAML app.
2. Go to **Sign On** and find **More details** (or **View SAML setup instructions**).
3. Copy the **Sign on URL**. It looks like this:

   ```
   https://<org>.okta.com/app/<appName>/<appKey>/sso/saml
   ```

   The ID in this URL is not the same as the app instance ID in the embed link. Copy the Sign on URL as Okta shows it rather than rebuilding it from the embed link. (In the tenants we tested the IDs began with `0oa` for the instance and `exk` for the Sign on URL, but do not rely on those prefixes.)

Requests to this URL without a `SAMLRequest` are treated as IdP-initiated, and Okta passes `RelayState` through to the service provider.

## Build the URL

1. Start with the Sign on URL and append the RelayState, URL-encoded:

   ```
   https://<org>.okta.com/app/<appName>/<appKey>/sso/saml?RelayState=<encoded adapter URL>
   ```

   The adapter URL is the page you want agents to land on, for example:

   ```
   https://app.five9.com/clients/integrations/adt.main.html?f9idplogin=true
   ```

   Encoded, that is `https%3A%2F%2Fapp.five9.com%2Fclients%2Fintegrations%2Fadt.main.html%3Ff9idplogin%3Dtrue`.

2. URL-encode that whole value again and use it as `idpLoginUrl`. The RelayState inside it is therefore encoded twice.

Example result:

```
https://app.five9.com/clients/integrations/adt.main.html?f9crmapi=true&f9hookapi=true&idpLoginUrl=https%3A%2F%2Fexample.okta.com%2Fapp%2Fexample_five9_1%2Fexk1abc234defGHI5j6k7%2Fsso%2Fsaml%3FRelayState%3Dhttps%253A%252F%252Fapp.five9.com%252Fclients%252Fintegrations%252Fadt.main.html%253Ff9idplogin%253Dtrue
```

## Tips and troubleshooting

- **Keep RelayState short.** The SAML specification limits it to 80 bytes. Use only the adapter URL plus `f9idplogin=true`, and leave other adapter parameters out of it.
- **Default RelayState.** The Okta app's SAML settings include a **Default RelayState** field. Setting it to the adapter URL is a fallback for any login that arrives without a RelayState. It applies to every login through that app.
- **The app must be assigned** to the user, or Okta shows an error instead of posting the assertion.
- **Ignore `LoginToRp`.** The adapter page appends an AD FS style `LoginToRp` parameter to the URL. Okta ignores it.
- **Check with a SAML tracer.** Open the browser extension, run the sign-in, and look at the POST to Five9's ACS URL (`auth.five9.com/sso/saml2/...`). If its `RelayState` is empty, Okta dropped it, usually because the URL came from the embed link.
- **Microsoft Entra** passes RelayState through its own sign-in URL without this extra step.
