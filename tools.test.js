import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import {
  combineMembers,
  libraries,
  loadTemplates,
  renderComponent,
} from './tools.js';

const run = promisify(execFile);
const cli = join(import.meta.dirname, 'index.js');
let directory;

// Inside the project, so generated components can resolve lit.
before(async () => {
  directory = await mkdtemp(join(import.meta.dirname, 'node_modules/.test-'));
});
after(() => rm(directory, { recursive: true, force: true }));

const component = {
  customElement: true,
  name: 'TestElement',
  superclass: { name: 'LitElement', package: 'lit' },
};

const tsc = join(import.meta.dirname, 'node_modules/.bin/tsc');
const tsconfig = join(import.meta.dirname, 'tsconfig.json');

/** Type checks and compiles a generated component, then creates an instance. */
const instantiate = async declaration => {
  const { tagName } = declaration;
  const project = join(directory, `${tagName}.json`);
  await writeFile(
    join(directory, `${tagName}.ts`),
    renderComponent(declaration),
  );
  await writeFile(
    project,
    JSON.stringify({
      extends: tsconfig,
      compilerOptions: { rootDir: '.', outDir: 'out', types: [] },
      files: [`${tagName}.ts`],
    }),
  );
  await run(tsc, ['-p', project]).catch(error => {
    throw new Error(error.stdout || error.message);
  });
  const { TestElement } = await import(
    pathToFileURL(join(directory, 'out', `${tagName}.js`))
  );
  return new TestElement();
};

test('sets defaults that match the type of each attribute', async () => {
  const attribute = (fieldName, text, value) => ({
    name: fieldName,
    fieldName,
    type: { text },
    default: value,
  });
  const element = await instantiate({
    ...component,
    tagName: 'test-defaults',
    attributes: [
      attribute('text', 'string'),
      attribute('quoted', 'string', '"it\'s"'),
      attribute('unquoted', 'string', 'plain'),
      attribute('variant', "'a' | 'b'", "'a'"),
      attribute('count', 'number', '3'),
      attribute('open', 'boolean', 'true'),
      attribute('maybe', 'boolean | undefined'),
      attribute('items', 'Array<any>'),
      attribute('data', 'object'),
      attribute('imported', 'MyType'),
      attribute('importedList', 'MyType[]'),
      { name: 'no-field-name' },
    ],
  });
  const actual = Object.fromEntries(
    [...element.constructor.elementProperties.keys()].map(key => [
      key,
      element[key],
    ]),
  );
  assert.deepEqual(actual, {
    text: '',
    quoted: "it's",
    unquoted: 'plain',
    variant: 'a',
    count: 3,
    open: true,
    maybe: undefined,
    items: [],
    data: null,
    imported: null,
    importedList: [],
    noFieldName: '',
  });
});

test('escapes text from the manifest', async () => {
  const description = '`${boom}` */ <b>\\';
  const element = await instantiate({
    ...component,
    tagName: 'test-escaping',
    description,
    attributes: [{ name: 'a', fieldName: 'a', description }],
    cssProperties: [{ name: '--a', default: 'red', description }],
    events: [{ name: 'value-changed', description }],
    slots: [{ name: '', description }],
  });
  const html = element.render().strings.join('');
  assert.match(html, /`\$\{boom\}` \*\/ &lt;b&gt;\\/);
  assert.match(html, /<slot><\/slot>/);
});

test('does not declare a custom property in terms of itself', () => {
  const output = renderComponent({
    ...component,
    cssProperties: [{ name: '--color', default: 'red' }],
  });
  assert.match(output, /--_color: var\(--color, red\);/);
});

test('uses custom templates next to the defaults', async () => {
  const path = join(directory, 'nameRenderer.js');
  await writeFile(path, 'export const render = name => `<h3>${name}</h3>`;');
  const templates = await loadTemplates(directory);
  const output = renderComponent(
    { ...component, description: 'Kept' },
    { templates },
  );
  assert.match(output, /<h3>TestElement<\/h3>/);
  assert.match(output, /<p>Kept<\/p>/);
});

test('reports a template that cannot be used', async () => {
  const path = join(directory, 'slotRenderer.js');
  await writeFile(path, 'export const other = 1;');
  await assert.rejects(loadTemplates(directory), /does not export a render/);
  await rm(path);
});

test('CLI writes components and skips other declarations', async () => {
  const cem = join(directory, 'cem.json');
  const gen = join(directory, 'new/output');
  await writeFile(
    cem,
    JSON.stringify({
      modules: [
        { path: 'empty.js' },
        {
          declarations: [
            { kind: 'function', name: 'helper' },
            { customElement: true, name: 'Plain' },
            { ...component, tagName: 'test-cli' },
          ],
        },
      ],
    }),
  );
  const { stdout } = await run(process.execPath, [
    cli,
    `--cem=${cem}`,
    '--gen',
    gen,
  ]);
  assert.match(stdout, /Skipping Plain/);
  const output = await readFile(join(gen, 'TestElement.ts'), 'utf-8');
  assert.match(
    output,
    /@customElement\('test-cli'\)\nexport class TestElement/,
  );
});

