import {
  block,
  converterOf,
  cssRules,
  defaultValueOf,
  escapeHtml,
  eventMethodOf,
  fieldNameOf,
  isShown,
  joinBlocks,
  list,
  methodBody,
  methodComment,
  quote,
  sharedTemplates,
} from './helpers.js';
import {
  annotationOf,
  commentOf,
  modifiersOf,
  safeType,
  signatureOf,
} from './typescript.js';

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
      templates.cssPropertiesMembers(cssProperties),
      templates.attributeMembers(attributes),
      templates.fieldMembers(fields),
      templates.methodMembers(methods),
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
    ...(members.includes('@state(') ? ['state'] : []),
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

const cssPropertiesMembers = cssProperties =>
  cssProperties?.length
    ? `static styles = css\`\n${block(cssRules(cssProperties), 1)}\n\`;`
    : '';

const attributeMembers = attributes =>
  (attributes ?? [])
    .map(attribute => {
      const value = defaultValueOf(attribute);
      return `${commentOf(attribute)}@property({ type: ${converterOf(attribute)}, attribute: ${quote(attribute.name)}${attribute.reflects ? ', reflect: true' : ''} })
${fieldNameOf(attribute)}${annotationOf(attribute, value)} = ${value};`;
    })
    .join('\n\n');

const decoratorOf = ({ name, privacy, readonly, static: isStatic }) => {
  if (isStatic || readonly || name.startsWith('#')) return '';
  return ['private', 'protected'].includes(privacy)
    ? '@state()\n'
    : '@property({ attribute: false })\n';
};

const fieldMembers = fields =>
  (fields ?? [])
    .map(field => {
      const value = defaultValueOf(field);
      return `${commentOf(field)}${decoratorOf(field)}${modifiersOf(field)}${field.readonly ? 'readonly ' : ''}${field.name}${annotationOf(field, value)} = ${value};`;
    })
    .join('\n\n');

const methodMembers = methods =>
  (methods ?? [])
    .map(
      method =>
        `${methodComment(method)}${modifiersOf(method)}${method.name}(${signatureOf(method)}): ${safeType(method.return?.type?.text ?? 'void', 'unknown')} {
  ${methodBody(method)}
}`,
    )
    .join('\n\n');

const valuesList = (title, names) =>
  names.length
    ? list(
        title,
        names.map(name => `<li>${name} = \${this.${name}}</li>`),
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
  <button type="button" @click=\${this.${eventMethodOf(event)}}>
    trigger ${escapeHtml(event.name)}
  </button>
</li>`,
        ),
      )
    : '';

/** Members of LitElement that are generated or that need a call to super. */
const reserved = new Set(
  'constructor render styles properties observedAttributes elementProperties elementStyles shadowRootOptions finalized connectedCallback disconnectedCallback attributeChangedCallback adoptedCallback createRenderRoot requestUpdate performUpdate scheduleUpdate shouldUpdate willUpdate update firstUpdated updated getUpdateComplete updateComplete hasUpdated isUpdatePending renderRoot renderOptions shadowRoot'.split(
    ' ',
  ),
);

export default {
  extension: 'ts',
  reserved,
  // Only components that already use Lit, as the manifest describes them.
  skipReason: ({ superclass }) =>
    superclass?.package === 'lit' ? undefined : 'it is not based on lit',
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
