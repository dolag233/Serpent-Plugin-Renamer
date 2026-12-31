'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createPluginRuntime } = require('../src/plugin');

test('opens a preview for selected assets and submits changed base names', async () => {
  const commands = new Map();
  const notifications = [];
  let renameItems = null;
  let dialogInput = null;
  const runtime = createPluginRuntime();
  await runtime.setup({
    serpent: {
      commands: { register(id, handler) { commands.set(id, handler); } },
      ui: {
        async openDialog(input) {
          dialogInput = { title: input.title, submitLabel: input.submitLabel };
          const { render } = input;
          const ui = {
            state(initial) { let value = initial; return { get: () => value, set: (next) => { value = next; } }; },
            column(...children) { return { type: 'column', children }; },
            row(...children) { return { type: 'row', children }; },
            group(title, ...children) { return { type: 'group', title, children }; },
            tabs(spec) { return { type: 'tabs', ...spec }; },
            note(text) { return { type: 'note', text }; },
            heading(text) { return { type: 'heading', text }; },
            separator() { return { type: 'separator' }; },
            text(spec) { return { type: 'text', ...spec }; },
            number(spec) { return { type: 'number', ...spec }; },
            select(spec) { return { type: 'select', ...spec }; },
            switch(spec) { return { type: 'switch', ...spec }; },
            toggle(spec) { return { type: 'toggle', ...spec }; },
            list(spec) { return { type: 'list', ...spec }; },
          };
          const tree = render(ui);
          const previewGroup = tree.children.find((child) => child.type === 'group' && child.title === 'Name preview');
          assert.equal(previewGroup.children.find((child) => child.type === 'list').rows.length, 2);
          return { prefix: 'draft-', suffix: '', replacementPattern: '', replacementText: '', replacementCaseSensitive: true, replacementRegex: false };
        },
        async notify(input) { notifications.push(input); },
      },
      forLibrary() {
        return {
          assets: {
            async renameFiles(items) {
              renameItems = items;
              return { renamedCount: items.length, skipped: [] };
            },
          },
          ui: { async notify(input) { notifications.push(input); } },
        };
      },
    },
    signal: new AbortController().signal,
    subscriptions: { add() {} },
  });
  assert.equal(typeof commands.get('rename-selected'), 'function');
  assert.equal(commands.get('rename-selected-en'), commands.get('rename-selected'));
  await commands.get('rename-selected')({
    invocation: {
      libraryId: 'library-1',
      app: { locale: 'en-US' },
      selection: {
        assetIds: ['asset-1', 'asset-2'],
        assets: [
          { id: 'asset-1', name: 'one.png' },
          { id: 'asset-2', name: 'two.jpg' },
        ],
      },
    },
  });
  assert.deepEqual(renameItems, [
    { assetId: 'asset-1', newBaseName: 'draft-one' },
    { assetId: 'asset-2', newBaseName: 'draft-two' },
  ]);
  assert.deepEqual(dialogInput, { title: 'Batch Rename', submitLabel: 'Apply' });
  assert.equal(notifications.at(-1).severity, 'info');
  await runtime.dispose();
});

test('does not call the Host when all names stay unchanged', async () => {
  const commands = new Map();
  let renameCalled = false;
  const runtime = createPluginRuntime();
  await runtime.setup({
    serpent: {
      commands: { register(id, handler) { commands.set(id, handler); } },
      ui: {
        async openDialog() { return { prefix: '', suffix: '', replacementPattern: '', replacementText: '', replacementCaseSensitive: true, replacementRegex: false }; },
        async notify(input) { assert.equal(input.severity, 'info'); },
      },
      forLibrary() {
        return { assets: { async renameFiles() { renameCalled = true; } }, ui: { async notify(input) { assert.equal(input.severity, 'info'); } } };
      },
    },
    signal: new AbortController().signal,
    subscriptions: { add() {} },
  });
  await commands.get('rename-selected')({
    targetLibraryId: 'library-1',
    assetIds: ['asset-1'],
    invocation: { selection: { assetIds: ['asset-1'], assets: [{ id: 'asset-1', name: 'one.png' }] } },
  });
  assert.equal(renameCalled, false);
  await runtime.dispose();
});