test('CLI fails on a missing manifest and on an unsafe class name', async () => {
  await assert.rejects(run(process.execPath, [cli, '--cem=nope.json']), {
    code: 1,
    stderr: /CEM not found/,
  });
  const cem = join(directory, 'unsafe.json');
  const declarations = [{ ...component, name: '../Unsafe' }];
  await writeFile(cem, JSON.stringify({ modules: [{ declarations }] }));
  await assert.rejects(
    run(process.execPath, [cli, `--cem=${cem}`, `--gen=${directory}`]),
    { code: 1, stderr: /not a valid class name/ },
  );
});

const members = [
  { kind: 'field', name: 'count', attribute: 'count', reflects: true },
  { kind: 'field', name: 'open', attribute: 'is-open' },
  { kind: 'field', name: '#count' },
  { kind: 'field', name: 'items', type: { text: 'Item[]' } },
  { kind: 'field', name: 'size', readonly: true, default: '4' },
  { kind: 'field', name: '_busy', privacy: 'private' },
  { kind: 'field', name: 'base', inheritedFrom: { name: 'Base' } },
  { kind: 'field', name: 'version', static: true, default: "'1'" },
  { kind: 'method', name: 'render' },
  { kind: 'method', name: 'eventFunctionGift' },
  { kind: 'method', name: 'reset' },
  {
    kind: 'method',
    name: 'find',
    parameters: [
      { name: 'id', optional: true, type: { text: 'string' } },
      { name: '{ deep }', type: { text: 'Options' } },
      { name: 'rest', rest: true },
    ],
    return: { type: { text: 'Promise<Item>' } },
  },
];
const withMembers = {
  ...component,
  attributes: [{ name: 'count', type: { text: 'number' }, default: '2' }],
  events: [{ name: 'Gift' }],
  members,
};

test('combines members with attributes and events', () => {
  const combined = combineMembers(withMembers, libraries.lit);
  const names = list => list.map(({ name }) => name);
  assert.deepEqual(combined.attributes, [
    {
      reflects: true,
      fieldName: 'count',
      name: 'count',
      type: { text: 'number' },
      default: '2',
    },
    { fieldName: 'open', name: 'is-open' },
  ]);
  assert.deepEqual(names(combined.fields), [
    'items',
    'size',
    '_busy',
    'version',
  ]);
  assert.deepEqual(names(combined.methods), ['reset', 'find']);
});

test('generates members for lit', async () => {
  const element = await instantiate({
    ...withMembers,
    tagName: 'test-members',
  });
  const { elementProperties, version } = element.constructor;
  assert.equal(version, '1');
  assert.equal(elementProperties.get('count').reflect, true);
  assert.equal(elementProperties.get('items').attribute, false);
  assert.equal(elementProperties.get('_busy').state, true);
  assert.equal(elementProperties.has('size'), false);
  assert.deepEqual([element.count, element.items, element.size], [2, [], '4']);
  assert.equal(element.reset(), undefined);
  assert.throws(() => element.find(), /find is not implemented/);
});

test('generates vanilla components without a library', async () => {
  const cem = join(directory, 'vanilla.json');
  const declarations = [
    {
      ...withMembers,
      superclass: { name: 'HTMLElement' },
      tagName: 'test-vanilla',
    },
  ];
  await writeFile(cem, JSON.stringify({ modules: [{ declarations }] }));
  await run(process.execPath, [
    cli,
    `--cem=${cem}`,
    `--gen=${directory}`,
    '--library=vanilla',
  ]);
  const path = join(directory, 'TestElement.js');
  const output = await readFile(path, 'utf-8');
  assert.doesNotMatch(output, /import /);
  assert.match(output, /static observedAttributes = \['count', 'is-open'\];/);
  assert.match(
    output,
    /customElements\.define\('test-vanilla', TestElement\);/,
  );
  await run(process.execPath, ['--check', path]);
});

test('generates Stencil components', () => {
  const output = renderComponent(
    {
      ...withMembers,
      tagName: 'test-stencil',
      description: '{a} <b>',
      members: [
        ...members,
        { kind: 'method', name: 'componentWillLoad' },
        {
          kind: 'method',
          name: 'handle',
          parameters: [{ name: 'event', type: { text: 'Event' } }],
        },
      ],
    },
    { library: libraries.stencil },
  );
  const expected = [
    "tag: 'test-stencil',",
    "@Prop({ attribute: 'count', reflect: true }) count = 2;",
    '@Prop() items: unknown[] = [];',
    '@State() private _busy',
    "@Event({ eventName: 'Gift', bubbles: false, composed: false })",
    'async reset(): Promise<void> {',
    'async handle(event: globalThis.Event): Promise<void> {',
    'onClick={() => this.giftEvent.emit()}',
    '<p>&#123;a&#125; &lt;b&gt;</p>',
  ];
  for (const text of expected) assert.ok(output.includes(text), text);
  assert.doesNotMatch(output, /componentWillLoad/);
});

test('CLI fails on an unknown library', async () => {
  await assert.rejects(run(process.execPath, [cli, '--library=other']), {
    code: 1,
    stderr: /Unknown library other, use lit, stencil, vanilla/,
  });
});
