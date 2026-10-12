'use strict';

// Read the pre-VimCanvas environment names for one compatibility generation.
// New values always win; aliases are never written back to the parent process.
const ENV_ALIASES = Object.freeze({
  VIMCANVAS_PROFILE: 'LAZYWEB_PROFILE',
  VIMCANVAS_BACKEND: 'LAZYWEB_BACKEND',
  VIMCANVAS_NVIM: 'LAZYWEB_NVIM',
  VIMCANVAS_NVIM_ARGS_JSON: 'LAZYWEB_NVIM_ARGS_JSON',
  VIMCANVAS_WSL_DISTRO: 'LAZYWEB_WSL_DISTRO',
  VIMCANVAS_START_FILE: 'LAZYWEB_START_FILE',
  VIMCANVAS_USE_SWAP: 'LAZYWEB_USE_SWAP',
  VIMCANVAS_ELECTRON_EXECUTABLE: 'LAZYWEB_ELECTRON_EXECUTABLE',
});

function compatibleEnvironment(base = process.env) {
  const env = { ...base };
  for (const [current, legacy] of Object.entries(ENV_ALIASES)) {
    if (env[current] === undefined && env[legacy] !== undefined) env[current] = env[legacy];
  }
  return env;
}

function clearLaunchEnvironment(base = process.env) {
  const env = { ...base };
  const names = new Set([...Object.keys(ENV_ALIASES), ...Object.values(ENV_ALIASES)]);
  for (const key of Object.keys(env)) {
    if ([...names].some(name => name.toLowerCase() === key.toLowerCase())) delete env[key];
  }
  return env;
}

module.exports = { ENV_ALIASES, compatibleEnvironment, clearLaunchEnvironment };
