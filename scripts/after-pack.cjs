'use strict';
const fs = require('node:fs');
const path = require('node:path');
module.exports = async context => {
  const resources = context.electronPlatformName === 'darwin'
    ? path.join(context.appOutDir, context.packager.appInfo.productFilename + '.app/Contents/Resources')
    : path.join(context.appOutDir, 'resources');
  // Serial copying avoids fs.promises metadata errors on restricted Windows
  // runners and ensures the complete manifest lands before archiving begins.
  fs.cpSync(path.join(context.packager.projectDir, 'work/release-runtime'),
    path.join(resources, 'runtime'), { recursive: true });
  const documents = context.electronPlatformName === 'darwin' ? resources : context.appOutDir;
  if (context.electronPlatformName === 'darwin') {
    for (const file of ['LICENSE', 'LICENSES.chromium.html']) {
      fs.copyFileSync(path.join(context.packager.projectDir, 'node_modules/electron/dist', file), path.join(resources, file));
    }
  }
  for (const file of ['THIRD_PARTY_NOTICES.txt', 'USER_GUIDE.txt', 'RELEASE_PLAN.txt', 'RELEASE_VALIDATION.txt', 'TESTING_GUIDE.txt', 'DISTRIBUTION_INVENTORY.json', ...(context.electronPlatformName === 'darwin' ? ['MACOS_GUIDE.txt'] : [])]) {
    fs.copyFileSync(path.join(context.packager.projectDir, file), path.join(documents, file));
  }
};
