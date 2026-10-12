'use strict';
const { NeovimClient } = require('neovim');

// neovim 5.5.0 does not reject outstanding requests on detach or listen for
// asynchronous writer errors. Guard its transport BEFORE its initial API RPC,
// including requests deferred by _isReady and requests made by Buffer/Window.
function attachManagedNvim({ proc, options = {}, onDisconnect = () => {} }) {
  const client = new NeovimClient(options);
  const transport = client.transport;
  const request = transport.request.bind(transport);
  const notify = transport.notify.bind(transport);
  const pending = new Set();
  let disconnected = false;
  let reason = '[NVIM_DISCONNECTED] Neovim 通信已断开';
  const writable = () => !disconnected && proc.exitCode == null && proc.signalCode == null
    && !proc.killed && !proc.stdin.destroyed && !proc.stdin.writableEnded;
  function disconnect(error) {
    if (disconnected) return;
    disconnected = true;
    if (error?.message) reason += ': ' + error.message;
    for (const settle of [...pending]) settle([0, reason]);
    onDisconnect(error);
  }
  transport.request = (method, args, callback) => {
    if (!writable()) { disconnect(); callback([0, reason]); return; }
    let settled = false;
    const settle = (error, result) => {
      if (settled) return;
      settled = true; pending.delete(settle); callback(error, result);
    };
    pending.add(settle);
    try { request(method, args, settle); }
    catch (error) { disconnect(error); }
    // Do not delete the underlying transport's handlers: an already decoded
    // late reply must be a harmless no-op, not "no pending handler for id".
  };
  transport.notify = (method, args) => {
    if (!writable()) { disconnect(); return; }
    try { notify(method, args); } catch (error) { disconnect(error); }
  };
  // Keep error listeners until the owned streams close. An EPIPE can be emitted
  // after kill()/exit; removing listeners on disconnect reintroduces the crash.
  proc.stdin.on('error', disconnect);
  proc.stdin.once('close', () => disconnect());
  proc.stdout.once('end', () => disconnect());
  proc.once('exit', () => disconnect());
  proc.on('error', disconnect);
  client.rpcSession = {
    get connected() { return writable(); },
    get pending() { return pending.size; },
    disconnect,
    respond(response, value, isError = false) {
      if (!writable()) { disconnect(); return false; }
      try { response.send(value, isError); return true; }
      catch (error) { disconnect(error); return false; }
    },
  };
  client.attach({ writer: proc.stdin, reader: proc.stdout });
  return client;
}
module.exports = { attachManagedNvim };
