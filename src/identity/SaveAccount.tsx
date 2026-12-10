// "Save my account" (in the Me menu): shows the code that IS your account, to copy somewhere
// safe, and lets you paste a saved code to get an account back on this device.
import { Component, Show, createSignal } from 'solid-js';
import { backupCode, useBackupCode } from './backup';

export const SaveAccount: Component = () => {
  const [open, setOpen] = createSignal<'save' | 'use' | null>(null);
  const [note, setNote] = createSignal('');
  const [code, setCode] = createSignal('');

  const copy = async () => {
    const c = backupCode();
    if (!c) return setNote('No account on this device yet');
    try {
      await navigator.clipboard.writeText(c);
      setNote('Copied. Keep it somewhere safe (notes app, password manager). Anyone with it IS you.');
    } catch {
      setCode(c);
      setNote('Copy the code below and keep it somewhere safe.');
    }
  };
  const use = async () => {
    const r = await useBackupCode(code());
    if (!r.ok) return setNote(r.why ?? "That didn't work");
    setNote('Done. Reloading…');
    setTimeout(() => location.reload(), 600);
  };

  return (
    <div class="save-account">
      <div class="me-actions">
        <button class="ui-btn outline sm" onClick={() => { setOpen('save'); setNote(''); setCode(''); void copy(); }}>Save my account</button>
        <button class="ui-btn ghost sm" onClick={() => { setOpen(open() === 'use' ? null : 'use'); setNote(''); setCode(''); }}>Use a saved account</button>
      </div>
      <Show when={open() === 'use' || code()}>
        <textarea
          class="ui-input save-account-code"
          rows={3}
          value={code()}
          placeholder="Paste your account code here"
          readonly={open() === 'save'}
          onInput={(e) => setCode(e.currentTarget.value)}
        />
        <Show when={open() === 'use'}>
          <button class="ui-btn sm" onClick={use} disabled={!code().trim()}>Use this account</button>
          <div class="ui-muted save-account-warn">This replaces the account on this device. Save it first if you want to keep it.</div>
        </Show>
      </Show>
      <Show when={note()}><div class="ui-muted save-account-note">{note()}</div></Show>
    </div>
  );
};
