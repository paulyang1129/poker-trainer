// The version of this copy of the app, as every Friends request and cloud save
// reports it (engine/protocol.js). __APP_VERSION__ is Vercel's commit, set by
// vite.config.js; 'dev' where it isn't set (Node tests, a local build).
import { versionFields } from '../engine/protocol.js';

// eslint-disable-next-line no-undef
export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

// A Friends server request with this copy's app version and protocol on it.
export const withVersion = (req) => ({ ...req, ...versionFields(APP_VERSION) });
