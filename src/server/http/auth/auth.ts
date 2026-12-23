import { Challenges, type Ceremony } from "./challenges";
import type { PasskeyCeremony } from "./ceremony";
import { EnrollCodes, enrollCodePath } from "./enroll-codes";
import { Logins, loginsPath, type Login } from "./logins";
import { Passkeys, passkeysPath } from "./passkeys";

export class AuthRefusal extends Error {
  override readonly name = "AuthRefusal";
}

export class AuthBusy extends Error {
  override readonly name = "AuthBusy";
}

const mostPasskeysABrowserAccepts = 64;

export interface AuthOptions {
  home: string;
  ceremony: PasskeyCeremony;
  userName: string;
  now: () => number;
}

export interface NewLogin {
  token: string;
  login: Login;
}

export class Auth {
  private readonly challenges: Challenges;

  private constructor(
    private readonly options: AuthOptions,
    private readonly codes: EnrollCodes,
    private readonly passkeys: Passkeys,
    private readonly logins: Logins,
  ) {
    this.challenges = new Challenges(options.now);
  }

  static async open(options: AuthOptions): Promise<Auth> {
    return new Auth(
      options,
      new EnrollCodes(enrollCodePath(options.home), options.now),
      await Passkeys.open(passkeysPath(options.home)),
      await Logins.open(loginsPath(options.home), options.now),
    );
  }

  get hasPasskeys(): boolean {
    return this.passkeys.list().length > 0;
  }

  findLogin(token: string | undefined): Promise<Login | undefined> {
    return this.logins.find(token);
  }

  isLoginCurrent(hash: string): boolean {
    return this.logins.isCurrent(hash);
  }

  async enrollOptions(code: string): Promise<unknown> {
    const grant = await this.codes.check(code);
    if (!grant) throw new AuthRefusal("the enroll code is wrong or expired");
    this.refuseWhenNoPasskeyFits();
    return this.options.ceremony.registrationOptions({
      challenge: this.issueChallenge({ kind: "enroll", grant }),
      userId: this.passkeys.userId,
      userName: this.options.userName,
      exclude: this.passkeys.list(),
    });
  }

  async enrollVerify(challenge: string, response: unknown): Promise<NewLogin> {
    const ceremony = this.challenges.take(challenge, "enroll");
    if (!ceremony) throw new AuthRefusal("the enrollment expired, start again");
    const passkey = await this.options.ceremony.verifyRegistration({ response, challenge });
    if (!passkey) throw new AuthRefusal("the passkey was not accepted");
    this.refuseWhenNoPasskeyFits();
    if (!(await this.codes.consume(ceremony.grant))) {
      throw new AuthRefusal("the enroll code is wrong or expired");
    }
    await this.passkeys.add({ ...passkey, createdAt: this.options.now() });
    return this.logins.create();
  }

  private refuseWhenNoPasskeyFits(): void {
    if (this.passkeys.list().length < mostPasskeysABrowserAccepts) return;
    throw new AuthRefusal(
      `${mostPasskeysABrowserAccepts} passkeys are enrolled, which is the most a browser accepts`,
    );
  }

  async loginOptions(): Promise<unknown> {
    if (!this.hasPasskeys) throw new AuthRefusal("no passkey is enrolled");
    return this.options.ceremony.authenticationOptions({
      challenge: this.issueChallenge({ kind: "login" }),
      allow: this.passkeys.list(),
    });
  }

  async loginVerify(challenge: string, response: unknown): Promise<NewLogin> {
    if (!this.challenges.take(challenge, "login")) {
      throw new AuthRefusal("the login expired, start again");
    }
    const passkey = this.passkeys.find(credentialIdOf(response));
    if (!passkey) throw new AuthRefusal("this passkey is not enrolled");
    const verified = await this.options.ceremony.verifyAuthentication({
      response,
      challenge,
      passkey,
    });
    if (!verified) throw new AuthRefusal("the passkey was not accepted");
    await this.passkeys.updateCounter(passkey, verified.counter);
    return this.logins.create();
  }

  async logout(token: string | undefined): Promise<Login | undefined> {
    const login = await this.logins.find(token);
    if (login) await this.logins.revoke(login);
    return login;
  }

  private issueChallenge(ceremony: Ceremony): string {
    const challenge = this.challenges.issue(ceremony);
    if (!challenge) throw new AuthBusy("too many logins are pending, try again in a few minutes");
    return challenge;
  }
}

function credentialIdOf(response: unknown): string {
  const id = (response as { id?: unknown }).id;
  return typeof id === "string" ? id : "";
}
