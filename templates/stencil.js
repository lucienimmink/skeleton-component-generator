import {
  block,
  converterOf,
  cssRules,
  defaultValueOf,
  fieldNameOf,
  isShown,
  joinBlocks,
  list,
  methodBody,
  methodComment,
  quote,
  sharedTemplates,
  toPascalCase,
} from './helpers.js';
import {
  annotationOf,
  commentOf,
  modifiersOf,
  safeType,
  signatureOf,
} from './typescript.js';

const ENTITIES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '{': '&#123;',
  '}': '&#125;',
};

/** Makes text safe to place between the tags of JSX. */
const escapeJsx = text =>
  String(text).replace(/[&<>{}]/g, character => ENTITIES[character]);

/** The decorator Event of Stencil hides the type Event of the platform. */
const withPlatformEvent = type =>
  type.replace(/(['"`]).*?\1|\bEvent\b/g, match =>
    match === 'Event' ? 'globalThis.Event' : match,
  );

const emitterOf = ({ name }) => {
  const pascal = toPascalCase(name);
  return `${pascal.charAt(0).toLowerCase()}${pascal.slice(1)}Event`;
};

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
    3,
  );
  const members = joinBlocks(
    [
      templates.attributeMembers(attributes),
      templates.fieldMembers(fields),
      templates.eventsMembers(events),
      templates.methodMembers(methods),
      `render() {\n  return (\n    <Host>\n${block(content, 3)}\n    </Host>\n  );\n}`,
    ],
    1,
  );
  const styles = templates.cssPropertiesMembers(cssProperties);
  const comment = templates.classComment(declaration);
  const imports = [
    'Component',
    ...['Event', 'Method', 'Prop', 'State'].filter(decorator =>
      members.includes(`@${decorator}(`),
    ),
    ...(members.includes('EventEmitter<') ? ['type EventEmitter'] : []),
    'h',
    'Host',
  ];

  return `import { ${imports.join(', ')} } from '@stencil/core';

${comment?.trim() ? `${block(comment)}\n` : ''}@Component({
  tag: ${quote(tagName)},
  shadow: true,
${styles ? `${block(styles, 1)}\n` : ''}})
export class ${name} {
${members}
}
`;
};

const cssPropertiesMembers = cssProperties =>
  cssProperties?.length
    ? `styles: \`\n${block(cssRules(cssProperties), 1)}\n\`,`
    : '';

const propertyOf = (field, name, options) => {
  const value = defaultValueOf(field);
  const parameters = options.length ? `{ ${options.join(', ')} }` : '';
  return `${commentOf(field)}@Prop(${parameters}) ${field.readonly ? 'readonly ' : ''}${name}${withPlatformEvent(annotationOf(field, value))} = ${value};`;
};

const attributeMembers = attributes =>
  (attributes ?? [])
    .map(attribute =>
      propertyOf({ ...attribute, readonly: false }, fieldNameOf(attribute), [
        `attribute: ${quote(attribute.name)}`,
        ...(attribute.reflects ? ['reflect: true'] : []),
      ]),
    )
    .join('\n\n');

const fieldMembers = fields =>
  (fields ?? [])
    .map(field => {
      if (isShown(field)) return propertyOf(field, field.name, []);
      const isState =
        !field.static && !field.readonly && !field.name.startsWith('#');
      const value = defaultValueOf(field);
      return `${commentOf(field)}${isState ? '@State() ' : ''}${modifiersOf(field)}${field.readonly ? 'readonly ' : ''}${field.name}${withPlatformEvent(annotationOf(field, value))} = ${value};`;
    })
    .join('\n\n');

// Stencil events bubble by default; events of the platform do not.
const eventsMembers = events =>
  (events ?? [])
    .map(
      event =>
        `${commentOf(event)}@Event({ eventName: ${quote(event.name)}, bubbles: false, composed: false })
${emitterOf(event)}!: EventEmitter<void>;`,
    )
    .join('\n\n');

/** Public methods of a Stencil component are always asynchronous. */
const methodMembers = methods =>
  (methods ?? [])
    .map(method => {
      const text = safeType(method.return?.type?.text ?? 'void', 'unknown');
      const isPublic = isShown(method);
      const type =
        isPublic && !text.startsWith('Promise<') ? `Promise<${text}>` : text;
      return `${methodComment(method)}${isPublic ? '@Method()\nasync ' : modifiersOf(method)}${method.name}(${withPlatformEvent(signatureOf(method))}): ${withPlatformEvent(type)} {
  ${methodBody(method)}
}`;
    })
    .join('\n\n');

const descriptionRenderer = description =>
  description ? `<p>${escapeJsx(description)}</p>` : '';

const cssPropertiesRenderer = cssProperties =>
  cssProperties?.length
    ? list(
        'CSS variables',
        cssProperties.map(({ name, default: value }) => {
          const color = value ? `var(${name}, ${value})` : `var(${name})`;
          return `<li>
  <span style={{ color: ${quote(color)} }}>
    current text-color: ${name} default value: ${escapeJsx(value ?? 'none')}
  </span>
</li>`;
        }),
      )
    : '';

/** JSX does not show booleans and cannot show objects. */
const valueItem = (field, name) =>
  ['String', 'Number'].includes(converterOf(field))
    ? `<li>${name} = {this.${name}}</li>`
    : `<li>${name} = {String(this.${name} ?? '')}</li>`;

const attributesRenderer = attributes =>
  attributes?.length
    ? list(
        'Attributes',
        attributes.map(attribute =>
          valueItem(attribute, fieldNameOf(attribute)),
        ),
      )
    : '';

const fieldsRenderer = fields => {
  const shown = (fields ?? []).filter(isShown);
  return shown.length
    ? list(
        'Properties',
        shown.map(field => valueItem(field, field.name)),
      )
    : '';
};

const eventsRenderer = events =>
  events?.length
    ? list(
        'Events',
        events.map(
          event => `<li>
  <button type="button" onClick={() => this.${emitterOf(event)}.emit()}>
    trigger ${escapeJsx(event.name)}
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
          const label = `${name ? `Slot ${escapeJsx(name)}` : 'Default slot'}${description ? ` (${escapeJsx(description)})` : ''}`;
          return `<li>
  ${label}:
  <slot${name ? ` name={${quote(name)}}` : ''}></slot>
</li>`;
        }),
      )
    : '';

export default {
  extension: 'tsx',
  /** Members that are generated and the lifecycle methods of Stencil. */
  reserved: new Set(
    'constructor render styles connectedCallback disconnectedCallback componentWillLoad componentDidLoad componentShouldUpdate componentWillRender componentDidRender componentWillUpdate componentDidUpdate'.split(
      ' ',
    ),
  ),
  skipReason: ({ tagName }) =>
    tagName ? undefined : 'a Stencil component needs a tag name',
  templates: {
    ...sharedTemplates,
    customElement,
    cssPropertiesMembers,
    attributeMembers,
    fieldMembers,
    methodMembers,
    eventsMembers,
    descriptionRenderer,
    cssPropertiesRenderer,
    attributesRenderer,
    fieldsRenderer,
    eventsRenderer,
    slotRenderer,
  },
};
