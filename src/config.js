// Redline Built-In Peer-to-Peer (WebRTC) Multiplayer Configuration
// Works out of the box for every player — zero self-hosted server required.
// Solo mode never touches the network and stays 100% offline.

export const P2P_ROOM_PREFIX = 'redline-hwy-';
export const P2P_MAX_PLAYERS = 8;

// Redundant free STUN + TURN servers so players behind home/NAT routers connect directly PC-to-PC
export const P2P_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  {
    urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'],
    username: 'peerjs',
    credential: 'peerjsp',
  },
];

// Uses PeerJS's free public signaling broker for the ~1s room-code handshake (no account or server needed).
// Optional: set host/port/path if you ever choose to run your own PeerServer later.
export const P2P_PEER_OPTIONS = {
  debug: 0,
  secure: true,
  config: {
    iceServers: P2P_ICE_SERVERS,
    sdpSemantics: 'unified-plan',
  },
};