test('submits selected numbering direction and position from widget values', async () => {
  const commands = new Map();
  let renameItems = null;
  const runtime = createPluginRuntime();
  await runtime.setup({
    serpent: {
      commands: { register(id, handler) { commands.set(id, handler); } },
      ui: {
        async openDialog() {
          return {
            numberingEnabled: true,
            numberingStart: 1,
            numberingWidth: 2,
            numberingFormat: 'padded',
            numberingDirectionForward: false,
            numberingDirectionReverse: true,
            numberingPositionPrefix: false,
            numberingPositionSuffix: true,
            numberingSeparator: 'none',
          };
        },
        async notify() {},
      },
      forLibrary() {
        return {
          assets: {
            async renameFiles(items) {
              renameItems = items;
              return { renamedCount: items.length, skipped: [] };
            },
          },
          ui: { async notify() {} },
        };
      },
    },
    signal: new AbortController().signal,
    subscriptions: { add() {} },
  });
  await commands.get('rename-selected')({
    targetLibraryId: 'library-1',
    assetIds: ['asset-1', 'asset-2'],
    invocation: {
      selection: {
        assetIds: ['asset-1', 'asset-2'],
        assets: [{ id: 'asset-1', name: 'one.png' }, { id: 'asset-2', name: 'two.png' }],
      },
    },
  });
  assert.deepEqual(renameItems, [
    { assetId: 'asset-1', newBaseName: 'one02' },
    { assetId: 'asset-2', newBaseName: 'two01' },
  ]);
  await runtime.dispose();
});

async function runLargeSelection(count, { missing = false, partial = false, cancel = false } = {}) {
  const runtime = createPluginRuntime();
  const ids = Array.from({ length: count }, (_, i) => 'id-' + i);
  const calls = [], requests = [], notes = [];
  const ui = {
    async openDialog() { return cancel ? null : { prefix: 'new-' }; },
    async notify(note) { notes.push(note); },
  };
  const assets = {
    async list({ assetIds, limit, offset }) {
      requests.push(assetIds.length);
      assert.ok(limit <= 200);
      assert.equal(offset, 0);
      return { items: assetIds.toReversed().filter(id => !missing || id !== ids.at(-1))
        .map(id => ({ id, name: 'sample-' + id + '.jpg' })) };
    },
    async renameFiles(items) {
      calls.push(items);
      return { renamedCount: items.length };
    },
  };
  await runtime.setup({ serpent: { commands: { register() {} }, ui, forLibrary: () => ({ ui, assets }) } });
  await runtime.runRenameCommand({ invocation: { libraryId: 'lib', selection: {
    assetIds: ids, assets: partial ? [{ id: ids[0], name: 'original.jpg' }, { id: ids[1] }] : [],
  } } });
  return { calls, requests, notes };
}

test('loads 9713 names within Host limits and preserves one confirmation and selection order', async () => {
  const { calls, requests, notes } = await runLargeSelection(9713, { partial: true });
  assert.equal(requests.length, 49);
  assert.equal(requests.at(-1), 112);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].length, 9713);
  assert.equal(calls[0][0].newBaseName, 'new-original');
  assert.equal(calls[0][1].newBaseName, 'new-sample-id-1');
  assert.equal(calls[0].at(-1).newBaseName, 'new-sample-id-9712');
  assert.match(notes.at(-2).message, /9713/);
});

test('never substitutes asset IDs for unavailable names', async () => {
  const { calls, notes } = await runLargeSelection(401, { missing: true });
  assert.equal(calls.length, 0);
  assert.equal(notes.at(-1).severity, 'warning');
});

test('cancelling a large preview sends no file command', async () => {
  const { calls } = await runLargeSelection(3744, { cancel: true });
  assert.equal(calls.length, 0);
});

test('never splits an oversized rename into separately confirmed writes', async () => {
  const { calls, notes } = await runLargeSelection(10001);
  assert.equal(calls.length, 0);
  assert.equal(notes.at(-1).severity, 'warning');
  assert.match(notes.at(-1).message, /10000/);
});

test('reuses browse order and sorts a complete selection through the catalog', async () => {
  const { createOrdering } = require('../src/plugin');
  const assets = ['b', 'a', 'c'].map(assetId => ({ assetId }));
  const calls = [];
  const order = createOrdering(assets, { assets: { list: async input => {
    calls.push(input);
    return { orderedIds: ['c', 'b', 'a'] };
  } } }, {});
  assert.deepEqual(order.current(), assets);
  await order.select('modified_at', 'desc');
  assert.deepEqual(order.current().map(item => item.assetId), ['c', 'b', 'a']);
  await order.select('modified_at', 'desc');
  await order.select('browse', 'asc');
  assert.deepEqual(order.current(), assets);
  assert.deepEqual(calls, [{ assetIds: ['b', 'a', 'c'], recursive: true, showIgnored: true, orderOnly: { field: 'modified_at', order: 'desc' } }]);
});

test('a partial sort cannot renumber only part of the selection', async () => {
  const { createOrdering } = require('../src/plugin');
  const assets = [{ assetId: 'a' }, { assetId: 'b' }];
  const order = createOrdering(assets, { assets: { list: async () => ({ orderedIds: ['a'] }) } }, {});
  assert.equal(await order.select('color', 'asc'), false);
  assert.deepEqual(order.current(), assets);
});

test('browse sorting requires Serpent 0.4.3 and uses a fresh release version', () => {
  const manifest = require('../serpent-plugin.json');
  assert.equal(manifest.engines.serpent, '>=0.4.3 <1.0.0');
  assert.equal(manifest.version, require('../package.json').version);
  assert.notEqual(manifest.version, '0.1.2');
});
