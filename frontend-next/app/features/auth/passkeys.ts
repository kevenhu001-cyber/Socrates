import { api } from '../../lib/api';

/* Browser-side WebAuthn ceremonies for the ADR 0029 passkey flow.
 *
 * The server returns PublicKeyCredentialCreationOptions /
 * RequestOptions JSON (base64url fields). `navigator.credentials` wants
 * ArrayBuffers, so every binary field is converted at the boundary —
 * this module owns that mapping so callers only see ceremony in,
 * ceremony out. */

type Base64URLString = string;

type PublicKeyCredentialCreationOptionsJSON = {
  challenge: Base64URLString;
  rp: { name?: string; id?: string };
  user: { id: Base64URLString; name: string; displayName?: string };
  pubKeyCredParams: { type: string; alg: number }[];
  timeout?: number;
  excludeCredentials?: { type: string; id: Base64URLString; transports?: string[] }[];
  authenticatorSelection?: Record<string, unknown>;
  attestation?: string;
  extensions?: Record<string, unknown>;
};

type PublicKeyCredentialRequestOptionsJSON = {
  challenge: Base64URLString;
  rpId?: string;
  allowCredentials?: { type: string; id: Base64URLString; transports?: string[] }[];
  userVerification?: string;
  timeout?: number;
};

type RegistrationResponseJSON = {
  id: Base64URLString;
  rawId: Base64URLString;
  type: string;
  response: {
    clientDataJSON: Base64URLString;
    attestationObject: Base64URLString;
    transports?: string[];
  };
  clientExtensionResults?: Record<string, unknown>;
  authenticatorAttachment?: string;
};

type AuthenticationResponseJSON = {
  id: Base64URLString;
  rawId: Base64URLString;
  type: string;
  response: {
    clientDataJSON: Base64URLString;
    authenticatorData: Base64URLString;
    signature: Base64URLString;
    userHandle?: Base64URLString | null;
  };
  clientExtensionResults?: Record<string, unknown>;
};

function base64URLToBuffer(value: string): ArrayBuffer {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function bufferToBase64URL(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function prepareCreationOptions(
  options: PublicKeyCredentialCreationOptionsJSON,
): PublicKeyCredentialCreationOptions {
  return {
    ...options,
    challenge: base64URLToBuffer(options.challenge),
    user: {
      ...options.user,
      id: base64URLToBuffer(options.user.id),
    },
    excludeCredentials: options.excludeCredentials?.map((cred) => ({
      ...cred,
      id: base64URLToBuffer(cred.id),
    })),
  } as PublicKeyCredentialCreationOptions;
}

function prepareRequestOptions(
  options: PublicKeyCredentialRequestOptionsJSON,
): PublicKeyCredentialRequestOptions {
  return {
    ...options,
    challenge: base64URLToBuffer(options.challenge),
    allowCredentials: options.allowCredentials?.map((cred) => ({
      ...cred,
      id: base64URLToBuffer(cred.id),
    })),
  } as PublicKeyCredentialRequestOptions;
}

function serializeRegistration(credential: PublicKeyCredential): RegistrationResponseJSON {
  const response = credential.response as AuthenticatorAttestationResponse;
  const transports =
    typeof response.getTransports === 'function' ? response.getTransports() : undefined;
  return {
    id: credential.id,
    rawId: bufferToBase64URL(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: bufferToBase64URL(response.clientDataJSON),
      attestationObject: bufferToBase64URL(response.attestationObject),
      transports: transports as string[] | undefined,
    },
    clientExtensionResults: credential.getClientExtensionResults() as Record<
      string,
      unknown
    >,
    authenticatorAttachment: credential.authenticatorAttachment ?? undefined,
  };
}

function serializeAuthentication(credential: PublicKeyCredential): AuthenticationResponseJSON {
  const response = credential.response as AuthenticatorAssertionResponse;
  const userHandle = response.userHandle;
  return {
    id: credential.id,
    rawId: bufferToBase64URL(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: bufferToBase64URL(response.clientDataJSON),
      authenticatorData: bufferToBase64URL(response.authenticatorData),
      signature: bufferToBase64URL(response.signature),
      userHandle: userHandle ? bufferToBase64URL(userHandle) : null,
    },
    clientExtensionResults: credential.getClientExtensionResults() as Record<
      string,
      unknown
    >,
  };
}

export function webauthnSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.credentials?.create === 'function' &&
    typeof navigator.credentials?.get === 'function'
  );
}

export type PasskeyLoginResult = { user: { id: string; email: string } };

/** Full sign-in ceremony: options → browser prompt → verify → session
 * cookies set server-side. Throws on cancel/failure — callers surface
 * the message. */
export async function signInWithPasskey(email?: string): Promise<PasskeyLoginResult> {
  const { options } = await api<{ options: PublicKeyCredentialRequestOptionsJSON }>(
    '/api/v2/auth/passkey/login/options',
    {
      method: 'POST',
      body: JSON.stringify(email ? { email } : {}),
    },
  );
  const credential = (await navigator.credentials.get({
    publicKey: prepareRequestOptions(options),
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error('Passkey prompt was cancelled');
  return api<PasskeyLoginResult>('/api/v2/auth/passkey/login/verify', {
    method: 'POST',
    body: JSON.stringify({ response: serializeAuthentication(credential) }),
  });
}

export type RegisteredPasskey = {
  id: string;
  credentialId?: string;
};

/** Registration ceremony for the signed-in user; `deviceName` is an
 * optional user-facing label ("Work laptop"). */
export async function registerPasskey(deviceName?: string): Promise<RegisteredPasskey> {
  const { options } = await api<{ options: PublicKeyCredentialCreationOptionsJSON }>(
    '/api/v2/auth/passkey/register/options',
    { method: 'POST', body: '{}' },
  );
  const credential = (await navigator.credentials.create({
    publicKey: prepareCreationOptions(options),
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error('Passkey prompt was cancelled');
  return api<RegisteredPasskey>('/api/v2/auth/passkey/register/verify', {
    method: 'POST',
    body: JSON.stringify({
      response: serializeRegistration(credential),
      deviceName,
    }),
  });
}
