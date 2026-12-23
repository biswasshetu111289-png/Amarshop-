import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  Auth,
  getAuth,
  initializeAuth,
  inMemoryPersistence,
  browserPopupRedirectResolver,
} from 'firebase/auth';
import { initializeFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const WORKSPACE_APP_NAME = 'amar-business-workspace-oauth';

const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();

export const auth = getAuth(app);

let workspaceAuthInstance: Auth | null = null;

/**
 * Isolated secondary Auth instance used solely for Google Workspace (Sheets/Drive) OAuth popups.
 * Keeping this separate ensures main app users (Email/Password, Demo, or Google login)
 * are NEVER signed out or switched when connecting or refreshing Google Sheets backup tokens.
 */
export function getWorkspaceAuth(): Auth {
  if (workspaceAuthInstance) return workspaceAuthInstance;
  const existing = getApps().find((a) => a.name === WORKSPACE_APP_NAME);
  const workspaceApp = existing || initializeApp(firebaseConfig, WORKSPACE_APP_NAME);
  try {
    workspaceAuthInstance = initializeAuth(workspaceApp, {
      persistence: inMemoryPersistence,
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    workspaceAuthInstance = getAuth(workspaceApp);
  }
  return workspaceAuthInstance;
}

// Always bind to the provisioned applet Firestore database so config updates (like OAuth setup)
// never silently fall back to an empty '(default)' database.
const PROVISIONED_DB_FALLBACK = 'ai-studio-178bc3d9-39ab-4dff-9ba5-5071f98b0ccf';
const rawConfig = firebaseConfig as Record<string, any>;
const databaseId =
  rawConfig.firestoreDatabaseId && rawConfig.firestoreDatabaseId !== '(default)'
    ? rawConfig.firestoreDatabaseId
    : rawConfig.projectId === 'gen-lang-client-0484197142'
    ? PROVISIONED_DB_FALLBACK
    : '(default)';

export const db = initializeFirestore(app, {}, databaseId);

// Validate connection to Firestore on boot
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

export default app;
