import { apiStorageNamespace } from "./lib/apiTransport";
import { setOwnerFeatureAccess } from "./lib/features";
import { rememberLogin } from "./lib/newDeviceNotice";
import { forgetAccountOnThisDevice } from "./lib/vaultLocal";
import { hasAppUpdateGuard, useAppUpdateGuard } from "./lib/appUpdateSafety";
import type { BrowserCaptureRequest, BrowserThreadRequest } from "./lib/browserWorkspace";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import AuthLanding from "./components/AuthLanding";
import OAuthConsent from "./components/OAuthConsent";
import PlanPicker from "./components/PlanPicker";
import { AUTH_PATHS, resolveSiteRoute, type SiteRoute } from "./lib/siteRoutes";
import { loadRichDocumentEditor } from "./components/LazyRichDocumentEditor";
import {
  requestAuthSession, requestBillingDashboard, requestConfirmCheckoutSession, requestCreateBillingPortalSession, requestCreateTopUpSession,
  requestCreateCheckoutSession, requestUpgradeToPlus, requestLogin, requestLogout, requestPasswordReset,
  requestPasswordResetConfirm, requestVerifyEmail, requestSignup, requestUpdateApiKeys, requestUpdateProfile, requestChangePassword, requestDeleteAccount, ApiError,
} from "./lib/api";
import { rememberOfflineUser, loadOfflineUser, forgetOfflineUser } from "./lib/offlineSession";
import { readDesktopMode, switchDesktopMode } from "./lib/desktopMode";
import { isDesktopApp } from "./lib/platform";
import { getNextTheme, loadInitialTheme, syncTheme, THEME_STORAGE_KEY, type ThemeMode } from "./lib/appearance";
import { writeSyncedSetting } from "./lib/interfaceSettings";
import { getCheckoutConfirmationNotice, getCheckoutReturn } from "./lib/billing";
import DictationControl from "./components/DictationControl";
import DesktopAppPrompt from "./components/DesktopAppPrompt";
import { isGuestPath } from "./lib/guestMode";
import { syncPaper } from "./lib/quietPage";
import type { ApiKeyProvider, AuthenticatedUser, BillingDashboardData, BillingPlan } from "./types";

// Documents open in the block editor, so fetch its chunk alongside the workspace rather than after it renders.
let workspaceModule: Promise<typeof import("./WorkspaceApp")> | null = null;
function loadWorkspaceApp() {
  if (!workspaceModule) {
    void loadRichDocumentEditor();
    workspaceModule = import("./WorkspaceApp");
  }
  return workspaceModule;
}
const WorkspaceApp = lazy(loadWorkspaceApp);
const GuestApp = lazy(() => import("./components/GuestApp"));
// Signed-in people go straight to the workspace, so the public pages load only when shown.
const MarketingSite = lazy(() => import("./components/MarketingSite"));
/** Start loading the workspace code early, e.g. while the extension connects to its page. */
export function preloadWorkspace() { void loadWorkspaceApp(); }
type AuthStatus = "checking" | "authenticated" | "unauthenticated";
const INITIAL_THEME = loadInitialTheme();
syncTheme(INITIAL_THEME);
syncPaper();

