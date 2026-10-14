'use strict';
const fs = require('node:fs');
const path = require('node:path');
module.exports = async context => {
  // Serial copying avoids fs.promises metadata errors on restricted Windows
  // runners and ensures the complete manifest lands before archiving begins.
  fs.cpSync(path.join(context.packager.projectDir, 'work/release-runtime'),
    path.join(context.appOutDir, 'resources/runtime'), { recursive: true });
  fs.copyFileSync(path.join(context.packager.projectDir, 'THIRD_PARTY_NOTICES.txt'), path.join(context.appOutDir, 'THIRD_PARTY_NOTICES.txt'));
  for (const file of ['USER_GUIDE.txt', 'RELEASE_PLAN.txt', 'RELEASE_VALIDATION.txt', 'TESTING_GUIDE.txt', 'DISTRIBUTION_INVENTORY.json']) {
    fs.copyFileSync(path.join(context.packager.projectDir, file), path.join(context.appOutDir, file));
  }
};
