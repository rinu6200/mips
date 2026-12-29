# Starling Configurator Embed (Atlas Explorer)

Starling can show a single IP config inside an Atlas Explorer webview. Atlas Explorer iframes Starling by configuration id, sends an Entra access token, and the user saves with the save button in the iframe.

---

## Embed URL

```
https://<starling-host>/embed/configurator/{configurationId}
```

- `{configurationId}` is the config UUID only.
- IP Config Editor only (no PPA, DV, or Atlas Explorer tabs).
- The route does not use cookies and instead authenticates using Bearer tokens (see below).
- Optional `theme=light` or `theme=dark` sets the first paint. Map VS Code light and high-contrast light to `light`; map dark and high contrast to `dark`. Post `atlasExplorer:theme` again when the editor theme changes. The embed does not read or write `starling-theme`.
- Do **not** iframe the normal Starling studio URL (`/configurator/project/...`). That route sends `X-Frame-Options: DENY`.

---

## Auth

1. Starling posts `starling:ready-for-token` until it receives a token (every 500ms).
2. Atlas Explorer replies with an Entra **access token**:

```js
iframe.contentWindow.postMessage(
  { type: 'atlasExplorer:token', accessToken: entraAccessToken },
  event.origin //Starling iframe origin
);
```

3. Starling keeps the token in memory (not in a cookie) and sends it as `Authorization: Bearer` on configurator API calls.
4. The user's email comes from the JWT token. If there's no `email`, then `preferred_username`, then `upn` is used to to get the uer's email. That email is used to determine if a config belongs to a user or not by comparing the user's email to `authorEmail` to determine read-only vs owner access.

If the token is missing, has no email claim, or GET/PATCH API call returns 401/403, Starling posts `starling:unauthorized`.

Same-origin cookie session is only a local fallback when the embed is opened as a top-level tab. Atlas Explorer must always send `atlasExplorer:token`.

---

## Framing

These rules decide who may **embed** Starling and who may **send a token**.

| Check | What it answers | Allowed |
|---|---|---|
| CSP `frame-ancestors` on `/embed/*` | Who may iframe Starling | `'self'`, `vscode-webview:`, `vscode-file:` (plus localhost in development) |
| Token `postMessage` allowlist | Who may send `atlasExplorer:token` | Same-origin, any `vscode-webview:` origin, any `vscode-file:` origin (plus localhost in development) |

Atlas Explorer origins we expect:

- `vscode-webview://<id>` — a specific webview. The id changes each time the panel opens, so Starling allows the whole `vscode-webview:` scheme.
- `vscode-file://vscode-app` — VS Code desktop.

The rest of Starling still uses `X-Frame-Options: DENY`.

---

## Message Contract

All messages use `window.postMessage`.

### Atlas Explorer → Starling

| Type | Payload | When |
|---|---|---|
| `atlasExplorer:token` | `{ accessToken: string }` | After `starling:ready-for-token` (and if Starling asks again) |
| `atlasExplorer:theme` | `{ theme: 'light' \| 'dark' }` | With the token, and again when the VS Code theme changes |
| `atlasExplorer:get-form-context` | — | When the host needs the current form for Nova chat |

Note: There is no AE -> Starling save message. Save stays in the Starling iframe.

### Starling → Atlas Explorer

| Type | Payload | When |
|---|---|---|
| `starling:ready-for-token` | — | Iframe wants an Entra access token |
| `starling:unauthorized` | — | Bad/missing token, or 401/403 on load or save |
| `starling:ready` | `{ configId, name, readOnly }` | Config loaded and the editor is shown |
| `starling:dirty` | `{ configId }` when the config already exists | Form has unsaved changes |
| `starling:config` | `{ configId?, configData }` | Live export of the form. Posted about 300ms after the editor is shown, and again about 300ms after edits settle. This is a draft: it does not mean the configuration was saved, and it does not run validation. `configId` is omitted until the configuration exists. Identical exports are not posted again. |
| `starling:saved` | `{ configId, name? }` | PATCH succeeded, the first Save of a new embed config, or a rename. `name` is set when the configuration was renamed. |
| `starling:save-failed` | `{ message }` | Validation failed, or create/update failed |
| `starling:deleted` | `{ configId }` | The open configuration was deleted |
| `starling:form-context` | `{ configId?, formContext, formData }` | Posted when the editor is shown, including a new form. Also the reply to `atlasExplorer:get-form-context`. `configId` is omitted until the configuration has been saved. |

