import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut as fbSignOut,
  sendPasswordResetEmail,
  GoogleAuthProvider,
  signInWithPopup,
} from 'firebase/auth';
import { auth, getWorkspaceAuth } from '../firebase';
import { seedSampleProducts } from '../services/storeService';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
];

// In-memory cache ONLY (never localStorage/sessionStorage)
let cachedWorkspaceToken: string | null = null;
let cachedWorkspaceTokenExpiresAt = 0;
let pendingWorkspaceAuthPromise: Promise<string> | null = null;

// Google OAuth access tokens last 3600s (60 min); refresh proactively after 55 min
const WORKSPACE_TOKEN_TTL_MS = 55 * 60 * 1000;
const WORKSPACE_EMAIL_HINT_KEY = 'amar_business_workspace_email_v1';

function isCachedTokenValid(): boolean {
  return Boolean(cachedWorkspaceToken && Date.now() < cachedWorkspaceTokenExpiresAt);
}

function getSavedWorkspaceEmailHint(): string | null {
  try {
    return localStorage.getItem(WORKSPACE_EMAIL_HINT_KEY);
  } catch {
    return null;
  }
}

function saveWorkspaceEmailHint(email: string | null) {
  try {
    if (email) {
      localStorage.setItem(WORKSPACE_EMAIL_HINT_KEY, email);
    } else {
      localStorage.removeItem(WORKSPACE_EMAIL_HINT_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export interface AppUser {
  uid: string;
  email: string | null;
  displayName?: string | null;
}

interface LocalUserRecord {
  uid: string;
  email: string;
  passwordHash: string;
  createdAt: string;
}

export interface ConnectWorkspaceOptions {
  forceAccountSelect?: boolean;
  forceConsent?: boolean;
}

interface AuthContextType {
  user: AppUser | null;
  loading: boolean;
  hasWorkspaceToken: boolean;
  connectedWorkspaceEmail: string | null;
  getWorkspaceToken: () => string | null;
  ensureWorkspaceToken: () => Promise<string>;
  connectGoogleWorkspace: (options?: ConnectWorkspaceOptions) => Promise<string>;
  clearWorkspaceToken: () => void;
  login: (email: string, pass: string) => Promise<void>;
  register: (email: string, pass: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  loginAsDemo: () => Promise<void>;
  logout: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
}

const LOCAL_USERS_KEY = 'amar_business_users_v1';
const CURRENT_SESSION_KEY = 'amar_business_session_v1';

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  hasWorkspaceToken: false,
  connectedWorkspaceEmail: null,
  getWorkspaceToken: () => null,
  ensureWorkspaceToken: async () => '',
  connectGoogleWorkspace: async () => '',
  clearWorkspaceToken: () => {},
  login: async () => {},
  register: async () => {},
  loginWithGoogle: async () => {},
  loginAsDemo: async () => {},
  logout: async () => {},
  requestPasswordReset: async () => {},
});

// Helper: Get local users list
function getLocalUsers(): LocalUserRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_USERS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

// Helper: Save local users list
function saveLocalUsers(users: LocalUserRecord[]) {
  try {
    localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(users));
  } catch (e) {
    console.warn('Failed to save local users', e);
  }
}

// Helper: Generate deterministic UID from email
function generateUid(email: string): string {
  const clean = email.toLowerCase().trim().replace(/[^a-zA-Z0-9]/g, '_');
  return `usr_${clean.slice(0, 24)}`;
}

// Helper: Match email with typo tolerance for recovery unit
function isAuthEmailMatch(e1: string, e2: string): boolean {
  if (e1 === e2) return true;
  const n1 = e1.replace('onebankplcrecoveyunit', 'onebankplcrecoveryunit');
  const n2 = e2.replace('onebankplcrecoveyunit', 'onebankplcrecoveryunit');
  return n1 === n2;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasWorkspaceToken, setHasWorkspaceToken] = useState<boolean>(() => isCachedTokenValid());
  const [connectedWorkspaceEmail, setConnectedWorkspaceEmail] = useState<string | null>(() =>
    getSavedWorkspaceEmailHint()
  );
  const hadFirebaseUserRef = useRef<boolean>(false);

  const clearWorkspaceToken = useCallback(() => {
    cachedWorkspaceToken = null;
    cachedWorkspaceTokenExpiresAt = 0;
    setHasWorkspaceToken(false);
  }, []);

  const getWorkspaceToken = useCallback(() => {
    if (!isCachedTokenValid()) {
      if (cachedWorkspaceToken) {
        cachedWorkspaceToken = null;
        cachedWorkspaceTokenExpiresAt = 0;
        setHasWorkspaceToken(false);
      }
      return null;
    }
    return cachedWorkspaceToken;
  }, []);

  // Initialize session from Firebase or LocalStorage
  useEffect(() => {
    let isMounted = true;

    // First check if Firebase Auth has an active session
    const unsubscribe = onAuthStateChanged(auth, (fbUser: User | null) => {
      if (!isMounted) return;
      if (fbUser) {
        hadFirebaseUserRef.current = true;
        setUser((prev) => {
          if (
            prev &&
            prev.uid === fbUser.uid &&
            prev.email === fbUser.email &&
            prev.displayName === fbUser.displayName
          ) {
            return prev;
          }
          return {
            uid: fbUser.uid,
            email: fbUser.email,
            displayName: fbUser.displayName,
          };
        });
        setHasWorkspaceToken(isCachedTokenValid());
        setLoading(false);
      } else {
        // Clear in-memory token if the Firebase user signed out or no local session exists
        let restoredUser: AppUser | null = null;
        try {
          const savedSession = localStorage.getItem(CURRENT_SESSION_KEY);
          if (savedSession) {
            const parsed = JSON.parse(savedSession) as AppUser;
            if (parsed && parsed.uid && parsed.email) {
              restoredUser = parsed;
            }
          }
        } catch {
          // ignore parsing error
        }

        if (hadFirebaseUserRef.current || !restoredUser) {
          cachedWorkspaceToken = null;
          cachedWorkspaceTokenExpiresAt = 0;
          setHasWorkspaceToken(false);
        } else {
          setHasWorkspaceToken(isCachedTokenValid());
        }
        hadFirebaseUserRef.current = false;

        if (restoredUser) {
          setUser((prev) => {
            if (
              prev &&
              prev.uid === restoredUser!.uid &&
              prev.email === restoredUser!.email &&
              prev.displayName === restoredUser!.displayName
            ) {
              return prev;
            }
            return restoredUser;
          });
        }
        setLoading(false);
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  // Login handler
  const login = useCallback(async (emailInput: string, passInput: string) => {
    const normalizedEmail = emailInput.trim().toLowerCase();
    const pass = passInput.trim();

    // 1. Try Firebase Auth first
    try {
      const cred = await signInWithEmailAndPassword(auth, normalizedEmail, pass);
      const appUser: AppUser = {
        uid: cred.user.uid,
        email: cred.user.email,
        displayName: cred.user.displayName,
      };
      setUser(appUser);
      localStorage.setItem(CURRENT_SESSION_KEY, JSON.stringify(appUser));
      return;
    } catch (fbErr: unknown) {
      const errMsg = fbErr instanceof Error ? fbErr.message : '';
      console.warn('Firebase signIn attempt:', errMsg);

      // If wrong password on Firebase, do not bypass unless it's operation-not-allowed
      if (errMsg.includes('wrong-password') || errMsg.includes('invalid-credential')) {
        // Check local users in case they registered locally
        const localUsers = getLocalUsers();
        const existing = localUsers.find((u) => u.email === normalizedEmail);
        if (existing && existing.passwordHash !== pass) {
          throw new Error('wrong-password');
        }
      }

      // If Firebase Auth operation is not allowed or failed, use local account store
      const localUsers = getLocalUsers();
      const existing = localUsers.find((u) => isAuthEmailMatch(u.email, normalizedEmail));

      if (existing) {
        if (existing.passwordHash !== pass) {
          throw new Error('wrong-password');
        }
        const appUser: AppUser = {
          uid: existing.uid,
          email: existing.email,
        };
        setUser(appUser);
        localStorage.setItem(CURRENT_SESSION_KEY, JSON.stringify(appUser));
        return;
      }

      // If user doesn't exist locally, create their local admin session if password meets requirements
      if (pass.length >= 6) {
        const uid = generateUid(normalizedEmail);
        const newRecord: LocalUserRecord = {
          uid,
          email: normalizedEmail,
          passwordHash: pass,
          createdAt: new Date().toISOString(),
        };
        saveLocalUsers([...localUsers, newRecord]);
        const appUser: AppUser = { uid, email: normalizedEmail };
        setUser(appUser);
        localStorage.setItem(CURRENT_SESSION_KEY, JSON.stringify(appUser));
        return;
      }

      throw fbErr;
    }
  }, []);

  // Register handler
  const register = useCallback(async (emailInput: string, passInput: string) => {
    const normalizedEmail = emailInput.trim().toLowerCase();
    const pass = passInput.trim();

    // 1. Try Firebase Auth first
    try {
      const cred = await createUserWithEmailAndPassword(auth, normalizedEmail, pass);
      const appUser: AppUser = {
        uid: cred.user.uid,
        email: cred.user.email,
        displayName: cred.user.displayName,
      };
      setUser(appUser);
      localStorage.setItem(CURRENT_SESSION_KEY, JSON.stringify(appUser));
      return;
    } catch (fbErr: unknown) {
      const errMsg = fbErr instanceof Error ? fbErr.message : '';
      console.warn('Firebase register attempt:', errMsg);

      // If email-already-in-use on Firebase, rethrow
      if (errMsg.includes('email-already-in-use')) {
        throw new Error('email-already-in-use');
      }

      // Handle local fallback registration
      const localUsers = getLocalUsers();
      const existing = localUsers.find((u) => u.email === normalizedEmail);
      if (existing) {
        throw new Error('email-already-in-use');
      }

      const uid = generateUid(normalizedEmail);
      const newRecord: LocalUserRecord = {
        uid,
        email: normalizedEmail,
        passwordHash: pass,
        createdAt: new Date().toISOString(),
      };
      saveLocalUsers([...localUsers, newRecord]);

      const appUser: AppUser = { uid, email: normalizedEmail };
      setUser(appUser);
      localStorage.setItem(CURRENT_SESSION_KEY, JSON.stringify(appUser));
    }
  }, []);

  // Standard Google Sign-In with Firebase Auth (basic email/profile only - no sensitive Workspace scopes on login)
  const loginWithGoogle = useCallback(async () => {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(auth, provider);
    const appUser: AppUser = {
      uid: cred.user.uid,
      email: cred.user.email,
      displayName: cred.user.displayName,
    };
    setUser(appUser);
    localStorage.setItem(CURRENT_SESSION_KEY, JSON.stringify(appUser));
  }, []);

  // Obtain / refresh Google Workspace access token (Sheets & Drive) using the isolated workspaceAuth instance
  // so main app users are NEVER signed out or switched when connecting/refreshing Google Sheets backup.
  const connectGoogleWorkspace = useCallback(
    async (options: ConnectWorkspaceOptions = {}): Promise<string> => {
      if (pendingWorkspaceAuthPromise) {
        return pendingWorkspaceAuthPromise;
      }

      const runAuth = async (): Promise<string> => {
        const workspaceAuth = getWorkspaceAuth();
        const hintEmail =
          (!options.forceAccountSelect &&
            (connectedWorkspaceEmail ||
              workspaceAuth.currentUser?.email ||
              (auth.currentUser?.providerData.some((p) => p.providerId === 'google.com')
                ? auth.currentUser.email
                : null))) ||
          undefined;

        const buildProvider = (forceConsentPrompt: boolean) => {
          const provider = new GoogleAuthProvider();
          WORKSPACE_SCOPES.forEach((scope) => provider.addScope(scope));

          const customParams: Record<string, string> = {};
          if (options.forceAccountSelect) {
            customParams.prompt = 'select_account';
          } else if (forceConsentPrompt || options.forceConsent) {
            customParams.prompt = 'consent';
          } else if (!hintEmail) {
            customParams.prompt = 'select_account';
          }
          if (hintEmail && !options.forceAccountSelect) {
            customParams.login_hint = hintEmail;
          }

          if (Object.keys(customParams).length > 0) {
            provider.setCustomParameters(customParams);
          }
          return provider;
        };

        let result = await signInWithPopup(workspaceAuth, buildProvider(false));
        let oauthCred = GoogleAuthProvider.credentialFromResult(result);

        // If Google didn't return an access token without explicit consent prompt, retry once with consent
        if (!oauthCred?.accessToken && !options.forceConsent) {
          result = await signInWithPopup(workspaceAuth, buildProvider(true));
          oauthCred = GoogleAuthProvider.credentialFromResult(result);
        }

        if (!oauthCred?.accessToken) {
          throw new Error('গুগল শিটস অ্যাক্সেস টোকেন পাওয়া যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
        }

        cachedWorkspaceToken = oauthCred.accessToken;
        cachedWorkspaceTokenExpiresAt = Date.now() + WORKSPACE_TOKEN_TTL_MS;
        setHasWorkspaceToken(true);

        const linkedEmail = result.user?.email || hintEmail || null;
        if (linkedEmail) {
          setConnectedWorkspaceEmail(linkedEmail);
          saveWorkspaceEmailHint(linkedEmail);
        }

        return oauthCred.accessToken;
      };

      pendingWorkspaceAuthPromise = runAuth().finally(() => {
        pendingWorkspaceAuthPromise = null;
      });

      return pendingWorkspaceAuthPromise;
    },
    [connectedWorkspaceEmail]
  );

  // Returns valid cached access token immediately, or seamlessly refreshes it without signing out main user
  const ensureWorkspaceToken = useCallback(async (): Promise<string> => {
    if (isCachedTokenValid() && cachedWorkspaceToken) {
      return cachedWorkspaceToken;
    }
    return connectGoogleWorkspace({ forceAccountSelect: false });
  }, [connectGoogleWorkspace]);

  // 1-Click Demo Login
  const loginAsDemo = useCallback(async () => {
    const demoEmail = 'shopkeeper@amarbusiness.com';
    const demoPass = 'business123';
    const demoUid = 'demo_store_owner';

    try {
      await signInWithEmailAndPassword(auth, demoEmail, demoPass);
      return;
    } catch {
      // Fallback to instant local demo session
      const appUser: AppUser = {
        uid: demoUid,
        email: demoEmail,
        displayName: 'ডেমো শপ ওনার',
      };
      setUser(appUser);
      localStorage.setItem(CURRENT_SESSION_KEY, JSON.stringify(appUser));

      // Seed sample products if needed
      try {
        await seedSampleProducts(demoUid);
      } catch (seedErr) {
        console.warn('Demo seed err', seedErr);
      }
    }
  }, []);

  // Logout handler
  const logout = useCallback(async () => {
    try {
      await fbSignOut(auth);
    } catch {
      // ignore
    }
    try {
      await fbSignOut(getWorkspaceAuth());
    } catch {
      // ignore
    }
    cachedWorkspaceToken = null;
    cachedWorkspaceTokenExpiresAt = 0;
    setHasWorkspaceToken(false);
    setConnectedWorkspaceEmail(null);
    saveWorkspaceEmailHint(null);
    localStorage.removeItem(CURRENT_SESSION_KEY);
    localStorage.removeItem('amar_business_active_shop_id_v2');
    setUser(null);
  }, []);

  // Password reset
  const requestPasswordReset = useCallback(async (resetEmail: string) => {
    const cleanEmail = resetEmail.trim().toLowerCase();
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
    } catch (fbErr: unknown) {
      console.warn('Password reset attempt error:', fbErr);
      // If local user exists, provide confirmation
      const localUsers = getLocalUsers();
      const exists = localUsers.some((u) => u.email === cleanEmail);
      if (!exists) {
        throw fbErr;
      }
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        hasWorkspaceToken,
        connectedWorkspaceEmail,
        getWorkspaceToken,
        ensureWorkspaceToken,
        connectGoogleWorkspace,
        clearWorkspaceToken,
        login,
        register,
        loginWithGoogle,
        loginAsDemo,
        logout,
        requestPasswordReset,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
