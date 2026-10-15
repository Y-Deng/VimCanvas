'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DATA_DIRECTORY = 'VimCanvas';
const LEGACY_DATA_DIRECTORIES = Object.freeze(['lazyvim-web-gui-demo', 'LazyWeb']);
const USER_DATA_ITEMS = Object.freeze(['desktop.json', 'config', 'recovery', 'welcome']);

function copyMissing(source, destination) {
  if (!fs.existsSync(source)) return false;
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.cpSync(source, destination, { recursive: true, force: false, errorOnExist: false });
  return true;
}

function migrateLegacyUserData(appData, destination) {
  const result = { migrated: false, sources: [], errors: [] };
  fs.mkdirSync(destination, { recursive: true });
  for (const name of LEGACY_DATA_DIRECTORIES) {
    const source = path.join(appData, name);
    if (path.resolve(source).toLowerCase() === path.resolve(destination).toLowerCase() || !fs.existsSync(source)) continue;
    let copied = false;
    for (const item of USER_DATA_ITEMS) {
      try { copied = copyMissing(path.join(source, item), path.join(destination, item)) || copied; }
      catch (error) { result.errors.push(`${source}\\${item}: ${error.message}`); }
    }
    if (copied) result.sources.push(source);
  }
  result.migrated = result.sources.length > 0;
  return result;
}

function configureUserData(app) {
  if (!app?.isPackaged) return { directory: app?.getPath?.('userData'), migrated: false, sources: [], errors: [] };
  const explicit = app.commandLine?.getSwitchValue('user-data-dir');
  if (explicit) {
    if (!path.isAbsolute(explicit)) throw new Error('--user-data-dir requires an absolute path');
    fs.mkdirSync(explicit, { recursive: true });
    app.setPath('userData', explicit);
    return { directory: explicit, migrated: false, sources: [], errors: [] };
  }
  const appData = app.getPath('appData');
  const directory = path.join(appData, DATA_DIRECTORY);
  const result = migrateLegacyUserData(appData, directory);
  app.setPath('userData', directory);
  return { directory, ...result };
}

module.exports = { DATA_DIRECTORY, LEGACY_DATA_DIRECTORIES, USER_DATA_ITEMS, configureUserData, migrateLegacyUserData };
