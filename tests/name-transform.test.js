'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildRenamePreview,
  previewRename,
  splitFileName,
  transformFileName,
} = require('../src/name-transform');

test('preserves extensions while applying literal replacements and affixes', () => {
  assert.deepEqual(splitFileName('character-idle.png'), {
    baseName: 'character-idle',
    extension: '.png',
  });
  assert.equal(transformFileName('character-idle.png', {
    keyword: 'idle',
    keywordReplacement: 'walk',
    prefix: 'hero-',
    suffix: '-v2',
  }).fileName, 'hero-character-walk-v2.png');
  assert.equal(transformFileName('.env', { prefix: 'copy-' }).fileName, 'copy-.env');
});

test('supports global regular expression replacement and reports invalid patterns', () => {
  assert.equal(transformFileName('shot-01-01.exr', {
    regexPattern: '01',
    regexFlags: 'g',
    regexReplacement: '02',
  }).fileName, 'shot-02-02.exr');
  const preview = previewRename({ id: 'asset-1', name: 'shot.png' }, {
    regexPattern: '[',
    regexFlags: 'g',
  });
  assert.match(preview.invalidReason, /unterminated|regular expression|正则/iu);
  assert.equal(preview.after, preview.before);
});

test('marks duplicate proposed names without changing the source summaries', () => {
  const assets = [
    { id: 'asset-a', name: 'one.png' },
    { id: 'asset-b', name: 'two.png' },
  ];
  const preview = buildRenamePreview(assets, { prefix: 'same-' });
  assert.equal(preview[0].after, 'same-one.png');
  assert.equal(preview[0].duplicate, false);
  assert.equal(preview[1].duplicate, false);
  const duplicate = buildRenamePreview([
    { id: 'asset-a', name: 'one.png' },
    { id: 'asset-b', name: 'two.png' },
  ], { regexPattern: '^(one|two)$', regexFlags: 'g', regexReplacement: 'same' });
  assert.equal(duplicate[0].duplicate, true);
  assert.equal(duplicate[1].duplicate, true);
});

test('supports case and regular-expression toggles with preview highlights', () => {
  const literal = previewRename({ id: 'asset-1', name: 'Shot_01.PNG' }, {
    replacementPattern: 'shot',
    replacementText: 'Take',
    replacementCaseSensitive: false,
  });
  assert.equal(literal.after, 'Take_01.PNG');
  assert.deepEqual(literal.beforeSegments, [
    { text: 'Shot', tone: 'match' },
    { text: '_01.PNG' },
  ]);
  assert.deepEqual(literal.afterSegments, [
    { text: 'Take', tone: 'change' },
    { text: '_01.PNG' },
  ]);

  const regex = previewRename({ id: 'asset-2', name: 'shot-01.exr' }, {
    replacementPattern: '(shot)-(\\d+)',
    replacementText: '$1-final-$2',
    replacementRegex: true,
  });
  assert.equal(regex.after, 'shot-final-01.exr');
  assert.equal(regex.beforeSegments[0].tone, 'match');
  assert.equal(regex.afterSegments[0].tone, 'change');
});

test('numbers selected assets with fixed width, affixes, and forward or reverse order', () => {
  const options = {
    numberingEnabled: true,
    numberingStart: 1,
    numberingWidth: 3,
    numberingFormat: 'padded',
    numberingPrefix: '[',
    numberingSuffix: '] ',
    numberingSeparator: 'none',
  };
  const forward = buildRenamePreview([
    { id: 'asset-1', name: 'one.png' },
    { id: 'asset-2', name: 'two.png' },
  ], options);
  assert.deepEqual(forward.map((item) => item.after), ['[001] one.png', '[002] two.png']);
  assert.equal(forward[0].afterSegments[0].tone, 'change');

  const reverse = buildRenamePreview([
    { id: 'asset-1', name: 'one.png' },
    { id: 'asset-2', name: 'two.png' },
    { id: 'asset-3', name: 'three.png' },
  ], { ...options, numberingFormat: 'parenthesized', numberingDirection: 'reverse', numberingStart: 4 });
  assert.deepEqual(reverse.map((item) => item.after), ['[(6)] one.png', '[(5)] two.png', '[(4)] three.png']);

  assert.equal(transformFileName('one.png', {
    numberingEnabled: true,
    numberingStart: 7,
    numberingWidth: 4,
    numberingFormat: 'plain',
    numberingPosition: 'suffix',
    numberingSeparator: 'both',
  }, { index: 0, total: 1 }).fileName, 'one_7_.png');
});

test('limits highlight work while checking hidden rows and preserving reverse numbering', () => {
  const assets = Array.from({ length: 9713 }, (_, i) => ({ id: String(i), name: 'A-' + i + '.jpg' }));
  const options = { replacementPattern: 'A-(.*)', replacementRegex: true, replacementText: 'file-$1',
    numberingEnabled: true, numberingDirection: 'reverse', numberingPosition: 'suffix', numberingSeparator: 'before' };
  const preview = buildRenamePreview(assets, options, 500);
  assert.equal(preview[499].afterSegments.length > 0, true);
  assert.equal(preview[500].afterSegments, undefined);
  assert.equal(preview.at(-1).after, 'file-9712_1.jpg');
  const duplicates = buildRenamePreview(assets, { ...options, numberingEnabled: false, replacementText: 'same' }, 500);
  assert.ok(duplicates[0].duplicate && duplicates.at(-1).duplicate);
  const invalid = buildRenamePreview(assets, { replacementPattern: '9712', replacementText: '/' }, 500);
  assert.ok(invalid.at(-1).invalidReason);
});
