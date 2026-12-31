import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { loadTemplates, renderComponent } from './tools.js';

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
    templates,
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
