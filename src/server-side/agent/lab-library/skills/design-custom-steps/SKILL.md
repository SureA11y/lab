---
name: design-custom-steps
description: Design custom steps with inputs, defaults, places for steps, and custom steps that call others. Read it before adding or changing a custom step, unless the change is only a value.
chats: workflow
---

# Designing custom steps

## Before adding one

1. Look at the ones there are. If one does it but for a value, give it an input
   with a default, so the calls it already has stay as they are.
2. If one does it but for a few steps in the middle, give it a place (`slots`).
3. Add one only when neither fits.

Steps used once, with nothing to vary, are a Group.

## Where to cut

A custom step does one thing you can name with a verb: "Open a menu section",
"Scan at a size". If the name needs "and", it is two, or one that calls another.

Work from the inside out. The inner one knows how to do it once; the outer one
knows for which values. In "scan each section at each size":

- `scan-at-size` sets the size and scans. It knows nothing of menus.
- `scan-menu-section` opens a section and calls `scan-at-size` for each size.
- The workflow repeats over the sections.

Two levels are usually enough. With three, see whether the middle one only
passes its inputs on: then it is not needed.

## Inputs

- One for each thing that changes between calls, and none for what does not.
- Named for what it is, not for where it goes: `menuButton`, not `selector1`.
- `required: true` when the custom step cannot work without it. Otherwise a
  `default`, so that an input left out is never an empty selector.
- `label` is what a person reads in the call.
- Do not make an input of a value the custom step can read from the page.

An input and a variable may share a name: inside, the input is the one read.

## Calling another, and passing values down

Inside a custom step, `argsJson` can use its inputs and the loop around the
call. Values from a Repeat's dataset are `{var:item.name}`:

```json
{
  "customSteps": [
    {
      "id": "scan-at-size",
      "name": "Scan at a size",
      "inputs": [
        { "name": "size", "label": "Viewport preset", "required": true },
        { "name": "view", "label": "Name of the view", "required": true }
      ],
      "actions": [
        { "type": "setViewport", "preset": "{var:size}" },
        { "type": "a11yScan", "label": "{var:view}", "scanTags": ["{var:size}"] }
      ]
    },
    {
      "id": "scan-menu-section",
      "name": "Scan a menu section",
      "inputs": [
        { "name": "section", "label": "Name of the section", "required": true },
        { "name": "menuButton", "label": "Button that opens the menu", "default": "#menu" }
      ],
      "actions": [
        { "type": "click", "selector": "{var:menuButton}" },
        { "type": "clickByText", "labelText": "{var:section}", "selector": "nav" },
        {
          "type": "repeat",
          "itemsText": "desktop-lg\nmobile",
          "actions": [
            { "type": "runCustomStep", "customStepId": "scan-at-size", "argsJson": { "size": "{var:value}", "view": "{var:section}" } }
          ]
        }
      ]
    }
  ],
  "actions": [
    {
      "type": "repeat",
      "itemsText": "Account\nCart\nHelp",
      "actions": [
        { "type": "runCustomStep", "customStepId": "scan-menu-section", "argsJson": { "section": "{var:value}" } }
      ]
    }
  ]
}
```

## Places for the call's steps

Declare the place in `slots`, put a `slot` step where it runs, and give the
steps in the call as `slotSteps`:

```json
{
  "customSteps": [
    {
      "id": "log-in",
      "name": "Log in",
      "inputs": [{ "name": "user", "label": "User", "required": true }],
      "slots": [{ "name": "afterSignIn", "label": "After signing in" }],
      "actions": [
        { "type": "type", "selector": "#user", "text": "{var:user}" },
        { "type": "click", "selector": "#sign-in" },
        { "type": "slot", "slot": "afterSignIn" },
        { "type": "waitForSelector", "selector": "main h1" }
      ]
    }
  ],
  "actions": [
    {
      "type": "runCustomStep", "customStepId": "log-in", "argsJson": { "user": "ana" },
      "slots": [{ "type": "slotSteps", "slot": "afterSignIn", "actions": [{ "type": "click", "selector": "#trust-device" }] }]
    }
  ]
}
```

## Giving a value back

A custom step that reads something its caller needs sets a variable, outside any
Group, Condition or loop, and the call lists it in `exportVars`:

```json
{
  "customSteps": [
    { "id": "count-results", "name": "Count the results", "actions": [{ "type": "getCount", "selector": ".result", "var": "results" }] }
  ],
  "actions": [
    { "type": "runCustomStep", "customStepId": "count-results", "exportVars": ["results"] },
    { "type": "if", "var": "results", "equals": "0", "actions": [{ "type": "a11yScan", "label": "No results" }], "elseActions": [{ "type": "a11yScan", "label": "{var:results} results" }] }
  ]
}
```

## Changing one that is in use

- A new input gets a default, or every call gets the value in the same
  proposal.
- A renamed input changes in the custom step's steps and in every call.
- Say which calls are touched.