function getErrorText(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

export interface AppProps {
  extension?: {
    serverUrl: string;
    userId?: string;
    onConnect(): void;
    onLogout(): Promise<void>;
    openExternal(url: string): void;
  };
  browserCaptureRequest?: BrowserCaptureRequest | null;
  onBrowserCaptureHandled?: (id: string) => void;
  browserThreadRequests?: readonly BrowserThreadRequest[] | null;
  onBrowserThreadHandled?: (request: BrowserThreadRequest) => void;
}

export default function App(props: AppProps = {}) {
  // The free trial is its own page: links into and out of it load the page fresh,
  // so the guest's in-browser API never serves a signed-in workspace.
  const [guest] = useState(() => !props.extension && window.location.protocol !== "margin:" && isGuestPath(window.location.pathname));
  return guest ? <GuestTrial /> : <MemberApp {...props} />;
}

function GuestTrial() {
  const [theme, setTheme] = useState<ThemeMode>(INITIAL_THEME);
  useEffect(() => {
    syncTheme(theme);
    writeSyncedSetting(THEME_STORAGE_KEY, theme);
  }, [theme]);
  return <Suspense fallback={<div className="app-shell" aria-busy="true" />}><GuestApp theme={theme} onSetTheme={setTheme} /></Suspense>;
}

function MemberApp({ extension, browserCaptureRequest, onBrowserCaptureHandled, browserThreadRequests, onBrowserThreadHandled }: AppProps) {
  // Removing a used reset token must not restart session hydration and race a new login.
  const [hasPasswordResetToken] = useState(() => new URLSearchParams(window.location.search).has("reset_token"));
  const [theme, setTheme] = useState<ThemeMode>(INITIAL_THEME);
  // A returning visitor opens the workspace saved on this device straight away and the session is
  // confirmed in the background instead of behind a spinner. Server endpoints still check the cookie.
  const [savedUser] = useState(() => {
    if (extension) {
      const saved = extension.userId ? loadOfflineUser() : null;
      return saved?.id === extension.userId ? saved : null;
    }
    if (hasPasswordResetToken) return null;
    // Sign-in, consent and marketing pages wait for the real answer; they show something else when signed in.
    const initialRoute = resolveSiteRoute(window.location, false);
    return initialRoute.kind === "app" || (initialRoute.kind === "marketing" && initialRoute.page === "home") ? loadOfflineUser() : null;
  });
  const [authStatus, setAuthStatus] = useState<AuthStatus>(savedUser ? "authenticated" : "checking");
  const [authUser, setAuthUser] = useState<AuthenticatedUser | null>(savedUser);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [billingError, setBillingError] = useState<string | null>(null);
  const [billingSubmitting, setBillingSubmitting] = useState(false);
  const [billingDashboard, setBillingDashboard] = useState<BillingDashboardData | null>(null);
  const [billingDashboardLoading, setBillingDashboardLoading] = useState(false);
  const [billingDashboardError, setBillingDashboardError] = useState<string | null>(null);
  const [billingOpenRequest, setBillingOpenRequest] = useState(0);
  const [checkoutReturn, setCheckoutReturn] = useState(() => getCheckoutReturn(new URLSearchParams(window.location.search)));
  const [billingPortalReturn, setBillingPortalReturn] = useState(() => new URLSearchParams(window.location.search).get("billing") === "return");
  const [route, setRoute] = useState<SiteRoute>(() => resolveSiteRoute(window.location, Boolean(extension)));
  // Features not ready for everyone show only for the accounts the server names.
  useEffect(() => {
    if (!authUser) setOwnerFeatureAccess([]);
    else if (Array.isArray(authUser.ownerFeatures)) setOwnerFeatureAccess(authUser.ownerFeatures);
  }, [authUser]);
  const authUserIdRef = useRef(authUser?.id);
  authUserIdRef.current = authUser?.id;
  const billingRefreshSequence = useRef(0);
  useAppUpdateGuard("app", {
    check: () => {
      if (authStatus === "checking" || authSubmitting || billingSubmitting || (authStatus === "authenticated" && !hasAppUpdateGuard("workspace"))) return "A tab is still opening or completing an account operation. Try again when it finishes.";
      if (authStatus === "unauthenticated" && [...document.querySelectorAll<HTMLInputElement>("form input")].some((input) => input.type !== "hidden" && input.value)) return "Finish or clear the sign-in form in each tab before restarting.";
      return null;
    },
  });

  const refreshBilling = useCallback(async () => {
    const userId = authUserIdRef.current;
    if (!userId) return;
    const sequence = ++billingRefreshSequence.current;
    setBillingDashboardLoading(true);
    setBillingDashboardError(null);
    try {
      const dashboard = await requestBillingDashboard(userId);
      if (authUserIdRef.current !== userId || sequence !== billingRefreshSequence.current) return;
      setBillingDashboard(dashboard);
      if (dashboard.user?.id === userId) {
        rememberOfflineUser(dashboard.user);
        setAuthUser(dashboard.user);
      }
    } catch (error) {
      if (authUserIdRef.current === userId && sequence === billingRefreshSequence.current) {
        setBillingDashboardError(getErrorText(error, "Unable to refresh your billing information."));
      }
    } finally {
      if (authUserIdRef.current === userId && sequence === billingRefreshSequence.current) setBillingDashboardLoading(false);
    }
  }, []);

  const [billingNotice, setBillingNotice] = useState<{
    kind: "error" | "info" | "success";
    message: string;
  } | null>(null);

  // The emailed confirmation link opens the app with its token: confirm the address, and take the token out of the address bar.
  useEffect(() => {
    if (extension) return;
    const params = new URLSearchParams(window.location.search);
    const token = params.get("verify_email");
    if (!token) return;
    params.delete("verify_email");
    const rest = params.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
    void requestVerifyEmail(token).then(() => {
      setAuthUser((current) => current ? { ...current, emailVerified: true } : current);
      setBillingNotice({ kind: "success", message: "Your email is confirmed." });
    }, (error) => setBillingNotice({ kind: "error", message: getErrorText(error, "This confirmation link didn't work. Send a new one from Settings.") }));
  }, [extension]);

  const navigate = useCallback((path: string) => {
    window.history.pushState({}, "", path);
    setRoute(resolveSiteRoute(window.location, Boolean(extension)));
  }, [extension]);

  useEffect(() => {
    const followHistory = () => setRoute(resolveSiteRoute(window.location, Boolean(extension)));
    window.addEventListener("popstate", followHistory);
    return () => window.removeEventListener("popstate", followHistory);
  }, [extension]);

  // A signed-in visitor on /login or /signup belongs in the workspace at the root URL.
  useEffect(() => {
    if (authStatus !== "authenticated" || route.kind !== "auth") return;
    window.history.replaceState({}, "", "/");
    setRoute(resolveSiteRoute(window.location, Boolean(extension)));
  }, [authStatus, route.kind, extension]);

  // Signing out from the workspace lands on the sign-in form rather than the marketing home page.
  function showSignIn() {
    if (route.kind !== "marketing") return;
    window.history.replaceState({}, "", AUTH_PATHS.login);
    setRoute({ kind: "auth", mode: "login" });
  }

  useEffect(() => {
    syncTheme(theme);

    writeSyncedSetting(THEME_STORAGE_KEY, theme);
  }, [theme]);

  // Follow a theme chosen in another window of the same origin, such as the
  // extension's settings page or a second app tab.
  useEffect(() => {
    const followStoredTheme = (event: StorageEvent) => {
      if (event.key === THEME_STORAGE_KEY && (event.newValue === "light" || event.newValue === "dark")) setTheme(event.newValue);
    };
    window.addEventListener("storage", followStoredTheme);
    return () => window.removeEventListener("storage", followStoredTheme);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function hydrateAuthSession() {
      if (hasPasswordResetToken) {
        setAuthUser(null);
        setAuthStatus("unauthenticated");
        setAuthError(null);
        return;
      }

      try {
        if (!navigator.onLine) throw new Error("You are offline. Opening the files saved on this device.");
        const user = await requestAuthSession();
        if (cancelled) {
          return;
        }

        if (extension?.userId && user && user.id !== extension.userId) {
          throw new ApiError(409, "The extension account changed. Reconnect Margin Chat to open this workspace.");
        }
        if (user) rememberOfflineUser(user); else forgetOfflineUser();
        // The workspace was opened from this device's saved sign-in, which has ended: ask to sign in again.
        if (!user && savedUser) {
          if (resolveSiteRoute(window.location, Boolean(extension)).kind === "marketing") {
            window.history.replaceState({}, "", AUTH_PATHS.login);
            setRoute({ kind: "auth", mode: "login" });
          }
          setAuthUser(null);
          setAuthStatus("unauthenticated");
          setAuthError("Your session expired. Sign in again to continue.");
          return;
        }
        // The desktop app never asks anyone to sign in on its own: signed out, it goes back to running
        // on this computer with no account, unless the person just chose Sign in (the sign-in form).
        const askedToSignIn = (Object.values(AUTH_PATHS) as string[]).includes(window.location.pathname.replace(/\/+$/u, ""));
        if (!user && !askedToSignIn && await readDesktopMode() === "account") {
          if (cancelled) return;
          switchDesktopMode("local");
          return;
        }
        setAuthUser(user);
        setAuthStatus(user ? "authenticated" : "unauthenticated");
        setAuthError(null);
      } catch (error) {
        if (cancelled) {
          return;
        }

        const cachedUser = error instanceof ApiError && [401, 409].includes(error.statusCode) ? null : loadOfflineUser();
        const offlineUser = extension?.userId && cachedUser?.id !== extension.userId ? null : cachedUser;
        setAuthUser(offlineUser);
        setAuthStatus(offlineUser ? "authenticated" : "unauthenticated");
        setAuthError(offlineUser ? null : getErrorText(error, "Unable to verify your session."));
      }
    }

    void hydrateAuthSession();

    return () => {
      cancelled = true;
    };
  }, [hasPasswordResetToken, extension?.serverUrl, extension?.userId]);

  useEffect(() => {
    if (!checkoutReturn || authStatus !== "authenticated" || !authUser?.id) return;
    let cancelled = false;
    const userId = authUser.id;
    setBillingOpenRequest((current) => current + 1);
    async function confirmReturn() {
      try {
        if (checkoutReturn!.kind === "canceled") {
          setBillingNotice({ kind: "info", message: "Checkout was canceled. You can try again whenever you’re ready." });
        } else {
          if (!checkoutReturn!.sessionId) throw new Error("Checkout returned without a session ID. We could not verify a payment; refresh billing to check your balance.");
          const confirmation = await requestConfirmCheckoutSession(checkoutReturn!.sessionId, userId);
          if (cancelled || authUserIdRef.current !== userId) return;
          setBillingNotice(getCheckoutConfirmationNotice(confirmation));
          if (confirmation.user?.id === userId) {
            rememberOfflineUser(confirmation.user);
            setAuthUser(confirmation.user);
          }
        }
        await refreshBilling();
      } catch (error) {
        if (!cancelled && authUserIdRef.current === userId) {
          setBillingNotice({ kind: "error", message: getErrorText(error, "We could not verify your payment. Refresh billing to check its status.") });
          await refreshBilling();
        }
      } finally {
        if (!cancelled && authUserIdRef.current === userId) {
          setCheckoutReturn(null);
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete("checkout");
          cleanUrl.searchParams.delete("session_id");
          window.history.replaceState({}, "", `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
        }
      }
    }
    void confirmReturn();
    return () => { cancelled = true; };
  }, [checkoutReturn, authStatus, authUser?.id, refreshBilling]);

  useEffect(() => {
    if (!billingPortalReturn || checkoutReturn || authStatus !== "authenticated" || !authUser?.id) return;
    let cancelled = false;
    const userId = authUser.id;
    setBillingOpenRequest((current) => current + 1);
    void refreshBilling().then(() => {
      if (cancelled || authUserIdRef.current !== userId) return;
      setBillingPortalReturn(false);
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete("billing");
      window.history.replaceState({}, "", `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
    });
    return () => { cancelled = true; };
  }, [billingPortalReturn, checkoutReturn, authStatus, authUser?.id, refreshBilling]);

  useEffect(() => {
    setBillingDashboard(null);
    setBillingDashboardError(null);
    setBillingDashboardLoading(false);
    billingRefreshSequence.current += 1;
    if (authUser?.id) void refreshBilling();
  }, [authUser?.id, refreshBilling]);

  function handleAuthExpired(
    message = "Your session expired. Sign in again to continue.",
  ) {
    forgetOfflineUser();
    showSignIn();
    setAuthUser(null);
    setAuthStatus("unauthenticated");
    setAuthSubmitting(false);
    setAuthError(message);
    setBillingError(null);
    setBillingNotice(null);
  }

  /**
   * A 401 from a feature request signs out only when the server agrees the
   * session is gone. Some 401s come from elsewhere (such as an AI provider
   * refusing its own key), and those must never cost the user their session.
   */
  async function handleWorkspaceAuthExpired(message?: string) {
    try {
      const user = await requestAuthSession();
      if (user && user.id === authUser?.id) return;
    } catch (error) {
      // Offline or the check itself failed: stay signed in; a real 401 here means signed out.
      if (!(error instanceof ApiError && error.statusCode === 401)) return;
    }
    handleAuthExpired(message);
  }

  async function handleBillingRequired(
    message = "Add money to your prepaid balance before using the hosted models.",
  ) {
    try {
      const user = await requestAuthSession();

      setAuthUser(user);
      setAuthStatus(user ? "authenticated" : "unauthenticated");
      setAuthError(null);
      setBillingError(message);
      setBillingOpenRequest((current) => current + 1);
      void refreshBilling();
    } catch {
      handleAuthExpired(message);
    }
  }

  async function handleLogin(args: { email: string; password: string }) {
    setAuthSubmitting(true);
    setAuthError(null);
    setBillingError(null);

    try {
      const user = await requestLogin(args);
      rememberLogin(user.id);
      rememberOfflineUser(user);
      setAuthUser(user);
      setAuthStatus("authenticated");
    } catch (error) {
      setAuthError(getErrorText(error, "Login failed."));
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleSignup(args: {
    displayName: string;
    email: string;
    password: string;
    website?: string;
    turnstileToken?: string;
  }) {
    setAuthSubmitting(true);
    setAuthError(null);
    setBillingError(null);

    try {
      const user = await requestSignup(args);
      rememberOfflineUser(user);
      setAuthUser(user);
      setAuthStatus("authenticated");
    } catch (error) {
      setAuthError(getErrorText(error, "Signup failed."));
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleRequestPasswordReset(args: { email: string; turnstileToken?: string }) {
    setAuthSubmitting(true);
    setAuthError(null);

    try {
      return await requestPasswordReset(args);
    } catch (error) {
      setAuthError(getErrorText(error, "Unable to request a password reset."));
      return null;
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleResetPassword(args: { password: string; token: string }) {
    setAuthSubmitting(true);
    setAuthError(null);

    try {
      await requestPasswordResetConfirm(args);
      forgetOfflineUser();
      return true;
    } catch (error) {
      setAuthError(getErrorText(error, "Unable to reset the password."));
      return false;
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleLogout() {
    forgetOfflineUser();
    try {
      if (extension) await extension.onLogout();
      else await requestLogout();
    } catch (error) {
      console.warn("Unable to clear the server session.", error);
    } finally {
      showSignIn();
      setAuthUser(null);
      setAuthStatus("unauthenticated");
      setAuthError(null);
      setAuthSubmitting(false);
      setBillingError(null);
      setBillingSubmitting(false);
      setBillingNotice(null);
    }
  }

  function openWebsiteSettings(tab: "account" | "billing" | "api-keys" | "agents") {
    if (!extension) return;
    const url = new URL(extension.serverUrl);
    url.searchParams.set("settings", tab);
    extension.openExternal(url.toString());
  }

  function requireWebsiteSettings(tab: "account" | "api-keys") {
    if (!extension) return;
    openWebsiteSettings(tab);
    throw new Error("Manage account details and API keys on the Margin Chat website.");
  }

  async function handleUpdateProfile(args: {
    displayName: string;
    email: string;
    currentPassword?: string;
  }) {
    requireWebsiteSettings("account");
    const user = await requestUpdateProfile(args);
    rememberOfflineUser(user);
    setAuthUser(user);
    setAuthStatus("authenticated");
    return user;
  }

  async function handleChangePassword(args: { currentPassword: string; password: string }) {
    requireWebsiteSettings("account");
    try {
      await requestChangePassword(args);
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 401) handleAuthExpired(error.message);
      throw error;
    }
  }

  async function handleDeleteAccount(args: { password: string; confirmation: string }) {
    requireWebsiteSettings("account");
    const userId = authUser?.id;
    try {
      await requestDeleteAccount(args);
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 401) handleAuthExpired(error.message);
      throw error;
    }
    forgetOfflineUser();
    showSignIn();
    setAuthUser(null);
    setAuthStatus("unauthenticated");
    setAuthError(null);
    setBillingNotice(null);
    // The workspace has closed; now nothing in this browser writes the account's vault again.
    if (userId) window.setTimeout(() => { void forgetAccountOnThisDevice(userId); }, 0);
  }

  async function handleUpdateApiKeys(args: {
    keys: Partial<Record<ApiKeyProvider, string | null>>;
  }) {
    requireWebsiteSettings("api-keys");
    const apiKeys = await requestUpdateApiKeys(args);
    setAuthUser((current) => (current ? { ...current, apiKeys } : current));
    return apiKeys;
  }

  async function redirectToStripe(
    callback: (expectedUserId: string) => Promise<string>,
    fallbackMessage: string,
  ) {
    const userId = authUserIdRef.current;
    if (!userId) return;
    setBillingSubmitting(true);
    setBillingError(null);

    try {
      const url = await callback(userId);
      if (authUserIdRef.current === userId) window.location.assign(url);
    } catch (error) {
      if (authUserIdRef.current === userId) setBillingError(getErrorText(error, fallbackMessage));
    } finally {
      if (authUserIdRef.current === userId) setBillingSubmitting(false);
    }
  }

  async function handleStartSubscription(plan: BillingPlan = "plus") {
    if (extension) { openWebsiteSettings("billing"); return; }
    await redirectToStripe(
      (userId) => requestCreateCheckoutSession(userId, plan),
      "Unable to start the Stripe checkout flow.",
    );
  }

  async function handleUpgradeToPlus() {
    if (extension) { openWebsiteSettings("billing"); return; }
    const userId = authUserIdRef.current;
    if (!userId) return;
    setBillingSubmitting(true);
    setBillingError(null);
    try {
      const result = await requestUpgradeToPlus(userId);
      if (authUserIdRef.current !== userId) return;
      if (result.user?.id === userId) {
        rememberOfflineUser(result.user);
        setAuthUser(result.user);
      }
      setBillingNotice({
        kind: "success",
        message: result.trial
          ? "You're on Cloud + AI for the rest of your free trial. Your card is charged $20 a month when the trial ends."
          : result.credited
          ? "You're on Plus. $20 of AI credit has been added, and your next renewal is a month from today."
          : "You're on Plus. Your $20 of credit appears as soon as Stripe confirms the payment.",
      });
      await refreshBilling();
    } catch (error) {
      if (authUserIdRef.current === userId) setBillingError(getErrorText(error, "Unable to upgrade to Plus. Your plan has not changed."));
    } finally {
      if (authUserIdRef.current === userId) setBillingSubmitting(false);
    }
  }

  async function handleAddMoney(amountCents: number) {
    if (extension) { openWebsiteSettings("billing"); return; }
    await redirectToStripe((userId) => requestCreateTopUpSession(amountCents, userId), "Unable to open Checkout to add money.");
  }

  async function handleManageBilling() {
    if (extension) { openWebsiteSettings("billing"); return; }
    await redirectToStripe(
      requestCreateBillingPortalSession,
      "Unable to open the Stripe billing portal.",
    );
  }

  const marketingSite = route.kind === "marketing" && (
    <Suspense fallback={null}>
      <MarketingSite page={route.page} signedIn={authStatus === "authenticated" && Boolean(authUser)} onNavigate={navigate} />
    </Suspense>
  );
  if (route.kind === "marketing" && route.page !== "home") return marketingSite;

  if (authStatus === "checking") {
    // Visitors to the home page see it right away; a signed-in one moves on to the workspace once confirmed.
    if (route.kind === "marketing") return marketingSite;
    // The desktop app has no session to check in local mode; an empty window for the moment it takes reads as an app opening.
    if (isDesktopApp()) return <div className="app-shell" aria-busy="true" />;
    return (
      <div className="app-shell">
        <div className="app-chrome auth-chrome">
          <div className="auth-loading-card">
            <p className="eyebrow">Margin Chat</p>
            <h1>Checking your session...</h1>
            <p className="auth-copy">
              We&apos;re loading your workspace and verifying whether there&apos;s
              an active sign-in cookie.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (authStatus !== "authenticated" || !authUser || (extension?.userId && authUser.id !== extension.userId)) {
    if (extension) return (
      <div className="app-shell"><div className="app-chrome auth-chrome"><div className="auth-loading-card">
        <p className="eyebrow">Margin Chat</p>
        <h1>Connect your workspace</h1>
        <p className="auth-copy">Sign in through the extension settings to open your documents, notes, and AI conversations above this page.</p>
        {authError && <p role="alert">{authError}</p>}
        <button className="thread-dialog-button is-primary" onClick={extension.onConnect} type="button">Connect Margin Chat</button>
      </div></div></div>
    );
    if (route.kind === "marketing") return marketingSite;
    return (
      <div className="app-shell">
        <div className="app-chrome auth-chrome">
          <AuthLanding
            key={route.kind === "auth" ? route.mode : "app"}
            initialMode={route.kind === "auth" ? route.mode : route.kind === "oauth" ? "login" : "signup"}
            errorMessage={authError}
            isSubmitting={authSubmitting}
            onLogin={handleLogin}
            onRequestPasswordReset={handleRequestPasswordReset}
            onResetPassword={handleResetPassword}
            onSignup={handleSignup}
            onToggleTheme={() => setTheme((current) => getNextTheme(current))}
            theme={theme}
          />
        </div>
      </div>
    );
  }

  // An account made on the website picks a plan (a free trial with a card) before the website opens.
  // The desktop app is free without one, so it never asks.
  if (authUser.billing?.planRequired && !extension && window.location.protocol !== "margin:") {
    return (
      <div className="app-shell">
        <div className="app-chrome auth-chrome">
          <PlanPicker
            user={authUser}
            confirming={Boolean(checkoutReturn && checkoutReturn.kind !== "canceled")}
            submitting={billingSubmitting}
            errorMessage={billingError}
            notice={billingNotice}
            onStart={handleStartSubscription}
            onLogout={() => { void handleLogout(); }}
            onCheckAgain={() => { void refreshBilling(); }}
          />
        </div>
      </div>
    );
  }

  if (route.kind === "oauth") {
    return (
      <div className="app-shell">
        <div className="app-chrome auth-chrome">
          <OAuthConsent user={authUser} />
        </div>
      </div>
    );
  }

  return (
    <Suspense fallback={<div className="app-shell" aria-busy="true" />}>
    {/* The extension's frame sits inside other sites, which must not get to grant or hold a microphone. */}
    {extension ? null : <DictationControl userId={authUser.id} />}
    {/* On a computer with the desktop app, the app is the default place to work. */}
    {extension ? null : <DesktopAppPrompt />}
    <WorkspaceApp
      browserCaptureRequest={browserCaptureRequest}
      onBrowserCaptureHandled={onBrowserCaptureHandled}
      browserThreadRequests={browserThreadRequests}
      onBrowserThreadHandled={onBrowserThreadHandled}
      onOpenWebsiteSettings={extension ? openWebsiteSettings : undefined}
      inExtension={Boolean(extension)}
      storageNamespace={apiStorageNamespace(authUser.id)}
      billingNotice={billingNotice}
      billingDashboard={billingDashboard}
      billingDashboardLoading={billingDashboardLoading}
      billingDashboardError={billingDashboardError}
      billingOpenRequest={billingOpenRequest}
      onRefreshBilling={refreshBilling}
      onAddMoney={handleAddMoney}
      billingErrorMessage={billingError}
      billingSubmitting={billingSubmitting}
      key={apiStorageNamespace(authUser.id)}
      onAuthExpired={(message) => { void handleWorkspaceAuthExpired(message); }}
      onDismissBillingNotice={() => setBillingNotice(null)}
      onBillingRequired={handleBillingRequired}
      onLogout={() => {
        void handleLogout();
      }}
      onManageBilling={handleManageBilling}
      onStartSubscription={handleStartSubscription}
      onUpgradeToPlus={handleUpgradeToPlus}
      onSetTheme={setTheme}
      onUpdateProfile={handleUpdateProfile}
      onChangePassword={handleChangePassword}
      onDeleteAccount={handleDeleteAccount}
      onUpdateApiKeys={handleUpdateApiKeys}
      theme={theme}
      user={authUser}
    />
    </Suspense>
  );
}
