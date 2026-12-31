# @addasoft/skeleton-component-generator

> Create skeleton web components, with Lit, Stencil or without a library, based on given Custom Elements Manifest.

## Install

```bash
npm install @addasoft/skeleton-component-generator
```

By default the generated components are written in TypeScript with Lit decorators. `lit` is their only dependency. Compile them with `experimentalDecorators: true` and `useDefineForClassFields: false`, as [Lit advises](https://lit.dev/docs/components/decorators/).

The generator requires Node.js 22.12 or newer.

## Usage

### Specify input and output

`skeleton-component-generator --cem=[path to cem] --gen=[path to output generated files]`.

Every custom element is written to its own file, named after the class, in the output directory. The directory is created if it does not exist; existing files with the same name are overwritten.

### Choose a library

Use `--library=<name>` to choose what is generated.

| Library         | Output                                                    | Generated for                                        |
| --------------- | --------------------------------------------------------- | ---------------------------------------------------- |
| `lit` (default) | `<class name>.ts`, with Lit decorators                    | custom elements with a superclass from package `lit` |
| `stencil`       | `<class name>.tsx`, for a project with `@stencil/core`     | custom elements with a tag name                      |
| `vanilla`       | `<class name>.js`, a standard module without dependencies | all custom elements                                  |

With `stencil`, public methods are asynchronous and events are always a `CustomEvent`, because Stencil requires this. Stencil warns about event names that start with a capital letter.

For any other library, provide your own `customElement` template, as described below.

### Members

The `members` in the manifest are combined with the attributes and events, so nothing is generated twice.

- A field that belongs to an attribute completes that attribute, for example with its type, default or `reflects`. If both have a value, the attribute wins.
- Other public fields become properties without an attribute. Private and protected fields become internal state.
- Methods are generated with their parameters and comments, and a body for you to implement. A method that returns a value throws an error until you do.
- Inherited members, lifecycle methods of the library and methods that dispatch an event from the manifest are skipped.

### Specify custom templates

Added in `1.1.0`. Ability to override the template(s) that are used to generate parts of the skeleton class. Use the parameter `--templates <path>` to point to a specific directory containing the overrides.
If no override for a template is found in the given path the internal default will be used instead. Templates need to include a `render()` function that returns the output of the template. The `render()` function accepts parameters as defined in the `customElement` template. By default the parameter points to the object with the same name in CEM. So for example the `slots` template uses the `slots` object in CEM as the parameter.

#### Example

```javascript
export const render = slots => {
  return `
    ${
      slots
        ? `
          <h2>Slots</h2>
          <ul>
          ${slots
            .map(slot => {
              return `<li>Slot ${slot.name} (${slot.description}):
                  <slot name="${slot.name}"></slot>
              </li>\n`;
            })
            .join('')}
          </ul>  
      `
        : ``
    }
    `;
};
```

If you override the `customElement` template (the root template) you need to include the list of available templates. By overriding the `customElement` template you can also use different Custom Elements libraries instead of Lit, you are in full control.

#### Example

```javascript
export const render = (declaration, templates) => {
  const {
    name,
    tagName,
    description,
    cssProperties,
    attributes,
    fields,
    methods,
    events,
    slots,
  } = declaration;
  return `
import { html, css, LitElement } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';

${templates.classComment(declaration)}
@customElement('${tagName}')
export class ${name} extends LitElement {
  ${templates.cssPropertiesMembers(cssProperties)}
  ${templates.attributeMembers(attributes)}
  ${templates.fieldMembers(fields)}
  ${templates.methodMembers(methods)}
  ${templates.eventsMembers(events)}

  render() {
    return html\`
      ${templates.nameRenderer(name, tagName)}
      ${templates.descriptionRenderer(description)}
      ${templates.cssPropertiesRenderer(cssProperties)}
      ${templates.attributesRenderer(attributes)}
      ${templates.fieldsRenderer(fields)}
      ${templates.eventsRenderer(events)}
      ${templates.slotRenderer(slots)}
    \`;
  }
}
`;
};
```

The output of a custom `customElement` template is written as is, without formatting. The declaration has the `fields` and `methods` that remain after combining the members. With `--library=vanilla`, the template must define the method `#renderValues()`, which the generated setters call.

### Available templates

- customElement - base template. accepts &lt;declaration&gt; and &lt;templates&gt;
- attributeMembers - template to create the reactive properties and their defaults. accepts &lt;attributes&gt;
- attributesRenderer - template for showing the attributes. accepts &lt;attributes&gt;
- classComment - template to render comments at the top of the class. accepts &lt;declaration&gt;
- cssPropertiesMembers - template to render the CSS properties. accepts &lt;cssProperties&gt;
- cssPropertiesRenderer - template to render the CSS properties as a list. accepts &lt;cssProperties&gt;
- descriptionRenderer - template to render the description. accepts &lt;description&gt;
- eventsMembers - template to create a private method, such as `#eventFunctionGift`, that triggers the event. Override it together with `eventsRenderer`, which calls these methods. accepts &lt;events&gt;
- eventsRenderer - template to render buttons to trigger the event functions. accepts &lt;events&gt;
- fieldMembers - template to create the fields that do not belong to an attribute. accepts &lt;fields&gt;
- fieldsRenderer - template for showing the public fields. accepts &lt;fields&gt;
- methodMembers - template to create the methods. accepts &lt;methods&gt;
- nameRenderer - template to render the class name and custom element name. accepts &lt;name&gt; and &lt;tagName&gt;
- slotRenderer - template to render a slot. accepts &lt;slots&gt;

## Migrating from 1.x to 2.0.0

The command line options, the `.ts` output and the use of Lit decorators have not changed. Components that you generated with 1.x keep working; you only need the steps below if they apply to you.

### 1. Update Node.js

Version 2.0.0 requires Node.js 22.12 or newer.

### 2. Rename event methods

The methods that dispatch events are now truly private, and the event name is converted to PascalCase.

| Event           | 1.x                                   | 2.0.0                        |
| --------------- | ------------------------------------- | ---------------------------- |
| `Gift`          | `eventFunctionGift`                   | `#eventFunctionGift`         |
| `gift`          | `eventFunctiongift`                   | `#eventFunctionGift`         |
| `value-changed` | `eventFunctionvalue-changed` (broken) | `#eventFunctionValueChanged` |

This matters if you override only one of the templates `eventsMembers` and `eventsRenderer`, because they have to use the same names:

```diff
- <button @click=${this.eventFunctionGift}>
+ <button @click=${this.#eventFunctionGift}>
```

If you override both templates, you can keep your own names.

### 3. Check your custom templates

- A relative `--templates` path is now resolved from the directory in which you run the command.
- The output is no longer formatted with Prettier. Run your own formatter on the generated files if you need a specific style.
- A template file that cannot be loaded, or that has no `render()` function, now stops the generator with an error. In 1.x it was silently replaced by the default.

### 4. Check your use of `tslib`

`tslib` is no longer a peer dependency. Install it yourself if your TypeScript configuration uses `importHelpers`.

### 5. Regenerate your components (optional)

Generating again overwrites existing files with the same name, so commit your own changes first. You then get these fixes:

- CSS variables no longer refer to themselves, which made them invalid. The component reads the public variable through a private one: `--_text-color: var(--text-color, black)`. Use `var(--_text-color)` in your own styles, and keep setting `--text-color` from the outside.
- Attributes with an array type and events with a dash in their name give valid code.
- Text from the manifest is escaped.
- Properties have a type annotation where TypeScript cannot infer the type.

### Also new in 2.0.0

- `lit` is the only dependency; `commander` and `prettier` are gone.
- `--templates` works without overriding the `customElement` template.
- Manifests with modules without declarations, components without a superclass or events without a type no longer crash the generator.
- The output directory is created if it does not exist.

## Example

### CEM

```json
{
  "schemaVersion": "1.0.0",
  "readme": "",
  "modules": [
    {
      "kind": "javascript-module",
      "path": "components/hello-world.ts",
      "declarations": [
        {
          "kind": "class",
          "description": "Hello generated world! Click for a gift or a bomb",
          "name": "HelloWorld",
          "cssProperties": [
            {
              "description": "Controls the text colour",
              "name": "--text-color",
              "default": "black"
            },
            {
              "description": "Controls the background colour",
              "name": "--background-color",
              "default": "red"
            }
          ],
          "members": [
            {
              "kind": "field",
              "name": "type",
              "type": {
                "text": "string"
              },
              "default": "\"wonderful\"",
              "description": "What type is the world today?",
              "attribute": "type"
            },
            {
              "kind": "method",
              "name": "eventFunctionGift",
              "privacy": "private",
              "description": "Write function that dispatches the event Gift"
            },
            {
              "kind": "method",
              "name": "eventFunctionBomb",
              "privacy": "private",
              "description": "Write function that dispatches the event Bomb"
            }
          ],
          "events": [
            {
              "name": "Gift",
              "type": {
                "text": "Event"
              },
              "description": "gift - I'm bearing a gift"
            },
            {
              "name": "Bomb",
              "type": {
                "text": "Event"
              },
              "description": "bomb - This was a mistake..."
            }
          ],
          "attributes": [
            {
              "name": "type",
              "type": {
                "text": "string"
              },
              "default": "\"wonderful\"",
              "description": "What type is the world today?",
              "fieldName": "type"
            }
          ],
          "superclass": {
            "name": "LitElement",
            "package": "lit"
          },
          "tagName": "hello-world",
          "customElement": true
        }
      ],
      "exports": [
        {
          "kind": "js",
          "name": "HelloWorld",
          "declaration": {
            "name": "HelloWorld",
            "module": "components/hello-world.ts"
          }
        },
        {
          "kind": "custom-element-definition",
          "name": "hello-world",
          "declaration": {
            "name": "HelloWorld",
            "module": "components/hello-world.ts"
          }
        }
      ]
    }
  ]
}
```

### Generated lit element

```typescript
import { css, html, LitElement } from 'lit';
import { customElement, property } from 'lit/decorators.js';

/**
 * Hello generated world! Click for a gift or a bomb
 *
 * @cssprop [--text-color=black] - Controls the text colour
 * @cssprop [--background-color=red] - Controls the background colour
 * @fires {Event} Gift - gift - I'm bearing a gift
 * @fires {Event} Bomb - bomb - This was a mistake...
 */
@customElement('hello-world')
export class HelloWorld extends LitElement {
  static styles = css`
    :host {
      display: block;
      --_text-color: var(--text-color, black);
      --_background-color: var(--background-color, red);
    }

    h1,
    h2,
    ul {
      margin: 0;
    }
  `;

  /** What type is the world today? */
  @property({ type: String, attribute: 'type' })
  type = "wonderful";

  /** Dispatches the event Gift: gift - I'm bearing a gift */
  #eventFunctionGift() {
    this.dispatchEvent(new Event('Gift'));
  }

  /** Dispatches the event Bomb: bomb - This was a mistake... */
  #eventFunctionBomb() {
    this.dispatchEvent(new Event('Bomb'));
  }

  render() {
    return html`
      <h1>HelloWorld - &lt;hello-world&gt;&lt;/hello-world&gt;</h1>

      <p>Hello generated world! Click for a gift or a bomb</p>

      <h2>CSS variables</h2>
      <ul>
        <li>
          <span style="color: var(--text-color, black)">
            current text-color: --text-color default value: black
          </span>
        </li>
        <li>
          <span style="color: var(--background-color, red)">
            current text-color: --background-color default value: red
          </span>
        </li>
      </ul>

      <h2>Attributes</h2>
      <ul>
        <li>type = ${this.type}</li>
      </ul>

      <h2>Events</h2>
      <ul>
        <li>
          <button type="button" @click=${this.#eventFunctionGift}>
            trigger Gift
          </button>
        </li>
        <li>
          <button type="button" @click=${this.#eventFunctionBomb}>
            trigger Bomb
          </button>
        </li>
      </ul>
    `;
  }
}
```
