'use strict';
const fs = require('node:fs');
const path = require('node:path');
const destination = process.env.VIMCANVAS_GUI_RESULT;
const result = { runId: process.env.VIMCANVAS_GUI_RUN_ID, script: process.env.VIMCANVAS_GUI_SCRIPT,
  version: require('../package.json').version, started: new Date().toISOString(), passed: false };
function write() {
  if (!destination) return;
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(destination, JSON.stringify(result, null, 2));
}
write();
function fail(error) {
  result.passed = false; result.error = error?.stack || String(error);
  result.failed = new Date().toISOString(); write();
  process.stderr.write(result.error + '\n');
  // Test-only fail-fast reporting: even a fatal error after pass() invalidates
  // the receipt. Do not show a blocking native JavaScript error dialog.
  require('electron').app.exit(1);
}
process.on('uncaughtException', fail);
process.on('unhandledRejection', fail);
// Expected-dialog tests override individual adapters explicitly. Other dialogs
// are failures, not interactive questions for the person running the suite.
for (const method of ['showMessageBox', 'showMessageBoxSync', 'showOpenDialog', 'showSaveDialog', 'showErrorBox']) {
  require('electron').dialog[method] = (...args) => fail(new Error(
    'Unexpected test dialog: ' + method + ' ' + JSON.stringify(args.at(-1))));
}
module.exports.pass = () => { if (result.error) return; result.passed = true; result.completed = new Date().toISOString(); write(); };
module.exports.fail = fail;
module.exports.freshProfile = output => {
  // Keep failed-run recovery data, but never reuse it as the next run's input.
  fs.mkdirSync(output, { recursive: true });
  const profile = fs.mkdtempSync(path.join(output, 'profile-'));
  result.profile = profile; write();
  return profile;
};