Treat `starling:saved` as clearing dirty forms. Starling does not post a “clean” event. A rename posts `starling:saved` for the name only. If the form still has unsaved changes, `starling:dirty` follows immediately.

`formContext` is the form schema snapshot the in-app chat sends (`formId`, `formName`, and sections with question labels, current options, visibility, and dynamic option sets). `formData` is the current answers. Starling posts both when the editor is shown. A new form uses the form defaults and omits `configId`. A saved form waits until its stored answers are loaded. Ask again when the user sends a message so dynamic options match the form at that moment. The embedded editor does not include the in-app chat panel.

#### Example Host Listener:

```js
window.addEventListener('message', (event) => {
  // Ignore messages that are not from the Starling iframe origin.
  const { type } = event.data || {};
  if (type === 'starling:ready-for-token') {
    iframe.contentWindow.postMessage(
      { type: 'atlasExplorer:token', accessToken },
      event.origin
    );
    iframe.contentWindow.postMessage(
      { type: 'atlasExplorer:theme', theme }, // 'light' or 'dark'
      event.origin
    );
  }
});
```

---

## Atlas Explorer embed flow

- Iframe `/embed/configurator/{configurationId}` (UUID only), or `/embed/configurator/new` to create a config.
- **Create New Config** is in the kebab. It opens `/embed/configurator/new` (project, optional name, form IP only). The dialog cannot be dismissed. **Create a new project** stays inside that dialog.
- After the dialog, the iframe goes to `/embed/configurator/new?projectId={projectId}&id={ipId}&name={name}`. `id` is the opaque IP id (for example `ip2401`). That editor posts `starling:dirty`, `starling:config`, `starling:save-failed`, and `starling:unauthorized` before a config id exists (`starling:dirty` and `starling:config` omit `configId`).
- The first Save posts `starling:saved` with the new `configId`, then navigates to `/embed/configurator/{configurationId}`, which posts `starling:ready`.
- Listen for `starling:ready-for-token` before sending the token. Starling retries if the listener attaches late.
- Post message `{ type: 'atlasExplorer:token', accessToken }` with a current Entra access token (not a Starling session cookie).
- Target `event.origin` from that request (the Starling origin).
- Listen for `starling:ready`, `starling:dirty`, `starling:config`, `starling:saved`, `starling:save-failed`, `starling:deleted`, `starling:form-context`, and `starling:unauthorized`.
- When the editor is shown, including `/embed/configurator/new` after an IP is chosen, Starling posts `starling:form-context`. A new form omits `configId`.
- To refresh Nova after the user edits, post `{ type: 'atlasExplorer:get-form-context' }` to the iframe (target the Starling origin). Starling replies with another `starling:form-context`.
- **Rename** is in the kebab. After the name is saved, the iframe posts `starling:saved` with `{ configId, name }`.
- **Delete** is in the kebab. After the configuration is deleted, the iframe posts `starling:deleted` with `{ configId }`, then opens `/embed/configurator/new`.
- **Save as...** is in the header next to Save (and in the kebab). After a copy is saved, the iframe navigates to `/embed/configurator/{newConfigurationId}` and posts `starling:ready` with that id.

---

## Local test (Starling)

With the Next app on port 3000, open:

```
http://localhost:3000/atlas-embed-host.html
```

Paste an Entra access token into `TOKEN` in `public/atlas-embed-host.html`. The status line shows the last `starling:` event. **Request form context** posts `atlasExplorer:get-form-context`; the log shows the `starling:form-context` reply. Serve that page from Starling (not `file://`) so CSP allows the iframe.
