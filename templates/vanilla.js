import {
  block,
  converterOf,
  cssRules,
  defaultValueOf,
  escapeComment,
  escapeHtml,
  eventMethodOf,
  fieldNameOf,
  isShown,
  joinBlocks,
  list,
  methodBody,
  methodComment,
  parameterNamesOf,
  quote,
  sharedTemplates,
  typeTextOf,
} from './helpers.js';

const customElement = (declaration, templates) => {
  const {
    description,
    name,
    tagName,
    cssProperties,
    attributes,
    events,
    slots,
    fields,
    methods,
  } = declaration;

  const content = joinBlocks(
    [
      templates.nameRenderer(name, tagName),
      templates.descriptionRenderer(description),
      templates.cssPropertiesRenderer(cssProperties),
      templates.attributesRenderer(attributes),
      templates.fieldsRenderer(fields),
      templates.eventsRenderer(events),
      templates.slotRenderer(slots),
    ],
    1,
  );
  const styles = templates.cssPropertiesMembers(cssProperties);
  const accessors = joinBlocks(
    [templates.attributeMembers(attributes), templates.fieldMembers(fields)],
    0,
  );
  const hasValues =
    accessors.includes('this.#renderValues()') ||
    content.includes('data-value=');

  const constructor = `constructor() {
  super();
  this.attachShadow({ mode: 'open' });
${styles ? '  this.shadowRoot.adoptedStyleSheets = [this.constructor.styles];\n' : ''}  this.shadowRoot.innerHTML = \`
${block(content, 2)}
  \`;
${(events ?? [])
  .map(
    event => `  this.shadowRoot
    .querySelector(${quote(`[data-event=${JSON.stringify(event.name)}]`)})
    ?.addEventListener('click', () => this.${eventMethodOf(event)}());\n`,
  )
  .join('')}${hasValues ? '  this.#renderValues();\n' : ''}}`;

  const renderValues = `/** Shows the current values in the elements that refer to them. */
#renderValues() {
  for (const element of this.shadowRoot.querySelectorAll('[data-value]')) {
    element.textContent = this[element.dataset.value] ?? '';
  }
}`;

  const members = joinBlocks(
    [
      styles,
      accessors,
      constructor,
      templates.methodMembers(methods),
      templates.eventsMembers(events),
      hasValues ? renderValues : '',
    ],
    1,
  );
  const comment = templates.classComment(declaration);

  return `${comment?.trim() ? `${block(comment)}\n` : ''}export class ${name} extends HTMLElement {
${members}
}
${tagName ? `\ncustomElements.define(${quote(tagName)}, ${name});\n` : ''}`;
};

const cssPropertiesMembers = cssProperties =>
  cssProperties?.length
    ? `static styles = new CSSStyleSheet();

static {
  this.styles.replaceSync(\`
${block(cssRules(cssProperties), 2)}
  \`);
}`
    : '';

const typeComment = field =>
  `/** @type {${escapeComment(typeTextOf(field))}}${field.description ? ` ${escapeComment(field.description)}` : ''} */`;

/** Writes a value back to its attribute; objects have no useful attribute. */
const reflectionOf = attribute => {
  const name = quote(attribute.name);
  switch (converterOf(attribute)) {
    case 'Boolean':
      return `  this.toggleAttribute(${name}, Boolean(value));\n`;
    case 'String':
    case 'Number':
      return `  if (value === null || value === undefined) this.removeAttribute(${name});
  else this.setAttribute(${name}, value);\n`;
    default:
      return '';
  }
};

const accessorOf = (field, name) => `#${name} = ${defaultValueOf(field)};

${typeComment(field)}
get ${name}() {
  return this.#${name};
}${
  field.readonly
    ? ''
    : `

set ${name}(value) {
  if (Object.is(value, this.#${name})) return;
  this.#${name} = value;
${field.reflects ? reflectionOf(field) : ''}  this.#renderValues();
}`
}`;

const CONVERSIONS = {
  String: 'value',
  Number: 'value === null ? null : Number(value)',
  Boolean: 'value !== null',
  Array: 'JSON.parse(value)',
  Object: 'JSON.parse(value)',
};

const attributeMembers = attributes => {
  if (!attributes?.length) return '';
  const cases = attributes.map(
    attribute => `    case ${quote(attribute.name)}:
      this.${fieldNameOf(attribute)} = ${CONVERSIONS[converterOf(attribute)]};
      break;`,
  );
  return `static observedAttributes = [${attributes.map(({ name }) => quote(name)).join(', ')}];

${attributes
  .map(attribute =>
    accessorOf({ ...attribute, readonly: false }, fieldNameOf(attribute)),
  )
  .join('\n\n')}

attributeChangedCallback(name, _previous, value) {
  switch (name) {
${cases.join('\n')}
  }
}`;
};

const fieldMembers = fields =>
  (fields ?? [])
    .map(field =>
      isShown(field)
        ? accessorOf(field, field.name)
        : `${typeComment(field)}
${field.static ? 'static ' : ''}${field.name} = ${defaultValueOf(field)};`,
    )
    .join('\n\n');

const methodMembers = methods =>
  (methods ?? [])
    .map(method => {
      const names = parameterNamesOf(method);
      const parameters = (method.parameters ?? []).map(
        ({ rest }, index) => `${rest ? '...' : ''}${names[index]}`,
      );
      return `${methodComment(method, { types: true })}${method.static ? 'static ' : ''}${method.name}(${parameters.join(', ')}) {
  ${methodBody(method)}
}`;
    })
    .join('\n\n');

const valuesList = (title, names) =>
  names.length
    ? list(
        title,
        names.map(
          name => `<li>${name} = <span data-value="${name}"></span></li>`,
        ),
      )
    : '';

const attributesRenderer = attributes =>
  valuesList('Attributes', (attributes ?? []).map(fieldNameOf));

const fieldsRenderer = fields =>
  valuesList(
    'Properties',
    (fields ?? []).filter(isShown).map(field => field.name),
  );

const eventsRenderer = events =>
  events?.length
    ? list(
        'Events',
        events.map(
          event => `<li>
  <button type="button" data-event="${escapeHtml(event.name)}">
    trigger ${escapeHtml(event.name)}
  </button>
</li>`,
        ),
      )
    : '';

export default {
  extension: 'js',
  /** Members that are generated. */
  reserved: new Set([
    'constructor',
    'attributeChangedCallback',
    'observedAttributes',
    'shadowRoot',
    'styles',
  ]),
  skipReason: () => undefined,
  templates: {
    ...sharedTemplates,
    customElement,
    cssPropertiesMembers,
    attributeMembers,
    fieldMembers,
    methodMembers,
    attributesRenderer,
    fieldsRenderer,
    eventsRenderer,
  },
};
