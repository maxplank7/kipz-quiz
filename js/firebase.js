// Firebase-verbinding (publieke config; beveiliging zit in firestore.rules)
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, deleteField, collection, writeBatch, onSnapshot, serverTimestamp }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const firebaseConfig = {
  apiKey: 'AIzaSyC0DYTfOi_qZQTomk8wqI90rnQvTdWn3EE',
  authDomain: 'kipz-quiz.firebaseapp.com',
  projectId: 'kipz-quiz',
  storageBucket: 'kipz-quiz.firebasestorage.app',
  messagingSenderId: '124972471583',
  appId: '1:124972471583:web:a426076f527e906fee4c2a'
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
// Offline cache: werkt verder zonder netwerk en synchroniseert zodra het terug is
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});

export const ADMINS = ['maxim.verplanken@gmail.com', 'maxim@juntos-juntos.com'];

export const login = () => signInWithPopup(auth, new GoogleAuthProvider());
export const logout = () => signOut(auth);
export { onAuthStateChanged, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, deleteField, collection, writeBatch, onSnapshot, serverTimestamp };
