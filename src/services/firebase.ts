import {initializeApp} from 'firebase/app';
import {getFirestore} from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyDummyKeyForApexDrive99',
  authDomain: 'apex-drive-demo.firebaseapp.com',
  projectId: 'apex-drive-demo',
  storageBucket: 'apex-drive-demo.appspot.com',
  messagingSenderId: '1234567890',
  appId: '1:1234567890:web:abcdef',
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
