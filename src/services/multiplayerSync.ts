import {
  collection,
  doc,
  onSnapshot,
  setDoc,
  deleteDoc,
  serverTimestamp,
} from 'firebase/firestore';
import {db} from './firebase';

export interface MultiplayerPeer {
  id: string;
  name: string;
  carVariant: string;
  paintHex: number;
  x: number;
  y: number;
  z: number;
  headingRad: number;
  speedKmh: number;
  steerAngle: number;
  wheelSpinRad: number;
  inVehicle: boolean;
  score: number;
  updatedAt: any;
}

const SESSION_ROOM_ID = 'apex-global-room';

export class MultiplayerSync {
  private peerId: string;
  private peerName: string;
  private unsub: (() => void) | null = null;
  private peersCallback: (peers: MultiplayerPeer[]) => void;
  private lastSentTime = 0;

  constructor(peerName: string, onPeersUpdate: (peers: MultiplayerPeer[]) => void) {
    this.peerId = 'peer_' + Math.random().toString(36).substring(2, 9);
    this.peerName = peerName;
    this.peersCallback = onPeersUpdate;
    this.initListener();
  }

  private initListener() {
    try {
      const roomRef = collection(db, 'rooms', SESSION_ROOM_ID, 'peers');
      this.unsub = onSnapshot(roomRef, (snapshot) => {
        const peers: MultiplayerPeer[] = [];
        const now = Date.now();
        snapshot.forEach((d) => {
          const data = d.data() as MultiplayerPeer;
          if (data.id !== this.peerId) {
            // Filter out peers inactive for > 15 seconds
            const updatedAtMs = data.updatedAt?.toMillis?.() ?? now;
            if (now - updatedAtMs < 15000) {
              peers.push(data);
            }
          }
        });
        this.peersCallback(peers);
      }, () => {
        // Fallback offline if firestore rules or connection blocks
      });
    } catch {
      // Ignore
    }
  }

  public updateMyState(state: {
    carVariant: string;
    paintHex: number;
    x: number;
    y: number;
    z: number;
    headingRad: number;
    speedKmh: number;
    steerAngle: number;
    wheelSpinRad: number;
    inVehicle: boolean;
    score: number;
  }) {
    const now = Date.now();
    if (now - this.lastSentTime < 75) return; // Throttled to ~13 Hz for smooth realtime sync
    this.lastSentTime = now;

    try {
      const peerDoc = doc(db, 'rooms', SESSION_ROOM_ID, 'peers', this.peerId);
      void setDoc(peerDoc, {
        id: this.peerId,
        name: this.peerName,
        ...state,
        updatedAt: serverTimestamp(),
      }, {merge: true});
    } catch {
      // Ignore
    }
  }

  public disconnect() {
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    try {
      const peerDoc = doc(db, 'rooms', SESSION_ROOM_ID, 'peers', this.peerId);
      void deleteDoc(peerDoc);
    } catch {
      // Ignore
    }
  }
}
