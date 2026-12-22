// Local ESM wrapper around vendored peerjs browser bundle (works identically in Electron & Web/PWA)
import './peerjs.min.js';

export const Peer = window.Peer;
export default window.Peer;
