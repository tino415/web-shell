export interface WorkerEvents {
  newVersionWaiting(): void;
  newVersionInControl(): void;
}

export type ActivateWaitingVersion = () => Promise<void>;
export type RegisterWorker = (events: WorkerEvents) => ActivateWaitingVersion;

export class AppUpdate {
  ready = $state(false);
  putAway = $state(false);
  #activateWaitingVersion: ActivateWaitingVersion = async () => undefined;
  #newVersionInControl = false;
  #reloadRequested = false;

  constructor(private readonly reloadPage: () => void) {}

  watch(register: RegisterWorker): void {
    this.#activateWaitingVersion = register({
      newVersionWaiting: () => this.#offer(),
      newVersionInControl: () => this.#takeOver(),
    });
  }

  putAwayReady(): void {
    this.putAway = true;
  }

  async reload(): Promise<void> {
    if (!this.ready || this.#newVersionInControl) return this.reloadPage();
    this.#reloadRequested = true;
    await this.#activateWaitingVersion();
  }

  #offer(): void {
    this.#newVersionInControl = false;
    this.ready = true;
    this.putAway = false;
  }

  #takeOver(): void {
    this.#newVersionInControl = true;
    if (this.#reloadRequested) this.reloadPage();
    else this.ready = true;
  }
}
