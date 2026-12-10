import {onAuthStateChanged, type User} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {auth, db, handleFirestoreError, OperationType} from './firebase';

export interface MultiplayerPeer {
  id: string;
  ownerId: string;
  roomId: string;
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
  isBoosting: boolean;
  score: number;
  isPublic: boolean;
  updatedAt: unknown;
}

export type MultiplayerStatus =
  | 'offline-auth'
  | 'connecting'
  | 'connected'
  | 'error';

export interface MultiplayerSnapshotInfo {
  status: MultiplayerStatus;
  roomId: string;
  userUid: string | null;
  driverName: string;
  peers: MultiplayerPeer[];
  errorMessage: string | null;
}

export const DEFAULT_MULTIPLAYER_ROOM = 'apex-global-room';

export function sanitizeRoomId(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return cleaned || DEFAULT_MULTIPLAYER_ROOM;
}

function sanitizeDriverName(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 32);
  return cleaned || 'Driver';
}

export class MultiplayerSync {
  private roomId: string;
  private driverName: string;
  private customNameSet = false;
  private currentUser: User | null = null;
  private status: MultiplayerStatus = 'offline-auth';
  private errorMessage: string | null = null;
  private peers: MultiplayerPeer[] = [];
  private roomReady = false;
  private unsubPeers: (() => void) | null = null;
  private unsubAuth: (() => void) | null = null;
  private onInfoUpdate: (info: MultiplayerSnapshotInfo) => void;
  private lastSentTime = 0;
  private lastSentSignature: {
    x: number;
    y: number;
    z: number;
    headingRad: number;
    inVehicle: boolean;
    isBoosting: boolean;
    carVariant: string;
    score: number;
  } | null = null;
  private disposed = false;

  constructor(
    initialRoomId: string,
    onInfoUpdate: (info: MultiplayerSnapshotInfo) => void
  ) {
    this.roomId = sanitizeRoomId(initialRoomId);
    this.driverName = 'Driver';
    this.onInfoUpdate = onInfoUpdate;

    this.unsubAuth = onAuthStateChanged(auth, (user) => {
      if (this.disposed) return;
      const prevUid = this.currentUser?.uid ?? null;
      const nextUid = user?.uid ?? null;

      if (prevUid && prevUid !== nextUid) {
        void this.cleanupPeerDoc(this.roomId, prevUid);
      }

      this.currentUser = user;
      if (!this.customNameSet && user?.displayName) {
        this.driverName = sanitizeDriverName(user.displayName);
      }

      if (user && user.emailVerified) {
        void this.connectToRoom(this.roomId);
      } else {
        this.teardownRoomListener();
        this.peers = [];
        this.roomReady = false;
        this.errorMessage = user && !user.emailVerified
          ? 'Please sign in with a verified Google account to join multiplayer.'
          : null;
        this.status = 'offline-auth';
        this.emitInfo();
      }
    });
  }

  private emitInfo() {
    this.onInfoUpdate({
      status: this.status,
      roomId: this.roomId,
      userUid: this.currentUser?.uid ?? null,
      driverName: this.driverName,
      peers: this.peers,
      errorMessage: this.errorMessage,
    });
  }

  public setDriverName(name: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    this.customNameSet = true;
    this.driverName = sanitizeDriverName(trimmed);
    this.lastSentSignature = null;
    this.emitInfo();
  }

  public async setRoomId(nextRoomId: string) {
    const sanitized = sanitizeRoomId(nextRoomId);
    if (sanitized === this.roomId) return;

    const uid = this.currentUser?.uid;
    if (uid) {
      await this.cleanupPeerDoc(this.roomId, uid);
    }
    this.roomId = sanitized;
    this.peers = [];
    this.lastSentSignature = null;

    if (this.currentUser && this.currentUser.emailVerified) {
      await this.connectToRoom(this.roomId);
    } else {
      this.emitInfo();
    }
  }

  private teardownRoomListener() {
    if (this.unsubPeers) {
      this.unsubPeers();
      this.unsubPeers = null;
    }
  }

