// Local ESM wrapper around the vendored @colyseus/sdk browser bundle (works in Electron & Web/PWA offline)
import './colyseus.js';

const Colyseus = globalThis.Colyseus;

export const Client = Colyseus.Client;
export const Room = Colyseus.Room;
export const Callbacks = Colyseus.Callbacks;
export const getStateCallbacks = Colyseus.getStateCallbacks;
export const CloseCode = Colyseus.CloseCode;
export const ErrorCode = Colyseus.ErrorCode;
export const MatchMakeError = Colyseus.MatchMakeError;
export const ServerError = Colyseus.ServerError;
export default Colyseus;
