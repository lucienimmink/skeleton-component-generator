import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Events that can be constructed in any browser without an extra import. */
const PLATFORM_EVENTS = new Set([
  'Event',
  'CustomEvent',
  'FocusEvent',
  'InputEvent',
  'KeyboardEvent',
  'MouseEvent',
  'PointerEvent',
  'SubmitEvent',
  'ToggleEvent',
]);

const DEFAULT_VALUES = {
  String: "''",
  Number: '0',
  Boolean: 'false',
  Array: '[]',
  Object: 'null',
};

/** Removes shared indentation and surrounding blank lines, then indents. */
const block = (text, level = 0) => {
  const lines = text
    .replace(/^(\s*\n)+/, '')
    .trimEnd()
    .split('\n');
  const margin = Math.min(
    ...lines.filter(line => line.trim()).map(line => line.search(/\S/)),
  );
  return lines
    .map(line => (line.trim() ? '  '.repeat(level) + line.slice(margin) : ''))
    .join('\n');
};

/** Joins the parts that have content, separated by a blank line. */
const joinBlocks = (parts, level) =>
  parts
    .filter(part => part?.trim())
    .map(part => block(part, level))
    .join('\n\n');

/** Makes text safe to place inside a template literal. */
const escapeLiteral = text => String(text).replace(/\\|`|\$\{/g, '\\$&');

/** Makes text safe to place inside an html`` template. */
const escapeHtml = text =>
  escapeLiteral(
    String(text)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;'),
  );

/** Makes text safe to place on one line of a JSDoc comment. */
const escapeComment = text =>
  String(text).replaceAll('*/', '*\\/').replace(/\s+/g, ' ').trim();

const quote = text =>
  `'${String(text).replace(/[\\']/g, '\\$&').replaceAll('\n', '\\n')}'`;

const toPascalCase = name =>
  name
    .split(/[^\p{L}\p{N}_$]+/u)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');

const toCamelCase = name => {
  const pascal = toPascalCase(name);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
};

const fieldNameOf = ({ fieldName, name }) => fieldName ?? toCamelCase(name);

const eventMethodOf = ({ name }) => `#eventFunction${toPascalCase(name)}`;

const cssValueOf = ({ name, default: value }) =>
  value ? `var(${name}, ${value})` : `var(${name})`;

const typeTextOf = attribute => attribute.type?.text ?? 'string';

