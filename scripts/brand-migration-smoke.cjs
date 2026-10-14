'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { migrateLegacyUserData } = require('../src/brand-migration.cjs');

const root = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(root, 'work'), { recursive: true });
const appData = fs.mkdtempSync(path.join(root, 'work', 'brand-migration-'));
const legacy = path.join(appData, 'lazyvim-web-gui-demo');
const destination = path.join(appData, 'VimCanvas');
fs.mkdirSync(path.join(legacy, 'config', 'nvim'), { recursive: true });
fs.mkdirSync(path.join(legacy, 'recovery'), { recursive: true });
fs.mkdirSync(path.join(legacy, 'profiles', 'old-runtime'), { recursive: true });
fs.writeFileSync(path.join(legacy, 'desktop.json'), '{"zoom":130}');
fs.writeFileSync(path.join(legacy, 'config', 'nvim', 'init.lua'), 'vim.g.legacy_config=true');
fs.writeFileSync(path.join(legacy, 'recovery', 'copy.json'), 'recovery');
fs.writeFileSync(path.join(legacy, 'profiles', 'old-runtime', 'large-plugin'), 'do not duplicate');
fs.mkdirSync(destination, { recursive: true });
fs.writeFileSync(path.join(destination, 'desktop.json'), '{"zoom":150}');

const result = migrateLegacyUserData(appData, destination);
assert(result.migrated);
assert.deepEqual(result.errors, []);
assert.equal(fs.readFileSync(path.join(destination, 'desktop.json'), 'utf8'), '{"zoom":150}', 'new settings win');
assert.equal(fs.readFileSync(path.join(destination, 'config', 'nvim', 'init.lua'), 'utf8'), 'vim.g.legacy_config=true');
assert.equal(fs.readFileSync(path.join(destination, 'recovery', 'copy.json'), 'utf8'), 'recovery');
assert(!fs.existsSync(path.join(destination, 'profiles')), 'bundled runtime is reseeded instead of duplicated');
assert(fs.existsSync(path.join(legacy, 'desktop.json')), 'legacy data remains available for rollback');
console.log('PASS legacy settings, config and recovery migrate without overwrite; runtime and source remain untouched');
const isolated = path.join(appData, 'explicit-profile');
let actual;
const configured = require('../src/brand-migration.cjs').configureUserData({ isPackaged: true,
  commandLine: { getSwitchValue: () => isolated }, setPath: (_key, value) => { actual = value; } });
assert.equal(actual, isolated); assert.equal(configured.migrated, false);
assert.deepEqual(fs.readdirSync(isolated), [], 'explicit profiles do not migrate real user data');
