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
export const block = (text, level = 0) => {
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
export const joinBlocks = (parts, level) =>
  parts
    .filter(part => part?.trim())
    .map(part => block(part, level))
    .join('\n\n');

/** Makes text safe to place inside a template literal. */
const escapeLiteral = text => String(text).replace(/\\|`|\$\{/g, '\\$&');

/** Makes text safe to place inside an html`` template. */
export const escapeHtml = text =>
  escapeLiteral(
    String(text)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;'),
  );

/** Makes text safe to place on one line of a JSDoc comment. */
export const escapeComment = text =>
  String(text).replaceAll('*/', '*\\/').replace(/\s+/g, ' ').trim();

export const quote = text =>
  `'${String(text).replace(/[\\']/g, '\\$&').replaceAll('\n', '\\n')}'`;

export const toPascalCase = name =>
  name
    .split(/[^\p{L}\p{N}_$]+/u)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');

const toCamelCase = name => {
  const pascal = toPascalCase(name);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
};

export const fieldNameOf = ({ fieldName, name }) =>
  fieldName ?? toCamelCase(name);

export const eventMethodOf = ({ name }) =>
  `#eventFunction${toPascalCase(name)}`;

const cssValueOf = ({ name, default: value }) =>
  value ? `var(${name}, ${value})` : `var(${name})`;

export const typeTextOf = attribute => attribute.type?.text?.trim() || 'string';

/** Maps a type from the manifest to the constructor Lit converts with. */
export const converterOf = attribute => {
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
export const defaultValueOf = attribute => {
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

export const list = (title, items) => `
<h2>${title}</h2>
<ul>
${items.map(item => block(item, 1)).join('\n')}
</ul>
`;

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

/** The rules for the shadow root, safe to place inside a template literal. */
export const cssRules = cssProperties => {
  // A custom property that refers to itself is invalid, so the public property
  // is read through a private one. This also keeps values set by ancestors.
  return `:host {
  display: block;
${cssProperties
  .map(
    property =>
      `  --_${property.name.replace(/^--/, '')}: ${escapeLiteral(cssValueOf(property))};`,
  )
  .join('\n')}
}

h1,
h2,
ul {
  margin: 0;
}`;
};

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

const IDENTIFIER = /^[\p{ID_Start}_$][\p{ID_Continue}$]*$/u;

export const isIdentifier = name => IDENTIFIER.test(name);

/** Only public fields of the instance are shown in the component. */
export const isShown = ({ name, privacy, static: isStatic }) =>
  !isStatic &&
  !name.startsWith('#') &&
  !['private', 'protected'].includes(privacy);

/** Names of parameters, as they can be used in the signature of a method. */
export const parameterNamesOf = method =>
  (method.parameters ?? []).map(({ name }, index) => {
    const bare = String(name).replace(/^\.\.\./, '');
    return isIdentifier(bare) ? bare : `parameter${index + 1}`;
  });

const returnsNothing = method =>
  /^(void|undefined)?$/.test(method.return?.type?.text?.trim() ?? '');

/** The body of a method that is still to be written. */
export const methodBody = method =>
  returnsNothing(method)
    ? `// TODO: implement ${method.name}`
    : `throw new Error(${quote(`${method.name} is not implemented`)});`;

/** Comment for a method; types are only needed when the output is JavaScript. */
export const methodComment = (method, { types = false } = {}) => {
  const names = parameterNamesOf(method);
  const typeOf = value =>
    types ? ` {${escapeComment(value?.type?.text ?? 'unknown')}}` : '';
  const textOf = value =>
    value?.description ? ` - ${escapeComment(value.description)}` : '';
  const lines = [
    ...(method.description ? [escapeComment(method.description)] : []),
    ...(method.parameters ?? [])
      .map((parameter, index) => {
        const name = parameter.optional ? `[${names[index]}]` : names[index];
        const rest = `${typeOf(parameter)} ${name}${textOf(parameter)}`;
        return types || parameter.description ? `@param${rest}` : '';
      })
      .filter(Boolean),
    ...(!returnsNothing(method) && (types || method.return.description)
      ? [
          `@returns${typeOf(method.return)}${method.return.description ? ` ${escapeComment(method.return.description)}` : ''}`,
        ]
      : []),
  ];
  if (!lines.length) return '';
  if (lines.length === 1) return `/** ${lines[0]} */\n`;
  return `/**\n${lines.map(line => ` * ${line}`).join('\n')}\n */\n`;
};

/** Templates that are the same for every library. */
export const sharedTemplates = {
  classComment,
  eventsMembers,
  nameRenderer,
  descriptionRenderer,
  cssPropertiesRenderer,
  slotRenderer,
};
