<script lang="ts">
  import {
    notificationTexts,
    type NotificationState,
  } from "../notifications/device-notifications.svelte";
  import type { NotificationChoice } from "../notifications/notification-choice";

  interface Props {
    state: NotificationState;
    onChange(choice: NotificationChoice): void;
  }

  let { state, onChange }: Props = $props();

  const isOn = $derived(state === "on" || state === "turningOn");
  const failed = $derived(!isOn && state !== "off");
</script>

<div class="notifications" role="group" aria-label="Notifications">
  <div class="choices">
    <button type="button" aria-pressed={!isOn} onclick={() => onChange("off")}>Off</button>
    <button type="button" aria-pressed={isOn} onclick={() => onChange("on")}>On</button>
  </div>
  <p class={["now", { failed }]} role="status">{notificationTexts[state]}</p>
</div>

<style>
  .notifications {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .choices {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }

  button {
    min-block-size: var(--size-tap);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-accent);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }

  button[aria-pressed="true"] {
    border-color: var(--color-accent);
    background: var(--color-raised);
  }

  .now {
    margin: 0;
    color: var(--color-muted);
    font-size: 0.8125rem;
  }

  .now.failed {
    color: var(--color-fail);
  }
</style>