  private async ensureRoomExists(roomId: string, uid: string) {
    const roomPath = `rooms/${roomId}`;
    const roomDocRef = doc(db, 'rooms', roomId);
    let snap;
    try {
      snap = await getDoc(roomDocRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, roomPath);
    }
    if (!snap.exists()) {
      try {
        await setDoc(roomDocRef, {
          id: roomId,
          title: roomId.slice(0, 64),
          isPublic: true,
          createdBy: uid,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, roomPath);
      }
    }
  }

  private async connectToRoom(roomId: string) {
    const user = this.currentUser;
    if (!user || this.disposed) return;

    this.teardownRoomListener();
    this.roomReady = false;
    this.status = 'connecting';
    this.errorMessage = null;
    this.emitInfo();

    try {
      await this.ensureRoomExists(roomId, user.uid);
      if (this.disposed || this.roomId !== roomId) return;

      this.roomReady = true;
      const peersPath = `rooms/${roomId}/peers`;
      const peersQuery = query(
        collection(db, 'rooms', roomId, 'peers'),
        where('isPublic', '==', true),
        limit(25)
      );

      this.unsubPeers = onSnapshot(
        peersQuery,
        (snapshot) => {
          const activePeers: MultiplayerPeer[] = [];
          const now = Date.now();
          snapshot.forEach((docSnap) => {
            const data = docSnap.data() as MultiplayerPeer & {
              updatedAt?: {toMillis?: () => number};
            };
            if (data.id !== user.uid) {
              const updatedAtMs = data.updatedAt?.toMillis?.() ?? now;
              if (now - updatedAtMs < 22000) {
                activePeers.push(data);
              }
            }
          });
          this.peers = activePeers;
          this.status = 'connected';
          this.errorMessage = null;
          this.emitInfo();
        },
        (err) => {
          this.status = 'error';
          this.roomReady = false;
          this.errorMessage =
            err instanceof Error ? err.message : 'Multiplayer listener error';
          this.emitInfo();
          try {
            handleFirestoreError(err, OperationType.LIST, peersPath);
          } catch {
            // Structured error already logged inside handleFirestoreError
          }
        }
      );

      this.status = 'connected';
      this.emitInfo();
    } catch (err) {
      if (this.disposed) return;
      this.roomReady = false;
      this.status = 'error';
      this.errorMessage =
        err instanceof Error ? err.message : 'Failed to connect to multiplayer room';
      this.emitInfo();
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
    isBoosting: boolean;
    score: number;
  }) {
    const user = this.currentUser;
    if (
      this.disposed ||
      !user ||
      !user.emailVerified ||
      !this.roomReady ||
      this.status !== 'connected'
    ) {
      return;
    }

    const now = Date.now();
    const elapsed = now - this.lastSentTime;
    if (elapsed < 300) return;

    const prev = this.lastSentSignature;
    const movedDist = prev
      ? Math.hypot(state.x - prev.x, state.y - prev.y, state.z - prev.z)
      : 999;
    const headingDelta = prev
      ? Math.abs(state.headingRad - prev.headingRad)
      : 999;
    const stateChanged =
      !prev ||
      movedDist >= 0.18 ||
      headingDelta >= 0.035 ||
      state.inVehicle !== prev.inVehicle ||
      state.isBoosting !== prev.isBoosting ||
      state.carVariant !== prev.carVariant ||
      state.score !== prev.score;

    // Skip no-op writes when parked/idle; keep alive with an 8s heartbeat
    if (!stateChanged && elapsed < 8000) return;

    this.lastSentTime = now;
    this.lastSentSignature = {
      x: state.x,
      y: state.y,
      z: state.z,
      headingRad: state.headingRad,
      inVehicle: state.inVehicle,
      isBoosting: state.isBoosting,
      carVariant: state.carVariant,
      score: state.score,
    };

    const peerPath = `rooms/${this.roomId}/peers/${user.uid}`;
    const peerDoc = doc(db, 'rooms', this.roomId, 'peers', user.uid);
    const payload = {
      id: user.uid,
      ownerId: user.uid,
      roomId: this.roomId,
      name: sanitizeDriverName(this.driverName),
      carVariant: state.carVariant.slice(0, 32) || 'apex-gt',
      paintHex: Math.round(Number.isFinite(state.paintHex) ? state.paintHex : 0x3b82f6),
      x: Number.isFinite(state.x) ? Number(state.x.toFixed(3)) : 0,
      y: Number.isFinite(state.y) ? Number(state.y.toFixed(3)) : 0,
      z: Number.isFinite(state.z) ? Number(state.z.toFixed(3)) : 0,
      headingRad: Number.isFinite(state.headingRad)
        ? Number(state.headingRad.toFixed(4))
        : 0,
      speedKmh: Number.isFinite(state.speedKmh)
        ? Number(state.speedKmh.toFixed(1))
        : 0,
      steerAngle: Number.isFinite(state.steerAngle)
        ? Number(state.steerAngle.toFixed(4))
        : 0,
      wheelSpinRad: Number.isFinite(state.wheelSpinRad)
        ? Number(state.wheelSpinRad.toFixed(3))
        : 0,
      inVehicle: Boolean(state.inVehicle),
      isBoosting: Boolean(state.isBoosting),
      score: Math.max(0, Math.round(Number.isFinite(state.score) ? state.score : 0)),
      isPublic: true,
      updatedAt: serverTimestamp(),
    };

    void setDoc(peerDoc, payload).catch((err) => {
      try {
        handleFirestoreError(err, OperationType.WRITE, peerPath);
      } catch {
        // Already logged cleanly via handleFirestoreError
      }
    });
  }

  private async cleanupPeerDoc(roomId: string, uid: string) {
    const peerPath = `rooms/${roomId}/peers/${uid}`;
    try {
      await deleteDoc(doc(db, 'rooms', roomId, 'peers', uid));
    } catch {
      // Best-effort cleanup on disconnect/room switch
      void peerPath;
    }
  }

  public disconnect() {
    this.disposed = true;
    this.teardownRoomListener();
    if (this.unsubAuth) {
      this.unsubAuth();
      this.unsubAuth = null;
    }
    const uid = this.currentUser?.uid;
    if (uid) {
      void this.cleanupPeerDoc(this.roomId, uid);
    }
  }
}
