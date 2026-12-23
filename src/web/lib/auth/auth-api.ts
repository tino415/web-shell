import {
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";

export interface AuthState {
  hasPasskeys: boolean;
  loggedIn: boolean;
}

export interface AuthDependencies {
  fetch: typeof fetch;
  startRegistration: typeof startRegistration;
  startAuthentication: typeof startAuthentication;
}

export const browserAuth: AuthDependencies = {
  fetch: (...args) => fetch(...args),
  startRegistration,
  startAuthentication,
};

export class AuthProblem extends Error {
  override readonly name = "AuthProblem";
}

export async function fetchAuthState(deps: AuthDependencies = browserAuth): Promise<AuthState> {
  return (await call(deps, "GET", "/api/auth/state")) as AuthState;
}

export async function enrollPasskey(code: string, deps: AuthDependencies = browserAuth) {
  const options = (await call(deps, "POST", "/api/auth/enroll/options", {
    code,
  })) as PublicKeyCredentialCreationOptionsJSON;
  const response = await passkeyStep(
    () => deps.startRegistration({ optionsJSON: options }),
    "enroll",
  );
  await call(deps, "POST", "/api/auth/enroll/verify", { challenge: options.challenge, response });
}

export async function logInWithPasskey(deps: AuthDependencies = browserAuth) {
  const options = (await call(
    deps,
    "POST",
    "/api/auth/login/options",
    {},
  )) as PublicKeyCredentialRequestOptionsJSON;
  const response = await passkeyStep(
    () => deps.startAuthentication({ optionsJSON: options }),
    "login",
  );
  await call(deps, "POST", "/api/auth/login/verify", { challenge: options.challenge, response });
}

export async function logOut(deps: AuthDependencies = browserAuth): Promise<void> {
  await call(deps, "POST", "/api/auth/logout", {});
}

const refusals: Record<string, string> = {
  "the enroll code is wrong or expired":
    "This code is wrong or has expired. Run web-shell enroll on the machine for a new one.",
  "no passkey is enrolled":
    "No passkey is set up yet. Run web-shell enroll on the machine to add one.",
  "this passkey is not enrolled": "This passkey is not known here. Use another one or enroll it.",
};

async function call(
  deps: AuthDependencies,
  method: "GET" | "POST",
  path: string,
  body?: object,
): Promise<unknown> {
  let response: Response;
  try {
    response = await deps.fetch(path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
    });
  } catch {
    throw new AuthProblem("The server cannot be reached. Check the connection and try again.");
  }
  const answer: unknown = await response.json().catch(() => undefined);
  if (response.ok) return answer;
  const refusal = errorOf(answer);
  throw new AuthProblem(
    (refusal && refusals[refusal]) ?? sentence(refusal ?? `the server answered ${response.status}`),
  );
}

async function passkeyStep<T>(step: () => Promise<T>, purpose: "enroll" | "login"): Promise<T> {
  try {
    return await step();
  } catch (error) {
    throw new AuthProblem(passkeyProblem(error, purpose));
  }
}

function passkeyProblem(error: unknown, purpose: "enroll" | "login"): string {
  const name = error instanceof Error ? error.name : "";
  const code = (error as { code?: unknown }).code;
  if (code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED" || name === "InvalidStateError") {
    return "This device already has a passkey for web-shell. Log in with it instead.";
  }
  if (name === "NotAllowedError" || name === "AbortError") {
    return purpose === "enroll"
      ? "No passkey was created. Try again when you are ready."
      : "The passkey prompt was closed. Try again.";
  }
  if (name === "NotSupportedError" || name === "SecurityError") {
    return "This browser cannot use passkeys on this address.";
  }
  return sentence(error instanceof Error ? error.message : "the passkey step failed");
}

function errorOf(answer: unknown): string | undefined {
  if (typeof answer !== "object" || answer === null) return undefined;
  const error = (answer as { error?: unknown }).error;
  return typeof error === "string" ? error : undefined;
}

function sentence(text: string): string {
  const trimmed = text.trim();
  const capitalised = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(capitalised) ? capitalised : capitalised + ".";
}
