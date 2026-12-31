import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  eventMethodOf,
  fieldNameOf,
  isIdentifier,
} from './templates/helpers.js';
import lit from './templates/lit.js';
import stencil from './templates/stencil.js';
import vanilla from './templates/vanilla.js';

export const libraries = { lit, stencil, vanilla };

const exists = path =>
  access(path).then(
    () => true,
    () => false,
  );

/**
 * Loads the templates in the given directory, relative to the working
 * directory. Templates that are not found there fall back to those of the
 * library; a template that is found but cannot be used is an error.
 */
export const loadTemplates = async (directory, library = lit) => {
  if (!directory) return library.templates;
  if (!(await exists(directory))) {
    throw new Error(`Templates directory not found at path ${directory}`);
  }
  const entries = await Promise.all(
    Object.entries(library.templates).map(async ([name, fallback]) => {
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

const withoutUndefined = object =>
  Object.fromEntries(
    Object.entries(object).filter(([, value]) => value !== undefined),
  );

/**
 * Divides the members of a declaration into attributes, fields and methods, so
 * that every member is generated once. A field that belongs to an attribute
 * completes that attribute.
 */
export const combineMembers = (declaration, { reserved }) => {
  const members = declaration.members ?? [];
  const fields = members.filter(({ kind }) => kind === 'field');
  const usedFields = new Set();

  const complete = attribute => {
    const field = fields.find(
      ({ name, attribute: attributeName, static: isStatic }) =>
        !isStatic &&
        (attributeName === attribute.name || name === fieldNameOf(attribute)),
    );
    if (!field) return attribute;
    usedFields.add(field);
    const { name, type, default: value, description, reflects } = field;
    return {
      ...withoutUndefined({ type, default: value, description, reflects }),
      ...withoutUndefined({ fieldName: name, ...attribute }),
    };
  };

  const attributes = (declaration.attributes ?? []).map(complete);
  for (const field of fields) {
    if (typeof field.attribute !== 'string' || usedFields.has(field)) continue;
    if (field.inheritedFrom || field.static) continue;
    attributes.push(complete({ name: field.attribute, fieldName: field.name }));
  }

  // Methods that dispatch an event are generated from the events.
  const eventMethods = (declaration.events ?? []).flatMap(event => [
    eventMethodOf(event),
    eventMethodOf(event).slice(1),
    `eventFunction${event.name}`,
  ]);
  const taken = new Set([...attributes.map(fieldNameOf), ...eventMethods]);
  const publicNames = new Set([
    ...taken,
    ...members.map(({ name }) => name).filter(name => !name.startsWith('#')),
  ]);

  // The lifecycle of Lit has no meaning outside of Lit.
  const isReserved = name =>
    reserved.has(name) ||
    (declaration.superclass?.package === 'lit' && lit.reserved.has(name));

  const isGenerated = member => {
    const { name, inheritedFrom, static: isStatic } = member;
    const key = isStatic ? `static ${name}` : name;
    if (inheritedFrom || usedFields.has(member)) return false;
    if (!isIdentifier(name.replace(/^#/, '')) || isReserved(name)) return false;
    // A private field with a public counterpart is a detail of its accessor.
    if (name.startsWith('#') && publicNames.has(name.slice(1))) return false;
    if (taken.has(key)) return false;
    taken.add(key);
    return true;
  };

  return {
    ...declaration,
    attributes,
    fields: fields.filter(isGenerated),
    methods: members
      .filter(({ kind }) => kind === 'method')
      .filter(isGenerated),
  };
};

export const renderComponent = (
  declaration,
  { library = lit, templates = library.templates } = {},
) => templates.customElement(combineMembers(declaration, library), templates);
