---
name: sign-in-and-state
description: Sign in, handle cookie banners and other things that show only sometimes, and keep the page in a known state between scans. Read it for workflows with a login, a banner, a dialog or several stages.
chats: workflow
---

# Signing in, and the state of the page

## Signing in

```json
{
  "customSteps": [{
    "id": "log-in",
    "name": "Log in",
    "inputs": [{ "name": "user", "label": "User", "required": true }],
    "actions": [
      { "type": "type", "selector": "#email", "text": "{var:user}" },
      { "type": "setPassword", "selector": "#password", "value": { "$env": "SHOP_PASSWORD" } },
      { "type": "clickByText", "labelText": "Log in", "selector": "form" },
      { "type": "waitForSelector", "selector": "#account" }
    ]
  }],
  "actions": [{ "type": "runCustomStep", "customStepId": "log-in", "argsJson": { "user": "ana@example.com" } }]
}
```

- A password is always **Set password value**, never **Type** or **Set field
  value**, which save it. Its value is `{hidden}` for the person to type, or
  `{"$env": "NAME"}` for runs nobody watches.
- Never a password as an input or a variable: its value would be saved with the
  workflow. Two users are two environment variables.
- End with a wait for something only a signed-in page has. Without it a failed
  login shows as a strange scan much later.
- Scan the login page before signing in, if it counts.

## What shows only sometimes

```json
{ "actions": [{ "type": "if", "selectorExists": "#cookie-banner", "onlyVisible": true, "actions": [
  { "type": "click", "selector": "#accept-cookies" }
] }] }
```

A banner that comes late is not there yet when the condition looks. Wait for it
first, with `optional: true` and a short `timeout`.

## A known state

- Start each part by going to its address, rather than counting on where the
  last part ended.
- What a scan needs open (a menu, a dialog, errors in a form) is opened right
  before it, and closed or left behind by navigating.
- `setViewport`, `setColorScheme` and `setLanguage` last until changed. Set them
  back to `default` when the next part expects that.
- In an app that keeps its state in memory, `refresh` is the cheapest way back.
