#! /usr/bin/env node

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs, styleText } from 'node:util';

import { loadTemplates, renderComponent } from './tools.js';

const HELP = `Usage: skeleton-component-generator [options]

Create skeleton web components using Lit based on given Custom Elements Manifest.

Options:
  --cem <path>        path to the custom elements manifest to use
  --gen <path>        path to the output directory
  --templates <path>  path to directory with custom templates
  -h, --help          display help for command`;

const readManifest = async path => {
  let contents;
  try {
    contents = await readFile(path, 'utf-8');
  } catch (cause) {
    if (cause.code !== 'ENOENT') throw cause;
    throw new Error(`CEM not found at path ${path}`, { cause });
  }
  try {
    return JSON.parse(contents);
  } catch (cause) {
    throw new Error(`CEM at path ${path} is not valid JSON: ${cause.message}`, {
      cause,
    });
  }
};

const main = async () => {
  const { values } = parseArgs({
    options: {
      cem: { type: 'string', default: './test/custom-elements.json' },
      gen: { type: 'string', default: './test' },
      templates: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });

  if (values.help) {
    console.log(HELP);
    return;
  }

  console.log(
    `Skeleton-component-generator. Input: ${styleText('cyan', values.cem)}; Output: ${styleText('green', values.gen)}`,
  );

  const manifest = await readManifest(values.cem);
  const templates = await loadTemplates(values.templates);
  const declarations = (manifest.modules ?? [])
    .flatMap(module => module.declarations ?? [])
    .filter(declaration => declaration.customElement);

  await mkdir(values.gen, { recursive: true });

  for (const declaration of declarations) {
    const { name, superclass, tagName } = declaration;
    if (superclass?.package !== 'lit') {
      console.log(`Skipping ${name}, for now this only works with lit`);
      continue;
    }
    // The name becomes both a class name and a file name.
    if (!/^[\p{ID_Start}_$][\p{ID_Continue}$]*$/u.test(name)) {
      throw new Error(`"${name}" is not a valid class name`);
    }
    console.log(
      `Generating class ${styleText('green', name)} with tag ${styleText('cyan', tagName ?? 'none')}, based on ${styleText('yellow', superclass.package)}`,
    );
    await writeFile(
      join(values.gen, `${name}.ts`),
      renderComponent(declaration, templates),
    );
  }
};

try {
  await main();
} catch (error) {
  console.error(styleText('red', error.message));
  process.exitCode = 1;
}