/** Maps a type from the manifest to the constructor Lit converts with. */
const converterOf = attribute => {
  const types = typeTextOf(attribute)
    .split('|')
    .map(type => type.trim())
    .filter(type => type && type !== 'undefined' && type !== 'null');
  const all = pattern => types.length > 0 && types.every(t => pattern.test(t));

  if (all(/^(string|(['"`]).*\2)$/i)) return 'String';
  if (all(/^(number|-?[\d.]+)$/i)) return 'Number';
  if (all(/^(boolean|true|false)$/i)) return 'Boolean';
  if (all(/^((readonly\s+)?.+\[\]|(Readonly)?Array(<.*>)?|\[.*\])$/)) {
    return 'Array';
  }
  return 'Object';
};

/** Returns the default from the manifest if it is a usable JS expression. */
const defaultValueOf = attribute => {
  const converter = converterOf(attribute);
  const value = attribute.default?.toString().trim();

  if (value === 'null') return value;
  if (!value || value === 'undefined') {
    return /\bundefined\b/.test(typeTextOf(attribute))
      ? 'undefined'
      : DEFAULT_VALUES[converter];
  }
  switch (converter) {
    case 'String':
      return /^(['"`]).*\1$/s.test(value) ? value : quote(value);
    case 'Number':
      return Number.isNaN(Number(value)) ? DEFAULT_VALUES.Number : value;
    case 'Boolean':
      return value === 'true' ? 'true' : 'false';
    default:
      return /^(\[|\{|new\s|['"`\d-]|true$|false$)/.test(value)
        ? value
        : DEFAULT_VALUES[converter];
  }
};

/** Type names that are available in TypeScript without an import. */
const GLOBAL_TYPES = new Set(
  'any array boolean date false map null number object readonly readonlyarray record set string true undefined unknown'.split(
    ' ',
  ),
);

const FALLBACK_TYPES = {
  String: 'string',
  Number: 'number',
  Boolean: 'boolean',
  Array: 'unknown[]',
  Object: 'unknown',
};

/**
 * Returns the type annotation of a property, or nothing if TypeScript infers
 * it. Types that would need an import are replaced by a general one.
 */
const annotationOf = (attribute, value) => {
  const fallback = FALLBACK_TYPES[converterOf(attribute)];
  const text = typeTextOf(attribute).trim();
  if (text.toLowerCase() === fallback && value !== 'null') return '';

  const names =
    text.replace(/(['"`]).*?\1/g, '').match(/[\p{L}_$][\p{L}\p{N}_$]*/gu) ?? [];
  const isGlobal =
    !/[{}\n]/.test(text) &&
    names.every(name => GLOBAL_TYPES.has(name.toLowerCase()));
  const type = isGlobal && text ? text : fallback;
  const acceptsNull = /\b(null|any|unknown)\b/.test(type);
  return `: ${type}${value === 'null' && !acceptsNull ? ' | null' : ''}`;
};

const list = (title, items) => `
<h2>${title}</h2>
<ul>
${items.map(item => block(item, 1)).join('\n')}
</ul>
`;

const customElement = (declaration, templates) => {
  const {
    description,
    name,
    tagName,
    cssProperties,
    attributes,
    events,
    slots,
  } = declaration;

  const content = joinBlocks(
    [
      templates.nameRenderer(name, tagName),
      templates.descriptionRenderer(description),
      templates.cssPropertiesRenderer(cssProperties),
      templates.attributesRenderer(attributes),
      templates.eventsRenderer(events),
      templates.slotRenderer(slots),
    ],
    3,
  );

  const members = joinBlocks(
    [
      templates.cssPropertiesMembers(cssProperties),
      templates.attributeMembers(attributes),
      templates.eventsMembers(events),
      `render() {\n  return html\`\n${block(content, 2)}\n  \`;\n}`,
    ],
    1,
  );

  const comment = templates.classComment(declaration);
  const imports = members.includes('css`')
    ? 'css, html, LitElement'
    : 'html, LitElement';
  const decorators = [
    ...(tagName ? ['customElement'] : []),
    ...(members.includes('@property(') ? ['property'] : []),
  ];

  return `${[
    `import { ${imports} } from 'lit';`,
    ...(decorators.length
      ? [`import { ${decorators.join(', ')} } from 'lit/decorators.js';`]
      : []),
    '',
    ...(comment?.trim() ? [block(comment)] : []),
    ...(tagName ? [`@customElement(${quote(tagName)})`] : []),
    `export class ${name} extends LitElement {`,
    members,
    '}',
  ].join('\n')}\n`;
};

const classComment = ({ description, slots, cssProperties, events }) => {
  const tag = (label, name, text) =>
    `@${label} ${name}${text ? ` - ${escapeComment(text)}` : ''}`;
  const tags = [
    ...(slots ?? []).map(slot => tag('slot', slot.name, slot.description)),
    ...(cssProperties ?? []).map(property =>
      tag(
        'cssprop',
        property.default
          ? `[${property.name}=${escapeComment(property.default)}]`
          : property.name,
        property.description,
      ),
    ),
    ...(events ?? []).map(event =>
      tag(
        'fires',
        `{${escapeComment(event.type?.text ?? 'CustomEvent')}} ${event.name}`,
        event.description,
      ),
    ),
  ];
  const lines = [
    ...(description ? [escapeComment(description)] : []),
    ...(description && tags.length ? [''] : []),
    ...tags,
  ];
  if (!lines.length) return '';
  return `/**\n${lines.map(line => ` * ${line}`.trimEnd()).join('\n')}\n */`;
};

const cssPropertiesMembers = cssProperties => {
  if (!cssProperties?.length) return '';
  // A custom property that refers to itself is invalid, so the public property
  // is read through a private one. This also keeps values set by ancestors.
  return `static styles = css\`
  :host {
    display: block;
${cssProperties
  .map(
    property =>
      `    --_${property.name.replace(/^--/, '')}: ${escapeLiteral(cssValueOf(property))};`,
  )
  .join('\n')}
  }

  h1,
  h2,
  ul {
    margin: 0;
  }
\`;`;
};

const attributeMembers = attributes =>
  (attributes ?? [])
    .map(attribute => {
      const { name, description } = attribute;
      const value = defaultValueOf(attribute);
      return `${description ? `/** ${escapeComment(description)} */\n` : ''}@property({ type: ${converterOf(attribute)}, attribute: ${quote(name)} })
${fieldNameOf(attribute)}${annotationOf(attribute, value)} = ${value};`;
    })
    .join('\n\n');

const eventsMembers = events =>
  (events ?? [])
    .map(event => {
      const type = event.type?.text?.replace(/<.*$/s, '').trim();
      const constructor = PLATFORM_EVENTS.has(type) ? type : 'CustomEvent';
      return `/** Dispatches the event ${escapeComment(event.name)}${event.description ? `: ${escapeComment(event.description)}` : ''} */
${eventMethodOf(event)}() {
  this.dispatchEvent(new ${constructor}(${quote(event.name)}));
}`;
    })
    .join('\n\n');

const nameRenderer = (name, tagName) =>
  tagName
    ? `<h1>${name} - &lt;${tagName}&gt;&lt;/${tagName}&gt;</h1>`
    : `<h1>${name}</h1>`;

const descriptionRenderer = description =>
  description ? `<p>${escapeHtml(description)}</p>` : '';

const cssPropertiesRenderer = cssProperties =>
  cssProperties?.length
    ? list(
        'CSS variables',
        cssProperties.map(
          property => `<li>
  <span style="color: ${escapeHtml(cssValueOf(property))}">
    current text-color: ${property.name} default value: ${escapeHtml(property.default ?? 'none')}
  </span>
</li>`,
        ),
      )
    : '';

const attributesRenderer = attributes =>
  attributes?.length
    ? list(
        'Attributes',
        attributes.map(attribute => {
          const fieldName = fieldNameOf(attribute);
          return `<li>${fieldName} = \${this.${fieldName}}</li>`;
        }),
      )
    : '';

const eventsRenderer = events =>
  events?.length
    ? list(
        'Events',
        events.map(
          event => `<li>
  <button type="button" @click=\${this.${eventMethodOf(event)}}>
    trigger ${escapeHtml(event.name)}
  </button>
</li>`,
        ),
      )
    : '';

const slotRenderer = slots =>
  slots?.length
    ? list(
        'Slots',
        slots.map(({ name, description }) => {
          const label = `${name ? `Slot ${escapeHtml(name)}` : 'Default slot'}${description ? ` (${escapeHtml(description)})` : ''}`;
          return `<li>
  ${label}:
  <slot${name ? ` name="${escapeHtml(name)}"` : ''}></slot>
</li>`;
        }),
      )
    : '';

export const defaultTemplates = Object.freeze({
  customElement,
  classComment,
  cssPropertiesMembers,
  attributeMembers,
  eventsMembers,
  nameRenderer,
  descriptionRenderer,
  cssPropertiesRenderer,
  attributesRenderer,
  eventsRenderer,
  slotRenderer,
});

const exists = path =>
  access(path).then(
    () => true,
    () => false,
  );

/**
 * Loads the templates in the given directory, relative to the working
 * directory. Templates that are not found there fall back to the default; a
 * template that is found but cannot be used is an error.
 */
export const loadTemplates = async directory => {
  if (!directory) return defaultTemplates;
  if (!(await exists(directory))) {
    throw new Error(`Templates directory not found at path ${directory}`);
  }
  const entries = await Promise.all(
    Object.entries(defaultTemplates).map(async ([name, fallback]) => {
      const path = resolve(directory, `${name}.js`);
      if (!(await exists(path))) return [name, fallback];
      const { render } = await import(pathToFileURL(path));
      if (typeof render !== 'function') {
        throw new Error(`Template ${path} does not export a render() function`);
      }
      return [name, render];
    }),
  );
  return Object.fromEntries(entries);
};

export const renderComponent = (declaration, templates = defaultTemplates) =>
  templates.customElement(declaration, templates);
