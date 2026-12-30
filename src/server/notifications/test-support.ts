import {
  createDecipheriv,
  createECDH,
  createPublicKey,
  hkdfSync,
  randomBytes,
  verify,
  type ECDH,
} from "node:crypto";
import type { DeviceSubscription } from "../../shared/protocol";

export interface PushPost {
  endpoint: string;
  init: RequestInit;
}

export class FakePushService {
  readonly posts: PushPost[] = [];
  answer: () => Response | Promise<Response> = () => new Response(null, { status: 201 });

  readonly fetch: typeof fetch = async (endpoint, init = {}) => {
    this.posts.push({ endpoint: String(endpoint), init });
    return this.answer();
  };

  answerWith(status: number): void {
    this.answer = () => new Response(status === 204 ? null : "words", { status });
  }

  postsTo({ subscription }: FakeDevice): PushPost[] {
    return this.posts.filter((post) => post.endpoint === subscription.endpoint);
  }
}

export class FakeDevice {
  private readonly keys: ECDH = createECDH("prime256v1");
  private readonly auth = randomBytes(16);
  readonly subscription: DeviceSubscription;

  constructor(name: string) {
    this.subscription = {
      endpoint: `https://push.test/${name}`,
      keys: {
        p256dh: this.keys.generateKeys().toString("base64url"),
        auth: this.auth.toString("base64url"),
      },
    };
  }

  read({ init }: PushPost): unknown {
    const body = Buffer.from(init.body as Uint8Array);
    const salt = body.subarray(0, 16);
    const senderKeyEnd = 21 + body.readUInt8(20);
    const senderKey = body.subarray(21, senderKeyEnd);
    const sealed = body.subarray(senderKeyEnd);

    const keyInfo = Buffer.concat([
      Buffer.from("WebPush: info\0"),
      this.keys.getPublicKey(),
      senderKey,
    ]);
    const secret = hkdf(this.keys.computeSecret(senderKey), this.auth, keyInfo, 32);
    const contentKey = hkdf(secret, salt, "Content-Encoding: aes128gcm\0", 16);
    const nonce = hkdf(secret, salt, "Content-Encoding: nonce\0", 12);

    const decipher = createDecipheriv("aes-128-gcm", contentKey, nonce);
    decipher.setAuthTag(sealed.subarray(-16));
    const padded = Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()]);
    return JSON.parse(padded.subarray(0, padded.lastIndexOf(2)).toString("utf8"));
  }
}

export function signedClaims({ init }: PushPost, publicKey: string): unknown {
  const { Authorization: authorization = "" } = init.headers as Record<string, string>;
  const [, token = "", key] = /^vapid t=([^,]+), k=(.+)$/.exec(authorization) ?? [];
  const [header, claims = "", signature = ""] = token.split(".");
  const isSigned = verify(
    "sha256",
    Buffer.from(`${header}.${claims}`),
    { key: publicKeyOf(publicKey), dsaEncoding: "ieee-p1363" },
    Buffer.from(signature, "base64url"),
  );
  if (key !== publicKey || !isSigned) throw new Error("not signed with that key");
  return JSON.parse(Buffer.from(claims, "base64url").toString("utf8"));
}

function publicKeyOf(point: string) {
  const bytes = Buffer.from(point, "base64url");
  return createPublicKey({
    format: "jwk",
    key: {
      kty: "EC",
      crv: "P-256",
      x: bytes.subarray(1, 33).toString("base64url"),
      y: bytes.subarray(33).toString("base64url"),
    },
  });
}

function hkdf(key: Buffer, salt: Buffer, info: string | Buffer, length: number): Buffer {
  return Buffer.from(hkdfSync("sha256", key, salt, info, length));
}
