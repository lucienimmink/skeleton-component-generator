import {
  converterOf,
  escapeComment,
  parameterNamesOf,
  typeTextOf,
} from './helpers.js';

/** Types that TypeScript knows without an import. */
const GLOBAL_TYPES = new Set(
  'any bigint boolean false never null number object readonly string symbol true undefined unknown void Boolean Date Element Event CustomEvent HTMLElement Node Number Object String URL'.split(
    ' ',
  ),
);

/** Types that TypeScript only accepts with type arguments. */
const GENERIC_TYPES = new Set(
  'Array Map Promise ReadonlyArray Record Set'.split(' '),
);

const FALLBACK_TYPES = {
  String: 'string',
  Number: 'number',
  Boolean: 'boolean',
  Array: 'unknown[]',
  Object: 'unknown',
};

/** Returns the type, or the fallback if it would need an import. */
export const safeType = (text, fallback) => {
  const type = text?.trim();
  if (!type || /[{}\n]|=>/.test(type)) return fallback;
  const bare = type.replace(/(['"`]).*?\1/g, '');
  const names = bare.matchAll(/([\p{L}_$][\p{L}\p{N}_$]*)(\s*<)?/gu);
  return [...names].every(([, name, generic]) =>
    (generic ? GENERIC_TYPES : GLOBAL_TYPES).has(name),
  )
    ? type
    : fallback;
};

/** Returns the type annotation, or nothing if TypeScript infers the type. */
export const annotationOf = (field, value) => {
  const fallback = FALLBACK_TYPES[converterOf(field)];
  const text = typeTextOf(field);
  if (
    text.toLowerCase() === fallback &&
    !['null', 'undefined'].includes(value)
  ) {
    return text === 'unknown' ? ': unknown' : '';
  }
  const type = safeType(text, fallback);
  const accepts = name => new RegExp(`\\b(${name}|any|unknown)\\b`).test(type);
  const missing = ['null', 'undefined'].includes(value) && !accepts(value);
  return `: ${type}${missing ? ` | ${value}` : ''}`;
};

export const commentOf = ({ description }) =>
  description ? `/** ${escapeComment(description)} */\n` : '';

/** TypeScript has no private or protected keyword for names with a #. */
export const modifiersOf = ({ name, privacy, static: isStatic }) =>
  [
    ...(!name.startsWith('#') && ['private', 'protected'].includes(privacy)
      ? [`${privacy} `]
      : []),
    ...(isStatic ? ['static '] : []),
  ].join('');

export const signatureOf = method => {
  const parameters = method.parameters ?? [];
  const names = parameterNamesOf(method);
  const isOptional = ({ optional, default: value, rest }) =>
    optional || rest || value !== undefined;
  return parameters
    .map((parameter, index) => {
      const { type, rest } = parameter;
      if (rest) {
        const text = safeType(type?.text, 'unknown[]');
        return `...${names[index]}: ${/(\[\]|^Array<.*>)$/.test(text) ? text : 'unknown[]'}`;
      }
      // TypeScript requires optional parameters to come last.
      const mark = parameters.slice(index).every(isOptional) ? '?' : '';
      return `${names[index]}${mark}: ${safeType(type?.text, 'unknown')}`;
    })
    .join(', ');
};
