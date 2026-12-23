import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import type { Passkey } from "./passkeys";

export type NewPasskey = Omit<Passkey, "createdAt">;

export interface PasskeyCeremony {
  registrationOptions(request: {
    challenge: string;
    userId: string;
    userName: string;
    exclude: readonly Passkey[];
  }): Promise<unknown>;
  verifyRegistration(request: {
    response: unknown;
    challenge: string;
  }): Promise<NewPasskey | undefined>;
  authenticationOptions(request: {
    challenge: string;
    allow: readonly Passkey[];
  }): Promise<unknown>;
  verifyAuthentication(request: {
    response: unknown;
    challenge: string;
    passkey: Passkey;
  }): Promise<{ counter: number } | undefined>;
}

export interface RelyingParty {
  origin: string;
  id: string;
}

export function webAuthnCeremony(relyingParty: RelyingParty): PasskeyCeremony {
  return {
    registrationOptions: ({ challenge, userId, userName, exclude }) =>
      generateRegistrationOptions({
        rpName: "web-shell",
        rpID: relyingParty.id,
        userName,
        userID: bytesOf(userId),
        challenge: bytesOf(challenge),
        attestationType: "none",
        excludeCredentials: exclude.map(credentialDescriptor),
        authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
      }),

    async verifyRegistration({ response, challenge }) {
      const verified = await verifyRegistrationResponse({
        response: response as RegistrationResponseJSON,
        expectedChallenge: challenge,
        expectedOrigin: relyingParty.origin,
        expectedRPID: relyingParty.id,
        requireUserVerification: true,
      }).catch(() => undefined);
      if (!verified?.verified) return undefined;
      const { credential } = verified.registrationInfo;
      return {
        id: credential.id,
        publicKey: Buffer.from(credential.publicKey).toString("base64url"),
        counter: credential.counter,
        transports: credential.transports ?? [],
      };
    },

    authenticationOptions: ({ challenge, allow }) =>
      generateAuthenticationOptions({
        rpID: relyingParty.id,
        challenge: bytesOf(challenge),
        allowCredentials: allow.map(credentialDescriptor),
        userVerification: "required",
      }),

    async verifyAuthentication({ response, challenge, passkey }) {
      const verified = await verifyAuthenticationResponse({
        response: response as AuthenticationResponseJSON,
        expectedChallenge: challenge,
        expectedOrigin: relyingParty.origin,
        expectedRPID: relyingParty.id,
        requireUserVerification: true,
        credential: {
          id: passkey.id,
          publicKey: bytesOf(passkey.publicKey),
          counter: passkey.counter,
          transports: passkey.transports as AuthenticatorTransport[],
        },
      }).catch(() => undefined);
      if (!verified?.verified) return undefined;
      return { counter: verified.authenticationInfo.newCounter };
    },
  };
}

function credentialDescriptor(passkey: Passkey) {
  return { id: passkey.id, transports: passkey.transports };
}

function bytesOf(base64url: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(Buffer.from(base64url, "base64url"));
}
